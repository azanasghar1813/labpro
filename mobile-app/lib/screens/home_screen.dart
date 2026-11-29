// Home shell: bottom navigation over the four main areas, plus the
// app bar (TayyahLab Pro / Tayyah Medical Store) and a logout action.
// Tabs are hidden when the logged-in role lacks the permission for them:
// booking needs Reception, results need Result Entry. A role with
// neither (e.g. a Patient login, which has no permissions) still gets
// Dashboard and Search; the server answers 403 with a clear message if
// a call is attempted without the permission.

import 'package:flutter/material.dart';

import '../api_client.dart';
import '../config.dart';
import '../models.dart';
import 'booking_screen.dart';
import 'dashboard_screen.dart';
import 'login_screen.dart';
import 'results_screen.dart';
import 'search_screen.dart';

class HomeScreen extends StatefulWidget {
  const HomeScreen({super.key, required this.api});

  final ApiClient api;

  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> {
  int _index = 0;

  AuthUser? get _user => widget.api.currentUser;

  List<_Tab> get _tabs {
    final user = _user;
    final tabs = <_Tab>[
      _Tab('Dashboard', Icons.dashboard, DashboardScreen(api: widget.api)),
      _Tab('Search', Icons.search, SearchScreen(api: widget.api)),
    ];
    if (user == null || user.canBook) {
      tabs.add(_Tab(
          'New Booking', Icons.add_circle, BookingScreen(api: widget.api),),);
    }
    if (user == null || user.canEnterResults) {
      tabs.add(_Tab('Results', Icons.science, ResultsScreen(api: widget.api)));
    }
    return tabs;
  }

  Future<void> _logout() async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('Sign out?'),
        content: const Text('You will need to sign in again to use the app.'),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(context).pop(false),
            child: const Text('Cancel'),
          ),
          TextButton(
            onPressed: () => Navigator.of(context).pop(true),
            child: const Text('Sign Out'),
          ),
        ],
      ),
    );
    if (confirmed != true || !mounted) return;
    await widget.api.logout();
    if (!mounted) return;
    Navigator.of(context).pushReplacement(
      MaterialPageRoute(builder: (_) => LoginScreen(api: widget.api)),
    );
  }

  @override
  Widget build(BuildContext context) {
    final tabs = _tabs;
    final safeIndex = _index.clamp(0, tabs.length - 1);
    final user = _user;
    return Scaffold(
      appBar: AppBar(
        title: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text(ApiConfig.appTitle,
                style: TextStyle(fontWeight: FontWeight.bold),),
            Text(
              user == null
                  ? ApiConfig.labName
                  : '${ApiConfig.labName} • ${user.userid} (${user.role})',
              style: const TextStyle(fontSize: 12),
            ),
          ],
        ),
        actions: [
          IconButton(
            icon: const Icon(Icons.logout),
            tooltip: 'Sign out',
            onPressed: _logout,
          ),
        ],
      ),
      body: IndexedStack(
        index: safeIndex,
        children: tabs.map((t) => t.screen).toList(),
      ),
      bottomNavigationBar: BottomNavigationBar(
        currentIndex: safeIndex,
        type: BottomNavigationBarType.fixed,
        onTap: (i) => setState(() => _index = i),
        items: tabs
            .map((t) =>
                BottomNavigationBarItem(icon: Icon(t.icon), label: t.label),)
            .toList(),
      ),
    );
  }
}

class _Tab {
  _Tab(this.label, this.icon, this.screen);

  final String label;
  final IconData icon;
  final Widget screen;
}
