// Data models for the TayyahLab Pro API. The backend returns money as
// JSON strings (MySQL DECIMAL), so every numeric field is parsed leniently
// with [_asDouble] / [_asInt] instead of assuming a JSON number.

double _asDouble(dynamic v, [double fallback = 0]) {
  if (v == null) return fallback;
  if (v is num) return v.toDouble();
  return double.tryParse(v.toString()) ?? fallback;
}

int _asInt(dynamic v, [int fallback = 0]) {
  if (v == null) return fallback;
  if (v is num) return v.toInt();
  return int.tryParse(v.toString()) ?? fallback;
}

String _asString(dynamic v, [String fallback = '']) {
  if (v == null) return fallback;
  return v.toString();
}

/// Logged-in user, as returned by POST /api/v3/Auth/login.
class AuthUser {
  AuthUser({
    required this.id,
    required this.userid,
    required this.role,
    required this.permissions,
    this.labId,
    this.mrn,
    this.fullName,
  });

  factory AuthUser.fromJson(Map<String, dynamic> json) => AuthUser(
        id: _asInt(json['id']),
        userid: _asString(json['userid']),
        role: _asString(json['role']),
        labId: json['labId'] == null ? null : _asInt(json['labId']),
        mrn: json['mrn']?.toString(),
        fullName: json['fullName']?.toString(),
        permissions: (json['permissions'] as List? ?? [])
            .map((p) => p.toString())
            .toList(),
      );

  final int id;
  final String userid;
  final String role;
  final int? labId;
  final String? mrn;
  final String? fullName;
  final List<String> permissions;

  bool get canBook => permissions.contains('Reception');
  bool get canEnterResults => permissions.contains('Result Entry');
  bool get canVerify => permissions.contains('Verification');
  bool get canSearch => permissions.contains('Search');
}

/// Dashboard counters from GET /api/v2/dashboard/summary.
class DashboardSummary {
  DashboardSummary({
    required this.totalPatientsServed,
    required this.todayPatients,
    required this.todaySamples,
    required this.completedSamples,
    required this.pendingSamples,
  });

  factory DashboardSummary.fromJson(Map<String, dynamic> json) =>
      DashboardSummary(
        totalPatientsServed: _asInt(json['totalPatientsServed']),
        todayPatients: _asInt(json['todayPatients']),
        todaySamples: _asInt(json['todaySamples']),
        completedSamples: _asInt(json['completedSamples']),
        pendingSamples: _asInt(json['pendingSamples']),
      );

  final int totalPatientsServed;
  final int todayPatients;
  final int todaySamples;
  final int completedSamples;
  final int pendingSamples;
}

/// One desktop agent's status from GET /api/v2/agents/status.
/// The backend probes the agent's local HTTP endpoint; when the agent is
/// not running it answers `{installed: false}` — the app shows exactly
/// that ("Not installed") and never invents a "connected" state.
class AgentInfo {
  AgentInfo({required this.installed, this.version, this.detail});

  factory AgentInfo.fromJson(Map<String, dynamic> json) => AgentInfo(
        installed: json['installed'] == true,
        version: json['version']?.toString(),
        detail: json['status']?.toString() ?? json['message']?.toString(),
      );

  final bool installed;
  final String? version;
  final String? detail;
}

class AgentStatus {
  AgentStatus({required this.whatsapp, required this.printing});

  factory AgentStatus.fromJson(Map<String, dynamic> json) => AgentStatus(
        whatsapp: AgentInfo.fromJson(
          (json['whatsapp'] as Map?)?.cast<String, dynamic>() ?? {},
        ),
        printing: AgentInfo.fromJson(
          (json['printing'] as Map?)?.cast<String, dynamic>() ?? {},
        ),
      );

  final AgentInfo whatsapp;
  final AgentInfo printing;
}

/// One test on a case (from the Search / case-detail responses).
class CaseTest {
  CaseTest({
    required this.id,
    required this.testId,
    required this.testName,
    required this.pattern,
    required this.charges,
    required this.discount,
    required this.net,
    required this.status,
    this.resultValue,
    this.flag = '',
    this.isUrgent = false,
    this.isCollected = true,
  });

