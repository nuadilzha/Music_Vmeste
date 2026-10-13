import fs from 'node:fs';
import { randomBytes } from 'node:crypto';
import { projectPath } from '../config/paths.mjs';
const target = projectPath('.env.mysql');
if (fs.existsSync(target)) console.log('.env.mysql уже существует; параметры сохранены.');
else {
  fs.writeFileSync(
    target,
    `# Generated locally. Do not commit or share this file.\nDB_DRIVER=mysql\nMYSQL_HOST=127.0.0.1\nMYSQL_PORT=3307\nMYSQL_DATABASE=music_vmeste\nMYSQL_USER=music\nMYSQL_PASSWORD=${randomBytes(24).toString('hex')}\nMYSQL_ROOT_PASSWORD=${randomBytes(32).toString('hex')}\nINDEX_SITE=false\n`,
    { mode: 0o600, flag: 'wx' },
  );
  console.log('Создан .env.mysql с отдельным пользователем и случайными паролями.');
}
console.log(
  'Запуск базы: docker compose --env-file .env.mysql up -d db\nПеренос данных: npm run db:migrate:mysql\nЗапуск сайта: npm run build && npm run start:mysql',
);
