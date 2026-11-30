import 'package:flutter_test/flutter_test.dart';
import 'package:trotxi_client/trotxi_client.dart' as wire;
import 'package:trotxi_commuter/Features/Home/pages/home_page_provider.dart';
import 'home_parity_test.dart' show paritySeat;
import 'replacement_fixture.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  late Fixture fixture;
  setUp(() {
    fixture = Fixture();
    fixture.transport.dio.interceptors.removeWhere(
      (i) => i is wire.AuthInterceptor,
    );
  });
  tearDown(() => fixture.api.dispose());

  Future<wire.Reservation?> select(List<Map<String, Object?>> rows) {
    fixture.reply = (request) => jsonResponse(page(rows));
    return DioReservationRepository(
      fixture.api,
      CommuteDirection.outbound,
      wire.Date(2026, 11, 29),
    ).fetchTodayReservation();
  }

  for (final travelDay in ['2026-11-28', '2026-11-30']) {
    test(
      'boarded active trip on $travelDay wins over today and selected direction',
      () async {
        final row = await select([
          {
            ...paritySeat('confirmed'),
            'id': 'today',
            'travelDate': '2026-11-29',
          },
          {
            ...paritySeat('in-trip'),
            'id': 'onboard',
            'travelDate': travelDay,
            'direction': 'return',
          },
        ]);
        expect(row?.id, 'onboard');
        expect(
          fixture.requests.single.queryParameters['fromDate'],
          '2026-11-28',
        );
        expect(fixture.requests.single.queryParameters['toDate'], '2026-11-30');
      },
    );
  }

  test(
    'unique active return journey takes priority over an outbound confirmation',
    () async {
      final row = await select([
        {...paritySeat('confirmed'), 'id': 'today', 'travelDate': '2026-11-29'},
        {
          ...paritySeat('approaching'),
          'id': 'approaching',
          'direction': 'return',
          'travelDate': '2026-11-29',
        },
      ]);
      expect(row?.id, 'approaching');
    },
  );

  test(
    'tomorrow scheduled and completed journeys do not replace today',
    () async {
      final row = await select([
        {...paritySeat('confirmed'), 'id': 'today', 'travelDate': '2026-11-29'},
        {
          ...paritySeat('confirmed'),
          'id': 'tomorrow',
          'travelDate': '2026-11-30',
        },
        {
          ...paritySeat('completed'),
          'id': 'finished',
          'travelDate': '2026-11-30',
        },
      ]);
      expect(row?.id, 'today');
    },
  );

  test(
    'ambiguous boarded active journeys fail rather than selecting an arbitrary bus',
    () async {
      await expectLater(
        select([
          {...paritySeat('in-trip'), 'id': 'first', 'travelDate': '2026-11-28'},
          {
            ...paritySeat('in-trip'),
            'id': 'second',
            'travelDate': '2026-11-30',
          },
        ]),
        throwsA(isA<wire.ApiException>()),
      );
    },
  );
}
