import http from 'node:http';
import { openDatabase } from './database.mjs';
import {
  randomBytes,
  randomUUID,
  scrypt as scryptCallback,
  timingSafeEqual,
  createHash,
} from 'node:crypto';
import { promisify } from 'node:util';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import * as paths from '../config/paths.mjs';
import { createChatRoutes } from './chats.mjs';
import { isIP } from 'node:net';
import { createSeo } from './seo.mjs';
import { createCatalog } from './catalog.mjs';
import { musicSource } from '../src/shared/music.ts';
import { createSocialRoutes } from './social.mjs';
import { createLive } from './live.mjs';
import { gzip as gzipCallback } from 'node:zlib';

const scrypt = promisify(scryptCallback);
const gzip = promisify(gzipCallback);
let passwordWork = 0;
async function derivePassword(password, salt) {
  if (passwordWork >= 4) fail(503, 'Сервис входа занят. Повторите через несколько секунд.');
  passwordWork++;
  try {
    return await scrypt(password, salt, 64);
  } finally {
    passwordWork--;
  }
}
const seed = JSON.parse(fs.readFileSync(new URL('./seed.json', import.meta.url), 'utf8'));
const MAX_BODY = 12 * 1024 * 1024;
const SESSION_AGE = 7 * 24 * 60 * 60 * 1000;
const mimeTypes = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};
const mediaTypes = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'audio/mpeg': 'mp3',
  'audio/wav': 'wav',
  'audio/ogg': 'ogg',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
};

class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
function fail(status, message) {
  throw new ApiError(status, message);
}
function text(value, name, min = 0, max = 500) {
  if (typeof value !== 'string' || value.trim().length < min || value.trim().length > max)
    fail(400, `${name}: допустимо от ${min} до ${max} символов.`);
  return value.trim();
}
function list(value, name, max = 20) {
  if (!Array.isArray(value) || value.length > max) fail(400, `${name}: неверный список.`);
  return [...new Set(value.map((v) => text(v, name, 1, 100)))];
}
function hashToken(token) {
  return createHash('sha256').update(token).digest('hex');
}
async function body(req) {
  if (!(req.headers['content-type'] || '').startsWith('application/json'))
    fail(415, 'Ожидается JSON.');
  let size = 0;
  const maximum = req.url.split('?')[0] === '/api/uploads' ? MAX_BODY : 128 * 1024;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maximum) fail(413, 'Файл или запрос слишком большой.');
    chunks.push(chunk);
  }
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString());
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error();
    return value;
  } catch {
    fail(400, 'Некорректный JSON.');
  }
}

