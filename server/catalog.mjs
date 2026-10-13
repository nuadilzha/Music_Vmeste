export function createCatalog({ db, fail }) {
  const field = (name) =>
    db.driver === 'mysql'
      ? `JSON_UNQUOTE(JSON_EXTRACT(data,'$.${name}'))`
      : `json_extract(data,'$.${name}')`;
  const includes = (name) =>
    `${db.driver === 'mysql' ? 'LOWER' : 'unicode_lower'}(${field(name)}) LIKE ?`;
  return async function catalog(kind, params) {
    if (!['profiles', 'groups', 'listings', 'posts', 'events'].includes(kind))
      fail(404, 'Каталог не найден.');
    const size = Math.min(36, Math.max(1, Number(params.get('limit') || 12)));
    const page = Math.max(1, Number(params.get('page') || 1));
    if (!Number.isInteger(size) || !Number.isInteger(page) || page > 10000)
      fail(400, 'Неверная страница.');
    const where = ['kind=?'],
      args = [kind];
    for (const name of ['city', 'role', 'type', 'format', 'owner']) {
      const value = params.get(name);
      if (!value) continue;
      where.push(`${name === 'owner' ? 'owner' : field(name)}=?`);
      args.push(value.slice(0, 100));
    }
    if (params.get('real') === '1') where.push('owner IS NOT NULL');
    if (params.get('open') === '1') where.push(`${field('openToProjects')} IN ('true','1',1)`);
    if (params.get('audio') === '1') {
      where.push(includes('portfolio'));
      args.push('%"audio"%');
    }
    if (params.get('genre')) {
      where.push(includes('genres'));
      args.push(`%${JSON.stringify(params.get('genre')).slice(0, 104).toLowerCase()}%`);
    }
    if (params.get('tag')) {
      where.push(includes('tags'));
      args.push(`%${JSON.stringify(params.get('tag')).slice(0, 104).toLowerCase()}%`);
    }
    const q = params.get('q')?.trim().slice(0, 120).toLowerCase();
    if (q) {
      const names =
        kind === 'posts'
          ? ['text', 'tags', 'author']
          : ['name', 'title', 'role', 'city', 'description', 'genres'];
      where.push(`(${names.map(includes).join(' OR ')})`);
      args.push(...names.map(() => `%${q}%`));
    }
    const clause = where.join(' AND ');
    const order = params.get('sort') === 'name' ? `${field('name')} ASC,rowid DESC` : 'rowid DESC';
    const total = Number(
      (await db.prepare(`SELECT count(*) AS n FROM entities WHERE ${clause}`).get(...args)).n,
    );
    const rows = await db
      .prepare(
        `SELECT data FROM entities WHERE ${clause} ORDER BY (owner IS NULL) ASC,${order} LIMIT ? OFFSET ?`,
      )
      .all(...args, size, (page - 1) * size);
    return {
      items: rows.map((r) => JSON.parse(r.data)),
      total,
      page,
      pages: Math.ceil(total / size),
    };
  };
}
