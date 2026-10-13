import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApplication } from './app.mjs';

test('chats: shared room, private membership, validation, pagination and persistence', async (t) => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'music-chats-'));
  const options = { dataDir: path.join(temp, 'data'), uploadDir: path.join(temp, 'uploads') };
  let app = await createApplication(options);
  let base;
  async function listen() {
    await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${app.server.address().port}`;
  }
  async function request(route, user, method = 'GET', data, origin) {
    const response = await fetch(base + '/api' + route, {
      method,
      headers: {
        ...(user ? { Cookie: user.cookie } : {}),
        ...(data === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(origin ? { Origin: origin } : {}),
      },
      body: data === undefined ? undefined : JSON.stringify(data),
    });
    return {
      status: response.status,
      value: await response.json(),
      cookie: response.headers.get('set-cookie')?.split(';')[0],
    };
  }
  async function register(name) {
    const result = await request('/auth/register', null, 'POST', {
      name,
      email: name + '@chats.test',
      password: 'chat-test-password',
    });
    assert.equal(result.status, 200);
    return { id: result.value.user.id, cookie: result.cookie };
  }
  await listen();
  let alice, bob, charlie, room, generalMessage, privateMessage;
  try {
    await t.test(
      'only authenticated users access chats; everyone joins the common room',
      async () => {
        assert.equal((await request('/chats')).status, 401);
        assert.equal((await request('/chats/general/messages')).status, 401);
        alice = await register('Alice');
        bob = await register('Bob');
        charlie = await register('Charlie');
        const chats = await request('/chats', alice);
        assert.equal(chats.value.length, 1);
        assert.equal(chats.value[0].id, 'general');
        assert.equal(chats.value[0].memberCount, 3);
        generalMessage = await request('/chats/general/messages', alice, 'POST', {
          text: 'Hello everyone',
          sender: bob.id,
        });
        assert.equal(generalMessage.status, 201);
        assert.equal(generalMessage.value.sender, alice.id);
        assert.equal(
          (await request('/chats/general/messages', charlie)).value.messages[0].text,
          'Hello everyone',
        );
        assert.equal(
          (await request('/chats/general/members', alice, 'POST', { memberIds: [bob.id] })).status,
          403,
        );
      },
    );
    await t.test(
      'creator and selected members see private chat; outsiders cannot read, send or invite',
      async () => {
        const created = await request('/chats', alice, 'POST', {
          name: 'Band',
          memberIds: [bob.id, bob.id],
          ownerId: charlie.id,
        });
        assert.equal(created.status, 201);
        room = created.value;
        assert.equal(room.ownerId, alice.id);
        assert.deepEqual(new Set(room.memberIds), new Set([alice.id, bob.id]));
        assert((await request('/chats', bob)).value.some((c) => c.id === room.id));
        assert(!(await request('/chats', charlie)).value.some((c) => c.id === room.id));
        for (const method of ['GET', 'POST'])
          assert.equal(
            (
              await request(
                `/chats/${room.id}/messages`,
                charlie,
                method,
                method === 'POST' ? { text: 'Intrude' } : undefined,
              )
            ).status,
            404,
          );
        assert.equal(
          (await request(`/chats/${room.id}/members`, bob, 'POST', { memberIds: [charlie.id] }))
            .status,
          403,
        );
        assert.equal(
          (await request(`/chats/${room.id}/members`, charlie, 'POST', { memberIds: [charlie.id] }))
            .status,
          404,
        );
        privateMessage = await request(`/chats/${room.id}/messages`, bob, 'POST', {
          text: '<script>plain text</script>',
        });
        assert.equal(privateMessage.status, 201);
        assert.equal(
          (await request(`/chats/${room.id}/messages`, alice)).value.messages[0].text,
          '<script>plain text</script>',
        );
        assert(
          !(await request('/chats/general/messages', alice)).value.messages.some(
            (m) => m.id === privateMessage.value.id,
          ),
        );
        assert.deepEqual((await request('/messages', alice)).value, []);
      },
    );
    await t.test(
      'rejects invalid input, demo members, forged origins and oversized membership',
      async () => {
        for (const data of [
          { name: '', memberIds: [] },
          { name: 'x'.repeat(81), memberIds: [] },
          { name: 'Band', memberIds: ['m1'] },
          { name: 'Band', memberIds: [null] },
          { name: 'Band', memberIds: Array(50).fill(bob.id) },
        ])
          assert.equal((await request('/chats', alice, 'POST', data)).status, 400);
        assert.equal(
          (
            await request(
              '/chats',
              alice,
              'POST',
              { name: 'Attack', memberIds: [] },
              'https://foreign.test',
            )
          ).status,
          403,
        );
        assert.equal(
          (await request(`/chats/${room.id}/messages`, alice, 'POST', { text: ' ' })).status,
          400,
        );
        assert.equal(
          (await request(`/chats/${room.id}/messages`, alice, 'POST', { text: 'x'.repeat(2001) }))
            .status,
          400,
        );
        assert.equal((await request(`/chats/${room.id}/messages?before=-1`, alice)).status, 400);
        assert.equal(
          (await request(`/chats/${room.id}/members`, alice, 'POST', { memberIds: ['m1'] })).status,
          400,
        );
      },
    );
    await t.test(
      'creator adds members and the invited user receives existing history',
      async () => {
        const updated = await request(`/chats/${room.id}/members`, alice, 'POST', {
          memberIds: [charlie.id],
        });
        assert.equal(updated.status, 200);
        assert.equal(updated.value.memberCount, 3);
        assert.equal(
          (await request(`/chats/${room.id}/messages`, charlie)).value.messages[0].id,
          privateMessage.value.id,
        );
      },
    );
    await t.test(
      'pages history without gaps or duplicate rows and persists across restart',
      async () => {
        const insert = app.db.prepare(
          'INSERT INTO chat_messages(id,chat_id,sender,text,created) VALUES(?,?,?,?,?)',
        );
        for (let i = 0; i < 110; i++)
          insert.run(`history-${i}`, room.id, alice.id, `Message ${i}`, '2026-01-01T00:00:00.000Z');
        const recent = (await request(`/chats/${room.id}/messages`, bob)).value;
        assert.equal(recent.messages.length, 100);
        assert.equal(recent.hasMore, true);
        const earlier = (
          await request(`/chats/${room.id}/messages?before=${recent.messages[0].sequence}`, bob)
        ).value;
        assert.equal(earlier.messages.length, 11);
        assert.equal(earlier.hasMore, false);
        assert.equal(new Set([...earlier.messages, ...recent.messages].map((m) => m.id)).size, 111);
        await app.close();
        app = await createApplication(options);
        await listen();
        assert.equal(
          (await request('/chats', charlie)).value.find((c) => c.id === room.id).memberCount,
          3,
        );
        assert.equal(
          (await request('/chats/general/messages', bob)).value.messages[0].id,
          generalMessage.value.id,
        );
        assert.equal((await request(`/chats/${room.id}/messages`, bob)).value.messages.length, 100);
        assert.equal(
          app.db.prepare("SELECT count(*) AS n FROM chats WHERE id='general'").get().n,
          1,
        );
      },
    );
  } finally {
    await app.close();
    assert(path.resolve(temp).startsWith(path.resolve(os.tmpdir()) + path.sep));
    fs.rmSync(temp, { recursive: true, force: true });
  }
});
