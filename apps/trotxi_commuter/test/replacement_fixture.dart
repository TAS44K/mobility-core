import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';
import 'package:dio/dio.dart';
import 'package:trotxi_client/scoped_token_store.dart';
import 'package:trotxi_client/trotxi_client.dart' as wire;
import 'package:trotxi_commuter/core/api/commuter_api.dart';
import 'package:trotxi_commuter/core/cache/public_cache.dart';

class MemoryStorage implements SessionStorage {
  final values = <String, String>{};
  bool failDelete = false;
  @override
  Future<String?> read(String key) async => values[key];
  @override
  Future<void> write(String key, String value) async {
    values[key] = value;
  }

  @override
  Future<void> delete(String key) async {
    if (failDelete) throw StateError('Storage unavailable');
    values.remove(key);
  }
}

/// Keeps the JSON a real cache would write, without the disk.
class MemoryCache extends PublicCache {
  MemoryCache() : super(scope: 'http://localhost:3001');
  final values = <String, CachedValue>{};
  @override
  Future<CachedValue?> read(String key) async => values[key];
  @override
  Future<void> write(String key, Object value) async =>
      values[key] = CachedValue(jsonDecode(jsonEncode(value)), DateTime.now());
}

class TestAdapter implements HttpClientAdapter {
  TestAdapter(this.reply);
  final FutureOr<ResponseBody> Function(RequestOptions) reply;
  @override
  Future<ResponseBody> fetch(
    RequestOptions o,
    Stream<Uint8List>? body,
    Future<void>? cancel,
  ) async => reply(o);
  @override
  void close({bool force = false}) {}
}

ResponseBody jsonResponse(Object? body, [int status = 200]) =>
    ResponseBody.fromString(
      jsonEncode(body),
      status,
      headers: {
        Headers.contentTypeHeader: ['application/json'],
      },
    );
Map<String, dynamic> bodyOf(RequestOptions o) =>
    (o.data is String ? jsonDecode(o.data as String) : o.data)
        as Map<String, dynamic>;
Map<String, Object?> page(List<Object?> rows, [String? next]) => {
  'data': rows,
  'page': {'nextCursor': next},
};
const timestamp = '2026-09-16T06:00:00Z';
Map<String, Object?> account([String name = 'Ama']) => {
  'id': 'rider-$name',
  'displayName': name,
  'role': 'commuter',
  'phone': null,
  'avatarUrl': null,
  'createdAt': timestamp,
};
Map<String, Object?> bootstrap({
  int floor = 1,
  List<Map<String, Object?>>? featureRollouts,
}) => {
  'serverTime': timestamp,
  'applications': [
    {
      'app': 'commuter',
      'platform': 'ios',
      'minSupportedBuild': floor,
      'storeUrl': null,
      'apiMajor': 1,
      'featureRollouts': ?featureRollouts,
    },
  ],
  'operations': {'phone': null, 'whatsapp': null, 'email': null, 'hours': null},
  'mapTiles': {
    'url': null,
    'styleUrl': null,
    'darkStyleUrl': null,
    'attribution': '',
  },
};
Map<String, Object?> tokens([String name = 'Ama']) => {
  'data': {
    'accessToken': 'access-$name',
    'refreshToken': 'refresh-$name',
    'account': account(name),
    'accessExpiresAt': '2030-01-01T00:00:00Z',
    'refreshExpiresAt': '2030-02-01T00:00:00Z',
  },
};

class Fixture {
  Fixture({this.publicCache, SessionScope? scope}) {
    store = ScopedTokenStore(
      scope:
          scope ??
          SessionScope(
            baseUrl: 'http://localhost:3001',
            realm: 'test-only',
            app: 'commuter',
          ),
      storage: storage,
    );
    transport = wire.TrotxiClientFactory.create(
      baseUrl: store.scope.baseUrl,
      tokenStore: store,
      metadata: metadata,
    );
    transport.dio.httpClientAdapter = TestAdapter((o) {
      requests.add(o);
      return reply(o);
    });
    api = CommuterApi(
      client: transport,
      store: store,
      metadata: metadata,
      publicCache: publicCache,
    );
  }
  static const metadata = wire.ClientMetadata(
    app: 'commuter',
    build: 31,
    platform: 'ios',
  );
  final PublicCache? publicCache;
  final storage = MemoryStorage();
  late final ScopedTokenStore store;
  late final wire.TrotxiApiClient transport;
  late final CommuterApi api;
  final requests = <RequestOptions>[];
  FutureOr<ResponseBody> Function(RequestOptions) reply = (o) {
    if (o.path == '/bootstrap') return jsonResponse(bootstrap());
    if (o.path == '/v1/me') return jsonResponse({'data': account()});
    if (o.path == '/v1/me/reservations') return jsonResponse(page([]));
    return jsonResponse({
      'error': {
        'code': 'not_found',
        'message': 'No fixture for this endpoint.',
      },
    }, 404);
  };
  Future<void> signedIn() =>
      store.saveTokens(accessToken: 'access-Ama', refreshToken: 'refresh-Ama');
}

const pendingRoute = <String, Object?>{
  'id': 'new-route',
  'riderId': 'rider',
  'riderName': 'Ama Mensah',
  'state': 'pending',
  'createdAt': timestamp,
  'preferences': {
    'origin': 'Ablekuma',
    'destination': 'Mile 7',
    'travelDays': [1, 3, 5],
    'outboundTime': '07:00',
    'returnTime': '17:00',
    'plan': 'weekly',
    'notes': '',
  },
};
