import { randomUUID } from 'node:crypto';
export function createSocialRoutes({
  db,
  get,
  put,
  requireUser,
  current,
  body,
  text,
  fail,
  json,
  limit,
  emit,
}) {
  const stamp = () => new Date().toISOString();
  return async function social(req, res, url) {
    const route = url.pathname,
      method = req.method;
    const post = /^\/api\/posts\/([^/]+)\/(activity|comments|reaction)(?:\/([^/]+))?$/.exec(route);
    if (post) {
      if (!(await get('posts', post[1]))) fail(404, 'Публикация не найдена.');
      if (method === 'GET' && post[2] === 'activity') {
        const user = await current(req);
        const comments = await db
          .prepare(
            'SELECT c.id,c.owner,c.text,c.created AS createdAt,e.data AS authorData FROM post_comments c LEFT JOIN entities e ON e.id=c.owner AND e.kind=? WHERE c.post_id=? ORDER BY c.created DESC,c.id DESC LIMIT 50',
          )
          .all('profiles', post[1]);
        return json(res, {
          comments: comments.reverse().map((c) => ({
            ...c,
            authorData: undefined,
            author: c.authorData ? JSON.parse(c.authorData).name : 'Участник',
          })),
          likes: Number(
            (
              await db
                .prepare('SELECT count(*) AS n FROM post_reactions WHERE post_id=?')
                .get(post[1])
            ).n,
          ),
          liked: !!(
            user &&
            (await db
              .prepare('SELECT 1 FROM post_reactions WHERE post_id=? AND user_id=?')
              .get(post[1], user.id))
          ),
        });
      }
      const user = await requireUser(req);
      await limit(req, 'social', 40);
      if (method === 'POST' && post[2] === 'comments') {
        const content = text((await body(req)).text, 'Комментарий', 1, 1000),
          id = randomUUID();
        await db
          .prepare('INSERT INTO post_comments VALUES(?,?,?,?,?)')
          .run(id, post[1], user.id, content, stamp());
        return json(res, { id }, 201);
      }
      if (method === 'DELETE' && post[2] === 'comments' && post[3]) {
        const comment = await db
          .prepare('SELECT owner FROM post_comments WHERE id=? AND post_id=?')
          .get(post[3], post[1]);
        if (!comment || comment.owner !== user.id)
          fail(403, 'Можно удалить только свой комментарий.');
        await db.prepare('DELETE FROM post_comments WHERE id=?').run(post[3]);
        return json(res, { ok: true });
      }
      if (method === 'POST' && post[2] === 'reaction') {
        const { liked } = await body(req);
        if (typeof liked !== 'boolean') fail(400, 'Укажите состояние реакции.');
        if (liked)
          await db
            .prepare('INSERT OR IGNORE INTO post_reactions VALUES(?,?)')
            .run(post[1], user.id);
        else
          await db
            .prepare('DELETE FROM post_reactions WHERE post_id=? AND user_id=?')
            .run(post[1], user.id);
        return json(res, { ok: true });
      }
      fail(405, 'Метод не поддерживается.');
    }
    if (route === '/api/notifications' && method === 'GET') {
      const user = await requireUser(req);
      const messages = await db
        .prepare(
          `SELECT count(*) AS n FROM messages m LEFT JOIN read_receipts r ON r.user_id=? AND r.channel=${db.driver === 'mysql' ? "CONCAT('dm2:',m.sender)" : "'dm2:' || m.sender"} WHERE m.receiver=? AND (r.seen IS NULL OR m.rowid>CAST(r.seen AS ${db.driver === 'mysql' ? 'UNSIGNED' : 'INTEGER'}))`,
        )
        .get(user.id, user.id);
      const invites = await db
        .prepare(
          'SELECT i.*,e.data AS groupData FROM group_invites i JOIN entities e ON e.kind=? AND e.id=i.group_id WHERE i.receiver=? AND i.status=? ORDER BY i.created DESC LIMIT 50',
        )
        .all('groups', user.id, 'pending');
      return json(res, {
        unread: Number(messages.n),
        invites: invites.map((i) => ({
          ...i,
          groupData: undefined,
          groupName: JSON.parse(i.groupData).name,
        })),
      });
    }
    if (route === '/api/messages/read' && method === 'POST') {
      const user = await requireUser(req),
        data = await body(req);
      const channel = text(data.peer, 'Собеседник', 1, 100);
      // The latest displayed incoming message anchors the receipt; later arrivals remain unread.
      const message = await db
        .prepare('SELECT rowid AS sequence FROM messages WHERE id=? AND sender=? AND receiver=?')
        .get(text(data.messageId, 'Сообщение', 1, 100), channel, user.id);
      if (!message) fail(400, 'Сообщение недоступно.');
      const sql =
        db.driver === 'mysql'
          ? 'INSERT INTO read_receipts VALUES(?,?,?) ON DUPLICATE KEY UPDATE seen=GREATEST(seen,VALUES(seen))'
          : 'INSERT INTO read_receipts VALUES(?,?,?) ON CONFLICT(user_id,channel) DO UPDATE SET seen=MAX(seen,excluded.seen)';
      await db
        .prepare(sql)
        .run(user.id, 'dm2:' + channel, String(message.sequence).padStart(20, '0'));
      return json(res, { ok: true });
    }
    const invite = /^\/api\/groups\/([^/]+)\/invite$/.exec(route);
    if (invite && method === 'POST') {
      const user = await requireUser(req);
      await limit(req, 'invites', 20);
      const receiver = text((await body(req)).receiver, 'Участник', 1, 100);
      if (
        receiver === user.id ||
        !(await db.prepare('SELECT id FROM users WHERE id=?').get(receiver))
      )
        fail(400, 'Выберите другого зарегистрированного участника.');
      const id = randomUUID();
      await db.transaction(async () => {
        if (db.driver === 'mysql')
          await db
            .prepare("SELECT id FROM entities WHERE kind='groups' AND id=? FOR UPDATE")
            .get(invite[1]);
        const group = await get('groups', invite[1]);
        if (!group || group.owner !== user.id)
          fail(403, 'Приглашать может только создатель группы.');
        if (group.value.members?.some((member) => member.userId === receiver))
          fail(409, 'Этот участник уже в группе.');
        if (
          await db
            .prepare('SELECT id FROM group_invites WHERE group_id=? AND receiver=? AND status=?')
            .get(invite[1], receiver, 'pending')
        )
          fail(409, 'Приглашение уже отправлено.');
        await db
          .prepare('INSERT INTO group_invites VALUES(?,?,?,?,?,?)')
          .run(id, invite[1], user.id, receiver, 'pending', stamp());
      });
      emit(receiver, 'notifications');
      return json(res, { id }, 201);
    }
    const answer = /^\/api\/invites\/([^/]+)$/.exec(route);
    if (answer && method === 'POST') {
      const user = await requireUser(req),
        { accept } = await body(req);
      if (typeof accept !== 'boolean') fail(400, 'Выберите ответ.');
      const sender = await db.transaction(async () => {
        const inv = await db
          .prepare(
            `SELECT * FROM group_invites WHERE id=?${db.driver === 'mysql' ? ' FOR UPDATE' : ''}`,
          )
          .get(answer[1]);
        if (!inv || inv.receiver !== user.id || inv.status !== 'pending')
          fail(404, 'Приглашение недоступно.');
        if (db.driver === 'mysql')
          await db
            .prepare("SELECT id FROM entities WHERE kind='groups' AND id=? FOR UPDATE")
            .get(inv.group_id);
        const group = await get('groups', inv.group_id);
        if (!group) fail(404, 'Группа удалена.');
        if (accept) {
          const profile = (await get('profiles', user.id))?.value;
          const members = group.value.members || [];
          if (members.length >= 20) fail(400, 'В группе уже 20 участников.');
          if (!members.some((m) => m.userId === user.id))
            members.push({ userId: user.id, name: profile.name, role: profile.role });
          await put.run(
            'groups',
            inv.group_id,
            group.owner,
            JSON.stringify({ ...group.value, members }),
          );
        }
        await db
          .prepare('UPDATE group_invites SET status=? WHERE id=?')
          .run(accept ? 'accepted' : 'declined', answer[1]);
        return inv.sender;
      });
      emit(sender, 'notifications');
      emit(user.id, 'notifications');
      return json(res, { ok: true });
    }
    return false;
  };
}
