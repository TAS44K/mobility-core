import 'package:flutter/material.dart';
import 'package:trotxi_driver/Presentations/Auth/widgets/auth_layout.dart';
import 'package:trotxi_driver/core/config/theme/app_colors.dart';
import 'package:trotxi_driver/core/config/theme/app_typography.dart';

/// Explains the requests before any permission prompts are shown.
class DeviceSetupPage extends StatelessWidget {
  const DeviceSetupPage({super.key, required this.onStart});

  final VoidCallback onStart;

  @override
  Widget build(BuildContext context) {
    final colors = context.driverColors;
    return AuthLayout(
      title: 'Set up this device',
      subtitle: 'Your PIN is saved. Review the tools you’ll use on trips.',
      footer: [
        FilledButton(
          style: authPrimaryButton(colors),
          onPressed: onStart,
          child: const AuthButtonLabel('Start setup'),
        ),
        const AuthCaption('Location sharing starts only during an active trip.'),
      ],
      children: [
        for (final (icon, title, detail, status) in const [
          (Icons.location_on_outlined, 'Location', 'Navigation and trip position', 'Required'),
          (Icons.qr_code_scanner, 'Camera', 'Scan passes or enter a code', 'Optional'),
          (Icons.notifications_none, 'Notifications', 'Assignment and trip updates', 'Recommended'),
          (Icons.wifi, 'Connectivity', 'Trip updates sync when online', 'Automatic'),
        ])
          Padding(
            padding: const EdgeInsets.only(bottom: 12),
            child: AuthCard(
              padding: const EdgeInsets.all(14),
              child: Row(
                children: [
                  CircleAvatar(
                    radius: 20,
                    backgroundColor: colors.surfaceStrong,
                    child: Icon(icon, size: 20, color: colors.textPrimary),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Wrap(
                          spacing: 8,
                          runSpacing: 4,
                          crossAxisAlignment: WrapCrossAlignment.center,
                          children: [
                            Text(title, style: AppTypography.authRowTitle.copyWith(color: colors.textPrimary)),
                            DecoratedBox(
                              decoration: BoxDecoration(
                                color: colors.surfaceStrong,
                                borderRadius: BorderRadius.circular(18),
                              ),
                              child: Padding(
                                padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 4),
                                child: Text(status, style: AppTypography.chipLabel.copyWith(color: colors.textPrimary)),
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: 4),
                        Text(detail, style: AppTypography.authRowDetail.copyWith(color: colors.textSecondary)),
                      ],
                    ),
                  ),
                ],
              ),
            ),
          ),
      ],
    );
  }
}
