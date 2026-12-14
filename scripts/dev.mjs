import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';

// Wrangler's asset binding needs a build directory even when Vite serves the UI.
if (!existsSync('dist/index.html')) {
  const build = spawn('npm', ['run', 'build'], { stdio: 'inherit' });
  const code = await new Promise(resolve => build.on('exit', resolve));
  if (code !== 0) process.exit(code ?? 1);
}
const children = [
  spawn('npm', ['run', 'dev:presence'], { stdio: 'inherit' }),
  spawn('npm', ['run', 'dev:ui', '--', ...process.argv.slice(2)], { stdio: 'inherit' }),
];
let stopping = false;
function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const child of children) child.kill('SIGTERM');
  process.exitCode = code;
}
process.on('SIGINT', () => stop());
process.on('SIGTERM', () => stop());
for (const child of children) {
  child.on('error', error => { console.error(error.message); stop(1); });
  child.on('exit', code => stop(code ?? 0));
}
