import fs from 'node:fs';
import { randomBytes } from 'node:crypto';
import { parseEnv } from 'node:util';
import mysql from 'mysql2/promise';
import { projectPath } from '../config/paths.mjs';

// Administrator credentials are used only here, never copied to the application's environment.
const adminFile = projectPath('.env.mysql.admin');
const appFile = projectPath('.env.mysql');
let admin, verification;
try {
  if (!fs.existsSync(adminFile)) throw new Error('Сначала заполните .env.mysql.admin.');
  const credentials = parseEnv(fs.readFileSync(adminFile, 'utf8'));
  const settings = fs.existsSync(appFile) ? parseEnv(fs.readFileSync(appFile, 'utf8')) : {};
  const host = credentials.MYSQL_ADMIN_HOST || '127.0.0.1';
  const port = Number(credentials.MYSQL_ADMIN_PORT || 3306);
  const database = settings.MYSQL_DATABASE || 'music_vmeste';
  const user = settings.MYSQL_USER || 'music';
  if (!['127.0.0.1', 'localhost', '::1'].includes(host))
    throw new Error('Этот скрипт настраивает только локальный MySQL.');
  if (
    ![database, user].every((value) => /^[a-zA-Z][a-zA-Z0-9_]{0,63}$/.test(value)) ||
    user === 'root'
  )
    throw new Error('Задайте отдельного пользователя и простое имя базы в .env.mysql.');
  admin = await mysql.createConnection({
    host,
    port,
    user: credentials.MYSQL_ADMIN_USER || 'root',
    password: credentials.MYSQL_ADMIN_PASSWORD,
    connectTimeout: 10000,
  });
  const [accounts] = await admin.query('SELECT Host FROM mysql.user WHERE User=?', [user]);
  const password = accounts.length
    ? settings.MYSQL_PASSWORD
    : `Mv!${randomBytes(24).toString('base64url')}9`;
  if (!password)
    throw new Error('Укажите существующий пароль пользователя приложения в .env.mysql.');
  if (accounts.length) {
    // Never reset an existing account's password or grant it broader rights without verifying it.
    const connection = await mysql.createConnection({
      host,
      port,
      user,
      password,
      connectTimeout: 10000,
    });
    await connection.end();
  }
  const local = {
    ...settings,
    DB_DRIVER: 'mysql',
    MYSQL_HOST: host,
    MYSQL_PORT: String(port),
    MYSQL_DATABASE: database,
    MYSQL_USER: user,
    MYSQL_PASSWORD: password,
    MYSQL_BACKUP_MODE: 'native',
  };
  delete local.MYSQL_ROOT_PASSWORD;
  const standardDump = 'C:/Program Files/MySQL/MySQL Server 8.0/bin/mysqldump.exe';
  if (!local.MYSQL_DUMP_PATH && fs.existsSync(standardDump)) local.MYSQL_DUMP_PATH = standardDump;
  // Save a newly generated password before provisioning so a failed setup remains recoverable.
  const serialized = Object.entries(local)
    .map(([key, value]) => `${key}=${JSON.stringify(value)}`)
    .join('\n');
  fs.writeFileSync(
    appFile + '.tmp',
    '# Local application account. Keep out of Git.\n' + serialized + '\n',
    { mode: 0o600 },
  );
  fs.renameSync(appFile + '.tmp', appFile);
  await admin.query(
    `CREATE DATABASE IF NOT EXISTS \`${database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_bin`,
  );
  for (const accountHost of ['localhost', '127.0.0.1']) {
    if (!accounts.some((account) => account.Host === accountHost))
      await admin.query('CREATE USER ?@? IDENTIFIED BY ?', [user, accountHost, password]);
    await admin.query(
      `GRANT SELECT,INSERT,UPDATE,DELETE,CREATE,ALTER,INDEX ON \`${database}\`.* TO ?@?`,
      [user, accountHost],
    );
  }
  verification = await mysql.createConnection({ host, port, user, password, database });
  const [identity] = await verification.query(
    'SELECT CURRENT_USER() AS account, DATABASE() AS databaseName',
  );
  console.log(
    JSON.stringify({ configured: true, host, port, ...identity[0], runtimeFile: '.env.mysql' }),
  );
  console.log(
    'Перед переносом остановите сайт. Затем: npm run db:migrate:mysql и npm run start:mysql.',
  );
} catch (error) {
  // MySQL errors may include SQL containing credentials. Print only their code.
  console.error(error.code ? `Настройка MySQL не завершена: ${error.code}` : error.message);
  process.exitCode = 1;
} finally {
  if (verification) await verification.end();
  if (admin) await admin.end();
}
