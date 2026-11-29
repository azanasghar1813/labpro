// Search — find patients and cases by name, phone, MRN or case ID
// (GET /api/v2/search/quick), with a status filter applied to the
// returned rows. Tapping a row with a case opens its detail screen;
// a patient row without a case shows their details and a note that
// they have no case yet.

import 'package:flutter/material.dart';

import '../api_client.dart';
import '../models.dart';
import '../widgets/common.dart';
import 'case_detail_screen.dart';

class SearchScreen extends StatefulWidget {
  const SearchScreen({super.key, required this.api});

  final ApiClient api;

  @override
  State<SearchScreen> createState() => _SearchScreenState();
}

class _SearchScreenState extends State<SearchScreen> {
  final _queryController = TextEditingController();
  List<QuickSearchResult> _results = [];
  String _statusFilter = 'ALL';
  bool _searched = false;
  bool _busy = false;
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
  void dispose() {
    _queryController.dispose();
    super.dispose();
  }

  List<QuickSearchResult> get _filtered {
    if (_statusFilter == 'ALL') return _results;
    return _results.where((r) => r.status == _statusFilter).toList();
  }

  Future<void> _search() async {
    final q = _queryController.text.trim();
    if (q.length < 2) {
      setState(() => _error = 'Type at least 2 characters to search.');
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final results = await widget.api.quickSearch(q);
      if (!mounted) return;
      setState(() {
        _results = results;
        _searched = true;
        _busy = false;
      });
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.message;
        _busy = false;
      });
    }
  }

  void _openResult(QuickSearchResult r) {
    if (r.caseId == null) {
      showMessage(context, '${r.fullName} (MRN ${r.mrn}) has no case yet.');
      return;
    }
    Navigator.of(context).push(
      MaterialPageRoute(
        builder: (_) => CaseDetailScreen(api: widget.api, caseId: r.caseId!),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final shown = _filtered;
    return Scaffold(
      appBar: AppBar(title: const Text('Search Patients & Cases')),
      body: Column(
        children: [
          Padding(
            padding: const EdgeInsets.all(12),
            child: Row(
              children: [
                Expanded(
                  child: TextField(
                    controller: _queryController,
                    decoration: const InputDecoration(
                      hintText: 'Name, phone, MRN or case ID…',
                      prefixIcon: Icon(Icons.search),
                      border: OutlineInputBorder(),
                    ),
                    textInputAction: TextInputAction.search,
                    onSubmitted: (_) => _search(),
                  ),
                ),
                const SizedBox(width: 8),
                ElevatedButton(
                  onPressed: _busy ? null : _search,
                  child: const Text('Search'),
                ),
              ],
            ),
          ),
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            padding: const EdgeInsets.symmetric(horizontal: 12),
            child: Row(
              children: _statuses.map((s) {
                return Padding(
                  padding: const EdgeInsets.only(right: 6),
                  child: ChoiceChip(
                    label: Text(s),
                    selected: _statusFilter == s,
                    onSelected: (_) => setState(() => _statusFilter = s),
                  ),
                );
              }).toList(),
            ),
          ),
          const SizedBox(height: 4),
          Expanded(
            child: _busy
                ? const LoadingView(message: 'Searching…')
                : _error != null
                    ? ErrorView(message: _error!, onRetry: _search)
                    : !_searched
                        ? const EmptyView(
                            message:
                                'Search by patient name, phone number, MRN or case ID.',
                          )
                        : shown.isEmpty
                            ? EmptyView(
                                message: _results.isEmpty
                                    ? 'No patient or case matches "${_queryController.text}".'
                                    : 'No ${_statusFilter.toLowerCase()} cases in these results.',
                              )
                            : ListView.builder(
                                itemCount: shown.length,
                                itemBuilder: (context, i) {
                                  final r = shown[i];
                                  return Card(
                                    margin: const EdgeInsets.symmetric(
                                        horizontal: 12, vertical: 4,),
                                    child: ListTile(
                                      leading: const CircleAvatar(
                                        child: Icon(Icons.person),
                                      ),
                                      title: Text(r.fullName),
                                      subtitle: Text(
                                        'MRN ${r.mrn} • ${r.phone}'
                                        '${r.caseId != null ? '\nCase ${r.caseId}' : '\nNo case yet'}',
                                      ),
                                      isThreeLine: true,
                                      trailing: r.status != null
                                          ? StatusChip(r.status!)
                                          : null,
                                      onTap: () => _openResult(r),
                                    ),
                                  );
                                },
                              ),
          ),
        ],
      ),
    );
  }
}
