import { fork } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';

// Uses an isolated database and a separate server process; never touches working data.
if (process.argv.includes('--server')) {
  const { createApplication } = await import('../server/app.mjs');
  const temp = process.env.LOAD_TEST_DIR;
  const app = await createApplication({
    dataDir: path.join(temp, 'data'),
    databaseDriver: 'sqlite',
    uploadDir: path.join(temp, 'uploads'),
    publicOrigin: undefined,
  });
  const profile = JSON.parse(
    app.db.prepare("SELECT data FROM entities WHERE kind='profiles' LIMIT 1").get().data,
  );
  const cookies = [];
  app.db.exec('BEGIN');
  for (let i = 0; i < 1000; i++) {
    const id = `load-user-${i}`;
    app.db.prepare('INSERT INTO users VALUES(?,?,?)').run(id, `${id}@load.test`, 'benchmark-only');
    app.db
      .prepare('INSERT INTO entities VALUES(?,?,?,?)')
      .run(
        'profiles',
        id,
        id,
        JSON.stringify({ ...profile, id, name: id, ownerId: id, isDemo: false }),
      );
    if (i < 100) {
      const token = createHash('sha256').update(id).digest('hex');
      app.db
        .prepare('INSERT INTO sessions VALUES(?,?,?)')
        .run(createHash('sha256').update(token).digest('hex'), id, Date.now() + 600000);
      cookies.push(`mv_session=${token}`);
    }
  }
  for (let i = 0; i < 10000; i++)
    app.db
      .prepare('INSERT INTO chat_messages(id,chat_id,sender,text,created) VALUES(?,?,?,?,?)')
      .run(`load-message-${i}`, 'general', 'load-user-0', `Message ${i}`, new Date().toISOString());
  app.db.exec('COMMIT');
  const cursor = app.db.prepare('SELECT max(sequence) AS n FROM chat_messages').get().n;
  app.server.listen(0, '127.0.0.1', () =>
    process.send({ origin: `http://127.0.0.1:${app.server.address().port}`, cookies, cursor }),
  );
  process.on('message', async (message) => {
    if (message === 'stop') {
      await app.close();
      process.exit(0);
    }
  });
} else {
  const seconds = Number(process.env.LOAD_TEST_SECONDS ?? 3);
  if (!Number.isFinite(seconds) || seconds < 1 || seconds > 300)
    throw new Error('LOAD_TEST_SECONDS must be between 1 and 300.');
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'music-load-'));
  const child = fork(fileURLToPath(import.meta.url), ['--server'], {
    env: { ...process.env, LOAD_TEST_DIR: temp },
    stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
    windowsHide: true,
  });
  const exited = new Promise((resolve) => child.once('exit', resolve));
  try {
    const setup = await new Promise((resolve, reject) => {
      child.once('message', resolve);
      child.once('error', reject);
      child.once('exit', (code) => reject(new Error(`Benchmark server exited: ${code}`)));
    });
    console.log(
      'Mixed API burst (reads + one message per worker per stage); isolated SQLite server; 1,000 profiles and 10,000 messages. Excludes login, uploads, MySQL, public network and TLS.',
    );
    for (const concurrency of [10, 50, 100]) {
      const durations = [];
      let errors = 0,
        bytes = 0,
        notModified = 0;
      const start = performance.now();
      const durationMs = seconds * 1000;
      await Promise.all(
        Array.from({ length: concurrency }, async (_, worker) => {
          const etags = new Map();
          let count = 0;
          while (performance.now() - start < durationMs) {
            const route = [
              '/api/bootstrap',
              '/api/chats',
              `/api/chats/general/messages?after=${setup.cursor}`,
              '/api/catalog/profiles?real=1&limit=12&page=2',
              '/api/notifications',
            ][count++ % 5];
            const write = count === 1;
            const began = performance.now();
            try {
              const response = await fetch(
                setup.origin + (write ? '/api/chats/general/messages' : route),
                {
                  method: write ? 'POST' : 'GET',
                  body: write
                    ? JSON.stringify({ text: `Load check ${concurrency}/${worker}` })
                    : undefined,
                  headers: {
                    Cookie: setup.cookies[worker],
                    ...(write ? { 'Content-Type': 'application/json' } : {}),
                    ...(etags.has(route) ? { 'If-None-Match': etags.get(route) } : {}),
                  },
                  signal: AbortSignal.timeout(10000),
                },
              );
              bytes += (await response.arrayBuffer()).byteLength;
              if (response.status === 304) notModified++;
              else if (!response.ok) errors++;
              if (!write && response.headers.has('etag'))
                etags.set(route, response.headers.get('etag'));
            } catch {
              errors++;
            }
            durations.push(performance.now() - began);
          }
        }),
      );
      durations.sort((a, b) => a - b);
      console.log(
        JSON.stringify({
          concurrency,
          requests: durations.length,
          requestsPerSecond: Math.round(durations.length / ((performance.now() - start) / 1000)),
          p95Ms: Math.round(durations[Math.floor(durations.length * 0.95)]),
          errors,
          responses304: notModified,
          transferredMB: +(bytes / 1024 / 1024).toFixed(2),
        }),
      );
    }
  } finally {
    if (child.connected) child.send('stop');
    else child.kill();
    await exited;
    const resolved = path.resolve(temp);
    if (!resolved.startsWith(path.resolve(os.tmpdir()) + path.sep))
      throw new Error('Invalid benchmark temp directory');
    fs.rmSync(resolved, { recursive: true, force: true });
  }
}
