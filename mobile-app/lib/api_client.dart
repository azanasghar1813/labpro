// API client for the TayyahLab Pro backend — the same Node.js + Express
// API the web app uses. Endpoint map (see ../web/backend/src/routes):
//
//   GET  {base}/api/v3/Auth/env-url          service map (no auth)
//   POST {base}/api/v3/Auth/login            {userid, password, labname,
//                                            machineName, loginType} -> {token, user}
//   GET  {base}/api/v2/me                    logged-in operator + permissions
//   GET  {base}/api/v2/dashboard/summary     dashboard counters
//   GET  {base}/api/v2/agents/status         WhatsApp + Printing agent status
//   GET  {base}/api/v2/search/quick?q=       free-text search (name/phone/MRN/case ID)
//   GET  {base}/api/v2/cases?...             case list with filters
//   GET  {base}/api/v2/cases/:id             one case (id or case_id) + tests
//   POST {base}/api/v2/cases                 create a booking
//   GET  {base}/api/v2/tests/search?q=       live test + package search
//   GET  {base}/api/v2/lookups               collection points / panels / consultants
//   GET  {base}/api/v2/results?...           results list (same filters as cases)
//   GET  {base}/api/v2/case-tests/:id/parameters   parameters + saved values
//   POST {base}/api/v2/case-tests/:id/results     save results
//   POST {base}/api/v2/cases/:id/pay-dues    record a due payment
//   POST {base}/api/v2/cases/:id/verify      verify a fully-resulted case
//   GET  {base}/api/v2/worklist?...          worklist (derived statuses)
//   GET  {base}/api/v2/critical?...          critical (flagged) results
//
// Error contract (same as the web app): the server answers JSON
// {error, message}; 401 means the session expired (token is cleared),
// 403 means the logged-in role lacks the permission. Network failures
// surface as [ApiException] with status 0 and a plain-English message —
// the UI shows "Cannot reach the server…" instead of crashing.

import 'dart:async';
import 'dart:convert';
import 'dart:io' show Platform, SocketException, HttpException;

import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:http/http.dart' as http;

import 'config.dart';
import 'models.dart';

/// Thrown for every API failure. [status] is the HTTP status (0 when the
/// server could not be reached at all); [message] is safe to show to the
/// user — it comes from the server's `message` field or a plain-English
/// fallback, never a stack trace.
class ApiException implements Exception {
  ApiException(this.status, this.message);

  final int status;
  final String message;

  @override
  String toString() => 'ApiException($status): $message';
}

class ApiClient {
  ApiClient({http.Client? httpClient, FlutterSecureStorage? storage})
      : _http = httpClient ?? http.Client(),
        _storage = storage ?? const FlutterSecureStorage();

  final http.Client _http;
  final FlutterSecureStorage _storage;

  static const String _tokenKey = 'auth_token';
  static const String _baseUrlKey = 'api_base_url';
  static const String _userKey = 'auth_user_json';

  String _baseUrl = ApiConfig.configuredBaseUrl;
  String? _apiUrl; // discovered …/api/v2/ base from env-url
  String? _token;
  AuthUser? _user;

  String get baseUrl => _baseUrl;
  AuthUser? get currentUser => _user;
  bool get isLoggedIn => _token != null;

  static bool get _skipSecureStorage => !kIsWeb && Platform.isLinux;

  Future<String?> _readStorage(String key) async {
    if (_skipSecureStorage) return null;
    try {
      return await _storage.read(key: key).timeout(const Duration(seconds: 5));
    } catch (_) {
      return null;
    }
  }

  Future<void> _writeStorage(String key, String? value) async {
    if (_skipSecureStorage) return;
    try {
      await _storage
          .write(key: key, value: value)
          .timeout(const Duration(seconds: 5));
    } catch (_) {}
  }

  Future<void> _deleteStorage(String key) async {
    if (_skipSecureStorage) return;
    try {
      await _storage.delete(key: key).timeout(const Duration(seconds: 5));
    } catch (_) {}
  }

  /// Loads the saved base URL (if the user changed it on the login screen)
  /// and the saved session. Call once at startup, before deciding which
  /// screen to show.
  Future<bool> restoreSession() async {
    final savedBase = await _readStorage(_baseUrlKey);
    if (savedBase != null && savedBase.trim().isNotEmpty) {
      _baseUrl = savedBase.trim();
    }
    _token = await _readStorage(_tokenKey);
    final userJson = await _readStorage(_userKey);
    if (userJson != null) {
      try {
        _user = AuthUser.fromJson(jsonDecode(userJson) as Map<String, dynamic>);
      } catch (_) {
        _user = null;
      }
    }
    if (_token == null) return false;
    // The token may have expired while the app was closed: confirm it
    // against /me before trusting the session.
    try {
      _user = await getMe();
      return true;
    } on ApiException catch (e) {
      if (e.status == 401) {
        await logout();
        return false;
      }
      // Offline / transient network error: keep cached session if we have a user.
      return _user != null;
    } catch (_) {
      return _user != null;
    }
  }

