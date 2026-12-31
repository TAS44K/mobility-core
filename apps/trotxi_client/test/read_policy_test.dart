import 'package:dio/dio.dart';
import 'package:test/test.dart';
import 'package:trotxi_client/scoped_token_store.dart';
import 'package:trotxi_client/trotxi_client.dart';
import 'commuter_session_client_test.dart' show Adapter, json;
import 'scoped_token_store_test.dart' show MemorySessionStorage, scope;

void main() {
  late ScopedTokenStore store;
  late Dio dio;
  late List<RequestOptions> calls;
  setUp(() async {
    store = ScopedTokenStore(scope: scope(), storage: MemorySessionStorage());
    await store.saveTokens(accessToken: 'abc', refreshToken: 'def');
    dio = TrotxiClientFactory.create(
            baseUrl: store.scope.baseUrl,
            tokenStore: store,
            metadata:
                const ClientMetadata(app: 'driver', build: 10, platform: 'ios'))
        .dio;
    calls = [];
  });
  tearDown(() => dio.close(force: true));

  test('slow read budget and a single timeout recovery', () async {
    dio.httpClientAdapter = Adapter((o) {
      calls.add(o);
      if (calls.length == 1)
        throw DioException(
            requestOptions: o, type: DioExceptionType.receiveTimeout);
      return json(200, {});
    });
    final result = await dio.get('/v1/driver/trips', queryParameters: {
      'limit': 10
    }).then((_) => true, onError: (Object _) => false);
    print(
        'PERF read budget=${calls.first.receiveTimeout?.inMilliseconds}ms attempts=${calls.length} success=$result');
    expect(result, isTrue);
    expect(calls, hasLength(2));
    expect(calls.last.uri, calls.first.uri);
    expect(calls.first.receiveTimeout, const Duration(seconds: 10));
  });
  test('the whole route catalogue recovers from one gateway timeout', () async {
    dio.httpClientAdapter = Adapter((o) {
      calls.add(o);
      return calls.length == 1 ? json(504, {}) : json(200, {});
    });
    await dio.get('/v1/route-catalog', queryParameters: {'limit': 100});
    expect(calls, hasLength(2));
  });
  test('a failed retry ends at two attempts', () async {
    dio.httpClientAdapter = Adapter((o) {
      calls.add(o);
      return json(502, {});
    });
    await expectLater(dio.get('/bootstrap'), throwsA(isA<DioException>()));
    expect(calls, hasLength(2));
  });
  for (final code in [429, 503]) {
    test('respect server cooldown on $code', () async {
      dio.httpClientAdapter = Adapter((o) {
        calls.add(o);
        return json(code, {})..headers['retry-after'] = ['45'];
      });
      await expectLater(dio.get('/v1/me'), throwsA(isA<DioException>()));
      expect(calls, hasLength(1));
    });
  }
  test('never retry payments, mutations or a different login', () async {
    dio.httpClientAdapter = Adapter((o) async {
      calls.add(o);
      if (o.path == '/v1/me' && o.method == 'GET') await store.clearTokens();
      throw DioException(
          requestOptions: o, type: DioExceptionType.connectionTimeout);
    });
    for (final pair in {
      'POST': '/v1/me',
      'GET': '/v1/me/purchases/p',
      'PUT': '/v1/me/avatar'
    }.entries) {
      await expectLater(
          dio.request(pair.value, options: Options(method: pair.key)),
          throwsA(isA<DioException>()));
    }
    await expectLater(dio.get('/v1/me'), throwsA(isA<DioException>()));
    expect(calls, hasLength(4));
    expect(calls[2].receiveTimeout, const Duration(seconds: 30));
  });
}