  factory CaseTest.fromJson(Map<String, dynamic> json) => CaseTest(
        id: _asInt(json['id']),
        testId: _asInt(json['test_id']),
        testName: _asString(json['test_name']),
        pattern: _asString(json['pattern']),
        charges: _asDouble(json['charges']),
        discount: _asDouble(json['discount']),
        net: _asDouble(json['net']),
        status: _asString(json['status']),
        resultValue: json['result_value']?.toString(),
        flag: _asString(json['flag']),
        isUrgent: json['is_urgent'] == 1 || json['is_urgent'] == true,
        isCollected: json['is_collected'] == 1 || json['is_collected'] == true,
      );

  final int id; // case_test id — used for the parameters / results APIs
  final int testId;
  final String testName;
  final String pattern; // 'Collection' (multi-parameter) or 'Single'
  final double charges;
  final double discount;
  final double net;
  final String status;
  final String? resultValue;
  final String flag;
  final bool isUrgent;
  final bool isCollected;
}

/// A case row, as returned by GET /api/v2/cases (list) and
/// GET /api/v2/cases/:id (detail). Detail responses carry the same fields
/// plus the patient's full details.
class CaseItem {
  CaseItem({
    required this.id,
    required this.caseId,
    required this.status,
    required this.total,
    required this.discountPercent,
    required this.discountAmount,
    required this.net,
    required this.paid,
    required this.duePaid,
    required this.balance,
    required this.patientId,
    required this.mrn,
    required this.fullName,
    required this.phone,
    required this.age,
    required this.ageUnit,
    required this.gender,
    required this.tests,
    this.createdAt,
    this.dueAt,
    this.whatsappNo,
    this.cnic,
    this.email,
    this.address,
    this.collectionPoint,
    this.panel,
    this.consultant,
    this.isPrinted = false,
    this.isVerified = false,
    this.remarks,
    this.refBy,
  });

  factory CaseItem.fromJson(Map<String, dynamic> json) => CaseItem(
        id: _asInt(json['id']),
        caseId: _asString(json['case_id']),
        status: _asString(json['status']),
        total: _asDouble(json['total']),
        discountPercent: _asDouble(json['discount_percent']),
        discountAmount: _asDouble(json['discount_amount']),
        net: _asDouble(json['net']),
        paid: _asDouble(json['paid']),
        duePaid: _asDouble(json['due_paid']),
        balance: _asDouble(json['balance']),
        patientId: _asInt(json['patient_id']),
        mrn: _asString(json['mrn']),
        fullName: _asString(json['full_name']),
        phone: _asString(json['phone']),
        age: _asInt(json['age']),
        ageUnit: _asString(json['age_unit'], 'Y'),
        gender: _asString(json['gender']),
        tests: (json['tests'] as List? ?? [])
            .map((t) => CaseTest.fromJson((t as Map).cast<String, dynamic>()))
            .toList(),
        createdAt: json['created_at']?.toString(),
        dueAt: json['due_at']?.toString(),
        whatsappNo: json['whatsapp_no']?.toString(),
        cnic: json['cnic']?.toString(),
        email: json['email']?.toString(),
        address: json['address']?.toString(),
        collectionPoint: json['collection_point']?.toString(),
        panel: json['panel']?.toString(),
        consultant: json['consultant']?.toString(),
        isPrinted: json['is_printed'] == 1 || json['is_printed'] == true,
        isVerified: json['is_verified'] == 1 || json['is_verified'] == true,
        remarks: json['remarks']?.toString(),
        refBy: json['ref_by']?.toString(),
      );

  final int id;
  final String caseId;
  final String status; // PENDING | READY | VERIFIED | PRINTED | CANCELLED
  final double total;
  final double discountPercent;
  final double discountAmount;
  final double net;
  final double paid;
  final double duePaid;
  final double balance;
  final int patientId;
  final String mrn;
  final String fullName;
  final String phone;
  final int age;
  final String ageUnit;
  final String gender;
  final List<CaseTest> tests;
  final String? createdAt;
  final String? dueAt;
  final String? whatsappNo;
  final String? cnic;
  final String? email;
  final String? address;
  final String? collectionPoint;
  final String? panel;
  final String? consultant;
  final bool isPrinted;
  final bool isVerified;
  final String? remarks;
  final String? refBy;
}

