import { spawn, spawnSync } from 'node:child_process';
import { projectRoot, projectPath } from '../config/paths.mjs';
const options = { stdio: 'inherit', cwd: projectRoot, windowsHide: true };
const children = [
  spawn(process.execPath, ['--watch', projectPath('server/index.mjs')], options),
  spawn(process.execPath, [projectPath('node_modules/vite/bin/vite.js')], options),
];
let stopping = false;
function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  children.forEach((c) => {
    if (process.platform === 'win32' && c.pid && c.exitCode === null) {
      spawnSync('taskkill', ['/PID', String(c.pid), '/T', '/F'], {
        stdio: 'ignore',
        windowsHide: true,
      });
    } else c.kill();
  });
  process.exitCode = code;
}
children.forEach((c) => {
  c.on('exit', (code) => stop(code ?? 0));
  c.on('error', (error) => {
    console.error(error.message);
    stop(1);
  });
});
process.on('SIGINT', () => stop());
process.on('SIGTERM', () => stop());
