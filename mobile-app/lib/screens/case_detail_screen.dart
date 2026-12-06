// Case detail — one case with its patient, tests and billing
// (GET /api/v2/cases/:id). Real actions, all wired to the API:
//
//  * View / enter results for a test  -> ResultEntryScreen
//  * Pay Dues                         -> POST /cases/:id/pay-dues
//    (overpayment is rejected by the server and the message is shown)
//  * Verify                           -> POST /cases/:id/verify
//    (only shown when the user has the Verification permission; the
//    server rejects cases that are not fully resulted, and that
//    message is shown instead of a fake success)

import 'package:flutter/material.dart';

import '../api_client.dart';
import '../billing.dart';
import '../config.dart';
import '../models.dart';
import '../widgets/common.dart';
import 'results_screen.dart';

class CaseDetailScreen extends StatefulWidget {
  const CaseDetailScreen({
    super.key,
    required this.api,
    required this.caseId,
  });

  final ApiClient api;
  final String caseId; // database id or case_id — the API accepts both

  @override
  State<CaseDetailScreen> createState() => _CaseDetailScreenState();
}

class _CaseDetailScreenState extends State<CaseDetailScreen> {
  CaseItem? _case;
  String? _error;
  bool _loading = true;
  bool _acting = false;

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
      final c = await widget.api.getCase(widget.caseId);
      if (!mounted) return;
      setState(() {
        _case = c;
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
        _error = 'Failed to load case: $e';
        _loading = false;
      });
    }
  }

  Future<void> _payDues() async {
    final c = _case!;
    if (c.balance <= 0) {
      showMessage(context, 'This case has no outstanding balance.');
      return;
    }
    final amountController =
        TextEditingController(text: c.balance.toStringAsFixed(2));
    String mode = 'Cash';
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (context) => StatefulBuilder(
        builder: (context, setDialogState) => AlertDialog(
          title: const Text('Pay Dues'),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Text('Outstanding balance: ${formatMoney(c.balance)}'),
              const SizedBox(height: 12),
              TextField(
                controller: amountController,
                keyboardType:
                    const TextInputType.numberWithOptions(decimal: true),
                decoration: const InputDecoration(
                  labelText: 'Amount Received (Rs)',
                  border: OutlineInputBorder(),
                ),
              ),
              const SizedBox(height: 12),
              DropdownButtonFormField<String>(
                initialValue: mode,
                decoration: const InputDecoration(
                  labelText: 'Payment Mode',
                  border: OutlineInputBorder(),
                ),
                items: ApiConfig.paymentModes
                    .map((m) => DropdownMenuItem(value: m, child: Text(m)))
                    .toList(),
                onChanged: (v) {
                  if (v != null) setDialogState(() => mode = v);
                },
              ),
            ],
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.of(context).pop(false),
              child: const Text('Cancel'),
            ),
            ElevatedButton(
              onPressed: () => Navigator.of(context).pop(true),
              child: const Text('Record Payment'),
            ),
          ],
        ),
      ),
    );
    final amountText = amountController.text.trim();
    amountController.dispose();
    if (confirmed != true) return;
    final amount = double.tryParse(amountText);
    if (amount == null || amount <= 0) {
      if (mounted) {
        showMessage(context, 'Enter an amount greater than 0.', isError: true);
      }
      return;
    }
    if (amount > c.balance) {
      if (mounted) {
        showMessage(
          context,
          'Due Received (${amount.toStringAsFixed(2)}) cannot be more than the Balance (${c.balance.toStringAsFixed(2)}).',
          isError: true,
        );
      }
      return;
    }
    setState(() => _acting = true);
    try {
      final res =
          await widget.api.payDues(c.caseId, amount: amount, paymentMode: mode);
      if (!mounted) return;
      showMessage(context, res['message']?.toString() ?? 'Payment recorded.');
      await _load();
    } on ApiException catch (e) {
      if (mounted) showMessage(context, e.message, isError: true);
    } finally {
      if (mounted) setState(() => _acting = false);
    }
  }

  Future<void> _verify() async {
    final c = _case!;
    setState(() => _acting = true);
    try {
      final res = await widget.api.verifyCase(c.caseId);
      if (!mounted) return;
      showMessage(context, res['message']?.toString() ?? 'Case verified.');
      await _load();
    } on ApiException catch (e) {
      if (mounted) showMessage(context, e.message, isError: true);
    } finally {
      if (mounted) setState(() => _acting = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final user = widget.api.currentUser;
    if (_loading && _case == null) {
      return Scaffold(
        appBar: AppBar(title: Text('Case ${widget.caseId}')),
        body: const LoadingView(message: 'Loading case…'),
      );
    }
    if (_error != null && _case == null) {
      return Scaffold(
        appBar: AppBar(title: Text('Case ${widget.caseId}')),
        body: ErrorView(message: _error!, onRetry: _load),
      );
    }
    final c = _case!;
    final canEnterResults = user == null || user.canEnterResults;
    return Scaffold(
      appBar: AppBar(
        title: Text('Case ${c.caseId}'),
        actions: [
          IconButton(
            icon: const Icon(Icons.refresh),
            tooltip: 'Reload',
            onPressed: _acting ? null : _load,
          ),
        ],
      ),
      body: ListView(
        children: [
          SectionCard(
            title: 'Patient',
            child: Column(
              children: [
                Row(
                  children: [
                    Expanded(
                      child: Text(c.fullName,
                          style: const TextStyle(
                              fontSize: 18, fontWeight: FontWeight.bold,),),
                    ),
                    StatusChip(c.status),
                  ],
                ),
                const SizedBox(height: 8),
                InfoRow('MRN', c.mrn),
                InfoRow('Age / Gender', '${c.age} ${c.ageUnit} / ${c.gender}'),
                InfoRow('Phone', c.phone),
                if (c.whatsappNo != null) InfoRow('WhatsApp', c.whatsappNo!),
                if (c.cnic != null) InfoRow('CNIC', c.cnic!),
                if (c.email != null) InfoRow('Email', c.email!),
                if (c.address != null) InfoRow('Address', c.address!),
                if (c.collectionPoint != null)
                  InfoRow('Collection Point', c.collectionPoint!),
                if (c.panel != null) InfoRow('Panel', c.panel!),
                if (c.consultant != null) InfoRow('Consultant', c.consultant!),
                if (c.refBy != null) InfoRow('Referred By', c.refBy!),
                if (c.remarks != null) InfoRow('Remarks', c.remarks!),
                InfoRow('Verified', c.isVerified ? 'Yes' : 'No'),
                InfoRow('Printed', c.isPrinted ? 'Yes' : 'No'),
              ],
            ),
          ),
          SectionCard(
            title: 'Tests (${c.tests.length})',
            child: Column(
              children: c.tests.map((t) {
                return ListTile(
                  contentPadding: EdgeInsets.zero,
                  title: Text(t.testName),
                  subtitle: Text(
                    '${formatMoney(t.charges)}'
                    '${t.isUrgent ? ' • Urgent' : ''}'
                    '${t.resultValue != null ? ' • Result: ${t.resultValue}' : ''}',
                  ),
                  trailing: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      if (t.flag.isNotEmpty) FlagChip(t.flag),
                      const SizedBox(width: 6),
                      StatusChip(t.status),
                    ],
                  ),
                  onTap: canEnterResults
                      ? () async {
                          await Navigator.of(context).push(
                            MaterialPageRoute(
                              builder: (_) => ResultEntryScreen(
                                api: widget.api,
                                caseTestId: t.id,
                              ),
                            ),
                          );
                          await _load();
                        }
                      : null,
                );
              }).toList(),
            ),
          ),
          SectionCard(
            title: 'Billing',
            child: Column(
              children: [
                MoneyRow('Total', c.total),
                MoneyRow('Discount (${c.discountPercent.toStringAsFixed(0)}%)',
                    c.discountAmount,),
                MoneyRow('Net Bill', c.net, bold: true),
                MoneyRow('Paid', c.paid),
                MoneyRow('Due Paid', c.duePaid),
                MoneyRow('Balance', c.balance,
                    bold: true,
                    color: c.balance > 0 ? Colors.red : Colors.green,),
              ],
            ),
          ),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
            child: Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                ElevatedButton.icon(
                  onPressed: _acting || c.balance <= 0 ? null : _payDues,
                  icon: const Icon(Icons.payments),
                  label: const Text('Pay Dues'),
                ),
                if (user == null || user.canVerify)
                  OutlinedButton.icon(
                    onPressed: _acting ? null : _verify,
                    icon: const Icon(Icons.verified),
                    label: const Text('Verify Case'),
                  ),
              ],
            ),
          ),
          if (_acting)
            const Padding(
              padding: EdgeInsets.all(12),
              child: LinearProgressIndicator(),
            ),
          const SizedBox(height: 16),
        ],
      ),
    );
  }
}
