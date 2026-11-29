// API client tests against a mocked HTTP layer (package:http's
// MockClient) — no live server needed. Covers: env-url discovery,
// login success + wrong-password failure, dashboard summary parsing,
// agent status passthrough (installed: false stays false), 401 clearing
// the session, and the case-detail / parameters shapes the screens rely on.

import 'dart:convert';
import 'dart:io';

import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:tayyahlab_pro/api_client.dart';

// In-memory stand-in for FlutterSecureStorage (platform channels are
// unavailable in plain unit tests; ApiClient only uses read/write/delete).
class MemoryStorage implements FlutterSecureStorage {
  final Map<String, String> _store = {};

  @override
  Future<String?> read({
    required String key,
    IOSOptions? iOptions,
    AndroidOptions? aOptions,
    LinuxOptions? lOptions,
    WindowsOptions? wOptions,
    MacOsOptions? mOptions,
    WebOptions? webOptions,
  }) async =>
      _store[key];

  @override
  Future<void> write({
    required String key,
    required String? value,
    IOSOptions? iOptions,
    AndroidOptions? aOptions,
    LinuxOptions? lOptions,
    WindowsOptions? wOptions,
    MacOsOptions? mOptions,
    WebOptions? webOptions,
  }) async {
    if (value == null) {
      _store.remove(key);
    } else {
      _store[key] = value;
    }
  }

