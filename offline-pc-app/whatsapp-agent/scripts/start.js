const { spawn } = require('child_process');
const path = require('path');

const electronBin = require('electron');
const args = ['.'];
if (process.platform === 'linux' && typeof process.getuid === 'function' && process.getuid() === 0) {
  args.unshift('--no-sandbox');
}

const child = spawn(electronBin, args, {
  cwd: path.join(__dirname, '..'),
  stdio: 'inherit',
});
child.on('exit', (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  process.exit(code ?? 0);
});
