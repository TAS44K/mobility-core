import 'package:flutter/material.dart';
import 'package:trotxi_commuter/core/api/commuter_api.dart';

typedef EmailCorrection = ({String address, String notice});

/// Both entry points change only a pending address. This form never asks
/// for a password or treats the corrected address as verified.
Future<EmailCorrection?> editContactEmail(
  BuildContext context,
  CommuterApi client,
  String current,
) => showDialog<EmailCorrection>(
  context: context,
  barrierDismissible: false,
  builder: (_) => _EditContactEmail(client: client, current: current),
);

class _EditContactEmail extends StatefulWidget {
  const _EditContactEmail({required this.client, required this.current});

  final CommuterApi client;
  final String current;

  @override
  State<_EditContactEmail> createState() => _EditContactEmailState();
}

class _EditContactEmailState extends State<_EditContactEmail> {
  final _form = GlobalKey<FormState>();
  late final int _generation;
  late String _address = widget.current;
  String? _error;
  bool _saving = false;

  @override
  void initState() {
    super.initState();
    _generation = widget.client.sessionGeneration;
  }

  Future<void> _save() async {
    if (_saving || !_form.currentState!.validate()) return;
    setState(() {
      _saving = true;
      _error = null;
    });
    try {
      widget.client.ensureSession(_generation);
      final notice = await widget.client.startEmailLink(_address);
      if (mounted) {
        Navigator.of(context).pop<EmailCorrection>((
          address: _address,
          notice: 'Email updated. $notice',
        ));
      }
    } on TrotxiException catch (error) {
      if (!mounted) return;
      setState(() {
        _saving = false;
        _error = error.message;
      });
    }
  }

  @override
  Widget build(BuildContext context) => PopScope(
    canPop: !_saving,
    child: AlertDialog(
      scrollable: true,
      title: const Text('Edit email'),
      content: Form(
        key: _form,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text(
              'Verify the new address to get plan offers and recover your account. Your old link will stop working.',
            ),
            const SizedBox(height: 16),
            TextFormField(
              initialValue: widget.current,
              enabled: !_saving,
              autofocus: true,
              keyboardType: TextInputType.emailAddress,
              autocorrect: false,
              enableSuggestions: false,
              decoration: const InputDecoration(
                labelText: 'Email address',
                errorMaxLines: 3,
              ),
              onChanged: (value) {
                _address = value.trim().toLowerCase();
                if (_error != null) setState(() => _error = null);
              },
              validator: (_) {
                if (!RegExp(r'^[^\s@]+@[^\s@]+\.[^\s@]+$').hasMatch(_address)) {
                  return 'Enter a valid email address.';
                }
                return _address == widget.current
                    ? 'Enter a different email address.'
                    : null;
              },
            ),
            if (_error != null)
              Semantics(
                liveRegion: true,
                child: Text(
                  _error!,
                  style: TextStyle(color: Theme.of(context).colorScheme.error),
                ),
              ),
          ],
        ),
      ),
      actions: [
        TextButton(
          onPressed: _saving ? null : () => Navigator.of(context).pop(),
          child: const Text('Cancel'),
        ),
        FilledButton(
          onPressed: _saving ? null : _save,
          child: Text(_saving ? 'Saving…' : 'Save email'),
        ),
      ],
    ),
  );
}
