import 'package:trotxi_commuter/core/config/theme/app_typography.dart';
import 'package:trotxi_commuter/core/config/theme/app_spacing.dart';
import 'package:trotxi_commuter/core/widgets/commuter_root_header.dart';
import 'package:flutter/material.dart';
import 'package:share_plus/share_plus.dart';
import 'package:trotxi_client/trotxi_client.dart';
import 'package:trotxi_commuter/core/api/commuter_api.dart';

/// Invitations carry no journey information. Every recipient needs approval.
class TripSharingPage extends StatefulWidget {
  const TripSharingPage({
    super.key,
    required this.client,
    required this.reservationId,
  });
  final CommuterApi client;
  final String reservationId;
  @override
  State<TripSharingPage> createState() => _TripSharingPageState();
}

class _TripSharingPageState extends State<TripSharingPage> {
  TripShare? _share;
  bool _busy = true;
  String? _error;
  late final int _generation = widget.client.sessionGeneration;
  bool get _current =>
      mounted && widget.client.sessionGeneration == _generation;
  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final result = await widget.client.reservationSharing(
        widget.reservationId,
      );
      if (_current) {
        setState(() {
          _share = result;
          _error = null;
        });
      }
    } catch (_) {
      if (_current) {
        setState(() => _error = 'Could not load sharing. Try again.');
      }
    } finally {
      if (_current) setState(() => _busy = false);
    }
  }

  Future<void> _run(Future<void> Function() work) async {
    if (_busy || !_current) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await work();
    } catch (_) {
      if (_current) {
        await _load();
        if (_current) {
          setState(
            () => _error =
                'Could not save. Check the latest status and try again.',
          );
        }
      }
    } finally {
      if (_current) setState(() => _busy = false);
    }
  }

  Future<void> _invite() => _run(() async {
    final result = await widget.client.createTripShare(widget.reservationId);
    if (!_current) return;
    setState(() => _share = result);
    await _send(result);
  });
  Future<void> _send(TripShare share) async {
    final url = share.shareUrl;
    if (!_current || url == null || share.state != TripShareStateEnum.active) {
      return;
    }
    final box = context.findRenderObject() as RenderBox?;
    await SharePlus.instance.share(
      ShareParams(
        text:
            'Follow my Trotxi journey. Sign in and request access. I will approve you before any journey details are shared.\n$url',
        sharePositionOrigin: box == null
            ? null
            : box.localToGlobal(Offset.zero) & box.size,
      ),
    );
  }

  Future<void> _decide(
    TripShareAccess access,
    TripShareDecisionDecisionEnum decision,
  ) => _run(() async {
    await widget.client.decideTripShareAccess(access, decision);
    if (_current) await _load();
  });
  Future<void> _revoke() async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('Stop sharing this journey?'),
        content: const Text(
          'Everyone with this invitation will lose access. You can create a new invitation later.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context, false),
            child: const Text('Keep sharing'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(context, true),
            child: const Text('Stop sharing'),
          ),
        ],
      ),
    );
    if (confirmed != true || !_current || _share == null) return;
    await _run(() async {
      final result = await widget.client.revokeTripShare(_share!);
      if (_current) setState(() => _share = result);
    });
  }

  @override
  Widget build(BuildContext context) {
    final share = _share;
    final active = share?.state == TripShareStateEnum.active;
    return Scaffold(
      appBar: CommuterDetailBar(
        title: const Text('Share your trip'),
        actions: [
          IconButton(
            tooltip: 'Refresh sharing',
            onPressed: _busy ? null : () => _run(_load),
            icon: const Icon(Icons.refresh),
          ),
        ],
      ),
      body: RefreshIndicator(
        onRefresh: () => _run(_load),
        child: ListView(
          padding: const AppPageInsets(top: 24, bottom: 24),
          children: [
            Text(
              'Let someone follow your journey.',
              style: AppTypography.pageHeading,
            ),
            const SizedBox(height: 12),
            const Text(
              'Share an invitation, then approve each person who signs in. They can see your route, bus and live trip status only after you approve.',
            ),
            const SizedBox(height: 24),
            Card(
              child: Padding(
                padding: const EdgeInsets.all(20),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Icon(active ? Icons.link : Icons.share_outlined, size: 32),
                    const SizedBox(height: 12),
                    Text(
                      active
                          ? 'Invitation active'
                          : 'You control who can follow',
                      style: Theme.of(context).textTheme.titleMedium,
                    ),
                    const SizedBox(height: 8),
                    const Text(
                      'Your phone location, boarding pass and driver contact are never shared. Access ends with your journey.',
                    ),
                    const SizedBox(height: 16),
                    FilledButton.icon(
                      onPressed: _busy
                          ? null
                          : active
                          ? () => _run(() => _send(share!))
                          : _invite,
                      icon: const Icon(Icons.ios_share),
                      label: Text(
                        active ? 'Share invitation' : 'Create invitation',
                      ),
                    ),
                  ],
                ),
              ),
            ),
            if (_busy)
              const Padding(
                padding: EdgeInsets.all(16),
                child: LinearProgressIndicator(),
              ),
            if (_error != null)
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 12),
                child: Text(_error!),
              ),
            if (share != null) ...[
              const SizedBox(height: 24),
              Text(
                'People and requests',
                style: Theme.of(context).textTheme.titleMedium,
              ),
              const SizedBox(height: 8),
              if (share.requests.isEmpty)
                const Padding(
                  padding: EdgeInsets.symmetric(vertical: 16),
                  child: Text(
                    'No requests yet. Send your invitation to someone you trust.',
                  ),
                ),
              for (final access in share.requests)
                Card(
                  child: Padding(
                    padding: const EdgeInsets.all(16),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          access.recipientName,
                          style: Theme.of(context).textTheme.titleMedium,
                        ),
                        Text('${access.recipientHint} · ${access.state.name}'),
                        if (active &&
                            access.state == TripShareAccessStateEnum.pending)
                          Wrap(
                            spacing: 8,
                            children: [
                              FilledButton(
                                onPressed: _busy
                                    ? null
                                    : () => _decide(
                                        access,
                                        TripShareDecisionDecisionEnum.approve,
                                      ),
                                child: const Text('Approve'),
                              ),
                              TextButton(
                                onPressed: _busy
                                    ? null
                                    : () => _decide(
                                        access,
                                        TripShareDecisionDecisionEnum.decline,
                                      ),
                                child: const Text('Decline'),
                              ),
                            ],
                          ),
                        if (active &&
                            access.state == TripShareAccessStateEnum.approved)
                          TextButton.icon(
                            onPressed: _busy
                                ? null
                                : () => _decide(
                                    access,
                                    TripShareDecisionDecisionEnum.revoke,
                                  ),
                            icon: const Icon(Icons.link_off),
                            label: const Text('Remove access'),
                          ),
                      ],
                    ),
                  ),
                ),
              if (active)
                OutlinedButton.icon(
                  onPressed: _busy ? null : _revoke,
                  icon: const Icon(Icons.link_off),
                  label: const Text('Stop sharing with everyone'),
                ),
            ],
          ],
        ),
      ),
    );
  }
}
