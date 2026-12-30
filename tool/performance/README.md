# Local request measurements

Use only the disposable PostGIS harness. In services/api-next run

```sh
node --import tsx --import ../../tool/performance/trace.mjs --test --test-name-pattern='COM-18:|RES-08:' tests/membership.pg.test.ts
```

The preload emits one PERF record per injected request. It counts pg calls, including transaction control, rather than SQL statements in a batch. Bytes are the uncompressed content length (null when unavailable). The membership fixture substitutes authentication and admission. Times include local application and database work, without a phone network. Do not extrapolate these figures to production.

Run `node --test tool/performance/trace.test.mjs` from the root to check isolation. In apps/trotxi_client run `flutter test test/commuter_trip_tracking_test.dart --plain-name "request budget"`. In apps/trotxi_commuter run `flutter test test/request_budget_test.dart`. The screen fixtures exercise the real client with synthetic credentials and HTTP responses. They exclude optional notification registration and device initialization.

## Starting measurements at 0939308e5

| Scenario                             | Requests | Database calls | Bytes |
| ------------------------------------ | -------: | -------------: | ----: |
| Session restore and confirmed Home   |        7 |                |       |
| Known boarding pass                  |        3 |                |       |
| Live trip including geometry         |        5 |                |       |
| Ops commute requests, three rejected |        1 |             20 |  3358 |
| Rider commute requests, two rejected |        1 |             13 |  1777 |
| Reservation detail, assigned trip    |        1 |              7 |  1035 |

The production configuration observed on 30 December was one 0.5 CPU / 512 MB API instance and a 0.1 CPU / 256 MB database in Frankfurt. The application pool limit was eight. No production measurements or upgrades are part of this baseline.
