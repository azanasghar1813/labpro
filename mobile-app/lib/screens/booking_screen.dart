// New patient booking — full booking form (POST /api/v2/cases).
//
// Patient details, live test search (GET /api/v2/tests/search, tests and
// packages — booking a package adds all its tests), collection point /
// panel / consultant from GET /api/v2/lookups, and billing maths shown
// live (Total / Discount / Net / Paid / Balance, same formulas as the
// server). The server recomputes billing from catalog prices and returns
// the created case; the success view shows the real case ID and MRN.
//
// Validation mirrors the server: name, a valid Pakistani mobile
// (03XX-XXXXXXX), age > 0, gender, and at least one test are required.

import 'package:flutter/material.dart';

import '../api_client.dart';
import '../billing.dart';
import '../config.dart';
import '../models.dart';
import '../widgets/common.dart';
import 'case_detail_screen.dart';

class BookingScreen extends StatefulWidget {
  const BookingScreen({super.key, required this.api});

  final ApiClient api;

  @override
  State<BookingScreen> createState() => _BookingScreenState();
}

class _BookingScreenState extends State<BookingScreen> {
  final _formKey = GlobalKey<FormState>();
  final _nameController = TextEditingController();
  final _phoneController = TextEditingController();
  final _whatsappController = TextEditingController();
  final _ageController = TextEditingController();
  final _cnicController = TextEditingController();
  final _emailController = TextEditingController();
  final _addressController = TextEditingController();
  final _refByController = TextEditingController();
  final _remarksController = TextEditingController();
  final _discountController = TextEditingController(text: '0');
  final _paidController = TextEditingController(text: '0');
  final _testSearchController = TextEditingController();

  String _ageUnit = 'Y';
  String? _gender;
  int? _patientId;
  String? _mrn;
  String _bookingKey = DateTime.now().microsecondsSinceEpoch.toString();
  final Map<int, int> _packages = {};
  final Set<int> _urgent = {};
  bool _cbc(CatalogTest t) => const {
        'cbc',
        'cbc (dengue)',
        'complete blood count (cbc)',
      }.contains(t.name.toLowerCase());

  Future<void> _lookupPatient() async {
    final phone = _phoneController.text.trim();
    if (!isValidPhone(phone)) {
      showMessage(context, 'Enter a valid phone first.', isError: true);
      return;
    }
    try {
      final rows = await widget.api.findPatients(phone);
      if (!mounted) return;
      final p = await showDialog<Map<String, dynamic>>(
        context: context,
        builder: (ctx) => SimpleDialog(
          title: const Text('Confirm name and MRN'),
          children: [
            for (final row in rows)
              SimpleDialogOption(
                onPressed: () => Navigator.pop(ctx, row),
                child: Text(
                  "${row['full_name']} · ${row['mrn']} · ${row['age']} ${row['age_unit']}",
                ),
              ),
            SimpleDialogOption(
              onPressed: () => Navigator.pop(ctx, <String, dynamic>{}),
              child: const Text('New family member'),
            ),
          ],
        ),
      );
      if (!mounted || p == null) return;
      setState(() {
        _patientId = p['id'] as int?;
        _mrn = p['mrn']?.toString();
        _whatsappController.text = p['whatsapp_no']?.toString() ?? '';
        _cnicController.text = p['cnic']?.toString() ?? '';
        _addressController.text = p['address']?.toString() ?? '';
        _emailController.text = p['email']?.toString() ?? '';
        _nameController.text = p['full_name']?.toString() ?? '';
        _ageController.text = p['age']?.toString() ?? '';
        _ageUnit = p['age_unit']?.toString() ?? 'Y';
        _gender = p['gender']?.toString();
      });
    } on ApiException catch (e) {
      if (mounted) showMessage(context, e.message, isError: true);
    }
  }

  String _paymentMode = 'Cash';
  int? _collectionPointId;
  int? _panelId;
  int? _consultantId;

  Lookups? _lookups;
  List<CatalogTest> _searchTests = [];
  List<CatalogPackage> _searchPackages = [];
  bool _searchingTests = false;
  String? _searchError;

  final List<CatalogTest> _selected = [];
  bool _busy = false;
  String? _error;
  Map<String, dynamic>? _created;

  @override
  void initState() {
    super.initState();
    _loadLookups();
  }

