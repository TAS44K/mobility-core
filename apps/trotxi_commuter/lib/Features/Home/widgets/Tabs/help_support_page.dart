import 'package:trotxi_commuter/core/config/theme/app_spacing.dart';
import 'package:trotxi_commuter/core/widgets/commuter_root_header.dart';
import 'package:flutter/material.dart';
import 'package:trotxi_client/public_information.dart';
import 'package:trotxi_commuter/core/api/commuter_api.dart';
import 'package:trotxi_commuter/core/config/theme/app_colors.dart';
import 'package:trotxi_commuter/core/config/theme/app_typography.dart';
import 'package:url_launcher/url_launcher.dart';
import 'checkout_page.dart';

class HelpSupportPage extends StatelessWidget {
  const HelpSupportPage({super.key, required this.client, this.tripSummary});
  final String? tripSummary;

  final CommuterApi client;

  Future<void> _open(BuildContext context, Uri uri) async {
    try {
      if (await launchUrl(uri, mode: LaunchMode.externalApplication)) return;
    } catch (_) {
      // Keep the address available if the device has no handler.
    }
    if (!context.mounted) return;
    await showDialog<void>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('Open this address'),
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
    final operations = client.configuration?.operations;
    final phone = operations?.phone?.trim();
    final whatsapp = operations?.whatsapp?.trim();
    final configuredEmail = operations?.email?.trim();
    final email = configuredEmail?.isNotEmpty == true
        ? configuredEmail!
        : 'info@trotxi.com';
    final hours = operations?.hours?.trim();
    Uri? whatsappUri;
    if (whatsapp?.isNotEmpty ?? false) {
      final digits = whatsapp!.replaceAll(RegExp(r'[^0-9]'), '');
      if (digits.isNotEmpty) whatsappUri = Uri.https('wa.me', '/$digits');
    }

    return Scaffold(
      appBar: CommuterDetailBar(title: const Text('Help and support')),
      body: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 640),
          child: ListView(
            padding: const AppPageInsets(),
            children: [
              Text(
                'What do you need help with?',
                style: AppTypography.pageHeading.copyWith(
                  color: colors.textPrimary,
                ),
              ),
              const SizedBox(height: 6),
              Text(
                'For trip help, include the route and departure time. Never send a boarding code, PIN or password.',
                style: AppTypography.body.copyWith(color: colors.textSecondary),
              ),
              if (tripSummary != null) ...[
                const SizedBox(height: 12),
                SelectableText(tripSummary!),
              ],
              const SizedBox(height: 16),
              Text(
                'Quick help',
                style: AppTypography.title.copyWith(color: colors.textPrimary),
              ),
              const SizedBox(height: 12),
              _linkTile(
                context,
                icon: Icons.receipt_long_outlined,
                title: 'Payment history',
                subtitle: 'Check a payment or copy its support reference',
                external: false,
                onTap: () => Navigator.of(context).push(
                  MaterialPageRoute(
                    builder: (_) => CheckoutPage(client: client),
                  ),
                ),
              ),
              const SizedBox(height: 18),
              Text(
                'Contact us',
                style: AppTypography.title.copyWith(color: colors.textPrimary),
              ),
              const SizedBox(height: 12),
              if (phone?.isNotEmpty ?? false)
                _linkTile(
                  context,
                  icon: Icons.call_outlined,
                  title: 'Call support',
                  subtitle: phone!,
                  onTap: () => _open(context, Uri(scheme: 'tel', path: phone)),
                ),
              if (whatsappUri != null)
                _linkTile(
                  context,
                  icon: Icons.chat_outlined,
                  title: 'Message on WhatsApp',
                  subtitle: whatsapp!,
                  onTap: () => _open(context, whatsappUri!),
                ),
              _linkTile(
                context,
                icon: Icons.email_outlined,
                title: 'Email support',
                subtitle: email,
                onTap: () => _open(
                  context,
                  Uri(
                    scheme: 'mailto',
                    path: email,
                    query: tripSummary == null
                        ? null
                        : 'subject=Trotxi%20trip%20help&body=${Uri.encodeComponent(tripSummary!)}',
                  ),
                ),
              ),
              if (hours?.isNotEmpty ?? false) ...[
                const SizedBox(height: 4),
                Text(
                  'Support hours: $hours',
                  style: AppTypography.caption.copyWith(
                    color: colors.textSecondary,
                  ),
                ),
              ],
              const SizedBox(height: 28),
              Text(
                'Legal and account',
                style: AppTypography.title.copyWith(color: colors.textPrimary),
              ),
              const SizedBox(height: 12),
              _linkTile(
                context,
                icon: Icons.description_outlined,
                title: 'Terms and Conditions',
                onTap: () => _open(context, TrotxiPublicInformation.terms),
              ),
              _linkTile(
                context,
                icon: Icons.privacy_tip_outlined,
                title: 'Privacy notice',
                onTap: () => _open(context, TrotxiPublicInformation.privacy),
              ),
              _linkTile(
                context,
                icon: Icons.tune_outlined,
                title: 'Privacy choices',
                onTap: () =>
                    _open(context, TrotxiPublicInformation.privacyChoices),
              ),
              _linkTile(
                context,
                icon: Icons.person_remove_outlined,
                title: 'Request account deletion',
                onTap: () => _open(context, TrotxiPublicInformation.deletion),
              ),
              const SizedBox(height: 12),
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Icon(
                    Icons.shield_outlined,
                    size: 18,
                    color: colors.textSecondary,
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      'Never share your password or verification code with anyone.',
                      style: AppTypography.caption.copyWith(
                        color: colors.textSecondary,
                      ),
                    ),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _linkTile(
    BuildContext context, {
    required IconData icon,
    required String title,
    String? subtitle,
    bool external = true,
    required VoidCallback onTap,
  }) {
    final colors = context.appColors;
    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: Material(
        color: colors.surfaceElevated,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(16),
          side: BorderSide(color: colors.borderSubtle),
        ),
        clipBehavior: Clip.antiAlias,
        child: ListTile(
          contentPadding: const EdgeInsets.symmetric(
            horizontal: 16,
            vertical: 5,
          ),
          leading: Icon(icon, color: colors.actionSecondary),
          title: Text(
            title,
            semanticsLabel: external ? '$title, opens outside the app' : title,
            style: AppTypography.label.copyWith(color: colors.textPrimary),
          ),
          subtitle: subtitle == null
              ? null
              : Text(
                  subtitle,
                  style: AppTypography.caption.copyWith(
                    color: colors.textSecondary,
                  ),
                ),
          trailing: Icon(
            external ? Icons.open_in_new_rounded : Icons.chevron_right_rounded,
            size: 18,
            color: colors.iconSubtle,
          ),
          onTap: onTap,
        ),
      ),
    );
  }
}
