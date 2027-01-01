part of 'pass_tab.dart';

/// A shortcut from a disconnected Home or Trips screen, even when those
/// screens cannot load the reservation needed to open a normal pass.
class SavedBoardingButton extends StatelessWidget {
  const SavedBoardingButton({super.key, required this.client});
  final CommuterApi client;

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: client.offlineBoarding,
    builder: (context, _) => client.offlineBoarding.journeys().isEmpty
        ? const SizedBox.shrink()
        : FilledButton.icon(
            icon: const Icon(Icons.confirmation_number_outlined),
            label: const Text('Show saved code'),
            onPressed: () => OfflineBoardingPage.open(context, client),
          ),
  );
}

class OfflineBoardingPage extends StatefulWidget {
  static void open(
    BuildContext context,
    CommuterApi client, {
    String? reservationId,
  }) {
    Navigator.push(
      context,
      MaterialPageRoute<void>(
        builder: (page) => OfflineBoardingPage(
          client: client,
          reservationId: reservationId,
          onRetry: () => Navigator.of(page).pushReplacement(
            MaterialPageRoute<void>(
              builder: (_) =>
                  PassTab(client: client, initialReservationId: reservationId),
            ),
          ),
        ),
      ),
    );
  }

  const OfflineBoardingPage({
    super.key,
    required this.client,
    required this.onRetry,
    this.reservationId,
  });
  final CommuterApi client;
  final VoidCallback onRetry;
  final String? reservationId;
  @override
  State<OfflineBoardingPage> createState() => _OfflineBoardingPageState();
}

class _OfflineBoardingPageState extends State<OfflineBoardingPage>
    with WidgetsBindingObserver {
  bool _foreground = true;
  // Paused apps can skip rendering the hidden frame entirely.
  int _maskRevision = 0;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    setState(() {
      _foreground = state == AppLifecycleState.resumed;
      if (!_foreground) _maskRevision++;
    });
  }

  @override
  Widget build(BuildContext context) {
    final colors = context.appColors;
    final visible = _foreground && (ModalRoute.isCurrentOf(context) ?? true);
    return Scaffold(
      backgroundColor: colors.backgroundDefault,
      appBar: CommuterDetailBar(
        showInbox: false,
        title: MediaQuery.textScalerOf(context).scale(16) > 20
            ? const Text('Pass', semanticsLabel: 'Boarding pass')
            : const Text('Boarding pass'),
      ),
      body: !visible
          ? null
          : SafeArea(
              child: ListenableBuilder(
                listenable: widget.client.offlineBoarding,
                builder: (context, _) {
                  final journeys = widget.client.offlineBoarding.journeys(
                    widget.reservationId,
                  );
                  return SingleChildScrollView(
                    padding: const EdgeInsets.fromLTRB(20, 16, 20, 32),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        if (MediaQuery.textScalerOf(context).scale(16) <= 20)
                          Align(
                            alignment: Alignment.centerLeft,
                            child: Icon(
                              Icons.wifi_off_rounded,
                              color: colors.textSecondary,
                              size: 28,
                            ),
                          ),
                        const SizedBox(height: 12),
                        Text(
                          journeys.isEmpty
                              ? 'No saved code available'
                              : 'Offline boarding code',
                          style: AppTypography.heading3,
                        ),
                        const SizedBox(height: 8),
                        Text(
                          journeys.isEmpty
                              ? 'Reconnect to get your boarding pass.'
                              : 'Show your code to the driver. They’ll check it online.',
                          style: AppTypography.body.copyWith(
                            color: colors.textSecondary,
                          ),
                        ),
                        for (final journey in journeys) ...[
                          const SizedBox(height: 20),
                          _SavedJourneyCard(
                            key: ValueKey((
                              journey.id,
                              journey.trip,
                              _maskRevision,
                            )),
                            journey: journey,
                          ),
                        ],
                        const SizedBox(height: 24),
                        OutlinedButton.icon(
                          onPressed: widget.onRetry,
                          icon: const Icon(Icons.refresh),
                          label: const Text('Try again'),
                        ),
                      ],
                    ),
                  );
                },
              ),
            ),
    );
  }
}

class _SavedJourneyCard extends StatelessWidget {
  const _SavedJourneyCard({super.key, required this.journey});
  final SavedJourney journey;

  @override
  Widget build(BuildContext context) {
    final colors = context.appColors;
    final direction = journey.returning ? 'Coming back' : 'Going';
    final date = DateFormat('EEE, d MMM').format(journey.day);
    final time = journey.departure;
    final updated = DateFormat('d MMM, h:mm a').format(journey.updated);
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: colors.surfaceElevated,
        borderRadius: BorderRadius.circular(24),
        border: Border.all(color: colors.borderSubtle),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text('$direction · $date', style: AppTypography.label),
          if (journey.stops != null) ...[
            const SizedBox(height: 6),
            Text(journey.stops!, style: AppTypography.title),
          ],
          if (time != null) ...[
            const SizedBox(height: 6),
            Text(
              'Departs at ${DateFormat('h:mm a').format(time)}',
              style: AppTypography.body,
            ),
          ],
          const SizedBox(height: 16),
          _DailyPinCard(code: journey.code),
          const SizedBox(height: 12),
          Text(
            'Last updated $updated · Ghana time',
            style: AppTypography.bodySmall.copyWith(
              color: colors.textSecondary,
            ),
          ),
        ],
      ),
    );
  }
}