  /// Changes the API base URL (login screen field) and remembers it.
  Future<void> setBaseUrl(String url) async {
    _baseUrl = url.trim().replaceAll(RegExp(r'/+$'), '');
    _apiUrl = null;
    await _writeStorage(_baseUrlKey, _baseUrl);
  }

  /// Discovers the data API base from GET /api/v3/Auth/env-url, exactly
  /// like the web app. Falls back to {base}/api/v2/ if the call fails.
  Future<String> _dataBase() async {
    if (_apiUrl != null) return _apiUrl!;
    try {
      final res = await _http
          .get(Uri.parse('$_baseUrl/api/v3/Auth/env-url'))
          .timeout(const Duration(seconds: 10));
      if (res.statusCode == 200) {
        final body = jsonDecode(res.body) as Map<String, dynamic>;
        final apiUrl = body['apiUrl']?.toString() ?? '';
        if (apiUrl.isNotEmpty) {
          _apiUrl = apiUrl.endsWith('/') ? apiUrl : '$apiUrl/';
          return _apiUrl!;
        }
      }
    } catch (_) {
      // Fall through to the default — the next call will surface the
      // real connectivity error to the user.
    }
    return '$_baseUrl/api/v2/';
  }

  Map<String, String> _headers({bool auth = true}) {
    final headers = <String, String>{'Content-Type': 'application/json'};
    if (auth && _token != null) {
      headers['Authorization'] = 'Bearer $_token';
    }
    return headers;
  }

  Never _throwFor(http.Response res) {
    String message;
    try {
      final body = jsonDecode(res.body) as Map<String, dynamic>;
      message = body['message']?.toString() ??
          body['error']?.toString() ??
          'Request failed (${res.statusCode})';
    } catch (_) {
      message = 'Request failed (${res.statusCode})';
    }
    throw ApiException(res.statusCode, message);
  }

  Future<Map<String, dynamic>> _getJson(String path) async {
    final base = await _dataBase();
    late http.Response res;
    try {
      res = await _http
          .get(Uri.parse('$base$path'), headers: _headers())
          .timeout(const Duration(seconds: 20));
    } on SocketException {
      throw ApiException(
        0,
        'Cannot reach the server at $_baseUrl. Check the connection and that the backend is running.',
      );
    } on HttpException {
      throw ApiException(0, 'Cannot reach the server at $_baseUrl.');
    } on TimeoutException {
      throw ApiException(
        0,
        'Request timed out. Please check your connection and try again.',
      );
    } on http.ClientException {
      throw ApiException(0, 'Network error while contacting $_baseUrl.');
    }
    if (res.statusCode == 401) {
      await logout();
      throw ApiException(
        401,
        'Your session has expired. Please sign in again.',
      );
    }
    if (res.statusCode == 403) {
      throw ApiException(
        403,
        'You do not have permission to do that. Sign in with an account that has the required permission.',
      );
    }
    if (res.statusCode != 200) _throwFor(res);
    try {
      return jsonDecode(res.body) as Map<String, dynamic>;
    } catch (_) {
      throw ApiException(
        res.statusCode,
        'Unexpected response format from server.',
      );
    }
  }

  Future<Map<String, dynamic>> _postJson(
    String path,
    Map<String, dynamic> body,
  ) async {
    final base = await _dataBase();
    late http.Response res;
    try {
      res = await _http
          .post(
            Uri.parse('$base$path'),
            headers: _headers(),
            body: jsonEncode(body),
          )
          .timeout(const Duration(seconds: 20));
    } on SocketException {
      throw ApiException(
        0,
        'Cannot reach the server at $_baseUrl. Check the connection and that the backend is running.',
      );
    } on HttpException {
      throw ApiException(0, 'Cannot reach the server at $_baseUrl.');
    } on TimeoutException {
      throw ApiException(
        0,
        'Request timed out. Please check your connection and try again.',
      );
    } on http.ClientException {
      throw ApiException(0, 'Network error while contacting $_baseUrl.');
    }
    if (res.statusCode == 401) {
      await logout();
      throw ApiException(
        401,
        'Your session has expired. Please sign in again.',
      );
    }
    if (res.statusCode == 403) {
      throw ApiException(
        403,
        'You do not have permission to do that. Sign in with an account that has the required permission.',
      );
    }
    if (res.statusCode != 200 && res.statusCode != 201) _throwFor(res);
    try {
      return jsonDecode(res.body) as Map<String, dynamic>;
    } catch (_) {
      throw ApiException(
        res.statusCode,
        'Unexpected response format from server.',
      );
    }
  }

