// App configuration — single place for the API base URL.
//
// The backend is the same Node.js + Express + MySQL API the web app uses
// (see ../web/backend). Default is the local dev server. Override it in
// either of these ways (no code change needed):
//   1. Build/run flag:  flutter run --dart-define=API_BASE_URL=https://api.example.com
//   2. In the app:      the login screen has an editable "API Base URL" field;
//                       the value is saved on the device and reused next time.
//
// The data API base (…/api/v2/) is discovered at runtime from
// GET {base}/api/v3/Auth/env-url, exactly like the web app does — the app
// never hard-codes the /api/v2 path.
class ApiConfig {
  /// Compile-time override via --dart-define=API_BASE_URL=...
  static const String _dartDefineBaseUrl =
      String.fromEnvironment('API_BASE_URL', defaultValue: '');

  /// Default base URL when nothing else is configured.
  static const String defaultBaseUrl = 'http://localhost:4000';

  /// Effective default: dart-define wins, otherwise the local dev server.
  static String get configuredBaseUrl =>
      _dartDefineBaseUrl.isNotEmpty ? _dartDefineBaseUrl : defaultBaseUrl;

  /// Lab / product branding shown in the UI.
  static const String appTitle = 'TayyahLab Pro';
  static const String labName = 'Tayyaba Medical Centre & Clinical Laboratory';

  /// Login types accepted by POST /api/v3/Auth/login (same as the web app).
  /// Lab and Patient are real logins; Reference / Panel / Support have no
  /// accounts in this system and the server answers 401 with a clear reason
  /// — the app shows that reason, it never fakes a success.
  static const List<String> loginTypes = [
    'Lab',
    'Reference',
    'Panel',
    'Patient',
    'Support',
  ];

  /// Payment modes accepted by the booking and pay-dues endpoints.
  static const List<String> paymentModes = [
    'Cash',
    'Bank',
    'JazzCash',
    'Easypaisa',
    'Bank Account',
    'Card',
    'Cheque',
    'Online',
  ];
}
