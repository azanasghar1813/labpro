// Worklist and Critical Results — two read-only lists reached from the
// dashboard. Both are live API calls (GET /api/v2/worklist and
// GET /api/v2/critical); every row opens the case detail screen.

import 'package:flutter/material.dart';

import '../api_client.dart';
import '../models.dart';
import '../widgets/common.dart';
import 'case_detail_screen.dart';

class WorklistScreen extends StatefulWidget {
  const WorklistScreen({super.key, required this.api});

  final ApiClient api;

  @override
  State<WorklistScreen> createState() => _WorklistScreenState();
}

class _WorklistScreenState extends State<WorklistScreen> {
  String _status = 'ALL';
  List<(CaseItem, String)> _rows = [];
  bool _loading = true;
  String? _error;

  static const List<String> _statuses = [
    'ALL',
    'Pending',
    'Verification',
    'Ready',
    'Printed',
  ];

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final rows = await widget.api.worklist(status: _status);
      if (!mounted) return;
      setState(() {
        _rows = rows;
        _loading = false;
      });
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.message;
        _loading = false;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Worklist')),
      body: Column(
        children: [
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            padding: const EdgeInsets.all(12),
            child: Row(
              children: _statuses.map((s) {
                return Padding(
                  padding: const EdgeInsets.only(right: 6),
                  child: ChoiceChip(
                    label: Text(s),
                    selected: _status == s,
                    onSelected: (_) {
                      setState(() => _status = s);
                      _load();
                    },
                  ),
                );
              }).toList(),
            ),
          ),
          Expanded(
            child: _loading
                ? const LoadingView(message: 'Loading worklist…')
                : _error != null
                    ? ErrorView(message: _error!, onRetry: _load)
                    : _rows.isEmpty
                        ? const EmptyView(message: 'No cases in the worklist.')
                        : RefreshIndicator(
                            onRefresh: _load,
                            child: ListView.builder(
                              itemCount: _rows.length,
                              itemBuilder: (context, i) {
                                final (c, derived) = _rows[i];
                                return Card(
                                  margin: const EdgeInsets.symmetric(
                                      horizontal: 12, vertical: 4,),
                                  child: ListTile(
                                    title: Text('${c.fullName} • ${c.caseId}'),
                                    subtitle: Text(
                                      'MRN ${c.mrn} • ${c.tests.map((t) => t.testName).join(', ')}',
                                    ),
                                    trailing: StatusChip(
                                        derived.isEmpty ? c.status : derived,),
                                    onTap: () async {
                                      await Navigator.of(context).push(
                                        MaterialPageRoute(
                                          builder: (_) => CaseDetailScreen(
                                            api: widget.api,
                                            caseId: c.caseId,
                                          ),
                                        ),
                                      );
                                      await _load();
                                    },
                                  ),
                                );
                              },
                            ),
                          ),
          ),
        ],
      ),
    );
  }
}

class CriticalScreen extends StatefulWidget {
  const CriticalScreen({super.key, required this.api});

  final ApiClient api;

  @override
  State<CriticalScreen> createState() => _CriticalScreenState();
}

class _CriticalScreenState extends State<CriticalScreen> {
  List<CriticalRow> _rows = [];
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final rows = await widget.api.critical();
      if (!mounted) return;
      setState(() {
        _rows = rows;
        _loading = false;
      });
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.message;
        _loading = false;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Critical Results')),
      body: _loading
          ? const LoadingView(message: 'Loading critical results…')
          : _error != null
              ? ErrorView(message: _error!, onRetry: _load)
              : _rows.isEmpty
                  ? const EmptyView(message: 'No critical results right now.')
                  : RefreshIndicator(
                      onRefresh: _load,
                      child: ListView.builder(
                        itemCount: _rows.length,
                        itemBuilder: (context, i) {
                          final r = _rows[i];
                          return Card(
                            margin: const EdgeInsets.symmetric(
                                horizontal: 12, vertical: 4,),
                            child: ListTile(
                              leading: const Icon(Icons.warning_amber,
                                  color: Colors.red,),
                              title: Text(
                                  '${r.parameter} — ${r.resultValue} ${r.units ?? ''}',),
                              subtitle: Text(
                                '${r.patientName} • Case ${r.caseId} • ${r.testName}'
                                '\nReference: ${r.refMin ?? '—'} – ${r.refMax ?? '—'}',
                              ),
                              isThreeLine: true,
                              trailing: FlagChip(r.flag),
                              onTap: () {
                                Navigator.of(context).push(
                                  MaterialPageRoute(
                                    builder: (_) => CaseDetailScreen(
                                      api: widget.api,
                                      caseId: r.caseId,
                                    ),
                                  ),
                                );
                              },
                            ),
                          );
                        },
                      ),
                    ),
    );
  }
}
