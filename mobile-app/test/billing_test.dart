// Unit tests for the billing maths — the same numbers the web app uses
// (Phase 1 verification: CBC 900, 10% discount, paid 810 -> 900/90/810/810/0;
// second case 900/0/900/400/500). The server recomputes billing from
// catalog prices; these tests pin the mobile preview to the same formulas.

import 'package:flutter_test/flutter_test.dart';
import 'package:tayyahlab_pro/billing.dart';

void main() {
  group('computeBilling', () {
    test('CBC 900, 10% discount, paid 810 -> 900/90/810/810/0', () {
      final b = computeBilling([900], 10, 810);
      expect(b.total, 900);
      expect(b.discountPercent, 10);
      expect(b.discountAmount, 90);
      expect(b.net, 810);
      expect(b.paid, 810);
      expect(b.balance, 0);
    });

    test('CBC 900, no discount, paid 400 -> 900/0/900/400/500', () {
      final b = computeBilling([900], 0, 400);
      expect(b.total, 900);
      expect(b.discountAmount, 0);
      expect(b.net, 900);
      expect(b.paid, 400);
      expect(b.balance, 500);
    });

    test('multiple tests add up; discount is a percent of the total', () {
      final b = computeBilling([900, 400], 10, 0);
      expect(b.total, 1300);
      expect(b.discountAmount, 130);
      expect(b.net, 1170);
      expect(b.balance, 1170);
    });

    test('no tests -> all zeros', () {
      final b = computeBilling([], 10, 0);
      expect(b.total, 0);
      expect(b.discountAmount, 0);
      expect(b.net, 0);
      expect(b.balance, 0);
    });

    test('discount percent is clamped to 0–100', () {
      expect(computeBilling([1000], 150, 0).discountAmount, 1000);
      expect(computeBilling([1000], 150, 0).net, 0);
      expect(computeBilling([1000], -5, 0).discountAmount, 0);
      expect(computeBilling([1000], -5, 0).net, 1000);
    });

    test('amounts round to 2 decimals', () {
      final b = computeBilling([333.33], 10, 0);
      expect(b.discountAmount, 33.33);
      expect(b.net, 300.0);
    });
  });

  group('isValidPhone', () {
    test('accepts 03XX-XXXXXXX with optional +92 / spaces / dashes', () {
      expect(isValidPhone('0300-0000001'), isTrue);
      expect(isValidPhone('03000000001'), isTrue);
      expect(isValidPhone('+923000000001'), isTrue);
      expect(isValidPhone('0300 0000001'), isTrue);
    });

    test('rejects bad numbers', () {
      expect(isValidPhone(''), isFalse);
      expect(isValidPhone('12345'), isFalse);
      expect(isValidPhone('0200-0000001'), isFalse);
      expect(isValidPhone('0300-000001'), isFalse);
    });
  });

  group('formatMoney', () {
    test('formats with Rs and 2 decimals', () {
      expect(formatMoney(810), 'Rs 810.00');
      expect(formatMoney(0), 'Rs 0.00');
    });
  });
}