  // ---- auth ---------------------------------------------------------------

  /// Signs in. Returns the user on success; throws [ApiException] with the
  /// server's message on a wrong password / unknown login type / disabled
  /// account. The JWT is stored in secure storage (never in plain prefs).
  Future<AuthUser> login({
    required String userid,
    required String password,
    required String loginType,
  }) async {
    late http.Response res;
    try {
      res = await _http
          .post(
            Uri.parse('$_baseUrl/api/v3/Auth/login'),
            headers: {'Content-Type': 'application/json'},
            body: jsonEncode({
              'userid': userid.trim(),
              'password': password,
              'labname': ApiConfig.labName,
              'machineName': 'mobile-app',
              'loginType': loginType,
            }),
          )
          .timeout(const Duration(seconds: 20));
    } on SocketException {
      throw ApiException(
        0,
        'Cannot reach the server at $_baseUrl. Check the connection and that the backend is running.',
      );
    } on HttpException {
      throw ApiException(0, 'Cannot reach the server at $_baseUrl.');
    } on TimeoutException {
      throw ApiException(
        0,
        'Login request timed out. Please check your connection.',
      );
    } on http.ClientException {
      throw ApiException(0, 'Network error while contacting $_baseUrl.');
    }
    if (res.statusCode != 200) _throwFor(res);
    try {
      final body = jsonDecode(res.body) as Map<String, dynamic>;
      _token = body['token'] as String;
      _user = AuthUser.fromJson((body['user'] as Map).cast<String, dynamic>());
      await _writeStorage(_tokenKey, _token);
      await _writeStorage(_userKey, jsonEncode(body['user']));
      return _user!;
    } catch (_) {
      throw ApiException(
        res.statusCode,
        'Unexpected login response from server.',
      );
    }
  }

  /// Clears the session (token + saved user) on this device.
  Future<void> logout() async {
    _token = null;
    _user = null;
    await _deleteStorage(_tokenKey);
    await _deleteStorage(_userKey);
  }

  /// The logged-in operator, with their permission list.
  Future<AuthUser> getMe() async {
    final json = await _getJson('me');
    _user = AuthUser.fromJson(json);
    return _user!;
  }

  // ---- dashboard ----------------------------------------------------------

  Future<DashboardSummary> dashboardSummary() async {
    final json = await _getJson('dashboard/summary');
    return DashboardSummary.fromJson(json);
  }

  /// Agent status. When an agent is not running the backend answers
  /// {installed: false} — that is passed through honestly.
  Future<AgentStatus> agentStatus() async {
    final json = await _getJson('agents/status');
    return AgentStatus.fromJson(json);
  }

  // ---- search / cases -----------------------------------------------------

  /// Free-text search over patients and cases by name, phone, MRN or
  /// case ID (GET /search/quick). Returns [] when nothing matches.
  Future<List<QuickSearchResult>> quickSearch(String query) async {
    if (query.trim().length < 2) return [];
    final json = await _getJson(
      'search/quick?q=${Uri.encodeQueryComponent(query.trim())}',
    );
    final list = (json['results'] as List? ?? []);
    return list
        .map(
          (e) => QuickSearchResult.fromJson((e as Map).cast<String, dynamic>()),
        )
        .toList();
  }

  /// Case list with the same filters the web Search screen uses.
  /// [status]: ALL, PENDING, READY, VERIFIED, PRINTED, CANCELLED.
  /// [payment]: All, Paid, Unpaid, Partially Paid.
  Future<List<CaseItem>> listCases({
    String? name,
    String? caseId,
    String? phone,
    String status = 'ALL',
    String payment = 'All',
    String? dateFrom,
    String? dateTo,
  }) async {
    final params = <String, String>{'status': status, 'payment': payment};
    if (name != null && name.trim().isNotEmpty) {
      params['name'] = name.trim();
    }
    if (caseId != null && caseId.trim().isNotEmpty) {
      params['caseId'] = caseId.trim();
    }
    if (phone != null && phone.trim().isNotEmpty) {
      params['phone'] = phone.trim();
    }
    if (dateFrom != null) params['dateFrom'] = dateFrom;
    if (dateTo != null) params['dateTo'] = dateTo;
    final query = params.entries
        .map((e) => '${e.key}=${Uri.encodeQueryComponent(e.value)}')
        .join('&');
    final json = await _getJson('cases?$query');
    final list = (json['cases'] as List? ?? []);
    return list
        .map((e) => CaseItem.fromJson((e as Map).cast<String, dynamic>()))
        .toList();
  }

  /// One case by database id or case_id, with its tests and patient.
  Future<CaseItem> getCase(String id) async {
    final json = await _getJson('cases/${Uri.encodeComponent(id)}');
    return CaseItem.fromJson(json);
  }

