// TayyahLab Pro — mobile LIMS app (Flutter + Dart).
//
// Entry point. The app restores the saved session (JWT in secure storage)
// and shows the home screen when it is still valid, otherwise the login
// screen. All screens share one [ApiClient] for the backend API.

import 'package:flutter/material.dart';

import 'api_client.dart';
import 'config.dart';
import 'screens/home_screen.dart';
import 'screens/login_screen.dart';

void main() {
  runApp(TayyahLabApp(api: ApiClient()));
}

class TayyahLabApp extends StatelessWidget {
  const TayyahLabApp({super.key, required this.api});

  final ApiClient api;

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: ApiConfig.appTitle,
      debugShowCheckedModeBanner: false,
      theme: ThemeData(
        colorScheme: ColorScheme.fromSeed(
          seedColor: const Color(0xFF0F766E), // teal — lab branding
          brightness: Brightness.light,
        ),
        useMaterial3: true,
        appBarTheme: const AppBarTheme(centerTitle: false),
      ),
      darkTheme: ThemeData(
        colorScheme: ColorScheme.fromSeed(
          seedColor: const Color(0xFF0F766E),
          brightness: Brightness.dark,
        ),
        useMaterial3: true,
        appBarTheme: const AppBarTheme(centerTitle: false),
      ),
      home: StartupGate(api: api),
    );
  }
}

/// Decides at startup whether the saved session is still valid.
class StartupGate extends StatefulWidget {
  const StartupGate({super.key, required this.api});

  final ApiClient api;

  @override
  State<StartupGate> createState() => _StartupGateState();
}

class _StartupGateState extends State<StartupGate> {
  late final Future<bool> _restored;

  @override
  void initState() {
    super.initState();
    _restored = widget.api.restoreSession();
  }

  @override
  Widget build(BuildContext context) {
    return FutureBuilder<bool>(
      future: _restored,
      builder: (context, snapshot) {
        if (snapshot.connectionState != ConnectionState.done) {
          return const Scaffold(
            body: Center(child: CircularProgressIndicator()),
          );
        }
        if (!snapshot.hasError && snapshot.data == true) {
          return HomeScreen(api: widget.api);
        }
        return LoginScreen(api: widget.api);
      },
    );
  }
}
