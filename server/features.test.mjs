import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { createApplication } from './app.mjs';
import { musicSource } from '../src/shared/music.ts';

for (const driver of ['sqlite', ...(process.env.MYSQL_TEST === '1' ? ['mysql'] : [])]) {
  test(`${driver}: personal music, bounded catalog, social ownership, invites, events and receipts`, async (t) => {
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'music-features-'));
    let admin, mysql;
    const database = `music_test_${randomUUID().replaceAll('-', '')}`;
    if (driver === 'mysql') {
      const { createConnection } = await import('mysql2/promise');
      mysql = {
        host: process.env.MYSQL_TEST_HOST || '127.0.0.1',
        port: Number(process.env.MYSQL_TEST_PORT || 3306),
        user: process.env.MYSQL_TEST_USER || 'root',
        password: process.env.MYSQL_TEST_PASSWORD || '',
        database,
      };
      admin = await createConnection({ ...mysql, database: undefined });
      await admin.query(`CREATE DATABASE ${database} CHARACTER SET utf8mb4 COLLATE utf8mb4_bin`);
    }
    let app;
    try {
      app = await createApplication({
        dataDir: path.join(temp, 'data'),
        uploadDir: path.join(temp, 'uploads'),
        databaseDriver: driver,
        mysql,
      });
      await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
      const origin = `http://127.0.0.1:${app.server.address().port}`;
      const req = async (url, method = 'GET', data, cookie) => {
        const response = await fetch(origin + '/api' + url, {
          method,
          headers: {
            ...(data ? { 'Content-Type': 'application/json' } : {}),
            ...(cookie ? { Cookie: cookie } : {}),
          },
          body: data ? JSON.stringify(data) : undefined,
        });
        return {
          status: response.status,
          value: await response.json(),
          cookie: response.headers.get('set-cookie')?.split(';')[0],
        };
      };
      const alice = await req('/auth/register', 'POST', {
        name: 'Алия',
        email: 'alice@features.test',
        password: 'private-pass-123',
      });
      const bob = await req('/auth/register', 'POST', {
        name: 'Боб',
        email: 'bob@features.test',
        password: 'private-pass-456',
      });
      assert.equal(alice.status, 200);
      assert.equal(bob.status, 200);
      const a = alice.value.user.id,
        b = bob.value.user.id;
      let profile = (await req(`/entities/profiles/${a}`)).value;
      await t.test(
        'music is saved only to the authenticated owner and rejects executable URLs',
        async () => {
          const track = { title: 'My track', url: 'https://youtu.be/jfKfPfyJRdk' };
          const saved = await req(
            '/profile',
            'PUT',
            { ...profile, id: b, ownerId: b, music: track },
            alice.cookie,
          );
          assert.equal(saved.status, 200);
          assert.equal(saved.value.id, a);
          assert.deepEqual(saved.value.music, track);
          assert.equal((await req(`/entities/profiles/${b}`)).value.music, undefined);
          assert.equal(
            (
              await req(
                '/profile',
                'PUT',
                { ...profile, music: { title: 'x', url: 'javascript:alert(1)' } },
                alice.cookie,
              )
            ).status,
            400,
          );
          assert.equal(
            musicSource('https://youtube.com.evil.test/watch?v=jfKfPfyJRdk').kind,
            'link',
          );
          assert.equal(musicSource('https://www.youtube.com/watch?v=jfKfPfyJRdk').kind, 'youtube');
          assert.equal(musicSource('https://open.spotify.com/track/abc123').kind, 'spotify');
        },
      );
      await t.test(
        'catalog is paginated, filters work, and deep profiles remain available',
        async () => {
          for (let i = 0; i < 55; i++)
            await app.database
              .prepare('INSERT INTO entities(kind,id,owner,data) VALUES(?,?,?,?)')
              .run(
                'profiles',
                `extra-${i}`,
                b,
                JSON.stringify({
                  ...profile,
                  id: `extra-${i}`,
                  name: `Extra ${i}`,
                  genres: ['Rock'],
                  openToProjects: true,
                }),
              );
          const page1 = (await req('/catalog/profiles?real=1&genre=Rock&open=1&limit=12')).value;
          const page2 = (await req('/catalog/profiles?real=1&genre=Rock&open=1&limit=12&page=2'))
            .value;
          assert.equal(page1.items.length, 12);
          assert.equal(page1.total, 55);
          assert(!page1.items.some((p) => page2.items.some((v) => v.id === p.id)));
          assert((await req('/bootstrap')).value.profiles.length <= 24);
          assert.equal((await req('/entities/profiles/extra-0')).status, 200);
          assert.equal((await req('/catalog/profiles?page=no')).status, 400);
          assert(
            (await req('/catalog/profiles?q=' + encodeURIComponent('алия'))).value.items.some(
              (p) => p.id === a,
            ),
          );
        },
      );
      await t.test('comments, reactions and media stay attached to the right account', async () => {
        const post = await req(
          '/posts',
          'POST',
          {
            text: 'Новая музыкальная работа',
            tags: ['Rock'],
            portfolio: [
              {
                id: 'sound',
                title: 'Трек',
                description: '',
                type: 'audio',
                url: 'https://example.com/track.mp3',
              },
            ],
          },
          alice.cookie,
        );
        assert.equal(post.status, 201);
        assert.equal(post.value.portfolio.length, 1);
        const id = post.value.id;
        const comment = await req(
          `/posts/${id}/comments`,
          'POST',
          { text: 'Отличный звук' },
          bob.cookie,
        );
        assert.equal(comment.status, 201);
        assert.equal(
          (
            await req(
              `/posts/${id}/comments/${comment.value.id}`,
              'DELETE',
              undefined,
              alice.cookie,
            )
          ).status,
          403,
        );
        for (let i = 0; i < 2; i++)
          assert.equal(
            (await req(`/posts/${id}/reaction`, 'POST', { liked: true }, bob.cookie)).status,
            200,
          );
        const activity = (await req(`/posts/${id}/activity`, 'GET', undefined, bob.cookie)).value;
        assert.equal(activity.likes, 1);
        assert.equal(activity.comments[0].author, 'Боб');
        assert.equal((await req(`/posts/${id}`, 'DELETE', undefined, bob.cookie)).status, 403);
        assert.equal((await req(`/posts/${id}`, 'DELETE', undefined, alice.cookie)).status, 200);
        assert.equal(
          (
            await app.database
              .prepare('SELECT count(*) AS n FROM post_comments WHERE post_id=?')
              .get(id)
          ).n,
          0,
        );
      });
      await t.test('only the recipient can accept a group invitation', async () => {
        const g = await req(
          '/groups',
          'POST',
          {
            name: 'New band',
            city: 'Алматы',
            genres: [],
            description: 'Новая группа',
            members: [],
            portfolio: [],
            openPositions: [],
          },
          alice.cookie,
        );
        assert.equal(g.status, 201);
        const attempts = await Promise.all(
          [0, 1].map(() =>
            req(`/groups/${g.value.id}/invite`, 'POST', { receiver: b }, alice.cookie),
          ),
        );
        assert.deepEqual(attempts.map((result) => result.status).sort(), [201, 409]);
        const invite = attempts.find((result) => result.status === 201);
        assert.equal(invite.status, 201);
        assert.equal(
          (await req(`/invites/${invite.value.id}`, 'POST', { accept: true }, alice.cookie)).status,
          404,
        );
        const notices = (await req('/notifications', 'GET', undefined, bob.cookie)).value;
        assert.equal(notices.invites[0].groupName, 'New band');
        assert.equal(
          (await req(`/invites/${invite.value.id}`, 'POST', { accept: true }, bob.cookie)).status,
          200,
        );
        assert.equal((await req(`/entities/groups/${g.value.id}`)).value.members[0].userId, b);
        assert.equal(
          (await req(`/invites/${invite.value.id}`, 'POST', { accept: true }, bob.cookie)).status,
          404,
        );
      });
      await t.test('events validate dates and enforce owner permissions', async () => {
        const data = {
          title: 'Джем в Алматы',
          city: 'Алматы',
          description: 'Собираемся сыграть джаз вместе',
          place: 'Студия',
          startsAt: '2030-01-10T12:00:00Z',
        };
        assert.equal(
          (await req('/events', 'POST', { ...data, startsAt: 'not a date' }, alice.cookie)).status,
          400,
        );
        const event = await req('/events', 'POST', data, alice.cookie);
        assert.equal(event.status, 201);
        assert.equal(
          (await req('/catalog/events?city=' + encodeURIComponent('Алматы'))).value.total,
          1,
        );
        assert.equal(
          (await req(`/events/${event.value.id}`, 'DELETE', undefined, bob.cookie)).status,
          403,
        );
        assert.equal(
          (await req(`/events/${event.value.id}`, 'DELETE', undefined, alice.cookie)).status,
          200,
        );
      });
      await t.test(
        'unread receipts are private and reference an actual incoming message',
        async () => {
          const m = await req(
            '/messages',
            'POST',
            { receiver: b, text: 'Привет, сыграем?' },
            alice.cookie,
          );
          assert.equal(m.status, 201);
          assert.equal((await req('/notifications', 'GET', undefined, bob.cookie)).value.unread, 1);
          assert.equal(
            (await req('/messages/read', 'POST', { peer: a, messageId: m.value.id }, alice.cookie))
              .status,
            400,
          );
          assert.equal(
            (await req('/messages/read', 'POST', { peer: a, messageId: m.value.id }, bob.cookie))
              .status,
            200,
          );
          assert.equal((await req('/notifications', 'GET', undefined, bob.cookie)).value.unread, 0);
          const simultaneous = randomUUID();
          await app.database
            .prepare('INSERT INTO messages VALUES(?,?,?,?,?)')
            .run(simultaneous, a, b, 'Ещё одно сообщение', m.value.createdAt);
          await req('/messages/read', 'POST', { peer: a, messageId: m.value.id }, bob.cookie);
          assert.equal((await req('/notifications', 'GET', undefined, bob.cookie)).value.unread, 1);
          await req('/messages/read', 'POST', { peer: a, messageId: simultaneous }, bob.cookie);
          assert.equal((await req('/notifications', 'GET', undefined, bob.cookie)).value.unread, 0);
          const history = (await req(`/messages?peer=${a}`, 'GET', undefined, bob.cookie)).value;
          assert.equal(history.messages[0].text, 'Привет, сыграем?');
          assert.equal(
            (await req('/dialogs', 'GET', undefined, bob.cookie)).value[0].profile.id,
            a,
          );
        },
      );
      await t.test('team chat membership, summaries and message cursors work', async () => {
        const room = await req(
          '/chats',
          'POST',
          { name: 'Проверка MySQL', memberIds: [b] },
          alice.cookie,
        );
        assert.equal(room.status, 201);
        const message = await req(
          `/chats/${room.value.id}/messages`,
          'POST',
          { text: 'Репетиция в пятницу' },
          bob.cookie,
        );
        assert.equal(message.status, 201);
        const rooms = await req('/chats', 'GET', undefined, bob.cookie);
        assert.equal(rooms.status, 200);
        assert.equal(
          rooms.value.find((chat) => chat.id === room.value.id).lastMessage.text,
          'Репетиция в пятницу',
        );
        const history = await req(
          `/chats/${room.value.id}/messages?after=0`,
          'GET',
          undefined,
          alice.cookie,
        );
        assert.equal(history.status, 200);
        assert.equal(history.value.messages[0].authorName, 'Боб');
        assert.equal(history.value.messages[0].sequence, message.value.sequence);
        const newer = await req(
          `/chats/${room.value.id}/messages?after=${message.value.sequence}`,
          'GET',
          undefined,
          alice.cookie,
        );
        assert.deepEqual(newer.value.messages, []);
        const replies = await Promise.all(
          Array.from({ length: 20 }, () => req('/chats', 'GET', undefined, bob.cookie)),
        );
        assert(replies.every((response) => response.status === 200));
      });
      await t.test('failed transactions roll back', async () => {
        await assert.rejects(
          app.database.transaction(async () => {
            await app.database
              .prepare('INSERT INTO users VALUES(?,?,?)')
              .run('rollback', 'rollback@test.example', 'not-a-password');
            throw new Error('rollback');
          }),
        );
        assert.equal(
          await app.database.prepare('SELECT id FROM users WHERE id=?').get('rollback'),
          undefined,
        );
      });
    } finally {
      if (app) await app.close();
      if (admin) {
        await admin.query(`DROP DATABASE ${database}`);
        await admin.end();
      }
      fs.rmSync(temp, { recursive: true, force: true });
    }
  });
}
