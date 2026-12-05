import 'package:test/test.dart';
import 'package:trotxi_api_client/trotxi_api_client.dart';

void main() {
  test(
      'job health preserves disabled scheduling, null history and aggregate queue age',
      () {
    final json = <String, Object?>{
      'data': {
        'generatedAt': '2026-11-24T12:00:00.000Z',
        'schedulerEnabled': false,
        'groups': [
          {
            'name': 'report-schedules',
            'state': 'disabled',
            'lastStartedAt': null,
            'lastSucceededAt': null,
            'lastFailedAt': null,
            'nextWindowAt': null,
          },
        ],
        'queues': [
          {
            'name': 'email',
            'pending': 3,
            'failed': 0,
            'unknown': 0,
            'oldestPendingAt': '2026-11-24T11:42:00.000Z',
          },
        ],
      },
    };
    final response = standardSerializers.deserializeWith(
        OpsSystemHealthResponse.serializer, json)!;
    expect(response.data.schedulerEnabled, isFalse);
    expect(response.data.groups.single.lastStartedAt, isNull);
    expect(response.data.queues.single.pending, 3);
    expect(
        standardSerializers.serializeWith(
            OpsSystemHealthResponse.serializer, response),
        json);
  });
}
