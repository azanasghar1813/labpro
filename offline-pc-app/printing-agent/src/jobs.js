// Print-job store: every job the agent accepts is recorded in
// <jobsDir>/jobs.json and its rendered output in <jobsDir>/<jobId>.pdf.
// A job is only ever reported as successful when its output file exists.
const fs = require('fs');
const path = require('path');

class JobStore {
  constructor(jobsDir) {
    this.dir = jobsDir;
    fs.mkdirSync(this.dir, { recursive: true });
    this.file = path.join(this.dir, 'jobs.json');
    this.jobs = [];
    try {
      if (fs.existsSync(this.file)) this.jobs = JSON.parse(fs.readFileSync(this.file, 'utf8'));
    } catch { this.jobs = []; }
  }

  save() {
    const tmp = `${this.file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.jobs, null, 2));
    fs.renameSync(tmp, this.file);
  }

  add(job) {
    this.jobs.unshift(job);
    this.jobs = this.jobs.slice(0, 200);
    this.save();
    return job;
  }

  update(jobId, patch) {
    const job = this.jobs.find((j) => j.id === jobId);
    if (job) { Object.assign(job, patch); this.save(); }
    return job;
  }

  list(limit = 50) {
    return this.jobs.slice(0, limit);
  }

  get(jobId) {
    return this.jobs.find((j) => j.id === jobId) || null;
  }
}

function newJobId() {
  return `job-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

module.exports = { JobStore, newJobId };
