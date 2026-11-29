// Login screen — same JWT auth as the web app.
//
// POST /api/v3/Auth/login with {userid, password, labname, machineName,
// loginType}. All five login types are offered; Lab and Patient are real
// logins, while Reference / Panel / Support have no accounts in this
// system and the server answers 401 with a clear reason, which is shown
// here verbatim. The JWT is stored in secure storage by [ApiClient].
//
// The API base URL is editable here (saved on the device) so the app can
// point at a deployed backend without a rebuild.

import 'package:flutter/material.dart';

import '../api_client.dart';
import '../config.dart';
import 'home_screen.dart';

class LoginScreen extends StatefulWidget {
  const LoginScreen({super.key, required this.api});

  final ApiClient api;

  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  final _formKey = GlobalKey<FormState>();
  final _useridController = TextEditingController();
  final _passwordController = TextEditingController();
  late final TextEditingController _baseUrlController;
  String _loginType = 'Lab';
  bool _obscurePassword = true;
  bool _busy = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _baseUrlController = TextEditingController(text: widget.api.baseUrl);
  }

  @override
  void dispose() {
    _useridController.dispose();
    _passwordController.dispose();
    _baseUrlController.dispose();
    super.dispose();
  }

  Future<void> _signIn() async {
    if (!_formKey.currentState!.validate()) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await widget.api.setBaseUrl(_baseUrlController.text);
      await widget.api.login(
        userid: _useridController.text,
        password: _passwordController.text,
        loginType: _loginType,
      );
      if (!mounted) return;
      Navigator.of(context).pushReplacement(
        MaterialPageRoute(builder: (_) => HomeScreen(api: widget.api)),
      );
    } on ApiException catch (e) {
      setState(() => _error = e.message);
    } catch (_) {
      setState(() => _error =
          'Something went wrong. Please check the API address and try again.',);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final isPatient = _loginType == 'Patient';
    return Scaffold(
      body: SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(24),
          child: Form(
            key: _formKey,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const SizedBox(height: 32),
                const Icon(Icons.local_hospital,
                    size: 64, color: Color(0xFF0F766E),),
                const SizedBox(height: 12),
                const Text(
                  ApiConfig.appTitle,
                  textAlign: TextAlign.center,
                  style: TextStyle(fontSize: 28, fontWeight: FontWeight.bold),
                ),
                const Text(
                  ApiConfig.labName,
                  textAlign: TextAlign.center,
                  style: TextStyle(fontSize: 16, color: Colors.grey),
                ),
                const SizedBox(height: 32),
                DropdownButtonFormField<String>(
                  initialValue: _loginType,
                  decoration: const InputDecoration(
                    labelText: 'Login Type',
                    border: OutlineInputBorder(),
                  ),
                  items: ApiConfig.loginTypes
                      .map((t) => DropdownMenuItem(value: t, child: Text(t)))
                      .toList(),
                  onChanged: (value) {
                    if (value != null) {
                      setState(() => _loginType = value);
                    }
                  },
                ),
                const SizedBox(height: 16),
                TextFormField(
                  controller: _useridController,
                  decoration: InputDecoration(
                    labelText: isPatient ? 'Patient Number' : 'User ID',
                    hintText: isPatient ? 'e.g. 4055935' : 'e.g. demo demo',
                    border: const OutlineInputBorder(),
                    prefixIcon: const Icon(Icons.person),
                  ),
                  textInputAction: TextInputAction.next,
                  validator: (v) => (v == null || v.trim().isEmpty)
                      ? 'User ID is required.'
                      : null,
                ),
                const SizedBox(height: 16),
                TextFormField(
                  controller: _passwordController,
                  obscureText: _obscurePassword,
                  decoration: InputDecoration(
                    labelText: isPatient ? 'Patient Password' : 'Password',
                    border: const OutlineInputBorder(),
                    prefixIcon: const Icon(Icons.lock),
                    suffixIcon: IconButton(
                      icon: Icon(_obscurePassword
                          ? Icons.visibility
                          : Icons.visibility_off,),
                      onPressed: () =>
                          setState(() => _obscurePassword = !_obscurePassword),
                    ),
                  ),
                  textInputAction: TextInputAction.done,
                  onFieldSubmitted: (_) => _signIn(),
                  validator: (v) =>
                      (v == null || v.isEmpty) ? 'Password is required.' : null,
                ),
                const SizedBox(height: 16),
                TextFormField(
                  controller: _baseUrlController,
                  decoration: const InputDecoration(
                    labelText: 'API Base URL',
                    hintText: 'http://localhost:4000',
                    border: OutlineInputBorder(),
                    prefixIcon: Icon(Icons.link),
                    helperText:
                        'Backend address. Change it to point the app at a deployed server.',
                  ),
                  keyboardType: TextInputType.url,
                  validator: (v) {
                    final text = (v ?? '').trim();
                    if (text.isEmpty) return 'API Base URL is required.';
                    final uri = Uri.tryParse(text);
                    if (uri == null || !uri.hasScheme) {
                      return 'Enter a valid URL, e.g. http://localhost:4000';
                    }
                    return null;
                  },
                ),
                if (_error != null) ...[
                  const SizedBox(height: 16),
                  Container(
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(
                      color: Colors.red.shade50,
                      border: Border.all(color: Colors.red.shade200),
                      borderRadius: BorderRadius.circular(8),
                    ),
                    child: Text(_error!,
                        style: TextStyle(color: Colors.red.shade800),),
                  ),
                ],
                const SizedBox(height: 24),
                ElevatedButton(
                  onPressed: _busy ? null : _signIn,
                  style: ElevatedButton.styleFrom(
                    padding: const EdgeInsets.symmetric(vertical: 14),
                  ),
                  child: _busy
                      ? const SizedBox(
                          height: 20,
                          width: 20,
                          child: CircularProgressIndicator(strokeWidth: 2),
                        )
                      : const Text('Sign In', style: TextStyle(fontSize: 16)),
                ),
                const SizedBox(height: 16),
                const Text(
                  'Lab demo login: demo demo / demo123 (Admin)\n'
                  'Reception login: demo1122 / demo123',
                  textAlign: TextAlign.center,
                  style: TextStyle(color: Colors.grey, fontSize: 12),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
