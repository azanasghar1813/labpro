// Widget test for the login screen: it renders the TayyahLab Pro
// branding, all five login types, and shows validation errors when
// Sign In is tapped with empty fields (no network call is made).

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:tayyahlab_pro/api_client.dart';
import 'package:tayyahlab_pro/screens/login_screen.dart';

void main() {
  testWidgets('login screen shows branding and validates empty fields',
      (tester) async {
    final api = ApiClient();
    await tester.pumpWidget(
      MaterialApp(home: LoginScreen(api: api)),
    );

    expect(find.text('TayyahLab Pro'), findsOneWidget);
    expect(find.text('Tayyaba Medical Centre & Clinical Laboratory'), findsOneWidget);
    expect(find.text('Lab'), findsOneWidget);
    expect(find.text('Sign In'), findsOneWidget);
    expect(find.text('API Base URL'), findsOneWidget);

    await tester.tap(find.text('Sign In'));
    await tester.pump();

    expect(find.text('User ID is required.'), findsOneWidget);
    expect(find.text('Password is required.'), findsOneWidget);
  });

  testWidgets('login type dropdown offers all five types', (tester) async {
    final api = ApiClient();
    await tester.pumpWidget(
      MaterialApp(home: LoginScreen(api: api)),
    );

    await tester.tap(find.byType(DropdownButtonFormField<String>));
    await tester.pumpAndSettle();

    for (final type in ['Lab', 'Reference', 'Panel', 'Patient', 'Support']) {
      expect(find.text(type), findsWidgets);
    }
  });
}
