import 'package:flutter/material.dart';
import 'package:trotxi_commuter/core/api/commuter_api.dart';
import 'package:trotxi_commuter/core/config/theme/app_typography.dart';
import 'package:trotxi_commuter/core/widgets/public_information_links.dart';
import '../../Home/widgets/Tabs/published_routes_page.dart';
import '../../Search/journey_search_page.dart';
import '../widgets/splash_view.dart';
import 'how_it_works_page.dart';
import 'phone_password_page.dart';

class OnBoardPage extends StatelessWidget {
  const OnBoardPage({super.key, required this.client});
  final CommuterApi client;

  void _open(BuildContext context, bool signup) => Navigator.of(context).push(
    MaterialPageRoute<void>(
      builder: (_) => PhonePasswordPage(client: client, signup: signup),
    ),
  );

  void _browse(BuildContext context) => Navigator.of(context).push(
    MaterialPageRoute<void>(
      builder: (page) => RoutesPage(
        client: client,
        onCreateAccount: () => _open(page, true),
        onSearchByDate: () => Navigator.of(page).push(
          MaterialPageRoute<void>(
            builder: (search) => JourneySearchPage.browse(
              client: client,
              onCreateAccount: () => _open(search, true),
            ),
          ),
        ),
      ),
    ),
  );

  Widget _discovery(BuildContext context) {
    final style = OutlinedButton.styleFrom(
      backgroundColor: Theme.of(context).colorScheme.surface,
      minimumSize: const Size(48, 48),
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
      textStyle: AppTypography.label,
      shape: const StadiumBorder(),
    );
    return Padding(
      padding: const EdgeInsets.only(top: 16, bottom: 8),
      child: Wrap(
        alignment: WrapAlignment.center,
        spacing: 8,
        runSpacing: 8,
        children: [
          OutlinedButton.icon(
            style: style,
            icon: const Icon(Icons.route_outlined, size: 18),
            label: const Text('Browse routes'),
            onPressed: () => _browse(context),
          ),
          OutlinedButton.icon(
            style: style,
            icon: const Icon(Icons.info_outline_rounded, size: 18),
            label: const Text('How it works'),
            onPressed: () => Navigator.of(context).push(
              MaterialPageRoute<void>(
                builder: (guideContext) =>
                    HowItWorksPage(onBrowse: () => _browse(guideContext)),
              ),
            ),
          ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    body: SplashView(
      welcome: true,
      welcomeActions: _discovery(context),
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
          constraints: BoxConstraints(
            maxWidth: 432,
            maxHeight: MediaQuery.sizeOf(context).height * .6,
          ),
          child: SingleChildScrollView(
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
    ),
  );
}
