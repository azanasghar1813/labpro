// Billing maths — must match the server exactly (backend
// src/routes/clinical.js computeBilling):
//   Net = Total - Discount;  Discount amount = Total x % / 100;
//   Balance = Net - Paid - Due Paid.
// Money is rounded to 2 decimal places at every step so the numbers the
// user sees always add up exactly. The server recomputes billing from the
// catalog prices and never trusts the client's totals; this copy exists
// only so the booking form can show a live preview before submitting.

/// Result of [computeBilling]. All amounts are in rupees (Rs).
class Billing {
  const Billing({
    required this.total,
    required this.discountPercent,
    required this.discountAmount,
    required this.net,
    required this.paid,
    required this.duePaid,
    required this.balance,
  });

  final double total;
  final double discountPercent;
  final double discountAmount;
  final double net;
  final double paid;
  final double duePaid;
  final double balance;
}

/// Round to 2 decimal places, same as the server's round2().
double round2(double n) => ((n + 1e-9) * 100).round() / 100;

/// Computes billing from a list of per-test charges, a discount percent
/// and the amount paid now. Discount percent is clamped to 0–100.
Billing computeBilling(
  List<double> testCharges,
  double discountPercent,
  double paid,
) {
  final total = round2(testCharges.fold(0.0, (a, c) => a + c));
  final pct = discountPercent.clamp(0.0, 100.0);
  final discountAmount = round2(total * pct / 100);
  final net = round2(total - discountAmount);
  final paidAmount = round2(paid);
  return Billing(
    total: total,
    discountPercent: pct,
    discountAmount: discountAmount,
    net: net,
    paid: paidAmount,
    duePaid: 0,
    balance: round2(net - paidAmount),
  );
}

/// Pakistani mobile validation, same rule as the server:
/// 03XX-XXXXXXX, with optional +92 / spaces / dashes.
bool isValidPhone(String phone) {
  return RegExp(r'^(\+92|0)3\d{2}[-\s]?\d{7}$').hasMatch(phone.trim());
}

/// Formats a rupee amount with 2 decimals, e.g. "Rs 810.00".
String formatMoney(num value) => 'Rs ${value.toDouble().toStringAsFixed(2)}';
