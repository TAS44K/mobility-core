import 'package:flutter/material.dart';
import 'package:trotxi_commuter/core/api/commuter_api.dart';
import 'package:trotxi_commuter/core/config/theme/app_typography.dart';
import 'package:trotxi_commuter/core/widgets/public_information_links.dart';
import '../widgets/splash_view.dart';
import 'phone_password_page.dart';

class OnBoardPage extends StatelessWidget {
  const OnBoardPage({super.key, required this.client});
  final CommuterApi client;

  void _open(BuildContext context, bool signup) => Navigator.of(context).push(
    MaterialPageRoute<void>(
      builder: (_) => PhonePasswordPage(client: client, signup: signup),
    ),
  );

  @override
  Widget build(BuildContext context) => Scaffold(
    body: SplashView(
      welcome: true,
      notice: client.authNotice == null
          ? null
          : Semantics(
              liveRegion: true,
              child: Card(
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: Text(
                    client.authNotice!,
                    style: AppTypography.bodySmall,
                  ),
                ),
              ),
            ),
    ),
    bottomNavigationBar: SafeArea(
      top: false,
      minimum: const EdgeInsets.fromLTRB(24, 12, 24, 8),
      child: Center(
        heightFactor: 1,
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 432),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              FilledButton(
                onPressed: () => _open(context, true),
                child: const Text('Create account'),
              ),
              const SizedBox(height: 8),
              OutlinedButton(
                onPressed: () => _open(context, false),
                child: const Text('Sign in'),
              ),
              const SizedBox(height: 4),
              const PublicInformationLinks(),
            ],
          ),
        ),
      ),
    ),
  );
}