  /// Creates a booking. Billing is computed server-side from the catalog
  /// prices; the client only sends the patient, the selected test ids,
  /// discount percent, amount paid and payment mode. Returns the created
  /// case (caseId, MRN, billing).
  Future<Map<String, dynamic>> createCase(Map<String, dynamic> body) async {
    return _postJson('cases', body);
  }

  // ---- booking lookups ----------------------------------------------------

  Future<List<CatalogTest>> searchTests(String query) async {
    final json = await _getJson(
      'tests/search?q=${Uri.encodeQueryComponent(query.trim())}',
    );
    final list = (json['tests'] as List? ?? []);
    return list
        .map((e) => CatalogTest.fromJson((e as Map).cast<String, dynamic>()))
        .toList();
  }

  /// Test search that also returns matching packages (booking a package
  /// adds all its tests).
  Future<({List<CatalogTest> tests, List<CatalogPackage> packages})>
      searchTestsAndPackages(String query) async {
    final json = await _getJson(
      'tests/search?q=${Uri.encodeQueryComponent(query.trim())}',
    );
    final tests = (json['tests'] as List? ?? [])
        .map((e) => CatalogTest.fromJson((e as Map).cast<String, dynamic>()))
        .toList();
    final packages = (json['packages'] as List? ?? [])
        .map((e) => CatalogPackage.fromJson((e as Map).cast<String, dynamic>()))
        .toList();
    return (tests: tests, packages: packages);
  }

  Future<List<Map<String, dynamic>>> findPatients(String phone) async {
    final data = await _getJson(
      'patients/lookup?phone=${Uri.encodeQueryComponent(phone)}',
    );
    return (data['patients'] as List).cast<Map<String, dynamic>>();
  }

  Future<Lookups> lookups() async {
    final json = await _getJson('lookups');
    return Lookups.fromJson(json);
  }

  // ---- results ------------------------------------------------------------

  /// Results list — same filters as the case list.
  Future<List<CaseItem>> listResults({String status = 'ALL'}) async {
    final json = await _getJson('results?status=$status');
    final list = (json['cases'] as List? ?? []);
    return list
        .map((e) => CaseItem.fromJson((e as Map).cast<String, dynamic>()))
        .toList();
  }

  /// Parameters + saved values for one case-test.
  Future<CaseTestDetail> caseTestParameters(int caseTestId) async {
    final json = await _getJson('case-tests/$caseTestId/parameters');
    return CaseTestDetail.fromJson(json);
  }

  /// Saves results for one case-test. For a Collection-pattern test pass
  /// results: [{subTestId, value, comments}]; for a Single-pattern test
  /// pass value: '…'. Flags and the case status are computed server-side;
  /// the response carries the new case status.
  Future<Map<String, dynamic>> saveResults(
    int caseTestId, {
    List<Map<String, dynamic>>? results,
    String? value,
    String? comments,
  }) async {
    final body = <String, dynamic>{};
    if (results != null) body['results'] = results;
    if (value != null) body['value'] = value;
    if (comments != null) body['comments'] = comments;
    return _postJson('case-tests/$caseTestId/results', body);
  }

  /// Verifies a fully-resulted case (moves it to READY when Skip
  /// Verification is OFF; otherwise the server rejects it).
  Future<Map<String, dynamic>> verifyCase(String id) async {
    return _postJson('cases/${Uri.encodeComponent(id)}/verify', {});
  }

  /// Records a due payment. Overpayment is rejected by the server.
  Future<Map<String, dynamic>> payDues(
    String id, {
    required double amount,
    required String paymentMode,
  }) async {
    return _postJson('cases/${Uri.encodeComponent(id)}/pay-dues', {
      'amount': amount,
      'paymentMode': paymentMode,
    });
  }

  // ---- worklist / critical ------------------------------------------------

  /// Worklist with the server's derived statuses (Pending / Verification /
  /// Ready / Printed) in [CaseItem] rows; the derived status is returned
  /// separately because it is not the case's stored status.
  Future<List<(CaseItem, String)>> worklist({String status = 'ALL'}) async {
    final json = await _getJson('worklist?status=$status');
    final list = (json['cases'] as List? ?? []);
    return list.map((e) {
      final map = (e as Map).cast<String, dynamic>();
      return (
        CaseItem.fromJson(map),
        map['worklistStatus']?.toString() ?? '',
      );
    }).toList();
  }

  /// Every saved result outside its reference range.
  Future<List<CriticalRow>> critical() async {
    final json = await _getJson('critical');
    final list = (json['rows'] as List? ?? []);
    return list
        .map((e) => CriticalRow.fromJson((e as Map).cast<String, dynamic>()))
        .toList();
  }
}