/// One row of GET /api/v2/search/quick (patient + their latest case).
class QuickSearchResult {
  QuickSearchResult({
    required this.patientId,
    required this.mrn,
    required this.fullName,
    required this.phone,
    this.caseDbId,
    this.caseId,
    this.status,
    this.total,
    this.balance,
    this.createdAt,
  });

  factory QuickSearchResult.fromJson(Map<String, dynamic> json) =>
      QuickSearchResult(
        patientId: _asInt(json['patient_id']),
        mrn: _asString(json['mrn']),
        fullName: _asString(json['full_name']),
        phone: _asString(json['phone']),
        caseDbId:
            json['case_db_id'] == null ? null : _asInt(json['case_db_id']),
        caseId: json['case_id']?.toString(),
        status: json['status']?.toString(),
        total: json['total'] == null ? null : _asDouble(json['total']),
        balance: json['balance'] == null ? null : _asDouble(json['balance']),
        createdAt: json['created_at']?.toString(),
      );

  final int patientId;
  final String mrn;
  final String fullName;
  final String phone;
  final int? caseDbId;
  final String? caseId;
  final String? status;
  final double? total;
  final double? balance;
  final String? createdAt;
}

/// A catalog test from GET /api/v2/tests/search.
class CatalogTest {
  CatalogTest({
    required this.id,
    required this.name,
    required this.price,
    required this.pattern,
    this.specimen,
    this.department,
  });

  factory CatalogTest.fromJson(Map<String, dynamic> json) => CatalogTest(
        id: _asInt(json['id']),
        name: _asString(json['name']),
        price: _asDouble(json['price']),
        pattern: _asString(json['pattern']),
        specimen: json['specimen']?.toString(),
        department: json['department']?.toString(),
      );

  final int id;
  final String name;
  final double price;
  final String pattern;
  final String? specimen;
  final String? department;
}

/// A test package from GET /api/v2/tests/search (booking one adds all
/// its tests, same as the web app).
class CatalogPackage {
  CatalogPackage({
    required this.id,
    required this.name,
    required this.totalPrice,
    required this.tests,
  });

  factory CatalogPackage.fromJson(Map<String, dynamic> json) => CatalogPackage(
        id: _asInt(json['id']),
        name: _asString(json['name']),
        totalPrice: _asDouble(json['totalPrice']),
        tests: (json['tests'] as List? ?? [])
            .map(
              (t) => CatalogTest.fromJson((t as Map).cast<String, dynamic>()),
            )
            .toList(),
      );

  final int id;
  final String name;
  final double totalPrice;
  final List<CatalogTest> tests;
}

/// Reference data for the booking form, from GET /api/v2/lookups.
class LookupItem {
  LookupItem({required this.id, required this.name});

  factory LookupItem.fromJson(Map<String, dynamic> json) => LookupItem(
        id: _asInt(json['id']),
        name: _asString(json['name']),
      );

  final int id;
  final String name;
}

class Lookups {
  Lookups({
    this.panelRates = const {},
    required this.collectionPoints,
    required this.panels,
    required this.consultants,
  });

  factory Lookups.fromJson(Map<String, dynamic> json) => Lookups(
        panelRates: {
          for (final r in (json['panelRates'] as List? ?? []))
            "${r['panel_id']}:${r['test_id']}": _asDouble(r['price']),
        },
        collectionPoints: (json['collectionPoints'] as List? ?? [])
            .map((e) => LookupItem.fromJson((e as Map).cast<String, dynamic>()))
            .toList(),
        panels: (json['panels'] as List? ?? [])
            .map((e) => LookupItem.fromJson((e as Map).cast<String, dynamic>()))
            .toList(),
        consultants: (json['consultants'] as List? ?? [])
            .map((e) => LookupItem.fromJson((e as Map).cast<String, dynamic>()))
            .toList(),
      );

  final List<LookupItem> collectionPoints;
  final Map<String, double> panelRates;
  final List<LookupItem> panels;
  final List<LookupItem> consultants;
}

/// One saved parameter of a Collection-pattern test, from
/// GET /api/v2/case-tests/:id/parameters. `resultValue` is null until a
/// result is entered; `flag` is '' in range, LOW / HIGH / CRITICAL_LOW /
/// CRITICAL_HIGH otherwise (computed server-side).
class ResultParameter {
  ResultParameter({
    required this.id,
    required this.name,
    required this.units,
    required this.refMin,
    required this.refMax,
    required this.minCritical,
    required this.maxCritical,
    this.resultValue,
    this.flag,
    this.comments,
  });

