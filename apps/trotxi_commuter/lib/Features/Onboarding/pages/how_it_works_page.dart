import 'package:trotxi_commuter/core/config/theme/app_spacing.dart';
import 'package:flutter/material.dart';
import 'package:trotxi_commuter/core/config/theme/app_colors.dart';
import 'package:trotxi_commuter/core/config/theme/app_typography.dart';
import 'package:trotxi_commuter/core/widgets/app_surfaces.dart';

class HowItWorksPage extends StatelessWidget {
  const HowItWorksPage({super.key, required this.onBrowse});
  final VoidCallback onBrowse;

  static const _steps = [
    (
      Icons.route_outlined,
      'Find your route',
      'Check the stops and departure times for your travel day. You can browse before you sign up.',
    ),
    (
      Icons.calendar_month_outlined,
      'Request a plan',
      'Create an account with your phone number and email. Choose your stops, travel days and times.',
    ),
    (
      Icons.receipt_long_outlined,
      'Review your offer',
      'Our team sends you an offer. Check the journeys it covers and pay only if the plan works for you.',
    ),
    (
      Icons.qr_code_rounded,
      'Board with your pass',
      'Confirm each ride on Home. At pickup, show the driver your QR code or boarding code.',
    ),
  ];

  @override
  Widget build(BuildContext context) {
    final colors = context.appColors;
    return Scaffold(
      appBar: AppBar(title: const Text('How Trotxi works')),
      body: SafeArea(
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 620),
            child: ListView(
              padding: const AppPageInsets(top: 8),
              children: [
                const AppPageHeading(
                  title: 'Your daily commute',
                  subtitle:
                      'Travel by bus on a regular schedule with a plan that fits your week.',
                ),
                const SizedBox(height: 20),
                AppSurface(
                  child: Column(
                    children: [
                      for (final (index, (icon, title, body))
                          in _steps.indexed) ...[
                        if (index > 0)
                          Divider(height: 32, color: colors.borderSubtle),
                        Row(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Icon(icon, color: colors.actionSecondary),
                            const SizedBox(width: 12),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Semantics(
                                    header: true,
                                    child: Text(
                                      title,
                                      style: AppTypography.body.copyWith(
                                        fontWeight: FontWeight.w600,
                                      ),
                                    ),
                                  ),
                                  const SizedBox(height: 4),
                                  Text(
                                    body,
                                    style: AppTypography.bodySmall.copyWith(
                                      color: colors.textSecondary,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          ],
                        ),
                      ],
                    ],
                  ),
                ),
                const SizedBox(height: 24),
                FilledButton(
                  onPressed: onBrowse,
                  child: const Text('Browse routes'),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
