import 'package:flutter/material.dart';
import 'package:trotxi_commuter/core/auth/password_policy.dart';
import 'package:trotxi_commuter/core/config/theme/app_colors.dart';
import 'package:trotxi_commuter/core/config/theme/app_typography.dart';
import 'package:zxcvbnm/languages/en.dart';
import 'package:zxcvbnm/zxcvbnm.dart';

final _strengthEstimator = Zxcvbnm(dictionaries: dictionaries);

class PasswordStrengthMeter extends StatelessWidget {
  const PasswordStrengthMeter({super.key, required this.password});

  final String password;

  @override
  Widget build(BuildContext context) {
    final colors = context.appColors;
    final error = validateNewPassword(password);
    final score = error != null
        ? 0
        : _strengthEstimator(password, const ['trotxi']).score;
    final strength = switch (score) {
      0 || 1 => 'Weak',
      2 => 'Fair',
      3 => 'Strong',
      _ => 'Very strong',
    };
    final advice =
        error ?? (score < 3 ? 'Try adding a few unrelated words.' : null);
    final label = password.isEmpty
        ? 'Password strength'
        : 'Password strength: $strength';
    return Padding(
      padding: const EdgeInsets.only(bottom: 14),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(
            label,
            style: AppTypography.caption.copyWith(color: colors.textSecondary),
          ),
          const SizedBox(height: 6),
          ExcludeSemantics(
            child: LinearProgressIndicator(
              value: password.isEmpty ? 0 : (score + 1) / 5,
              color: score < 2
                  ? Theme.of(context).colorScheme.error
                  : colors.actionSecondary,
            ),
          ),
          if (advice != null) ...[
            const SizedBox(height: 6),
            Text(
              advice,
              style: AppTypography.caption.copyWith(
                color: colors.textSecondary,
              ),
            ),
          ],
        ],
      ),
    );
  }
}
