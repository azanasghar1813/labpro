// Results — list of cases by status (GET /api/v2/results) and, for one
// case-test, its parameters with saved values, flags and reference
// ranges (GET /api/v2/case-tests/:id/parameters), plus result entry
// (POST /api/v2/case-tests/:id/results).
//
// Collection-pattern tests (e.g. CBC) have one field per parameter;
// Single-pattern tests (e.g. Creatinine) have one result field. Flags
// and the case status are computed server-side; the save response
// reports the new case status, which is shown to the user.

import 'package:flutter/material.dart';

import '../api_client.dart';
import '../models.dart';
import '../widgets/common.dart';
import 'case_detail_screen.dart';

class ResultsScreen extends StatefulWidget {
  const ResultsScreen({super.key, required this.api});

  final ApiClient api;

  @override
  State<ResultsScreen> createState() => _ResultsScreenState();
}

class _ResultsScreenState extends State<ResultsScreen> {
  String _status = 'ALL';
  List<CaseItem> _cases = [];
  bool _loading = true;
  String? _error;

  static const List<String> _statuses = [
    'ALL',
    'PENDING',
    'READY',
    'VERIFIED',
    'PRINTED',
    'CANCELLED',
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
      final cases = await widget.api.listResults(status: _status);
      if (!mounted) return;
      setState(() {
        _cases = cases;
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
      appBar: AppBar(title: const Text('Results')),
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
                ? const LoadingView(message: 'Loading results…')
                : _error != null
                    ? ErrorView(message: _error!, onRetry: _load)
                    : _cases.isEmpty
                        ? const EmptyView(
                            message: 'No cases found for this status.',
                          )
                        : RefreshIndicator(
                            onRefresh: _load,
                            child: ListView.builder(
                              itemCount: _cases.length,
                              itemBuilder: (context, i) {
                                final c = _cases[i];
                                return Card(
                                  margin: const EdgeInsets.symmetric(
                                    horizontal: 12,
                                    vertical: 4,
                                  ),
                                  child: ListTile(
                                    title: Text('${c.fullName} • ${c.caseId}'),
                                    subtitle: Text(
                                      'MRN ${c.mrn} • ${c.tests.length} test(s)'
                                      '${c.tests.isNotEmpty ? ' • ${c.tests.map((t) => t.testName).join(', ')}' : ''}',
                                    ),
                                    trailing: StatusChip(c.status),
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

/// View + enter results for one case-test.
class ResultEntryScreen extends StatefulWidget {
  const ResultEntryScreen({
    super.key,
    required this.api,
    required this.caseTestId,
  });

  final ApiClient api;
  final int caseTestId;

  @override
  State<ResultEntryScreen> createState() => _ResultEntryScreenState();
}

class _ResultEntryScreenState extends State<ResultEntryScreen> {
  CaseTestDetail? _detail;
  String? _error;
  bool _loading = true;
  bool _saving = false;

  // One controller per parameter (Collection) or one for the single value.
  final Map<int, TextEditingController> _paramControllers = {};
  final TextEditingController _singleController = TextEditingController();
  final TextEditingController _singleCommentsController =
      TextEditingController();

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    for (final c in _paramControllers.values) {
      c.dispose();
    }
    _singleController.dispose();
    _singleCommentsController.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final detail = await widget.api.caseTestParameters(widget.caseTestId);
      if (!mounted) return;
      for (final c in _paramControllers.values) {
        c.dispose();
      }
      _paramControllers.clear();
      for (final p in detail.parameters) {
        _paramControllers[p.id] =
            TextEditingController(text: p.resultValue ?? '');
      }
      _singleController.text = detail.resultValue ?? '';
      _singleCommentsController.clear();
      setState(() {
        _detail = detail;
        _loading = false;
      });
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.message;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = 'Could not load parameters: $e';
        _loading = false;
      });
    }
  }

  Future<void> _save() async {
    final d = _detail!;
    setState(() => _saving = true);
    try {
      late Map<String, dynamic> res;
      if (d.pattern == 'Collection') {
        final results = d.parameters
            .where(
              (p) =>
                  (_paramControllers[p.id]?.text.trim() ?? '') !=
                  (p.resultValue ?? '').trim(),
            )
            .map(
              (p) => {
                'subTestId': p.id,
                'value': _paramControllers[p.id]?.text.trim() ?? '',
              },
            )
            .where((r) => (r['value'] as String).isNotEmpty)
            .toList();
        if (results.isEmpty) {
          showMessage(
            context,
            'Enter a new or changed result value.',
            isError: true,
          );
          setState(() => _saving = false);
          return;
        }
        res = await widget.api.saveResults(d.id, results: results);
      } else {
        final value = _singleController.text.trim();
        if (value.isEmpty) {
          showMessage(context, 'Enter a result value.', isError: true);
          setState(() => _saving = false);
          return;
        }
        res = await widget.api.saveResults(
          d.id,
          value: value,
          comments: _singleCommentsController.text.trim().isEmpty
              ? null
              : _singleCommentsController.text.trim(),
        );
      }
      if (!mounted) return;
      final caseStatus = res['caseStatus']?.toString();
      showMessage(
        context,
        '${res['message']?.toString() ?? 'Result saved successfully.'}'
        '${caseStatus != null ? ' Case is now $caseStatus.' : ''}',
      );
      await _load();
    } on ApiException catch (e) {
      if (mounted) showMessage(context, e.message, isError: true);
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_loading && _detail == null) {
      return Scaffold(
        appBar: AppBar(title: const Text('Results')),
        body: const LoadingView(message: 'Loading results…'),
      );
    }
    if (_error != null && _detail == null) {
      return Scaffold(
        appBar: AppBar(title: const Text('Results')),
        body: ErrorView(message: _error!, onRetry: _load),
      );
    }
    final d = _detail!;
    final isCollection = d.pattern == 'Collection';
    return Scaffold(
      appBar: AppBar(title: Text('${d.testName} — ${d.caseId}')),
      body: ListView(
        padding: const EdgeInsets.all(12),
        children: [
          SectionCard(
            title: 'Patient',
            child: Column(
              children: [
                Row(
                  children: [
                    Expanded(
                      child: Text(
                        d.patientName,
                        style: const TextStyle(
                          fontSize: 16,
                          fontWeight: FontWeight.bold,
                        ),
                      ),
                    ),
                    StatusChip(d.status),
                  ],
                ),
                const SizedBox(height: 8),
                InfoRow('MRN', d.mrn),
                InfoRow('Age / Gender', '${d.age} ${d.ageUnit} / ${d.gender}'),
                InfoRow('Test', d.testName),
                InfoRow('Pattern', d.pattern),
              ],
            ),
          ),
          if (isCollection) ...[
            SectionCard(
              title: 'Parameters (${d.parameters.length})',
              child: Column(
                children: d.parameters.map((p) {
                  final controller = _paramControllers[p.id]!;
                  return Padding(
                    padding: const EdgeInsets.only(bottom: 12),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          children: [
                            Expanded(
                              child: Text(
                                p.name,
                                style: const TextStyle(
                                  fontWeight: FontWeight.w600,
                                ),
                              ),
                            ),
                            if (p.hasResult) FlagChip(p.flag),
                          ],
                        ),
                        const SizedBox(height: 4),
                        Text(
                          'Reference: ${p.rangeText}',
                          style: const TextStyle(
                            color: Colors.grey,
                            fontSize: 12,
                          ),
                        ),
                        const SizedBox(height: 6),
                        TextField(
                          controller: controller,
                          keyboardType: const TextInputType.numberWithOptions(
                            decimal: true,
                            signed: true,
                          ),
                          decoration: InputDecoration(
                            labelText: p.units.isEmpty
                                ? 'Result'
                                : 'Result (${p.units})',
                            border: const OutlineInputBorder(),
                            isDense: true,
                          ),
                        ),
                      ],
                    ),
                  );
                }).toList(),
              ),
            ),
          ] else ...[
            SectionCard(
              title: 'Result',
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      const Expanded(
                        child: Text(
                          'Value',
                          style: TextStyle(fontWeight: FontWeight.w600),
                        ),
                      ),
                      if (d.resultValue != null && d.resultValue!.isNotEmpty)
                        FlagChip(d.flag),
                    ],
                  ),
                  const SizedBox(height: 4),
                  Text(
                    'Reference: ${[
                      if (d.refMin != null) d.refMin,
                      if (d.refMax != null) d.refMax,
                    ].join(' – ')}'
                    '${d.refUnits != null && d.refUnits!.isNotEmpty ? ' ${d.refUnits}' : ''}',
                    style: const TextStyle(color: Colors.grey, fontSize: 12),
                  ),
                  const SizedBox(height: 6),
                  TextField(
                    controller: _singleController,
                    keyboardType: const TextInputType.numberWithOptions(
                      decimal: true,
                      signed: true,
                    ),
                    decoration: const InputDecoration(
                      labelText: 'Result value',
                      border: OutlineInputBorder(),
                    ),
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: _singleCommentsController,
                    decoration: const InputDecoration(
                      labelText: 'Comments (optional)',
                      border: OutlineInputBorder(),
                    ),
                  ),
                ],
              ),
            ),
          ],
          const SizedBox(height: 8),
          ElevatedButton.icon(
            onPressed: _saving ? null : _save,
            icon: const Icon(Icons.save),
            label: Padding(
              padding: const EdgeInsets.symmetric(vertical: 8),
              child: _saving
                  ? const SizedBox(
                      height: 20,
                      width: 20,
                      child: CircularProgressIndicator(strokeWidth: 2),
                    )
                  : const Text('Save Results', style: TextStyle(fontSize: 16)),
            ),
          ),
          const SizedBox(height: 8),
          const Text(
            'Flags and the case status are computed by the server when you save. '
            'Saving the last outstanding test moves the case to READY '
            '(or waits for Verification when Skip Verification is off).',
            style: TextStyle(color: Colors.grey, fontSize: 12),
          ),
          const SizedBox(height: 16),
        ],
      ),
    );
  }
}
