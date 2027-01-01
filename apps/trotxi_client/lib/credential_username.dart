import 'package:flutter/material.dart';

/// Gives password managers an account identifier when the user only needs
/// to choose a new secret. The signed-in account remains authoritative.
class CredentialUsername extends StatelessWidget {
  const CredentialUsername({
    super.key,
    required this.label,
    required this.value,
  });

  final String label;
  final String value;

  @override
  Widget build(BuildContext context) => TextFormField(
        key: ValueKey(value),
        initialValue: value,
        readOnly: true,
        canRequestFocus: false,
        enableInteractiveSelection: false,
        autofillHints: const [AutofillHints.username],
        decoration: InputDecoration(
          labelText: label,
          border: InputBorder.none,
          isDense: true,
        ),
      );
}
