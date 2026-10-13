import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { projectPath, projectRoot } from '../config/paths.mjs';
const name = new Date().toISOString().replace(/[:.]/g, '-');
const dir = projectPath(`backups/${name}/`);
fs.mkdirSync(dir, { recursive: true });
const output = fs.createWriteStream(path.join(dir, 'database.sql'));
const native = process.env.MYSQL_BACKUP_MODE === 'native';
const command = native ? process.env.MYSQL_DUMP_PATH || 'mysqldump' : 'docker';
const args = native
  ? [
      '--protocol=TCP',
      '--host=' + (process.env.MYSQL_HOST || '127.0.0.1'),
      '--port=' + (process.env.MYSQL_PORT || '3306'),
      '--user=' + process.env.MYSQL_USER,
      '--single-transaction',
      '--no-tablespaces',
      '--set-gtid-purged=OFF',
      '--skip-triggers',
      '--column-statistics=0',
      process.env.MYSQL_DATABASE,
    ]
  : [
      'compose',
      '--env-file',
      '.env.mysql',
      'exec',
      '-T',
      'db',
      'sh',
      '-c',
      'MYSQL_PWD="$MYSQL_PASSWORD" mysqldump -u "$MYSQL_USER" --single-transaction --no-tablespaces --set-gtid-purged=OFF "$MYSQL_DATABASE"',
    ];
const proc = spawn(command, args, {
  cwd: projectRoot,
  windowsHide: true,
  stdio: ['ignore', 'pipe', 'inherit'],
  env: native ? { ...process.env, MYSQL_PWD: process.env.MYSQL_PASSWORD } : process.env,
});
try {
  await Promise.all([
    pipeline(proc.stdout, output),
    new Promise((resolve, reject) => {
      proc.once('error', reject);
      proc.once('exit', (code) =>
        code === 0 ? resolve() : reject(new Error(`mysqldump failed (${code})`)),
      );
    }),
  ]);
  if (fs.existsSync(projectPath('uploads/')))
    await fs.promises.cp(projectPath('uploads/'), path.join(dir, 'uploads'), { recursive: true });
  console.log(`Резервная копия: ${dir}`);
} catch (error) {
  output.destroy();
  proc.kill();
  console.error('Копия не завершена; не используйте её для восстановления.');
  throw error;
}