export async function createApplication({
  dataDir = paths.dataDir,
  databaseDriver = process.env.DB_DRIVER || 'sqlite',
  mysql,
  uploadDir = paths.uploadDir,
  distDir = paths.distDir,
  appOrigin = process.env.APP_ORIGIN,
  secureCookie = process.env.COOKIE_SECURE === 'true',
  trustProxy = process.env.TRUST_PROXY === 'loopback',
  publicOrigin = process.env.PUBLIC_ORIGIN || appOrigin,
  indexSite = process.env.INDEX_SITE !== 'false',
} = {}) {
  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(uploadDir, { recursive: true });
  const db = await openDatabase({ dataDir, driver: databaseDriver, mysql });
  const put = db.prepare(
    'INSERT INTO entities(kind,id,owner,data) VALUES(?,?,?,?) ON CONFLICT(kind,id) DO UPDATE SET owner=excluded.owner,data=excluded.data',
  );
  for (const kind of ['profiles', 'groups', 'listings', 'posts'])
    for (const item of seed[kind]) {
      await db
        .prepare('INSERT OR IGNORE INTO entities(kind,id,owner,data) VALUES(?,?,NULL,?)')
        .run(kind, item.id, JSON.stringify({ ...item, ownerId: null, isDemo: true }));
    }
  const all = async (kind) =>
    (await db.prepare('SELECT data FROM entities WHERE kind=? ORDER BY rowid DESC').all(kind)).map(
      (r) => JSON.parse(r.data),
    );
  const get = async (kind, id) => {
    const row = await db.prepare('SELECT * FROM entities WHERE kind=? AND id=?').get(kind, id);
    return row ? { ...row, value: JSON.parse(row.data) } : null;
  };
  const catalog = createCatalog({ db, fail });
  const live = createLive();
  async function initial(kind, user) {
    const preview = (await catalog(kind, new URLSearchParams('limit=24'))).items;
    if (!user) return preview;
    const owned = await db
      .prepare('SELECT data FROM entities WHERE kind=? AND owner=? ORDER BY rowid DESC LIMIT 50')
      .all(kind, user.id);
    const favorites = await db
      .prepare(
        'SELECT e.data FROM entities e JOIN favorites f ON e.kind=f.kind AND e.id=f.entity_id WHERE e.kind=? AND f.user_id=? LIMIT 36',
      )
      .all(kind, user.id);
    return [
      ...new Map(
        [
          ...preview,
          ...owned.map((r) => JSON.parse(r.data)),
          ...favorites.map((r) => JSON.parse(r.data)),
        ].map((p) => [p.id, p]),
      ).values(),
    ];
  }
  const seo = createSeo({ publicOrigin, indexSite, get, all });
  let htmlTemplate;
  let htmlModified;
  const attachedFiles = (value) =>
    [
      value?.photo,
      value?.cover,
      value?.music?.url,
      ...(value?.portfolio || []).map((m) => m.url),
    ].filter((url) => typeof url === 'string' && url.startsWith('/uploads/'));
  async function cleanDetachedFiles(previous, userId) {
    const candidates = new Set(attachedFiles(previous));
    if (!candidates.size) return;
    const referenced = new Set(
      (await db.prepare('SELECT data FROM entities WHERE owner=?').all(userId)).flatMap((row) =>
        attachedFiles(JSON.parse(row.data)),
      ),
    );
    for (const url of candidates) {
      if (referenced.has(url)) continue;
      const filename = url.slice(9);
      const record = await db.prepare('SELECT owner FROM uploads WHERE filename=?').get(filename);
      if (record?.owner !== userId) continue;
      try {
        await fsp.rm(path.join(uploadDir, filename), { force: true });
        await db.prepare('DELETE FROM uploads WHERE filename=? AND owner=?').run(filename, userId);
      } catch (error) {
        console.error('Не удалось удалить отсоединённый файл:', error.message);
      }
    }
  }
  const rate = new Map();
  async function limit(req, bucket, max = 20) {
    const remote = req.socket.remoteAddress;
    const forwarded = req.headers['x-forwarded-for']?.split(',').at(-1)?.trim();
    const client =
      trustProxy &&
      ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(remote) &&
      isIP(forwarded || '')
        ? forwarded
        : remote;
    const identity = bucket === 'auth' ? client : (await current(req))?.id || client;
    const key = `${identity}:${bucket}`,
      now = Date.now();
    if (rate.size > 10000) for (const [k, v] of rate) if (v.until < now) rate.delete(k);
    const item = rate.get(key);
    if (!item || item.until < now) {
      rate.set(key, { count: 1, until: now + 60000 });
      return;
    }
    if (++item.count > max) fail(429, 'Слишком много запросов. Попробуйте через минуту.');
  }
  async function current(req) {
    if (Object.hasOwn(req, 'sessionUser')) return req.sessionUser;
    const token = /(?:^|;\s*)mv_session=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie || '')?.[1];
    if (!token) return null;
    const row = await db
      .prepare(
        'SELECT users.id,users.email FROM sessions JOIN users ON users.id=sessions.user_id WHERE token=? AND expires>?',
      )
      .get(hashToken(token), Date.now());
    return (req.sessionUser = row ? { id: row.id, email: row.email } : null);
  }
  async function requireUser(req) {
    const user = await current(req);
    if (!user) fail(401, 'Войдите в аккаунт.');
    return user;
  }
  function cookie(res, token, clear = false) {
    res.setHeader(
      'Set-Cookie',
      `mv_session=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${clear ? 0 : SESSION_AGE / 1000}${secureCookie ? '; Secure' : ''}`,
    );
  }
  async function publicUrl(value, user, name, media = false) {
    const url = text(value ?? '', name, 0, 2000);
    if (!url) return '';
    if (url.startsWith('/uploads/')) {
      const row = await db.prepare('SELECT owner FROM uploads WHERE filename=?').get(url.slice(9));
      if (!row || row.owner !== user.id) fail(400, `${name}: файл не принадлежит вам.`);
      return url;
    }
    try {
      const parsed = new URL(url);
      if (!['https:', 'http:'].includes(parsed.protocol) || parsed.username || parsed.password)
        throw new Error();
    } catch {
      fail(400, `${name}: укажите ссылку http или https.`);
    }
    if (media && url.length > 2000) fail(400, 'Слишком длинная ссылка.');
    return url;
  }
  function portfolio(value, user) {
    if (!Array.isArray(value) || value.length > 12)
      fail(400, 'В портфолио можно добавить до 12 файлов.');
    return Promise.all(
      value.map(async (item) => {
        if (!item || !['audio', 'video', 'image'].includes(item.type))
          fail(400, 'Неизвестный тип медиа.');
        const url = await publicUrl(item.url, user, 'Медиа', true);
        if (!url) fail(400, 'Добавьте файл или ссылку.');
        if (url.startsWith('/uploads/')) {
          const row = await db
            .prepare('SELECT mime FROM uploads WHERE filename=?')
            .get(url.slice(9));
          if (!row.mime.startsWith(item.type + '/'))
            fail(400, 'Тип файла не совпадает с типом медиа.');
        }
        return {
          id: text(item.id || randomUUID(), 'ID', 1, 100),
          title: text(item.title, 'Название', 1, 120),
          description: text(item.description || '', 'Описание', 0, 500),
          type: item.type,
          url,
        };
      }),
    );
  }
  async function profile(data, user) {
    if (!['musician', 'specialist'].includes(data.type)) fail(400, 'Выберите тип профиля.');
    if (!['Начинающий', 'Любитель', 'Опытный', 'Профи'].includes(data.experience))
      fail(400, 'Выберите уровень опыта.');
    if (!Array.isArray(data.links || []) || (data.links || []).length > 5)
      fail(400, 'Можно добавить до 5 ссылок.');
    let music;
    if (data.music?.url) {
      const url = await publicUrl(data.music.url, user, 'Музыка');
      if (!musicSource(url))
        fail(400, 'Музыка: используйте HTTPS-ссылку на аудио или поддерживаемую площадку.');
      music = { url, title: text(data.music.title || 'Моя музыка', 'Название трека', 1, 120) };
    }
    return {
      id: user.id,
      ownerId: user.id,
      type: data.type,
      name: text(data.name, 'Имя', 2, 80),
      city: text(data.city, 'Город', 2, 80),
      role: text(data.role, 'Роль', 2, 80),
      genres: list(data.genres, 'Жанры', 12),
      description: text(data.description, 'О себе', 0, 3000),
      experience: data.experience,
      availability: text(data.availability || '', 'Доступность', 0, 200),
      instruments: list(data.instruments || [], 'Навыки'),
      links: (
        await Promise.all((data.links || []).map((v) => publicUrl(v, user, 'Ссылка')))
      ).filter(Boolean),
      photo: await publicUrl(data.photo, user, 'Фото'),
      cover: await publicUrl(data.cover, user, 'Обложка'),
      portfolio: await portfolio(data.portfolio || [], user),
      openToProjects: Boolean(data.openToProjects),
      lookingFor: text(data.lookingFor || '', 'Кого ищете', 0, 200),
      music,
    };
  }
  async function json(res, value, status = 200) {
    let payload = Buffer.from(JSON.stringify(value));
    if (
      payload.length > 1024 &&
      /(?:^|[,\s])gzip(?:[,\s;]|$)/.test(res.req.headers['accept-encoding'] || '')
    ) {
      payload = await gzip(payload);
      res.setHeader('Content-Encoding', 'gzip');
      res.setHeader(
        'Vary',
        `${res.getHeader('Vary') ? res.getHeader('Vary') + ', ' : ''}Accept-Encoding`,
      );
    }
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': res.getHeader('Cache-Control') || 'no-store',
    });
    res.end(payload);
  }
  const instanceId = randomUUID();
  function notModified(req, res, identity) {
    const tag = `"${instanceId}-${db.revision}-${createHash('sha256')
      .update(`${req.url}:${identity || 'guest'}`)
      .digest('hex')
      .slice(0, 24)}"`;
    res.setHeader('ETag', tag);
    res.setHeader('Cache-Control', 'private, no-cache');
    res.setHeader('Vary', 'Cookie');
    if (req.headers['if-none-match'] !== tag) return false;
    res.writeHead(304);
    res.end();
    return true;
  }
  const handleChats = await createChatRoutes({
    db,
    requireUser,
    body,
    text,
    fail,
    json,
    limit,
    notModified,
    emit: live.emit,
  });
  const handleSocial = createSocialRoutes({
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
    emit: live.emit,
  });
  async function api(req, res, url) {
    const route = url.pathname,
      method = req.method;
    if (!['GET', 'HEAD'].includes(method)) {
      const origin = req.headers.origin,
        allowed = appOrigin || `${req.socket.encrypted ? 'https' : 'http'}://${req.headers.host}`;
      if (origin && origin !== allowed) fail(403, 'Недопустимый источник запроса.');
    }
    if (route === '/api/health' && method === 'GET') {
      await db.prepare('SELECT 1 AS ok').get();
      return json(res, { ok: true, database: db.driver });
    }
    if (route === '/api/live' && method === 'GET')
      return live.connect(req, res, await requireUser(req));
    if (
      /^\/api\/(posts\/[^/]+\/(activity|comments|reaction)|groups\/[^/]+\/invite|invites\/[^/]+|notifications|messages\/read)(\/[^/]+)?$/.test(
        route,
      )
    )
      return handleSocial(req, res, url);
    const catalogMatch = /^\/api\/catalog\/(profiles|groups|listings|posts|events)$/.exec(route);
    if (catalogMatch && method === 'GET')
      return json(res, await catalog(catalogMatch[1], url.searchParams));
    const detailMatch = /^\/api\/entities\/(profiles|groups|listings|posts|events)\/([^/]+)$/.exec(
      route,
    );
    if (detailMatch && method === 'GET') {
      const entity = await get(detailMatch[1], detailMatch[2]);
      if (!entity) fail(404, 'Запись не найдена.');
      return json(res, entity.value);
    }
    if (route === '/api/chats' || route.startsWith('/api/chats/'))
      return handleChats(req, res, url);
    if (route === '/api/bootstrap' && method === 'GET') {
      const user = await current(req);
      if (notModified(req, res, user?.id)) return;
      return json(res, {
        user,
        profiles: await initial('profiles', user),
        groups: await initial('groups', user),
        listings: (await catalog('listings', new URLSearchParams('limit=12'))).items,
        posts: (await catalog('posts', new URLSearchParams('limit=12'))).items,
        favorites: user
          ? await db
              .prepare('SELECT kind,entity_id AS id FROM favorites WHERE user_id=?')
              .all(user.id)
          : [],
      });
    }
    if (['/api/auth/register', '/api/auth/login'].includes(route) && method === 'POST') {
      await limit(req, 'auth', 15);
      const data = await body(req);
      const email = text(data.email, 'Email', 3, 254).toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(400, 'Проверьте email.');
      const password = text(data.password, 'Пароль', 10, 128);
      let user;
      if (route.endsWith('register')) {
        if (await db.prepare('SELECT id FROM users WHERE email=?').get(email))
          fail(409, 'Этот email уже зарегистрирован.');
        const name = text(data.name, 'Имя', 2, 80),
          salt = randomBytes(16).toString('hex'),
          derived = await derivePassword(password, salt);
        user = { id: randomUUID(), email };
        try {
          await db.transaction(async () => {
            await db
              .prepare('INSERT INTO users VALUES(?,?,?)')
              .run(user.id, email, `${salt}:${derived.toString('hex')}`);
            await put.run(
              'profiles',
              user.id,
              user.id,
              JSON.stringify({
                id: user.id,
                ownerId: user.id,
                type: 'musician',
                name,
                city: 'Алматы',
                genres: [],
                role: 'Музыкант',
                description: '',
                experience: 'Любитель',
                instruments: [],
                portfolio: [],
                links: [],
                photo: '',
                cover: '',
                openToProjects: true,
              }),
            );
          });
        } catch (err) {
          if (String(err).includes('UNIQUE') || err.code === 'ER_DUP_ENTRY')
            fail(409, 'Этот email уже зарегистрирован.');
          throw err;
        }
      } else {
        const row = await db.prepare('SELECT * FROM users WHERE email=?').get(email);
        const [salt, expected] = row ? row.password.split(':') : ['0'.repeat(32), '0'.repeat(128)];
        const derived = await derivePassword(password, salt);
        if (!row || !timingSafeEqual(derived, Buffer.from(expected, 'hex')))
          fail(401, 'Неверный email или пароль.');
        user = { id: row.id, email: row.email };
      }
      await db.prepare('DELETE FROM sessions WHERE expires<?').run(Date.now());
      const token = randomBytes(32).toString('hex');
      await db
        .prepare('INSERT INTO sessions VALUES(?,?,?)')
        .run(hashToken(token), user.id, Date.now() + SESSION_AGE);
      cookie(res, token);
      return json(res, { user }, 200);
    }
    if (route === '/api/auth/logout' && method === 'POST') {
      const token = /mv_session=([a-f0-9]{64})/.exec(req.headers.cookie || '')?.[1];
      if (token) await db.prepare('DELETE FROM sessions WHERE token=?').run(hashToken(token));
      cookie(res, '', true);
      return json(res, { ok: true });
    }
    if (route === '/api/profile' && method === 'PUT') {
      await limit(req, 'profile', 30);
      const user = await requireUser(req),
        value = await profile(await body(req), user);
      const previous = (await get('profiles', user.id))?.value;
      await put.run('profiles', user.id, user.id, JSON.stringify(value));
      await cleanDetachedFiles(previous, user.id);
      return json(res, value);
    }
    if (route === '/api/uploads' && method === 'POST') {
      const user = await requireUser(req);
      await limit(req, 'uploads', 20);
      const data = await body(req);
      data.mime =
        {
          'audio/x-wav': 'audio/wav',
          'audio/wave': 'audio/wav',
          'audio/mp3': 'audio/mpeg',
          'audio/x-mpeg': 'audio/mpeg',
        }[data.mime] || data.mime;
      if (typeof data.mime !== 'string' || !Object.hasOwn(mediaTypes, data.mime))
        fail(400, 'Поддерживаются JPEG, PNG, WebP, MP3, WAV, OGG, MP4 и WebM.');
      if (typeof data.base64 !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(data.base64))
        fail(400, 'Некорректный файл.');
      const bytes = Buffer.from(data.base64, 'base64');
      if (!bytes.length || bytes.length > 8 * 1024 * 1024) fail(413, 'Размер файла: до 8 МБ.');
      // Reject content masquerading as a browser-renderable image or media file.
      const signatures = {
        'image/jpeg': () => bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255,
        'image/png': () =>
          bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
        'image/webp': () =>
          bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP',
        'audio/mpeg': () =>
          bytes.toString('ascii', 0, 3) === 'ID3' || (bytes[0] === 255 && (bytes[1] & 224) === 224),
        'audio/wav': () =>
          bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WAVE',
        'audio/ogg': () => bytes.toString('ascii', 0, 4) === 'OggS',
        'video/mp4': () => bytes.toString('ascii', 4, 8) === 'ftyp',
        'video/webm': () => bytes.subarray(0, 4).equals(Buffer.from([26, 69, 223, 163])),
      };
      if (!signatures[data.mime]()) fail(400, 'Содержимое файла не соответствует формату.');
      const files = await db.prepare('SELECT filename FROM uploads WHERE owner=?').all(user.id);
      let usage = 0;
      for (const row of files) {
        try {
          usage += (await fsp.stat(path.join(uploadDir, row.filename))).size;
        } catch {}
      }
      if (usage + bytes.length > 100 * 1024 * 1024) fail(413, 'Лимит файлов аккаунта — 100 МБ.');
      const id = randomUUID(),
        filename = `${id}.${mediaTypes[data.mime]}`;
      await fsp.writeFile(path.join(uploadDir, filename), bytes);
      await db.prepare('INSERT INTO uploads VALUES(?,?,?,?)').run(id, user.id, filename, data.mime);
      return json(
        res,
        {
          id,
          url: `/uploads/${filename}`,
          type: data.mime.split('/')[0],
          title: text(data.name || 'Медиа', 'Название', 1, 120),
        },
        201,
      );
    }
    const entityMatch = /^\/api\/(groups|listings|posts|events)(?:\/([^/]+))?$/.exec(route);
    if (entityMatch && ['POST', 'PUT', 'DELETE'].includes(method)) {
      const user = await requireUser(req),
        kind = entityMatch[1],
        id = entityMatch[2];
      await limit(req, 'publish', 50);
      if (method !== 'POST') {
        const existing = await get(kind, id || '');
        if (!existing) fail(404, 'Запись не найдена.');
        if (existing.owner !== user.id) fail(403, 'Вы можете изменять только свои записи.');
      }
      if (method === 'DELETE') {
        const previous = (await get(kind, id))?.value;
        await db.prepare('DELETE FROM entities WHERE kind=? AND id=?').run(kind, id);
        await db.prepare('DELETE FROM favorites WHERE kind=? AND entity_id=?').run(kind, id);
        if (kind === 'posts') {
          await db.prepare('DELETE FROM post_comments WHERE post_id=?').run(id);
          await db.prepare('DELETE FROM post_reactions WHERE post_id=?').run(id);
        }
        if (kind === 'groups')
          await db.prepare('DELETE FROM group_invites WHERE group_id=?').run(id);
        await cleanDetachedFiles(previous, user.id);
        return json(res, { ok: true });
      }
      if ((method === 'POST' && id) || (method === 'PUT' && !id)) fail(400, 'Некорректный адрес.');
      const data = await body(req),
        entityId = method === 'POST' ? randomUUID() : id;
      const priorEntity = method === 'PUT' ? await get(kind, id) : null;
      let value = {
        id: entityId,
        ownerId: user.id,
        createdAt:
          method === 'PUT' ? (await get(kind, id)).value.createdAt : new Date().toISOString(),
      };
      if (kind === 'groups') {
        if (
          !Array.isArray(data.members) ||
          data.members.length > 20 ||
          data.members.some((m) => !m || typeof m !== 'object')
        )
          fail(400, 'Добавьте не более 20 участников в формате Имя — Роль.');
        value = {
          ...value,
          type: 'group',
          name: text(data.name, 'Название', 2, 100),
          city: text(data.city, 'Город', 2, 80),
          genres: list(data.genres, 'Жанры'),
          description: text(data.description, 'Описание', 0, 3000),
          cover: await publicUrl(data.cover, user, 'Обложка'),
          members: data.members.map((m) => ({
            name: text(m.name, 'Участник', 2, 80),
            role: text(m.role, 'Роль', 2, 80),
            userId: priorEntity?.value.members?.find(
              (existing) => existing.name === m.name && existing.role === m.role,
            )?.userId,
          })),
          openPositions: list(data.openPositions || [], 'Вакансии'),
          rehearsalSchedule: text(data.rehearsalSchedule || '', 'Репетиции', 0, 300),
          collaboration: text(data.collaboration || '', 'Сотрудничество', 0, 300),
          portfolio: await portfolio(data.portfolio || [], user),
        };
      } else if (kind === 'listings') {
        if (!['musician', 'group', 'specialist'].includes(data.type))
          fail(400, 'Выберите категорию.');
        if (!['онлайн', 'офлайн', 'онлайн/офлайн'].includes(data.format))
          fail(400, 'Выберите формат.');
        if (data.expiresAt && !Number.isFinite(Date.parse(data.expiresAt)))
          fail(400, 'Укажите дату окончания.');
        value = {
          ...value,
          type: data.type,
          title: text(data.title, 'Заголовок', 3, 160),
          city: text(data.city, 'Город', 2, 80),
          description: text(data.description, 'Описание', 10, 3000),
          role: text(data.role || '', 'Роль', 0, 80),
          genres: list(data.genres || [], 'Жанры'),
          format: data.format,
          payment: text(data.payment || '', 'Оплата', 0, 120),
          expiresAt: data.expiresAt
            ? new Date(text(data.expiresAt, 'Срок актуальности', 10, 32)).toISOString()
            : null,
        };
      } else if (kind === 'events') {
        const startsAt = text(data.startsAt, 'Дата встречи', 10, 32);
        if (!Number.isFinite(Date.parse(startsAt))) fail(400, 'Укажите дату встречи.');
        value = {
          ...value,
          title: text(data.title, 'Название', 3, 160),
          city: text(data.city, 'Город', 2, 80),
          description: text(data.description, 'Описание', 10, 3000),
          place: text(data.place, 'Место', 2, 200),
          startsAt: new Date(startsAt).toISOString(),
        };
      } else {
        value = {
          ...value,
          author: (await get('profiles', user.id))?.value.name || 'Участник',
          text: text(data.text, 'Сообщение', 1, 2000),
          tags: list(data.tags || [], 'Теги', 5),
          portfolio: await portfolio(data.portfolio || [], user),
        };
      }
      const previous = (await get(kind, entityId))?.value;
      await put.run(kind, entityId, user.id, JSON.stringify(value));
      await cleanDetachedFiles(previous, user.id);
      return json(res, value, method === 'POST' ? 201 : 200);
    }
    if (route === '/api/favorites' && method === 'POST') {
      const user = await requireUser(req),
        data = await body(req);
      if (
        !['profiles', 'groups'].includes(data.kind) ||
        typeof data.id !== 'string' ||
        !(await get(data.kind, data.id))
      )
        fail(404, 'Профиль не найден.');
      if (typeof data.saved !== 'boolean') fail(400, 'Укажите состояние избранного.');
      if (data.saved)
        await db
          .prepare('INSERT OR IGNORE INTO favorites VALUES(?,?,?)')
          .run(user.id, data.id, data.kind);
      else
        await db
          .prepare('DELETE FROM favorites WHERE user_id=? AND entity_id=? AND kind=?')
          .run(user.id, data.id, data.kind);
      return json(res, { ok: true });
    }
    if (route === '/api/catalog/favorites' && method === 'GET') {
      const user = await requireUser(req),
        page = Number(url.searchParams.get('page') || 1);
      if (!Number.isSafeInteger(page) || page < 1 || page > 10000) fail(400, 'Неверная страница.');
      const rows = await db
        .prepare(
          'SELECT e.data FROM favorites f JOIN entities e ON e.id=f.entity_id AND e.kind=f.kind WHERE f.user_id=? ORDER BY e.rowid DESC LIMIT 12 OFFSET ?',
        )
        .all(user.id, (page - 1) * 12);
      const total = Number(
        (await db.prepare('SELECT count(*) AS n FROM favorites WHERE user_id=?').get(user.id)).n,
      );
      return json(res, {
        items: rows.map((r) => JSON.parse(r.data)),
        total,
        page,
        pages: Math.ceil(total / 12),
      });
    }
    if (route === '/api/messages' && method === 'GET') {
      const user = await requireUser(req);
      if (notModified(req, res, user.id)) return;
      const peer = url.searchParams.get('peer');
      if (peer) {
        const before = Number(url.searchParams.get('before') || Number.MAX_SAFE_INTEGER);
        if (!Number.isSafeInteger(before) || before < 1)
          fail(400, 'Некорректный указатель истории.');
        const rows = await db
          .prepare(
            'SELECT rowid AS sequence,id,sender,receiver,text,created AS createdAt FROM messages WHERE ((sender=? AND receiver=?) OR (sender=? AND receiver=?)) AND rowid<? ORDER BY rowid DESC LIMIT 101',
          )
          .all(user.id, peer, peer, user.id, before);
        return json(res, { messages: rows.slice(0, 100).reverse(), hasMore: rows.length > 100 });
      }
      return json(
        res,
        await db
          .prepare(
            'SELECT id,sender,receiver,text,created AS createdAt FROM (SELECT rowid,id,sender,receiver,text,created FROM messages WHERE sender=? OR receiver=? ORDER BY rowid DESC LIMIT 200) recent ORDER BY created,rowid',
          )
          .all(user.id, user.id),
      );
    }
    if (route === '/api/dialogs' && method === 'GET') {
      const user = await requireUser(req);
      const rows = await db
        .prepare(
          `SELECT e.data,m.text,m.created FROM (SELECT CASE WHEN sender=? THEN receiver ELSE sender END AS peer,MAX(rowid) AS latest FROM messages WHERE sender=? OR receiver=? GROUP BY CASE WHEN sender=? THEN receiver ELSE sender END ORDER BY latest DESC LIMIT 100) d JOIN entities e ON e.kind='profiles' AND e.id=d.peer JOIN messages m ON m.rowid=d.latest ORDER BY d.latest DESC`,
        )
        .all(user.id, user.id, user.id, user.id);
      const dialogs = rows.map((r) => ({
        profile: JSON.parse(r.data),
        last: { text: r.text, createdAt: r.created },
      }));
      return json(res, dialogs);
    }
    if (route === '/api/messages' && method === 'POST') {
      const user = await requireUser(req);
      await limit(req, 'messages', 60);
      const data = await body(req),
        receiver = text(data.receiver, 'Получатель', 1, 100);
      if (receiver === user.id) fail(400, 'Выберите другого участника.');
      if (!(await db.prepare('SELECT id FROM users WHERE id=?').get(receiver)))
        fail(404, 'Это демо-профиль. Выберите зарегистрированного участника.');
      const value = {
        id: randomUUID(),
        sender: user.id,
        receiver,
        text: text(data.text, 'Сообщение', 1, 2000),
        createdAt: new Date().toISOString(),
      };
      await db
        .prepare('INSERT INTO messages VALUES(?,?,?,?,?)')
        .run(value.id, user.id, receiver, value.text, value.createdAt);
      live.emit(receiver, 'messages');
      live.emit(user.id, 'messages');
      return json(res, value, 201);
    }
    fail(404, 'API-маршрут не найден.');
  }
  let inFlight = 0,
    uploadRequests = 0;
  const server = http.createServer({ maxHeaderSize: 16384 }, async (req, res) => {
    const isUpload = req.url.split('?')[0] === '/api/uploads' && req.method === 'POST';
    const isApi = req.url.startsWith('/api/') && !req.url.startsWith('/api/live');
    if (isApi && (inFlight >= 100 || (isUpload && uploadRequests >= 2))) {
      res.writeHead(503, {
        'Content-Type': 'application/json; charset=utf-8',
        'Retry-After': '3',
        Connection: 'close',
      });
      return res.end(JSON.stringify({ error: 'Сервер занят. Повторите через несколько секунд.' }));
    }
    if (isApi) {
      inFlight++;
      if (isUpload) uploadRequests++;
      let released = false;
      const release = () => {
        if (released) return;
        released = true;
        inFlight--;
        if (isUpload) uploadRequests--;
      };
      res.once('finish', release);
      res.once('close', release);
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self' https://www.youtube.com https://s.ytimg.com https://w.soundcloud.com https://open.spotify.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' https: http: data:; media-src 'self' https: http: blob:; connect-src 'self' https:; frame-src https://www.youtube-nocookie.com https://w.soundcloud.com https://open.spotify.com; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
    );
    try {
      if (!req.url.startsWith('/')) fail(400, 'Некорректный адрес запроса.');
      const url = new URL('http://localhost' + req.url);
      if (url.pathname.startsWith('/api/')) return await api(req, res, url);
      if (!['GET', 'HEAD'].includes(req.method)) fail(405, 'Метод не поддерживается.');
      if (
        url.pathname === '/index.html' ||
        (url.pathname.length > 1 &&
          url.pathname.endsWith('/') &&
          !url.pathname.startsWith('/uploads/'))
      ) {
        const canonicalPath =
          url.pathname === '/index.html' ? '/' : '/' + url.pathname.replace(/^\/+|\/+$/g, '');
        res.writeHead(308, { Location: canonicalPath + url.search });
        return res.end();
      }
      if (url.pathname === '/robots.txt' || url.pathname === '/sitemap.xml') {
        res.writeHead(200, {
          'Content-Type': url.pathname.endsWith('.xml')
            ? 'application/xml; charset=utf-8'
            : 'text/plain; charset=utf-8',
          'Cache-Control': 'public, max-age=300',
        });
        return res.end(
          req.method === 'HEAD'
            ? undefined
            : url.pathname.endsWith('.xml')
              ? await seo.sitemap()
              : seo.robots(),
        );
      }
      let filename, mime;
      if (url.pathname.startsWith('/uploads/')) {
        const name = url.pathname.slice(9);
        if (!/^[a-f0-9-]+\.(jpg|png|webp|mp3|wav|ogg|mp4|webm)$/.test(name))
          fail(404, 'Файл не найден.');
        const record = await db.prepare('SELECT mime FROM uploads WHERE filename=?').get(name);
        if (!record) fail(404, 'Файл не найден.');
        filename = path.join(uploadDir, name);
        mime = record.mime;
        if (!fs.existsSync(filename)) fail(404, 'Файл не найден.');
      } else {
        let decoded;
        try {
          decoded = decodeURIComponent(url.pathname);
        } catch {
          fail(400, 'Некорректный URL.');
        }
        const candidate = path.resolve(distDir, '.' + decoded);
        if (
          !candidate.startsWith(path.resolve(distDir) + path.sep) &&
          candidate !== path.resolve(distDir)
        )
          fail(403, 'Доступ запрещён.');
        filename =
          fs.existsSync(candidate) && fs.statSync(candidate).isFile()
            ? candidate
            : path.join(distDir, 'index.html');
        if (!fs.existsSync(filename))
          fail(503, 'Сначала выполните npm run build либо используйте npm run dev.');
        if (
          filename.endsWith('index.html') &&
          path.extname(decoded) &&
          path.extname(decoded) !== '.html'
        )
          fail(404, 'Файл не найден.');
        mime = mimeTypes[path.extname(filename)] || 'application/octet-stream';
      }
      const size = fs.statSync(filename).size;
      if (filename.endsWith('index.html')) {
        const modified = fs.statSync(filename).mtimeMs;
        if (!htmlTemplate || htmlModified !== modified) {
          htmlTemplate = fs.readFileSync(filename, 'utf8');
          htmlModified = modified;
        }
        const rendered = await seo.render(htmlTemplate, url.pathname, Boolean(url.search));
        res.writeHead(rendered.status, {
          'Content-Type': mime,
          'Content-Length': Buffer.byteLength(rendered.html),
          'Cache-Control': 'no-cache',
          'X-Robots-Tag': rendered.robots,
        });
        return res.end(req.method === 'HEAD' ? undefined : rendered.html);
      }
      let start = 0,
        end = size - 1,
        status = 200;
      if (req.headers.range) {
        const match = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range);
        if (!match) {
          res.writeHead(416, { 'Content-Range': `bytes */${size}` });
          return res.end();
        }
        start = Number(match[1]);
        end = match[2] ? Math.min(Number(match[2]), end) : end;
        if (start > end || start >= size) {
          res.writeHead(416, { 'Content-Range': `bytes */${size}` });
          return res.end();
        }
        status = 206;
        res.setHeader('Content-Range', `bytes ${start}-${end}/${size}`);
      }
      res.writeHead(status, {
        'Content-Type': mime,
        'Content-Length': end - start + 1,
        'Accept-Ranges': 'bytes',
        'Cache-Control': filename.endsWith('index.html')
          ? 'no-cache'
          : url.pathname.startsWith('/assets/')
            ? 'public, max-age=31536000, immutable'
            : 'public, max-age=3600',
      });
      if (req.method === 'HEAD') return res.end();
      const stream = fs.createReadStream(filename, { start, end });
      stream.on('error', () => res.destroy());
      stream.pipe(res);
    } catch (error) {
      if (res.headersSent) return res.destroy();
      if (!(error instanceof ApiError)) console.error(error);
      json(
        res,
        {
          error: error instanceof ApiError ? error.message : 'Ошибка сервера. Попробуйте ещё раз.',
        },
        error instanceof ApiError ? error.status : 500,
      );
    }
  });
  server.requestTimeout = 30000;
  server.headersTimeout = 15000;
  server.keepAliveTimeout = 5000;
  server.maxRequestsPerSocket = 1000;
  return {
    server,
    db: db.raw || db,
    database: db,
    close: () => {
      live.close();
      return new Promise((resolve) =>
        server.close(async () => {
          await db.close();
          resolve();
        }),
      );
    },
  };
}
