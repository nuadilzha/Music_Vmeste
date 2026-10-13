import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { createApplication } from './app.mjs';

test('production: metadata, conditional responses, chat migration/cursors and trusted proxy', async (t) => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'music-production-'));
  const options = {
    dataDir: path.join(temp, 'data'),
    uploadDir: path.join(temp, 'uploads'),
    distDir: path.join(temp, 'dist'),
    publicOrigin: 'https://music.example.test',
    indexSite: true,
    trustProxy: true,
  };
  fs.mkdirSync(options.dataDir);
  fs.mkdirSync(options.distDir);
  fs.writeFileSync(
    path.join(options.distDir, 'index.html'),
    '<html><head><title>Old</title><meta name="description" content="Old"></head><body><div id="root"></div></body></html>',
  );
  const oldDb = new DatabaseSync(path.join(options.dataDir, 'music.sqlite'));
  oldDb.exec(
    'CREATE TABLE chat_messages (id TEXT PRIMARY KEY, chat_id TEXT NOT NULL, sender TEXT NOT NULL, text TEXT NOT NULL, created TEXT NOT NULL)',
  );
  oldDb
    .prepare('INSERT INTO chat_messages VALUES(?,?,?,?,?)')
    .run('old-message', 'general', 'old-sender', 'Preserved history', '2026-01-01');
  oldDb.close();
  const app = await createApplication(options);
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  async function request(route, cookie, method = 'GET', data, headers = {}) {
    return fetch(base + route, {
      method,
      headers: {
        ...headers,
        ...(cookie ? { Cookie: cookie } : {}),
        ...(data ? { 'Content-Type': 'application/json' } : {}),
      },
      body: data ? JSON.stringify(data) : undefined,
    });
  }
  let alice, bob;
  try {
    await t.test(
      'SEO is rendered before JavaScript; unknown pages are 404 and private pages are noindex',
      async () => {
        const home = await request('/');
        const html = await home.text();
        assert(html.includes('Музыка вместе — музыканты'));
        assert(html.includes('rel="canonical" href="https://music.example.test/"'));
        assert.equal((html.match(/name="description"/g) || []).length, 1);
        assert.equal(home.headers.get('x-robots-tag'), 'index, follow');
        assert.equal((await request('/chats')).headers.get('x-robots-tag'), 'noindex, follow');
        assert.equal((await request('/missing')).status, 404);
        assert.equal((await request('/profile/missing')).status, 404);
        assert.equal((await request('/profile/%6d1')).status, 200);
        const trailing = await fetch(base + '/chats/?room=general', { redirect: 'manual' });
        assert.equal(trailing.status, 308);
        assert.equal(trailing.headers.get('location'), '/chats?room=general');
        assert.equal(
          (await fetch(base + '/index.html', { redirect: 'manual' })).headers.get('location'),
          '/',
        );
        const multipleSlashes = await fetch(base + '/foo/..//example.test//', {
          redirect: 'manual',
        });
        assert.equal(multipleSlashes.headers.get('location'), '/example.test');
        assert.equal(
          (await request('/search?q=rock')).headers.get('x-robots-tag'),
          'noindex, follow',
        );
        assert(
          (await (await request('/robots.txt')).text()).includes(
            'Sitemap: https://music.example.test/sitemap.xml',
          ),
        );
        const sitemap = await (await request('/sitemap.xml')).text();
        assert(!sitemap.includes('/chats'));
        assert(!sitemap.includes('/profile/m1'));
      },
    );
    await t.test('ETags are invalidated on writes and isolated by user and endpoint', async () => {
      for (const name of ['Alice', 'Bob']) {
        const response = await request('/api/auth/register', null, 'POST', {
          name,
          email: `${name}@production.test`,
          password: 'production-password',
        });
        assert.equal(response.status, 200);
        const user = {
          cookie: response.headers.get('set-cookie').split(';')[0],
          id: (await response.json()).user.id,
        };
        if (name === 'Alice') alice = user;
        else bob = user;
      }
      const first = await request('/api/bootstrap', alice.cookie);
      const etag = first.headers.get('etag');
      assert.equal(
        (await request('/api/bootstrap', alice.cookie, 'GET', undefined, { 'If-None-Match': etag }))
          .status,
        304,
      );
      assert.equal(
        (await request('/api/bootstrap', bob.cookie, 'GET', undefined, { 'If-None-Match': etag }))
          .status,
        200,
      );
      assert.equal(
        (await request('/api/chats', alice.cookie, 'GET', undefined, { 'If-None-Match': etag }))
          .status,
        200,
      );
      const saved = await request('/api/profile', alice.cookie, 'PUT', {
        name: '<img src=x onerror=alert(1)>',
        city: 'Алматы',
        type: 'musician',
        genres: [],
        role: 'Вокалист',
        experience: 'Любитель',
        description: 'Music & friends',
        portfolio: [],
      });
      assert.equal(saved.status, 200);
      assert.equal(
        (await request('/api/bootstrap', alice.cookie, 'GET', undefined, { 'If-None-Match': etag }))
          .status,
        200,
      );
      const profile = await (await request('/profile/' + alice.id)).text();
      assert(profile.includes('&lt;img src=x onerror=alert(1)&gt;'));
      assert(!profile.includes('<img src=x'));
      assert((await (await request('/sitemap.xml')).text()).includes('/profile/' + alice.id));
    });
    await t.test(
      'old message rows retain sequence; incremental updates exclude old messages',
      async () => {
        const history = await (await request('/api/chats/general/messages', alice.cookie)).json();
        assert.equal(history.messages[0].id, 'old-message');
        assert.equal(history.messages[0].sequence, 1);
        const sent = await (
          await request('/api/chats/general/messages', bob.cookie, 'POST', { text: 'New message' })
        ).json();
        const delta = await (
          await request('/api/chats/general/messages?after=1', alice.cookie)
        ).json();
        assert.equal(delta.messages.length, 1);
        assert.equal(delta.messages[0].id, sent.id);
        assert.equal(
          (
            await (
              await request(`/api/chats/general/messages?after=${sent.sequence}`, alice.cookie)
            ).json()
          ).messages.length,
          0,
        );
        assert.equal(
          (await request('/api/chats/general/messages?after=abc', alice.cookie)).status,
          400,
        );
        assert.equal(
          (await request('/api/chats/general/messages?after=1&before=3', alice.cookie)).status,
          400,
        );
        const plan = app.db
          .prepare(
            'EXPLAIN QUERY PLAN SELECT * FROM chat_messages WHERE chat_id=? AND sequence>? ORDER BY sequence LIMIT 101',
          )
          .all('general', 1);
        assert(plan.some((row) => row.detail.includes('chat_messages_sequence')));
      },
    );
    await t.test(
      'local proxy clients have distinct login limits; rightmost forwarded address is trusted',
      async () => {
        for (let i = 0; i < 15; i++)
          assert.equal(
            (
              await request(
                '/api/auth/login',
                null,
                'POST',
                { email: 'invalid' },
                { 'X-Forwarded-For': '198.51.100.10' },
              )
            ).status,
            400,
          );
        assert.equal(
          (
            await request(
              '/api/auth/login',
              null,
              'POST',
              { email: 'invalid' },
              { 'X-Forwarded-For': '198.51.100.10' },
            )
          ).status,
          429,
        );
        assert.equal(
          (
            await request(
              '/api/auth/login',
              null,
              'POST',
              { email: 'invalid' },
              { 'X-Forwarded-For': '198.51.100.11' },
            )
          ).status,
          400,
        );
        assert.equal(
          (
            await request(
              '/api/auth/login',
              null,
              'POST',
              { email: 'invalid' },
              { 'X-Forwarded-For': '198.51.100.11, 198.51.100.10' },
            )
          ).status,
          429,
        );
      },
    );
  } finally {
    await app.close();
    assert(path.resolve(temp).startsWith(path.resolve(os.tmpdir()) + path.sep));
    fs.rmSync(temp, { recursive: true, force: true });
  }
});
