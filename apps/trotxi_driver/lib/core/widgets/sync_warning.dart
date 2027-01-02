import 'package:flutter/material.dart';
import 'package:trotxi_driver/core/config/theme/app_colors.dart';

/// Only shown when a failed refresh leaves previously loaded data on screen.
class SyncWarning extends StatelessWidget {
  const SyncWarning({
    super.key,
    required this.title,
    required this.message,
    required this.retry,
  });

  final String title;
  final String message;
  final VoidCallback retry;

  @override
  Widget build(BuildContext context) {
    final colors = context.driverColors;
    return Semantics(
      liveRegion: true,
      child: Container(
        width: double.infinity,
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(
          color: colors.surface,
          borderRadius: BorderRadius.circular(16),
          border: Border.all(color: colors.warning),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(title, style: Theme.of(context).textTheme.titleSmall),
            const SizedBox(height: 4),
            Text('Showing the last saved details. $message'),
            TextButton.icon(
              onPressed: retry,
              icon: const Icon(Icons.refresh),
              label: const Text('Retry sync'),
            ),
          ],
        ),
      ),
    );
  }
}
