// Dashboard — overview counters from GET /api/v2/dashboard/summary plus
// the two desktop-agent statuses from GET /api/v2/agents/status.
//
// Agent states are reported honestly: the backend probes the WhatsApp
// agent (127.0.0.1:3001) and the Printing agent (localhost:59160); when an
// agent is not running the card says "Not installed" and offers no fake
// "connected" state and no dead action button.

import 'package:flutter/material.dart';

import '../api_client.dart';
import '../models.dart';
import '../widgets/common.dart';
import 'search_screen.dart';
import 'worklist_screen.dart';

class DashboardScreen extends StatefulWidget {
  const DashboardScreen({super.key, required this.api});

  final ApiClient api;

  @override
  State<DashboardScreen> createState() => _DashboardScreenState();
}

class _DashboardScreenState extends State<DashboardScreen> {
  DashboardSummary? _summary;
  AgentStatus? _agents;
  String? _error;
  bool _loading = true;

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
      final summary = await widget.api.dashboardSummary();
      AgentStatus? agents;
      try {
        agents = await widget.api.agentStatus();
      } catch (_) {
        agents = null;
      }
      if (!mounted) return;
      setState(() {
        _summary = summary;
        _agents = agents;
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
        _error = 'Failed to load dashboard: $e';
        _loading = false;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_loading && _summary == null) {
      return const LoadingView(message: 'Loading dashboard…');
    }
    if (_error != null && _summary == null) {
      return ErrorView(message: _error!, onRetry: _load);
    }
    final s = _summary!;
    return RefreshIndicator(
      onRefresh: _load,
      child: ListView(
        padding: const EdgeInsets.all(12),
        children: [
          TextField(
            readOnly: true,
            decoration: const InputDecoration(
              hintText: 'Search patient, MRN or case ID…',
              prefixIcon: Icon(Icons.search),
              border: OutlineInputBorder(),
            ),
            onTap: () {
              Navigator.of(context).push(
                MaterialPageRoute(
                    builder: (_) => SearchScreen(api: widget.api),),
              );
            },
          ),
          const SizedBox(height: 12),
          if (_error != null)
            Container(
              padding: const EdgeInsets.all(12),
              margin: const EdgeInsets.only(bottom: 12),
              decoration: BoxDecoration(
                color: Colors.red.shade50,
                borderRadius: BorderRadius.circular(8),
              ),
              child: Text(_error!),
            ),
          LayoutBuilder(
            builder: (context, constraints) {
              final cols = constraints.maxWidth >= 900 ? 4 : 2;
              final ratio = constraints.maxWidth >= 900 ? 1.9 : 1.4;
              return GridView.count(
                crossAxisCount: cols,
                shrinkWrap: true,
                physics: const NeverScrollableScrollPhysics(),
                mainAxisSpacing: 8,
                crossAxisSpacing: 8,
                childAspectRatio: ratio,
                children: [
              _CounterCard(
                label: "Today's Patients",
                value: s.todayPatients,
                icon: Icons.people,
                color: Colors.teal,
              ),
              _CounterCard(
                label: "Today's Samples",
                value: s.todaySamples,
                icon: Icons.science,
                color: Colors.blue,
              ),
              _CounterCard(
                label: 'Completed Samples',
                value: s.completedSamples,
                icon: Icons.check_circle,
                color: Colors.green,
              ),
              _CounterCard(
                label: 'Pending Samples',
                value: s.pendingSamples,
                icon: Icons.hourglass_empty,
                color: Colors.orange,
              ),
              _CounterCard(
                label: 'Total Patients Served',
                value: s.totalPatientsServed,
                icon: Icons.groups,
                color: Colors.purple,
              ),
            ],
          );
            },
          ),
          const SizedBox(height: 16),
          const Text('Desktop Agents',
              style: TextStyle(fontSize: 18, fontWeight: FontWeight.bold),),
          const SizedBox(height: 8),
          if (_agents == null)
            const Card(
              child: ListTile(
                leading: Icon(Icons.devices),
                title: Text('Agent status unavailable'),
                subtitle: Text('Could not load the agent status.'),
              ),
            )
          else ...[
            _AgentCard(
              title: 'WhatsApp Agent',
              subtitle: 'Sends slips and reports on WhatsApp',
              agent: _agents!.whatsapp,
            ),
            _AgentCard(
              title: 'Printing Agent',
              subtitle: 'Prints slips and barcodes (port 59160)',
              agent: _agents!.printing,
            ),
          ],
          const SizedBox(height: 16),
          const Text('Quick Links',
              style: TextStyle(fontSize: 18, fontWeight: FontWeight.bold),),
          const SizedBox(height: 8),
          Card(
            child: Column(
              children: [
                ListTile(
                  leading: const Icon(Icons.list_alt),
                  title: const Text('Worklist'),
                  subtitle: const Text(
                      'All cases with Pending / Verification / Ready status',),
                  trailing: const Icon(Icons.chevron_right),
                  onTap: () {
                    Navigator.of(context).push(
                      MaterialPageRoute(
                        builder: (_) => WorklistScreen(api: widget.api),
                      ),
                    );
                  },
                ),
                const Divider(height: 1),
                ListTile(
                  leading: const Icon(Icons.warning_amber),
                  title: const Text('Critical Results'),
                  subtitle:
                      const Text('Saved results outside their reference range'),
                  trailing: const Icon(Icons.chevron_right),
                  onTap: () {
                    Navigator.of(context).push(
                      MaterialPageRoute(
                        builder: (_) => CriticalScreen(api: widget.api),
                      ),
                    );
                  },
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _CounterCard extends StatelessWidget {
  const _CounterCard({
    required this.label,
    required this.value,
    required this.icon,
    required this.color,
  });

  final String label;
  final int value;
  final IconData icon;
  final Color color;

  @override
  Widget build(BuildContext context) {
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            Icon(icon, color: color),
            const SizedBox(height: 6),
            Text('$value',
                style:
                    const TextStyle(fontSize: 24, fontWeight: FontWeight.bold),),
            Text(
              label,
              maxLines: 2,
              overflow: TextOverflow.ellipsis,
              style: const TextStyle(color: Colors.grey),
            ),
          ],
        ),
      ),
    );
  }
}

class _AgentCard extends StatelessWidget {
  const _AgentCard({
    required this.title,
    required this.subtitle,
    required this.agent,
  });

  final String title;
  final String subtitle;
  final AgentInfo agent;

  @override
  Widget build(BuildContext context) {
    return Card(
      child: ListTile(
        leading: Icon(
          agent.installed ? Icons.check_circle : Icons.cancel,
          color: agent.installed ? Colors.green : Colors.grey,
          size: 32,
        ),
        title: Text(title),
        subtitle: Text(subtitle),
        trailing: Chip(
          label: Text(
            agent.installed
                ? 'Installed${agent.version != null ? ' • ${agent.version}' : ''}'
                : 'Not installed',
            style: const TextStyle(fontSize: 12),
          ),
          backgroundColor:
              agent.installed ? Colors.green.shade100 : Colors.grey.shade200,
        ),
      ),
    );
  }
}