  @override
  Future<void> delete({
    required String key,
    IOSOptions? iOptions,
    AndroidOptions? aOptions,
    LinuxOptions? lOptions,
    WindowsOptions? wOptions,
    MacOsOptions? mOptions,
    WebOptions? webOptions,
  }) async {
    _store.remove(key);
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

const _envUrl = {
  'apiUrl': 'http://localhost:4000/api/v2/',
};

const _loginOk = {
  'token': 'test-jwt-token',
  'tokenType': 'Bearer',
  'loginType': 'Lab',
  'user': {
    'id': 1,
    'userid': 'demo demo',
    'role': 'Admin',
    'labId': 1,
    'permissions': ['Dashboard', 'Reception', 'Search', 'Result Entry'],
  },
};

const _summary = {
  'totalPatientsServed': 6,
  'todayPatients': 6,
  'todaySamples': 25,
  'completedSamples': 8,
  'pendingSamples': 17,
};

const _agents = {
  'whatsapp': {'installed': false},
  'printing': {'installed': false},
};

const _case = {
  'id': 21,
  'case_id': '2026112921',
  'status': 'READY',
  'total': '400.00',
  'discount_percent': '0.00',
  'discount_amount': '0.00',
  'net': '400.00',
  'paid': '0.00',
  'due_paid': '0.00',
  'balance': '400.00',
  'patient_id': 6,
  'mrn': '4055939',
  'full_name': 'P5 Regress Patient',
  'phone': '0300-5556670',
  'age': 45,
  'age_unit': 'Y',
  'gender': 'Male',
  'tests': [
    {
      'id': 21,
      'test_id': 8,
      'test_name': 'CREATININE (Serum)',
      'pattern': 'Single',
      'charges': '400.00',
      'discount': '0.00',
      'net': '400.00',
      'is_urgent': 0,
      'is_collected': 1,
      'status': 'READY',
      'result_value': '2.2',
      'flag': 'HIGH',
    },
  ],
};

const _parameters = {
  'caseTest': {
    'id': 21,
    'case_id': 21,
    'test_id': 8,
    'test_name': 'CREATININE (Serum)',
    'pattern': 'Single',
    'status': 'READY',
    'result_value': '2.2',
    'flag': 'HIGH',
    'ref_min': '0.6000',
    'ref_max': '1.2000',
    'ref_units': 'mg/dL',
    'case_code': '2026112921',
    'full_name': 'P5 Regress Patient',
    'mrn': '4055939',
    'age': 45,
    'age_unit': 'Y',
    'gender': 'Male',
  },
  'parameters': [],
};

MockClient mockHttp(Map<String, http.Response> routes) {
  return MockClient((request) async {
    final key = '${request.method} ${request.url.path}';
    final res = routes[key];
    if (res != null) return res;
    return http.Response(
        jsonEncode({'error': 'Not Found', 'message': 'No route $key'}), 404,);
  });
}

http.Response json(Object body, [int status = 200]) =>
    http.Response(jsonEncode(body), status,
        headers: {'Content-Type': 'application/json'},);

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  group('ApiClient', () {
    test('login success stores the token and returns the user', () async {
      final client = mockHttp({
        'POST /api/v3/Auth/login': json(_loginOk),
        'GET /api/v3/Auth/env-url': json(_envUrl),
      });
      final storage = MemoryStorage();
      final api = ApiClient(httpClient: client, storage: storage);
      final user = await api.login(
          userid: 'demo demo', password: 'demo123', loginType: 'Lab',);
      expect(user.userid, 'demo demo');
      expect(user.role, 'Admin');
      expect(user.permissions, contains('Reception'));
      expect(api.isLoggedIn, isTrue);
      expect(await storage.read(key: 'auth_token'), 'test-jwt-token');
    });

    test('wrong password throws ApiException 401 with server message',
        () async {
      final client = mockHttp({
        'POST /api/v3/Auth/login': json({
          'error': 'Unauthorized',
          'message': 'Invalid User ID or Password.',
        }, 401,),
      });
      final api = ApiClient(httpClient: client, storage: MemoryStorage());
      expect(
        () =>
            api.login(userid: 'demo demo', password: 'wrong', loginType: 'Lab'),
        throwsA(isA<ApiException>()
            .having((e) => e.status, 'status', 401)
            .having(
                (e) => e.message, 'message', 'Invalid User ID or Password.',),),
      );
      expect(api.isLoggedIn, isFalse);
    });

    test('dashboard summary parses real counts', () async {
      final client = mockHttp({
        'GET /api/v3/Auth/env-url': json(_envUrl),
        'GET /api/v2/dashboard/summary': json(_summary),
        'POST /api/v3/Auth/login': json(_loginOk),
      });
      final api = ApiClient(httpClient: client, storage: MemoryStorage());
      await api.login(
          userid: 'demo demo', password: 'demo123', loginType: 'Lab',);
      final s = await api.dashboardSummary();
      expect(s.todayPatients, 6);
      expect(s.todaySamples, 25);
      expect(s.completedSamples, 8);
      expect(s.pendingSamples, 17);
    });

    test('agent status passes installed:false through honestly', () async {
      final client = mockHttp({
        'GET /api/v3/Auth/env-url': json(_envUrl),
        'GET /api/v2/agents/status': json(_agents),
        'POST /api/v3/Auth/login': json(_loginOk),
      });
      final api = ApiClient(httpClient: client, storage: MemoryStorage());
      await api.login(
          userid: 'demo demo', password: 'demo123', loginType: 'Lab',);
      final status = await api.agentStatus();
      expect(status.whatsapp.installed, isFalse);
      expect(status.printing.installed, isFalse);
    });

    test('401 on a data call clears the session', () async {
      final client = mockHttp({
        'GET /api/v3/Auth/env-url': json(_envUrl),
        'GET /api/v2/dashboard/summary': json(
            {'error': 'Unauthorized', 'message': 'Missing auth token.'}, 401,),
        'POST /api/v3/Auth/login': json(_loginOk),
      });
      final storage = MemoryStorage();
      final api = ApiClient(httpClient: client, storage: storage);
      await api.login(
          userid: 'demo demo', password: 'demo123', loginType: 'Lab',);
      expect(api.isLoggedIn, isTrue);
      await expectLater(
          () => api.dashboardSummary(), throwsA(isA<ApiException>()),);
      expect(api.isLoggedIn, isFalse);
      expect(await storage.read(key: 'auth_token'), isNull);
    });

    test('case detail parses money strings and a HIGH flag', () async {
      final client = mockHttp({
        'GET /api/v3/Auth/env-url': json(_envUrl),
        'GET /api/v2/cases/2026112921': json(_case),
        'GET /api/v2/case-tests/21/parameters': json(_parameters),
        'POST /api/v3/Auth/login': json(_loginOk),
      });
      final api = ApiClient(httpClient: client, storage: MemoryStorage());
      await api.login(
          userid: 'demo demo', password: 'demo123', loginType: 'Lab',);
      final c = await api.getCase('2026112921');
      expect(c.fullName, 'P5 Regress Patient');
      expect(c.mrn, '4055939');
      expect(c.status, 'READY');
      expect(c.net, 400);
      expect(c.balance, 400);
      expect(c.tests.single.testName, 'CREATININE (Serum)');
      expect(c.tests.single.resultValue, '2.2');
      expect(c.tests.single.flag, 'HIGH');
      final detail = await api.caseTestParameters(21);
      expect(detail.testName, 'CREATININE (Serum)');
      expect(detail.pattern, 'Single');
      expect(detail.resultValue, '2.2');
      expect(detail.flag, 'HIGH');
      expect(detail.refMin, '0.6000');
      expect(detail.refMax, '1.2000');
    });

    test('unreachable server throws status 0 with a plain message', () async {
      final client = MockClient((_) async {
        throw const SocketException('Connection refused');
      });
      final api = ApiClient(httpClient: client, storage: MemoryStorage());
      expect(
        () => api.login(
            userid: 'demo demo', password: 'demo123', loginType: 'Lab',),
        throwsA(isA<ApiException>()
            .having((e) => e.status, 'status', 0)
            .having((e) => e.message, 'message', contains('Cannot reach')),),
      );
    });
  });
}
