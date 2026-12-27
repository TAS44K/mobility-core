import 'dart:convert';
import 'package:crypto/crypto.dart';
import 'package:uuid/uuid.dart';
import 'commuter_data_client.dart';
import 'scoped_token_store.dart';
import 'trotxi_client.dart';

bool purchaseUnresolved(Purchase p) => const {
      PurchaseStateEnum.awaitingPayment,
      PurchaseStateEnum.processing,
      PurchaseStateEnum.reviewRequired,
    }.contains(p.state);

/// Only the server's payable state can offer checkout. Opening/returning from
/// a browser never grants rides. Test/live mode is controlled by the backend
/// key, NOT this shared Paystack hostname; no secret belongs in the app.
Uri? paystackCheckoutUri(Purchase p, DateTime now) {
  if (p.state != PurchaseStateEnum.awaitingPayment ||
      !const {
        PurchaseCollectionStateEnum.pending,
        PurchaseCollectionStateEnum.unknown
      }.contains(p.collectionState) ||
      p.checkout == null ||
      (p.checkout!.expiresAt != null && !p.checkout!.expiresAt!.isAfter(now)))
    return null;
  final uri = Uri.tryParse(p.checkout!.url);
  if (uri == null ||
      uri.scheme != 'https' ||
      uri.host != 'checkout.paystack.com' ||
      uri.userInfo.isNotEmpty ||
      uri.port != 443 ||
      uri.hasFragment ||
      uri.path.length < 2) return null;
  return uri;
}

class PurchaseIntent {
  const PurchaseIntent(this.key, PurchaseInput selection, this.purchaseId)
      : input = selection,
        applicationId = null;
  const PurchaseIntent.offer(this.key, String id, this.purchaseId)
      : input = null,
        applicationId = id;
  final String key;
  final PurchaseInput? input;
  final String? applicationId;
  final String? purchaseId;
}

/// One instance per checkout screen; persistence contains only a retry intent,
/// never provider URLs, card details or payment-success flags. Secure storage is
/// scoped to backend incarnation, application AND authenticated account. Every
/// action checks the original session after awaits. Recovery never posts by itself.
class CommuterCheckout {
  CommuterCheckout._(this.data, this.storage, this.generation, this.storageKey);
  static Future<CommuterCheckout> open(CommuterDataClient data) async {
    final generation = data.sessionGeneration;
    final account = await data.account();
    data.ensureSession(generation);
    final key = _key(data, account.id);
    return CommuterCheckout._(data, data.store.storage, generation, key);
  }

  final CommuterDataClient data;
  final SessionStorage storage;
  final int generation;
  final String storageKey;
  PurchaseIntent? intent;
  List<Purchase> purchases = const [];
  bool _disposed = false;
  static final _queues = Expando<Map<String, Future<void>>>();
  static String _key(CommuterDataClient data, String accountId) =>
      '${data.store.scope.storageKey}.purchase.${sha256.convert(utf8.encode(accountId))}';

  /// After server-acknowledged erasure, drain old writes before deleting ONLY
  /// that account's journal. Logout alone intentionally keeps recovery data.
  static Future<void> clearErasedAccount(
      CommuterDataClient data, String accountId) {
    final storage = data.store.storage, key = _key(data, accountId);
    final queues = _queues[storage] ??= {};
    final result =
        (queues[key] ?? Future<void>.value()).then((_) => storage.delete(key));
    queues[key] =
        result.then<void>((_) {}, onError: (Object _, StackTrace __) {});
    return result;
  }

  void dispose() {
    _disposed = true;
  }

  void _check() {
    data.ensureSession(generation);
    if (_disposed) throw const UnauthorizedException();
  }

  Future<T> _exclusive<T>(Future<T> Function() action) {
    // Two screens/controllers for the same rider must not overwrite each
    // other's durable intent before either network request reaches the server.
    final queues = _queues[storage] ??= {};
    final result = (queues[storageKey] ?? Future<void>.value()).then((_) {
      _check();
      return action();
    });
    queues[storageKey] =
        result.then<void>((_) {}, onError: (Object _, StackTrace __) {});
    return result;
  }

  Future<void> _load() async {
    final raw = await storage.read(storageKey);
    _check();
    if (raw == null) {
      intent = null;
      return;
    }
    try {
      final value = jsonDecode(raw);
      if (value is! Map<String, dynamic> ||
          value['key'] is! String ||
          !RegExp(r'^[0-9a-f-]{36}$').hasMatch(value['key'] as String) ||
          (value['purchaseId'] != null && value['purchaseId'] is! String))
        throw const FormatException();
      if (value['format'] == 2) {
        final id = value['applicationId'];
        if (id is! String || id.isEmpty) throw const FormatException();
        intent = PurchaseIntent.offer(
            value['key'] as String, id, value['purchaseId'] as String?);
        return;
      }
      if (value['format'] != 1) throw const FormatException();
      final input = data.client.serializers
          .deserializeWith(PurchaseInput.serializer, value['input']);
      if (input == null) throw const FormatException();
      intent = PurchaseIntent(
          value['key'] as String, input, value['purchaseId'] as String?);
    } catch (_) {
      // Do not overwrite a possibly committed intent because local data broke.
      throw const ApiException(0,
          'Checkout recovery data could not be read. Contact operations before starting another purchase.');
    }
  }

