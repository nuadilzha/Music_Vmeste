import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import { dataDir } from '../config/paths.mjs';
import path from 'node:path';
import { openDatabase } from '../server/database.mjs';

const file = path.join(dataDir, 'music.sqlite');
if (!fs.existsSync(file))
  throw new Error('Исходная SQLite-база не найдена. Для новой базы перенос не нужен.');
const source = new DatabaseSync(file, { readOnly: true });
const target = await openDatabase({ driver: 'mysql', dataDir });
// Import only into an empty destination, all rows in one transaction. Source remains intact.
const tables = [
  'users',
  'sessions',
  'entities',
  'favorites',
  'messages',
  'uploads',
  'chats',
  'chat_members',
  'chat_messages',
  'post_comments',
  'post_reactions',
  'read_receipts',
  'group_invites',
];
const counts = {};
try {
  source.exec('BEGIN');
  await target.transaction(async () => {
    for (const table of tables) {
      if (Number((await target.prepare(`SELECT count(*) AS n FROM ${table}`).get()).n) > 0)
        throw new Error(
          `Таблица ${table} в MySQL уже содержит данные. Перенос отменён без перезаписи.`,
        );
    }
    for (const table of tables) {
      if (
        !source.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(table)
      )
        continue;
      const names = source
        .prepare(`PRAGMA table_info(${table})`)
        .all()
        .map((c) => c.name);
      const preserveRowid = ['entities', 'messages', 'chat_members'].includes(table);
      const columns = [...(preserveRowid ? ['rowid'] : []), ...names];
      if (table === 'chat_messages' && !columns.includes('sequence')) columns.unshift('sequence');
      const projection =
        table === 'chat_messages' && !names.includes('sequence')
          ? 'rowid AS sequence,*'
          : preserveRowid
            ? 'rowid,*'
            : '*';
      const statement = target.prepare(
        `INSERT INTO ${table} (${columns.join(',')}) VALUES (${columns.map(() => '?').join(',')})`,
      );
      counts[table] = 0;
      for (const row of source.prepare(`SELECT ${projection} FROM ${table}`).iterate()) {
        await statement.run(...columns.map((c) => row[c]));
        counts[table]++;
      }
      const actual = Number((await target.prepare(`SELECT count(*) AS n FROM ${table}`).get()).n);
      if (actual !== counts[table]) throw new Error(`Количество записей ${table} не совпало.`);
    }
  });
  console.log(JSON.stringify({ imported: counts, sourceUnchanged: true }, null, 2));
  console.log(
    'Перенос завершён. Загрузки остаются в uploads/. Запускайте сайт командой npm run start:mysql.',
  );
} finally {
  source.exec('ROLLBACK');
  source.close();
  await target.close();
}