  @override
  void dispose() {
    _nameController.dispose();
    _phoneController.dispose();
    _whatsappController.dispose();
    _ageController.dispose();
    _cnicController.dispose();
    _emailController.dispose();
    _addressController.dispose();
    _refByController.dispose();
    _remarksController.dispose();
    _discountController.dispose();
    _paidController.dispose();
    _testSearchController.dispose();
    super.dispose();
  }

  Future<void> _loadLookups() async {
    try {
      final lookups = await widget.api.lookups();
      if (mounted) setState(() => _lookups = lookups);
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    }
  }

  double _price(CatalogTest t) => _packages.containsKey(t.id)
      ? t.price
      : _lookups?.panelRates['$_panelId:${t.id}'] ?? t.price;

  Billing get _billing {
    final discount = double.tryParse(_discountController.text.trim()) ?? 0;
    final paid = double.tryParse(_paidController.text.trim()) ?? 0;
    return computeBilling(
      _selected.map(_price).toList(),
      discount,
      paid,
    );
  }

  Future<void> _runTestSearch(String query) async {
    if (query.trim().length < 2) {
      _searchingTests = false;
      setState(() {
        _searchTests = [];
        _searchPackages = [];
      });
      return;
    }
    setState(() => _searchingTests = true);
    try {
      final result = await widget.api.searchTestsAndPackages(query.trim());
      if (_testSearchController.text.trim() != query.trim()) return;
      if (!mounted) return;
      setState(() {
        _searchTests = result.tests
            .where((t) => !_selected.any((s) => s.id == t.id))
            .toList();
        _searchPackages = result.packages;
        _searchingTests = false;
        _searchError = null;
      });
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() {
        _searchingTests = false;
        _searchError = e.message;
      });
    }
  }

  Future<void> _addTest(CatalogTest test) async {
    if (_cbc(test)) {
      if (_selected.any(_cbc)) {
        showMessage(
          context,
          'Remove the existing CBC before choosing another.',
          isError: true,
        );
        return;
      }
      final ok = await showDialog<bool>(
        context: context,
        builder: (ctx) => AlertDialog(
          title: Text(test.name),
          content: Text(
            'Confirm exact order with referrer.\n${test.specimen ?? ''} · ${formatMoney(_price(test))}',
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx, false),
              child: const Text('Clarify first'),
            ),
            FilledButton(
              onPressed: () => Navigator.pop(ctx, true),
              child: const Text('Confirm order'),
            ),
          ],
        ),
      );
      if (!mounted || ok != true) return;
    }
    if (_selected.any((t) => t.id == test.id)) return;
    setState(() {
      _selected.add(test);
      _searchTests.removeWhere((t) => t.id == test.id);
    });
  }

  void _addPackage(CatalogPackage pkg) {
    if (pkg.tests.any((t) => _selected.any((s) => s.id == t.id)) ||
        [...pkg.tests, ..._selected].where(_cbc).length > 1) {
      showMessage(
        context,
        'Overlapping tests. Remove them before adding the package.',
        isError: true,
      );
      return;
    }
    setState(() {
      for (final t in pkg.tests) {
        _packages[t.id] = pkg.id;
        _selected.add(t);
      }
      _searchPackages.removeWhere((p) => p.id == pkg.id);
    });
    showMessage(
      context,
      'Package "${pkg.name}" added (${pkg.tests.length} tests).',
    );
  }

  Future<void> _submit() async {
    if (!_formKey.currentState!.validate()) return;
    if (_selected.isEmpty) {
      setState(() => _error = 'Select at least one test.');
      return;
    }
    final billing = _billing;
    if (billing.paid > billing.net) {
      setState(
        () => _error =
            'Paid amount cannot be more than the Net Bill (${formatMoney(billing.net)}).',
      );
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final body = <String, dynamic>{
        'bookingKey': _bookingKey,
        'patientId': _patientId,
        'patientName': _nameController.text.trim(),
        'phone': _phoneController.text.trim(),
        'whatsappNo': _whatsappController.text.trim().isEmpty
            ? null
            : _whatsappController.text.trim(),
        'age': int.parse(_ageController.text.trim()),
        'ageUnit': _ageUnit,
        'gender': _gender,
        'cnic': _cnicController.text.trim().isEmpty
            ? null
            : _cnicController.text.trim(),
        'email': _emailController.text.trim().isEmpty
            ? null
            : _emailController.text.trim(),
        'address': _addressController.text.trim().isEmpty
            ? null
            : _addressController.text.trim(),
        'refBy': _refByController.text.trim().isEmpty
            ? null
            : _refByController.text.trim(),
        'remarks': _remarksController.text.trim().isEmpty
            ? null
            : _remarksController.text.trim(),
        'collectionPointId': _collectionPointId,
        'panelId': _panelId,
        'consultantId': _consultantId,
        'paymentMode': _paymentMode,
        'discountPercent': billing.discountPercent,
        'paid': billing.paid,
        'tests': _selected
            .map(
              (t) => {
                'testId': t.id,
                'price': _price(t),
                'packageId': _packages[t.id],
                'isUrgent': _urgent.contains(t.id),
              },
            )
            .toList(),
      };
      final created = await widget.api.createCase(body);
      if (!mounted) return;
      setState(() {
        _created = created;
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

  void _reset() {
    _formKey.currentState?.reset();
    for (final c in [
      _nameController,
      _phoneController,
      _whatsappController,
      _ageController,
      _cnicController,
      _emailController,
      _addressController,
      _refByController,
      _remarksController,
      _testSearchController,
    ]) {
      c.clear();
    }
    _discountController.text = '0';
    _paidController.text = '0';
    setState(() {
      _selected.clear();
      _searchTests = [];
      _searchPackages = [];
      _created = null;
      _error = null;
      _ageUnit = 'Y';
      _gender = null;
      _patientId = null;
      _mrn = null;
      _packages.clear();
      _urgent.clear();
      _bookingKey = DateTime.now().microsecondsSinceEpoch.toString();
      _paymentMode = 'Cash';
      _collectionPointId = null;
      _panelId = null;
      _consultantId = null;
    });
  }

  @override
  Widget build(BuildContext context) {
    if (_created != null) return _buildSuccess();
    final billing = _billing;
    return Scaffold(
      appBar: AppBar(title: const Text('New Booking')),
      body: Form(
        key: _formKey,
        child: ListView(
          padding: const EdgeInsets.all(12),
          children: [
            if (_error != null)
              Container(
                padding: const EdgeInsets.all(12),
                margin: const EdgeInsets.only(bottom: 12),
                decoration: BoxDecoration(
                  color: Colors.red.shade50,
                  border: Border.all(color: Colors.red.shade200),
                  borderRadius: BorderRadius.circular(8),
                ),
                child:
                    Text(_error!, style: TextStyle(color: Colors.red.shade800)),
              ),
            SectionCard(
              title: 'Patient Details',
              child: Column(
                children: [
                  TextFormField(
                    readOnly: _patientId != null,
                    controller: _nameController,
                    decoration: const InputDecoration(
                      labelText: 'Patient Name *',
                      border: OutlineInputBorder(),
                    ),
                    textInputAction: TextInputAction.next,
                    validator: (v) => (v == null || v.trim().isEmpty)
                        ? 'Patient Name is required.'
                        : null,
                  ),
                  const SizedBox(height: 12),
                  TextFormField(
                    controller: _phoneController,
                    keyboardType: TextInputType.phone,
                    decoration: const InputDecoration(
                      labelText: 'Phone *',
                      hintText: '0300-6761503',
                      border: OutlineInputBorder(),
                    ),
                    textInputAction: TextInputAction.next,
                    validator: (v) => (v == null || !isValidPhone(v))
                        ? 'Enter a valid phone (e.g. 0300-0000001).'
                        : null,
                  ),
                  TextButton.icon(
                    onPressed: _lookupPatient,
                    icon: const Icon(Icons.person_search),
                    label: Text(
                      _mrn == null
                          ? 'Find patient / new family member'
                          : 'MRN $_mrn · Change patient',
                    ),
                  ),
                  const SizedBox(height: 12),
                  TextFormField(
                    controller: _whatsappController,
                    keyboardType: TextInputType.phone,
                    decoration: const InputDecoration(
                      labelText: 'WhatsApp No. (optional)',
                      hintText: '0300-6761503',
                      border: OutlineInputBorder(),
                    ),
                    validator: (v) =>
                        (v != null && v.trim().isNotEmpty && !isValidPhone(v))
                            ? 'Enter a valid WhatsApp number.'
                            : null,
                  ),
                  const SizedBox(height: 12),
                  Row(
                    children: [
                      Expanded(
                        flex: 2,
                        child: TextFormField(
                          controller: _ageController,
                          keyboardType: TextInputType.number,
                          decoration: const InputDecoration(
                            labelText: 'Age *',
                            border: OutlineInputBorder(),
                          ),
                          validator: (v) {
                            final n = int.tryParse(v ?? '');
                            return (n == null || n <= 0)
                                ? 'Age must be greater than 0.'
                                : null;
                          },
                        ),
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: DropdownButtonFormField<String>(
                          key: ValueKey('age-$_mrn-$_bookingKey'),
                          initialValue: _ageUnit,
                          decoration: const InputDecoration(
                            labelText: 'Unit',
                            border: OutlineInputBorder(),
                          ),
                          items: const ['Y', 'M', 'D']
                              .map(
                                (u) =>
                                    DropdownMenuItem(value: u, child: Text(u)),
                              )
                              .toList(),
                          onChanged: (v) {
                            if (v != null) {
                              setState(() => _ageUnit = v);
                            }
                          },
                        ),
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        flex: 2,
                        child: DropdownButtonFormField<String>(
                          key: ValueKey('gender-$_mrn-$_bookingKey'),
                          validator: (v) => v == null ? 'Required' : null,
                          initialValue: _gender,
                          decoration: const InputDecoration(
                            labelText: 'Gender',
                            border: OutlineInputBorder(),
                          ),
                          items: const ['Male', 'Female']
                              .map(
                                (g) =>
                                    DropdownMenuItem(value: g, child: Text(g)),
                              )
                              .toList(),
                          onChanged: (v) {
                            if (v != null) {
                              setState(() => _gender = v);
                            }
                          },
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 12),
                  TextFormField(
                    controller: _cnicController,
                    decoration: const InputDecoration(
                      labelText: 'CNIC (optional)',
                      border: OutlineInputBorder(),
                    ),
                  ),
                  const SizedBox(height: 12),
                  TextFormField(
                    controller: _emailController,
                    keyboardType: TextInputType.emailAddress,
                    decoration: const InputDecoration(
                      labelText: 'Email (optional)',
                      border: OutlineInputBorder(),
                    ),
                    validator: (v) => (v != null &&
                            v.trim().isNotEmpty &&
                            !RegExp(r'^[^\s@]+@[^\s@]+\.[^\s@]+$')
                                .hasMatch(v.trim()))
                        ? 'Email is not valid.'
                        : null,
                  ),
                  const SizedBox(height: 12),
                  TextFormField(
                    controller: _addressController,
                    decoration: const InputDecoration(
                      labelText: 'Address (optional)',
                      border: OutlineInputBorder(),
                    ),
                  ),
                ],
              ),
            ),
            SectionCard(
              title: 'Tests *',
              child: Column(
                children: [
                  TextField(
                    controller: _testSearchController,
                    decoration: const InputDecoration(
                      labelText: 'Search tests or packages…',
                      hintText: 'Type at least 2 letters, e.g. CBC',
                      prefixIcon: Icon(Icons.search),
                      border: OutlineInputBorder(),
                    ),
                    onChanged: _runTestSearch,
                  ),
                  if (_searchingTests)
                    const Padding(
                      padding: EdgeInsets.all(8),
                      child: LinearProgressIndicator(),
                    ),
                  if (_searchError != null)
                    Padding(
                      padding: const EdgeInsets.only(top: 8),
                      child: Text(
                        _searchError!,
                        style: const TextStyle(color: Colors.red),
                      ),
                    ),
                  ..._searchPackages.map(
                    (p) => ListTile(
                      leading: const Icon(Icons.inventory_2),
                      title: Text('${p.name} (Package)'),
                      subtitle: Text(
                        '${p.tests.length} tests • ${formatMoney(p.totalPrice)}',
                      ),
                      trailing: IconButton(
                        icon: const Icon(Icons.add_circle),
                        tooltip: 'Add package',
                        onPressed: () => _addPackage(p),
                      ),
                    ),
                  ),
                  ..._searchTests.map(
                    (t) => ListTile(
                      leading: const Icon(Icons.science),
                      title: Text(t.name),
                      subtitle: Text(
                        '${formatMoney(_price(t))}${t.department != null ? ' • ${t.department}' : ''}',
                      ),
                      trailing: IconButton(
                        icon: const Icon(Icons.add_circle),
                        tooltip: 'Add test',
                        onPressed: () => _addTest(t),
                      ),
                    ),
                  ),
                  if (_selected.isEmpty)
                    const Padding(
                      padding: EdgeInsets.only(top: 8),
                      child: Text(
                        'No tests selected yet.',
                        style: TextStyle(color: Colors.grey),
                      ),
                    ),
                  ..._selected.map(
                    (t) => ListTile(
                      leading:
                          const Icon(Icons.check_circle, color: Colors.green),
                      title: Text(t.name),
                      subtitle: Text(
                        '${formatMoney(_price(t))} · ${_urgent.contains(t.id) ? "Urgent" : "Routine"} · Tap to change',
                      ),
                      onTap: () => setState(() {
                        if (!_urgent.remove(t.id)) _urgent.add(t.id);
                      }),
                      trailing: IconButton(
                        icon: const Icon(Icons.remove_circle),
                        tooltip: 'Remove test',
                        onPressed: () => setState(
                          () {
                            final pkg = _packages[t.id];
                            final ids = _selected
                                .where(
                                  (s) =>
                                      s.id == t.id ||
                                      (pkg != null && _packages[s.id] == pkg),
                                )
                                .map((s) => s.id)
                                .toSet();
                            _selected.removeWhere((s) => ids.contains(s.id));
                            _packages.removeWhere((id, _) => ids.contains(id));
                            _urgent.removeAll(ids);
                          },
                        ),
                      ),
                    ),
                  ),
                ],
              ),
            ),
            SectionCard(
              title: 'Referral & Collection',
              child: Column(
                children: [
                  if (_lookups != null) ...[
                    DropdownButtonFormField<int>(
                      initialValue: _collectionPointId,
                      isExpanded: true,
                      decoration: const InputDecoration(
                        labelText: 'Collection Point (optional)',
                        border: OutlineInputBorder(),
                      ),
                      items: _lookups!.collectionPoints
                          .map(
                            (c) => DropdownMenuItem(
                              value: c.id,
                              child:
                                  Text(c.name, overflow: TextOverflow.ellipsis),
                            ),
                          )
                          .toList(),
                      onChanged: (v) => setState(() => _collectionPointId = v),
                    ),
                    const SizedBox(height: 12),
                    DropdownButtonFormField<int>(
                      initialValue: _panelId,
                      isExpanded: true,
                      decoration: const InputDecoration(
                        labelText: 'Panel (optional)',
                        border: OutlineInputBorder(),
                      ),
                      items: _lookups!.panels
                          .map(
                            (p) => DropdownMenuItem(
                              value: p.id,
                              child:
                                  Text(p.name, overflow: TextOverflow.ellipsis),
                            ),
                          )
                          .toList(),
                      onChanged: (v) => setState(() => _panelId = v),
                    ),
                    const SizedBox(height: 12),
                    DropdownButtonFormField<int>(
                      initialValue: _consultantId,
                      isExpanded: true,
                      decoration: const InputDecoration(
                        labelText: 'Consultant (optional)',
                        border: OutlineInputBorder(),
                      ),
                      items: _lookups!.consultants
                          .map(
                            (c) => DropdownMenuItem(
                              value: c.id,
                              child:
                                  Text(c.name, overflow: TextOverflow.ellipsis),
                            ),
                          )
                          .toList(),
                      onChanged: (v) => setState(() => _consultantId = v),
                    ),
                    const SizedBox(height: 12),
                  ],
                  TextFormField(
                    controller: _refByController,
                    decoration: const InputDecoration(
                      labelText: 'Referred By (optional)',
                      border: OutlineInputBorder(),
                    ),
                  ),
                  const SizedBox(height: 12),
                  TextFormField(
                    controller: _remarksController,
                    decoration: const InputDecoration(
                      labelText: 'Remarks (optional)',
                      border: OutlineInputBorder(),
                    ),
                  ),
                ],
              ),
            ),
            SectionCard(
              title: 'Billing',
              child: Column(
                children: [
                  Row(
                    children: [
                      Expanded(
                        child: TextFormField(
                          controller: _discountController,
                          keyboardType: const TextInputType.numberWithOptions(
                            decimal: true,
                          ),
                          decoration: const InputDecoration(
                            labelText: 'Discount %',
                            border: OutlineInputBorder(),
                          ),
                          onChanged: (_) => setState(() {}),
                        ),
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: TextFormField(
                          controller: _paidController,
                          keyboardType: const TextInputType.numberWithOptions(
                            decimal: true,
                          ),
                          decoration: const InputDecoration(
                            labelText: 'Paid Now (Rs)',
                            border: OutlineInputBorder(),
                          ),
                          onChanged: (_) => setState(() {}),
                        ),
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: DropdownButtonFormField<String>(
                          initialValue: _paymentMode,
                          isExpanded: true,
                          decoration: const InputDecoration(
                            labelText: 'Payment Mode',
                            border: OutlineInputBorder(),
                          ),
                          items: ApiConfig.paymentModes
                              .map(
                                (m) => DropdownMenuItem(
                                  value: m,
                                  child: Text(
                                    m,
                                    overflow: TextOverflow.ellipsis,
                                  ),
                                ),
                              )
                              .toList(),
                          onChanged: (v) {
                            if (v != null) {
                              setState(() => _paymentMode = v);
                            }
                          },
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 12),
                  MoneyRow('Total', billing.total),
                  MoneyRow(
                    'Discount (${billing.discountPercent.toStringAsFixed(0)}%)',
                    billing.discountAmount,
                  ),
                  MoneyRow('Net Bill', billing.net, bold: true),
                  MoneyRow('Paid', billing.paid),
                  MoneyRow(
                    'Balance',
                    billing.balance,
                    bold: true,
                    color: billing.balance > 0 ? Colors.red : Colors.green,
                  ),
                  if (billing.paid > billing.net)
                    const Padding(
                      padding: EdgeInsets.only(top: 8),
                      child: Text(
                        'Paid amount cannot be more than the Net Bill.',
                        style: TextStyle(color: Colors.red),
                      ),
                    ),
                ],
              ),
            ),
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 8),
              child: ElevatedButton.icon(
                onPressed: _busy ? null : _submit,
                icon: const Icon(Icons.save),
                label: Padding(
                  padding: const EdgeInsets.symmetric(vertical: 8),
                  child: _busy
                      ? const SizedBox(
                          height: 20,
                          width: 20,
                          child: CircularProgressIndicator(strokeWidth: 2),
                        )
                      : const Text(
                          'Create Booking',
                          style: TextStyle(fontSize: 16),
                        ),
                ),
              ),
            ),
            const SizedBox(height: 16),
          ],
        ),
      ),
    );
  }

  Widget _buildSuccess() {
    final c = _created!;
    final caseId = c['caseId']?.toString() ?? '';
    final mrn = c['mrn']?.toString() ?? '';
    return Scaffold(
      appBar: AppBar(title: const Text('Booking Created')),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          const Icon(Icons.check_circle, size: 72, color: Colors.green),
          const SizedBox(height: 12),
          const Text(
            'Booking created successfully.',
            textAlign: TextAlign.center,
            style: TextStyle(fontSize: 18, fontWeight: FontWeight.bold),
          ),
          const SizedBox(height: 16),
          SectionCard(
            title: 'Case',
            child: Column(
              children: [
                InfoRow('Case ID', caseId),
                InfoRow('MRN', mrn),
                InfoRow('Patient', _nameController.text.trim()),
                MoneyRow('Total', (c['total'] as num?)?.toDouble() ?? 0),
                MoneyRow(
                  'Discount',
                  (c['discountAmount'] as num?)?.toDouble() ?? 0,
                ),
                MoneyRow(
                  'Net Bill',
                  (c['net'] as num?)?.toDouble() ?? 0,
                  bold: true,
                ),
                MoneyRow('Paid', (c['paid'] as num?)?.toDouble() ?? 0),
                MoneyRow(
                  'Balance',
                  (c['balance'] as num?)?.toDouble() ?? 0,
                  bold: true,
                ),
              ],
            ),
          ),
          const SizedBox(height: 12),
          ElevatedButton.icon(
            onPressed: () {
              Navigator.of(context).push(
                MaterialPageRoute(
                  builder: (_) =>
                      CaseDetailScreen(api: widget.api, caseId: caseId),
                ),
              );
            },
            icon: const Icon(Icons.visibility),
            label: const Text('View Case'),
          ),
          const SizedBox(height: 8),
          OutlinedButton.icon(
            onPressed: _reset,
            icon: const Icon(Icons.add),
            label: const Text('New Booking'),
          ),
        ],
      ),
    );
  }
}