  factory ResultParameter.fromJson(Map<String, dynamic> json) =>
      ResultParameter(
        id: _asInt(json['id']),
        name: _asString(json['name']),
        units: _asString(json['units']),
        refMin: json['ref_min']?.toString(),
        refMax: json['ref_max']?.toString(),
        minCritical: json['min_critical']?.toString(),
        maxCritical: json['max_critical']?.toString(),
        resultValue: json['result_value']?.toString(),
        flag: json['flag']?.toString(),
        comments: json['comments']?.toString(),
      );

  final int id; // sub_test id — sent back as subTestId when saving
  final String name;
  final String units;
  final String? refMin;
  final String? refMax;
  final String? minCritical;
  final String? maxCritical;
  final String? resultValue;
  final String? flag;
  final String? comments;

  bool get hasResult => resultValue != null && resultValue!.trim().isNotEmpty;

  /// Human-readable reference range, e.g. "4.0 – 11.0 x10^3/uL".
  String get rangeText {
    final range = [
      if (refMin != null) refMin,
      if (refMax != null) refMax,
    ].join(' – ');
    if (range.isEmpty) return units.isEmpty ? '—' : units;
    return units.isEmpty ? range : '$range $units';
  }
}

/// A case-test with its parameters, from
/// GET /api/v2/case-tests/:id/parameters.
class CaseTestDetail {
  CaseTestDetail({
    required this.id,
    required this.caseId,
    required this.testName,
    required this.pattern,
    required this.status,
    required this.patientName,
    required this.mrn,
    required this.age,
    required this.ageUnit,
    required this.gender,
    required this.parameters,
    this.resultValue,
    this.flag,
    this.refMin,
    this.refMax,
    this.refUnits,
  });

  factory CaseTestDetail.fromJson(Map<String, dynamic> json) {
    final ct = (json['caseTest'] as Map?)?.cast<String, dynamic>() ?? {};
    return CaseTestDetail(
      id: _asInt(ct['id']),
      caseId: _asString(ct['case_code']),
      testName: _asString(ct['test_name']),
      pattern: _asString(ct['pattern']),
      status: _asString(ct['status']),
      patientName: _asString(ct['full_name']),
      mrn: _asString(ct['mrn']),
      age: _asInt(ct['age']),
      ageUnit: _asString(ct['age_unit'], 'Y'),
      gender: _asString(ct['gender']),
      resultValue: ct['result_value']?.toString(),
      flag: ct['flag']?.toString(),
      refMin: ct['ref_min']?.toString(),
      refMax: ct['ref_max']?.toString(),
      refUnits: ct['ref_units']?.toString(),
      parameters: (json['parameters'] as List? ?? [])
          .map(
            (p) => ResultParameter.fromJson((p as Map).cast<String, dynamic>()),
          )
          .toList(),
    );
  }

  final int id;
  final String caseId;
  final String testName;
  final String pattern; // 'Collection' or 'Single'
  final String status;
  final String patientName;
  final String mrn;
  final int age;
  final String ageUnit;
  final String gender;
  final String? resultValue; // Single-pattern tests only
  final String? flag;
  final String? refMin;
  final String? refMax;
  final String? refUnits;
  final List<ResultParameter> parameters; // Collection-pattern tests only
}

/// One critical result row from GET /api/v2/critical.
class CriticalRow {
  CriticalRow({
    required this.parameter,
    required this.resultValue,
    required this.flag,
    required this.testName,
    required this.caseId,
    required this.patientName,
    this.units,
    this.refMin,
    this.refMax,
  });

  factory CriticalRow.fromJson(Map<String, dynamic> json) => CriticalRow(
        parameter: _asString(json['parameter']),
        resultValue: _asString(json['result_value']),
        flag: _asString(json['flag']),
        testName: _asString(json['test_name']),
        caseId: _asString(json['case_id']),
        patientName: _asString(json['full_name']),
        units: json['units']?.toString(),
        refMin: json['ref_min']?.toString(),
        refMax: json['ref_max']?.toString(),
      );

  final String parameter;
  final String resultValue;
  final String flag;
  final String testName;
  final String caseId;
  final String patientName;
  final String? units;
  final String? refMin;
  final String? refMax;
}
