import 'package:flutter/material.dart';
import 'package:trotxi_client/public_information.dart';
import 'package:trotxi_commuter/core/config/theme/app_colors.dart';
import 'package:trotxi_commuter/core/config/theme/app_typography.dart';
import 'package:url_launcher/url_launcher.dart';

Future<bool> _openExternally(Uri uri) =>
    launchUrl(uri, mode: LaunchMode.externalApplication);

class TermsAcceptance extends StatelessWidget {
  const TermsAcceptance({
    super.key,
    required this.accepted,
    required this.onChanged,
    this.open = _openExternally,
  });

  final bool accepted;
  final ValueChanged<bool> onChanged;
  final Future<bool> Function(Uri) open;

  Future<void> _show(BuildContext context, Uri uri) async {
    try {
      if (await open(uri)) return;
    } on Exception {
      // Keep the public address available when no browser can be launched.
    }
    if (!context.mounted) return;
    await showDialog<void>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('Open in your browser'),
        content: SelectableText(uri.toString()),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(context).pop(),
            child: const Text('Close'),
          ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final colors = context.appColors;
    final textStyle = AppTypography.bodySmall.copyWith(
      color: colors.textSecondary,
    );
    final accentStyle = textStyle.copyWith(
      color: colors.actionSecondary,
      fontWeight: FontWeight.w600,
    );
    final linkStyle = TextButton.styleFrom(
      alignment: Alignment.centerLeft,
      padding: const EdgeInsets.symmetric(vertical: 12),
      minimumSize: const Size(48, 48),
      tapTargetSize: MaterialTapTargetSize.padded,
    );
    return Semantics(
      container: true,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Checkbox(
                value: accepted,
                onChanged: (value) => onChanged(value ?? false),
                semanticLabel: 'Accept Terms and Conditions',
              ),
              Expanded(
                child: TextButton(
                  style: linkStyle,
                  onPressed: () =>
                      _show(context, TrotxiPublicInformation.terms),
                  child: Text.rich(
                    TextSpan(
                      text: 'I agree to the ',
                      style: textStyle,
                      children: [
                        TextSpan(
                          text: 'Terms and Conditions',
                          style: accentStyle,
                        ),
                      ],
                    ),
                    semanticsLabel:
                        'I agree to the Terms and Conditions, opens in browser',
                  ),
                ),
              ),
            ],
          ),
          Padding(
            padding: const EdgeInsets.only(left: 48),
            child: TextButton(
              style: linkStyle,
              onPressed: () => _show(context, TrotxiPublicInformation.privacy),
              child: Text.rich(
                TextSpan(
                  text: 'Read our ',
                  style: textStyle,
                  children: [
                    TextSpan(text: 'Privacy Notice', style: accentStyle),
                    const TextSpan(text: '.'),
                  ],
                ),
                semanticsLabel: 'Read our Privacy Notice, opens in browser',
              ),
            ),
          ),
        ],
      ),
    );
  }
}
