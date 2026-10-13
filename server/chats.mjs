import { randomUUID } from 'node:crypto';

export async function createChatRoutes({
  db,
  requireUser,
  body,
  text,
  fail,
  json,
  limit,
  notModified,
  emit,
}) {
  await db
    .prepare('INSERT OR IGNORE INTO chats VALUES(?,?,NULL,?)')
    .run('general', 'Общий чат', new Date().toISOString());

  async function accessible(id, user) {
    const chat = await db.prepare('SELECT * FROM chats WHERE id=?').get(id);
    if (
      !chat ||
      (id !== 'general' &&
        !(await db
          .prepare('SELECT 1 FROM chat_members WHERE chat_id=? AND user_id=?')
          .get(id, user.id)))
    )
      fail(404, 'Чат недоступен.');
    return chat;
  }
  async function summary(chat) {
    const memberIds = (
      await db
        .prepare('SELECT user_id FROM chat_members WHERE chat_id=? ORDER BY rowid')
        .all(chat.id)
    ).map((r) => r.user_id);
    const lastMessage =
      (await db
        .prepare(
          'SELECT text,created AS createdAt FROM chat_messages WHERE chat_id=? ORDER BY sequence DESC LIMIT 1',
        )
        .get(chat.id)) || null;
    return {
      id: chat.id,
      name: chat.name,
      ownerId: chat.owner,
      createdAt: chat.created,
      memberIds,
      memberCount:
        chat.id === 'general'
          ? (await db.prepare('SELECT count(*) AS n FROM users').get()).n
          : memberIds.length,
      lastMessage,
    };
  }
  async function members(value) {
    if (!Array.isArray(value) || value.length > 49 || value.some((id) => typeof id !== 'string'))
      fail(400, 'Выберите до 49 зарегистрированных участников.');
    for (const id of value)
      if (!(await db.prepare('SELECT 1 FROM users WHERE id=?').get(id)))
        fail(400, 'Выберите зарегистрированных участников.');
    return [...new Set(value)];
  }
  const transaction = (action) => db.transaction(action);

  return async function handleChats(req, res, url) {
    const user = await requireUser(req);
    if (url.pathname === '/api/chats') {
      if (req.method === 'GET') {
        if (notModified(req, res, user.id)) return;
        const chats = await db
          .prepare(
            `SELECT * FROM chats WHERE id='general' OR id IN (SELECT chat_id FROM chat_members WHERE user_id=?) ORDER BY created DESC`,
          )
          .all(user.id);
        if (!chats.length) return json(res, []);
        const placeholders = chats.map(() => '?').join(',');
        const ids = chats.map((chat) => chat.id);
        const [members, lastMessages, total] = await Promise.all([
          db
            .prepare(
              `SELECT chat_id,user_id FROM chat_members WHERE chat_id IN (${placeholders}) ORDER BY rowid`,
            )
            .all(...ids),
          db
            .prepare(
              `SELECT m.chat_id,m.text,m.created AS createdAt FROM chat_messages m JOIN (SELECT chat_id,MAX(sequence) AS latest FROM chat_messages WHERE chat_id IN (${placeholders}) GROUP BY chat_id) last ON m.sequence=last.latest`,
            )
            .all(...ids),
          db.prepare('SELECT count(*) AS n FROM users').get(),
        ]);
        const membersByChat = new Map(),
          lastByChat = new Map(
            lastMessages.map((m) => [m.chat_id, { text: m.text, createdAt: m.createdAt }]),
          );
        for (const member of members) {
          const list = membersByChat.get(member.chat_id) || [];
          list.push(member.user_id);
          membersByChat.set(member.chat_id, list);
        }
        return json(
          res,
          chats.map((chat) => ({
            id: chat.id,
            name: chat.name,
            ownerId: chat.owner,
            createdAt: chat.created,
            memberIds: membersByChat.get(chat.id) || [],
            memberCount:
              chat.id === 'general' ? Number(total.n) : (membersByChat.get(chat.id) || []).length,
            lastMessage: lastByChat.get(chat.id) || null,
          })),
        );
      }
      if (req.method === 'POST') {
        await limit(req, 'create-chat', 10);
        const data = await body(req);
        const name = text(data.name, 'Название чата', 1, 80);
        const ids = [...new Set([user.id, ...(await members(data.memberIds))])];
        if (
          (await db.prepare('SELECT count(*) AS n FROM chats WHERE owner=?').get(user.id)).n >= 30
        )
          fail(400, 'Можно создать до 30 чатов.');
        const chat = { id: randomUUID(), name, owner: user.id, created: new Date().toISOString() };
        await transaction(async () => {
          await db
            .prepare('INSERT INTO chats VALUES(?,?,?,?)')
            .run(chat.id, name, user.id, chat.created);
          for (const id of ids)
            await db.prepare('INSERT INTO chat_members VALUES(?,?)').run(chat.id, id);
        });
        for (const id of ids) emit?.(id, 'chats');
        return json(res, await summary(chat), 201);
      }
    }
    const match = /^\/api\/chats\/([^/]+)\/(messages|members)$/.exec(url.pathname);
    if (!match) fail(404, 'Маршрут не найден.');
    const chat = await accessible(match[1], user);
    if (match[2] === 'members' && req.method === 'POST') {
      if (chat.owner !== user.id) fail(403, 'Добавлять участников может только создатель чата.');
      await limit(req, 'chat-members');
      const ids = await members((await body(req)).memberIds);
      const current = (await summary(chat)).memberIds;
      if (new Set([...current, ...ids]).size > 50) fail(400, 'В чате может быть до 50 участников.');
      await transaction(async () => {
        for (const id of ids)
          await db.prepare('INSERT OR IGNORE INTO chat_members VALUES(?,?)').run(chat.id, id);
      });
      for (const id of ids) emit?.(id, 'chats');
      return json(res, await summary(chat));
    }
    if (match[2] === 'messages' && req.method === 'GET') {
      const before = url.searchParams.get('before');
      const after = url.searchParams.get('after');
      if (
        before !== null &&
        (!/^\d+$/.test(before) || !Number.isSafeInteger(Number(before)) || Number(before) < 1)
      )
        fail(400, 'Некорректный указатель истории.');
      if (
        after !== null &&
        (!/^\d+$/.test(after) || !Number.isSafeInteger(Number(after)) || before !== null)
      )
        fail(400, 'Некорректный указатель новых сообщений.');
      const rows = await db
        .prepare(
          `SELECT m.sequence,m.id,m.sender,m.text,m.created AS createdAt,e.data AS authorData FROM chat_messages m LEFT JOIN entities e ON e.kind='profiles' AND e.id=m.sender WHERE m.chat_id=? AND m.sequence${after === null ? '<' : '>'}? ORDER BY m.sequence ${after === null ? 'DESC' : 'ASC'} LIMIT 101`,
        )
        .all(
          chat.id,
          after !== null ? Number(after) : before ? Number(before) : Number.MAX_SAFE_INTEGER,
        );
      return json(res, {
        messages: (after === null ? rows.slice(0, 100).reverse() : rows.slice(0, 100)).map(
          ({ authorData, ...message }) => ({
            ...message,
            authorName: authorData ? JSON.parse(authorData).name : 'Участник',
          }),
        ),
        hasMore: rows.length > 100,
      });
    }
    if (match[2] === 'messages' && req.method === 'POST') {
      await limit(req, 'messages', 60);
      const content = text((await body(req)).text, 'Сообщение', 1, 2000);
      const message = {
        id: randomUUID(),
        sender: user.id,
        text: content,
        createdAt: new Date().toISOString(),
      };
      const inserted = await db
        .prepare('INSERT INTO chat_messages(id,chat_id,sender,text,created) VALUES(?,?,?,?,?)')
        .run(message.id, chat.id, user.id, content, message.createdAt);
      if (emit) {
        const recipients =
          chat.id === 'general'
            ? [{ user_id: '*' }]
            : await db.prepare('SELECT user_id FROM chat_members WHERE chat_id=?').all(chat.id);
        for (const member of recipients) emit(member.user_id, 'chats');
      }
      return json(res, { ...message, sequence: Number(inserted.lastInsertRowid) }, 201);
    }
    fail(404, 'Маршрут не найден.');
  };
}
