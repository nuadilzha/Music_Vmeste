import { DatabaseSync } from 'node:sqlite';
import { AsyncLocalStorage } from 'node:async_hooks';
import fs from 'node:fs';
import path from 'node:path';

const columns = {
  users: 'id,email,password',
  sessions: 'token,user_id,expires',
  entities: 'kind,id,owner,data',
  favorites: 'user_id,entity_id,kind',
  messages: 'id,sender,receiver,text,created',
  uploads: 'id,owner,filename,mime',
  chats: 'id,name,owner,created',
  chat_members: 'chat_id,user_id',
};

export function mysqlSql(sql) {
  let query = sql
    .replace(/INSERT OR IGNORE INTO/gi, 'INSERT IGNORE INTO')
    .replace(
      /ON CONFLICT\(kind,id\) DO UPDATE SET owner=excluded.owner,data=excluded.data/i,
      'ON DUPLICATE KEY UPDATE owner=VALUES(owner),data=VALUES(data)',
    );
  query = query.replace(/(INSERT(?: IGNORE)? INTO) (\w+) VALUES/gi, (match, prefix, table) =>
    columns[table] ? `${prefix} ${table} (${columns[table]}) VALUES` : match,
  );
  return query;
}

export async function openDatabase({ dataDir, driver = 'sqlite', mysql = {} }) {
  const context = new AsyncLocalStorage();
  let raw,
    pool,
    revision = 0,
    tail = Promise.resolve();
  if (driver === 'mysql') {
    const { createPool } = await import('mysql2/promise');
    pool = createPool({
      host: process.env.MYSQL_HOST || '127.0.0.1',
      port: Number(process.env.MYSQL_PORT || 3306),
      user: process.env.MYSQL_USER || 'music',
      password: process.env.MYSQL_PASSWORD,
      database: process.env.MYSQL_DATABASE || 'music_vmeste',
      connectionLimit: 10,
      maxIdle: 5,
      idleTimeout: 60000,
      waitForConnections: true,
      queueLimit: 100,
      connectTimeout: 10000,
      charset: 'utf8mb4',
      supportBigNumbers: true,
      bigNumberStrings: false,
      ...mysql,
    });
    try {
      const schema = fs.readFileSync(new URL('./mysql-schema.sql', import.meta.url), 'utf8');
      for (const statement of schema
        .split(';')
        .map((s) => s.trim())
        .filter(Boolean))
        await pool.query(statement);
    } catch (error) {
      await pool.end();
      throw error;
    }
  } else if (driver === 'sqlite') {
    fs.mkdirSync(dataDir, { recursive: true });
    raw = new DatabaseSync(path.join(dataDir, 'music.sqlite'));
    raw.function('unicode_lower', { deterministic: true }, (value) =>
      typeof value === 'string' ? value.toLowerCase() : value,
    );
    raw.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, password TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires);
      CREATE TABLE IF NOT EXISTS entities (kind TEXT NOT NULL, id TEXT NOT NULL, owner TEXT, data TEXT NOT NULL, PRIMARY KEY(kind,id));
      CREATE INDEX IF NOT EXISTS entities_owner ON entities(owner,kind);
      CREATE TABLE IF NOT EXISTS favorites (user_id TEXT NOT NULL, entity_id TEXT NOT NULL, kind TEXT NOT NULL, PRIMARY KEY(user_id,kind,entity_id));
      CREATE TABLE IF NOT EXISTS messages (id TEXT PRIMARY KEY, sender TEXT NOT NULL, receiver TEXT NOT NULL, text TEXT NOT NULL, created TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS messages_participants ON messages(sender,receiver,created);
      CREATE INDEX IF NOT EXISTS messages_receiver ON messages(receiver,created);
      CREATE TABLE IF NOT EXISTS uploads (id TEXT PRIMARY KEY, owner TEXT NOT NULL, filename TEXT NOT NULL, mime TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS uploads_owner ON uploads(owner);
      CREATE UNIQUE INDEX IF NOT EXISTS uploads_filename ON uploads(filename);
      CREATE TABLE IF NOT EXISTS chats (id TEXT PRIMARY KEY, name TEXT NOT NULL, owner TEXT, created TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS chat_members (chat_id TEXT NOT NULL, user_id TEXT NOT NULL, PRIMARY KEY(chat_id,user_id));
      CREATE INDEX IF NOT EXISTS chat_members_user ON chat_members(user_id,chat_id);
      CREATE TABLE IF NOT EXISTS chat_messages (sequence INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT UNIQUE NOT NULL, chat_id TEXT NOT NULL, sender TEXT NOT NULL, text TEXT NOT NULL, created TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS post_comments (id TEXT PRIMARY KEY, post_id TEXT NOT NULL, owner TEXT NOT NULL, text TEXT NOT NULL, created TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS comments_post ON post_comments(post_id,created);
      CREATE TABLE IF NOT EXISTS post_reactions (post_id TEXT NOT NULL, user_id TEXT NOT NULL, PRIMARY KEY(post_id,user_id));
      CREATE TABLE IF NOT EXISTS read_receipts (user_id TEXT NOT NULL, channel TEXT NOT NULL, seen TEXT NOT NULL, PRIMARY KEY(user_id,channel));
      CREATE TABLE IF NOT EXISTS group_invites (id TEXT PRIMARY KEY, group_id TEXT NOT NULL, sender TEXT NOT NULL, receiver TEXT NOT NULL, status TEXT NOT NULL, created TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS invites_receiver ON group_invites(receiver,status);
    `);
    if (
      !raw
        .prepare('PRAGMA table_info(chat_messages)')
        .all()
        .some((c) => c.name === 'sequence')
    ) {
      raw.exec(`BEGIN; CREATE TABLE chat_messages_v2 (sequence INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT UNIQUE NOT NULL, chat_id TEXT NOT NULL, sender TEXT NOT NULL, text TEXT NOT NULL, created TEXT NOT NULL);
        INSERT INTO chat_messages_v2 SELECT rowid,id,chat_id,sender,text,created FROM chat_messages ORDER BY rowid;
        DROP TABLE chat_messages; ALTER TABLE chat_messages_v2 RENAME TO chat_messages; COMMIT;`);
    }
    raw.exec(
      'CREATE INDEX IF NOT EXISTS chat_messages_sequence ON chat_messages(chat_id,sequence)',
    );
  } else throw new Error('DB_DRIVER must be sqlite or mysql');

  // SQLite transactions must not interleave with unrelated asynchronous requests.
  function exclusive(action) {
    if (pool || context.getStore()) return action();
    const result = tail.then(action);
    tail = result.catch(() => {});
    return result;
  }
  const db = {
    driver,
    raw,
    get revision() {
      return revision;
    },
    prepare(sql) {
      const query = async (mode, args) =>
        exclusive(async () => {
          if (pool) {
            const connection = context.getStore() || pool;
            const [result] = await connection.query({ sql: mysqlSql(sql), timeout: 10000 }, args);
            if (mode === 'run') {
              revision++;
              return { changes: result.affectedRows, lastInsertRowid: result.insertId };
            }
            return mode === 'get' ? result[0] : result;
          }
          const result = raw.prepare(sql)[mode](...args);
          if (mode === 'run') revision++;
          return result;
        });
      return {
        get: (...args) => query('get', args),
        all: (...args) => query('all', args),
        run: (...args) => query('run', args),
      };
    },
    async transaction(action) {
      if (context.getStore()) return action();
      return exclusive(async () => {
        const connection = pool ? await pool.getConnection() : raw;
        try {
          if (pool) await connection.beginTransaction();
          else raw.exec('BEGIN IMMEDIATE');
          const value = await context.run(connection, action);
          if (pool) await connection.commit();
          else raw.exec('COMMIT');
          return value;
        } catch (error) {
          if (pool) await connection.rollback();
          else raw.exec('ROLLBACK');
          throw error;
        } finally {
          if (pool) connection.release();
        }
      });
    },
    async close() {
      if (pool) await pool.end();
      else {
        await tail;
        raw.close();
      }
    },
  };
  return db;
}