  Future<void> _save(PurchaseIntent value) async {
    _check();
    await storage.write(
        storageKey,
        jsonEncode({
          'format': value.applicationId == null ? 1 : 2,
          'key': value.key,
          'purchaseId': value.purchaseId,
          if (value.applicationId != null)
            'applicationId': value.applicationId
          else
            'input': data.client.serializers
                .serializeWith(PurchaseInput.serializer, value.input!),
        }));
    _check();
    intent = value;
  }

  Future<void> _clear() async {
    _check();
    await storage.delete(storageKey);
    _check();
    intent = null;
  }

  // Once a link exists, the rider can reopen it from payment history.
  // A collected, expired or unsettled payment must never be reinitialised.
  bool _missingOfferLink(Purchase p) =>
      p.state == PurchaseStateEnum.awaitingPayment &&
      p.collectionState == PurchaseCollectionStateEnum.pending &&
      p.checkout == null;

  bool _finished(Purchase p) => intent?.applicationId == null
      ? !purchaseUnresolved(p)
      : !_missingOfferLink(p);

  Future<void> _recover() async {
    await _load();
    final rows = await data.purchases(); // No recency cutoff or status guesses.
    _check();
    final id = intent?.purchaseId;
    // The detail read remains authoritative even if a future list is filtered.
    final known = id == null ? null : await data.purchase(id);
    _check();
    if (known != null && known.id != id) {
      throw const ApiException(502, 'Could not confirm this purchase.');
    }
    purchases = List.unmodifiable([
      if (known != null) known,
      ...rows.where((p) => p.id != id),
    ]);
    if (known != null && _finished(known)) await _clear();
  }

  Future<void> recover() => _exclusive(_recover);
  Future<Purchase> refreshPayment(String id, {bool verify = false}) =>
      _exclusive(() async {
        final result =
            await (verify ? data.verifyPurchasePayment(id) : data.purchase(id));
        _check();
        purchases = List.unmodifiable([
          result,
          ...purchases.where((purchase) => purchase.id != id),
        ]);
        if (intent?.purchaseId == id && result.id == id && _finished(result)) {
          await _clear();
        }
        return result;
      });

  Future<Purchase> start(PurchaseInput input) => _exclusive(() async {
        await _recover();
        if (intent != null || purchases.any(purchaseUnresolved)) {
          throw const ApiException(
              409, 'Resolve your existing checkout before starting another.',
              code: 'purchase_unresolved');
        }
        await _save(PurchaseIntent(const Uuid().v4(), input, null));
        return _send();
      });
  Future<Purchase> acceptOffer(String applicationId) => _exclusive(() async {
        await _load();
        if (intent != null && intent!.applicationId != applicationId) {
          await _recover();
          if (intent != null) {
            throw const ApiException(409,
                'Resolve your existing checkout before accepting another offer.',
                code: 'purchase_unresolved');
          }
        }
        if (intent == null) {
          await _save(
              PurchaseIntent.offer(const Uuid().v4(), applicationId, null));
        }
        return _send();
      });

  Future<Purchase> retry() => _exclusive(() async {
        await _load();
        if (intent == null)
          throw const ApiException(
              409, 'No saved checkout to retry. Refresh purchases.');
        // The server enforces key expiry and input identity. Never replace an
        // expired key automatically: an old provider transaction may still settle.
        return _send();
      });
  Future<Purchase> _send() async {
    final saved = intent!;
    final applicationId = saved.applicationId;
    if (applicationId != null && saved.purchaseId != null) {
      final current = await data.purchase(saved.purchaseId!);
      _check();
      if (current.id != saved.purchaseId) {
        throw const ApiException(502, 'Could not confirm this purchase.');
      }
      if (!_missingOfferLink(current)) {
        await _clear();
        purchases = List.unmodifiable(
            [current, ...purchases.where((p) => p.id != current.id)]);
        return current;
      }
    }
    final Purchase result;
    try {
      result = applicationId == null
          ? await data.createPurchase(saved.input!, key: saved.key)
          : await data.acceptStandbyOffer(applicationId, key: saved.key);
    } on ApiException catch (e) {
      _check();
      // Keep the key on uncertain delivery or throttling. Once an offer has
      // a purchase, only that purchase's status can resolve the saved key.
      if (applicationId != null) {
        if (saved.purchaseId == null &&
            e.statusCode >= 400 &&
            e.statusCode < 500 &&
            e.statusCode != 429) await _clear();
      } else if (e.statusCode == 400 || e.statusCode == 422) {
        await _clear();
      }
      rethrow;
    }
    _check();
    if (saved.purchaseId != null && saved.purchaseId != result.id) {
      throw const ApiException(502,
          'Checkout replay returned a different purchase. Contact operations.');
    }
    if (_finished(result)) {
      await _clear();
    } else {
      await _save(applicationId == null
          ? PurchaseIntent(saved.key, saved.input!, result.id)
          : PurchaseIntent.offer(saved.key, applicationId, result.id));
    }
    purchases = List.unmodifiable(
        [result, ...purchases.where((p) => p.id != result.id)]);
    return result;
  }
}
