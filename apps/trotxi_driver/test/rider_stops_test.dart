import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:trotxi_driver/Presentations/Run/pages/manifest_page.dart';
import 'package:trotxi_driver/Presentations/Run/widgets/rider_row.dart';
import 'package:trotxi_driver/core/config/theme/app_theme.dart';
import 'package:trotxi_driver/core/state/run_controller.dart';
import 'package:trotxi_driver/data/trips_repository.dart';

const _circle = DriverStop(seq: 0, name: 'Circle', occurrenceId: 'o-circle');
const _nima = DriverStop(seq: 2, name: 'Nima', occurrenceId: 'o-nima');
// The same stop name twice: only the occurrence says which pass it is.
const _nimaAgain = DriverStop(seq: 5, name: 'Nima', occurrenceId: 'o-nima-2');
const _stops = [_circle, _nima, _nimaAgain];

ManifestRider _rider(
  String name,
  DriverStop from,
  DriverStop to, {
  bool boarded = false,
  bool noShow = false,
}) => ManifestRider(
  reservationId: name,
  name: name,
  avatarUrl: null,
  boarded: boarded,
  direction: 'outbound',
  source: null,
  noShow: noShow,
  pickupOccurrenceId: from.occurrenceId,
  pickupStop: from.name,
  dropoffOccurrenceId: to.occurrenceId,
  dropoffStop: to.name,
);

DriverRun _run({int? at, RunStatus status = RunStatus.active}) => DriverRun(
  id: 'trip-1',
  routeId: 'route-1',
  routeName: 'Circle to Nima',
  scheduledAt: DateTime.utc(2027, 1, 4, 6, 30),
  status: status,
  currentStopSeq: at,
);

class _Trips implements TripsRepository {
  _Trips(this.riders);
  final List<ManifestRider> riders;
  @override
  Future<List<ManifestRider>> manifest(String runId) async => riders;
  @override
  Future<List<DriverStop>> stopsFor(String runId) async => _stops;
  @override
  Future<TripDetail> detail(String runId) async =>
      TripDetail(stopCount: _stops.length);
  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

void main() {
  RunDetail detail(List<ManifestRider> riders, {int? at}) => RunDetail(
    run: _run(at: at),
    riders: riders,
    stops: _stops,
  );

  test('counts who boards and leaves at each pass of a stop', () {
    final data = detail([
      _rider('Ama', _circle, _nima, boarded: true),
      _rider('Kojo', _nima, _nimaAgain),
      _rider('Esi', _nima, _nimaAgain, noShow: true),
      _rider('Yaw', _nimaAgain, _nimaAgain),
    ]);
    expect(data.peopleAt(_circle), isNull);
    expect(data.peopleAt(_nima), '1 to board · 1 getting off');
    expect(data.peopleAt(_nimaAgain), '1 to board');
  });

  test('a passed stop keeps riders left behind, not those who got off', () {
    final riders = [
      _rider('Ama', _circle, _nima, boarded: true),
      _rider('Kojo', _nima, _nimaAgain),
    ];
    expect(detail(riders, at: 2).peopleAt(_nima), '1 to board · 1 getting off');
    expect(detail(riders, at: 5).peopleAt(_nima), '1 to board');
  });

  test('boards at the current stop until everyone there is dealt with', () {
    final waiting = [
      _rider('Ama', _circle, _nima),
      _rider('Kojo', _nima, _nimaAgain),
    ];
    expect(detail(waiting).boardingStop, _circle);
    expect(detail(waiting, at: 0).boardingStop, _circle);
    expect(
      detail([
        _rider('Ama', _circle, _nima, boarded: true),
        waiting.last,
      ], at: 0).boardingStop,
      _nima,
    );
  });

  test('a rider shows their pickup, then their drop-off once aboard', () {
    expect(_rider('Ama', _circle, _nima).stopLabel, 'Boards at Circle');
    expect(
      _rider('Ama', _circle, _nima, boarded: true).stopLabel,
      'Gets off at Nima',
    );
  });

  testWidgets('the rider list shows stops and narrows to the one ahead', (
    tester,
  ) async {
    final trips = _Trips([
      _rider('Ama Mensah', _circle, _nima),
      _rider('Kojo Asante', _nima, _nimaAgain),
    ]);
    final controller = RunController(trips: trips, run: _run());
    await controller.load();
    await tester.binding.setSurfaceSize(const Size(390, 844));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await tester.pumpWidget(
      MultiProvider(
        providers: [
          Provider<TripsRepository>.value(value: trips),
          ChangeNotifierProvider<RunController>.value(value: controller),
        ],
        child: MaterialApp(
          theme: AppTheme.lightTheme,
          home: const Scaffold(body: ManifestPage()),
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.byType(RiderRow), findsNWidgets(2));
    expect(find.text('Boards at Circle'), findsOneWidget);
    expect(find.text('Boards at Nima'), findsOneWidget);

    await tester.tap(find.text('1 boarding at Circle'));
    await tester.pumpAndSettle();
    expect(find.text('Ama Mensah'), findsOneWidget);
    expect(find.text('Kojo Asante'), findsNothing);

    await tester.tap(find.text('1 boarding at Circle'));
    await tester.enterText(find.byType(TextField), 'nima');
    await tester.pumpAndSettle();
    expect(find.text('Kojo Asante'), findsOneWidget);
    expect(find.text('Ama Mensah'), findsNothing);

    await tester.tap(find.text('Kojo Asante'));
    await tester.pumpAndSettle();
    expect(find.text('Boards at Nima\nGets off at Nima'), findsOneWidget);
  });
}
