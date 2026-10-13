import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { api } from '@/shared/api';
import { useApp } from '@/app/AppProvider';
import { Avatar, formatDate, splitList, Empty, Portfolio } from '@/components/UI';
import { MediaEditor } from '@/components/MediaEditor';
import { Pagination, SkeletonCards } from '@/components/CatalogUI';
import { useCatalog } from '@/shared/hooks';
import type { Post, MediaItem } from '@/shared/types';
type Activity = {
  likes: number;
  liked: boolean;
  comments: { id: string; owner: string; text: string; createdAt: string; author: string }[];
};
function PostActivity({ postId }: { postId: string }) {
  const { data, notice } = useApp();
  const [open, setOpen] = useState(false),
    [activity, setActivity] = useState<Activity | null>(null),
    [text, setText] = useState(''),
    [busy, setBusy] = useState(false),
    [revision, setRevision] = useState(0),
    [error, setError] = useState('');
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    void api<Activity>(`/posts/${postId}/activity`, 'GET', undefined, controller.signal)
      .then((v) => {
        setActivity(v);
        setError('');
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message);
      });
    return () => controller.abort();
  }, [postId, open, revision]);
  async function change(path: string, payload?: unknown, method = 'POST') {
    if (busy) return;
    setBusy(true);
    try {
      await api(`/posts/${postId}/${path}`, method, payload);
      setRevision((v) => v + 1);
      if (path === 'comments') setText('');
    } catch (e) {
      notice((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <button className="link-btn" onClick={() => setOpen((v) => !v)}>
        {open ? 'Скрыть обсуждение' : 'Обсудить и поддержать'}
      </button>
      {open && (
        <div className="comment-list">
          {error && <p role="alert">{error}</p>}
          {activity && (
            <>
              <button
                className={`tag ${activity.liked ? 'active' : ''}`}
                disabled={!data.user || busy}
                onClick={() => void change('reaction', { liked: !activity.liked })}
              >
                ♥ {activity.likes} · Поддержать
              </button>
              {activity.comments.map((c) => (
                <article className="comment-item" key={c.id}>
                  <strong>{c.author}</strong>
                  <p className="preserve-text">{c.text}</p>
                  <small>{formatDate(c.createdAt)}</small>
                  {c.owner === data.user?.id && (
                    <button
                      className="link-btn danger"
                      disabled={busy}
                      onClick={() => void change(`comments/${c.id}`, undefined, 'DELETE')}
                    >
                      Удалить комментарий
                    </button>
                  )}
                </article>
              ))}
              {!activity.comments.length && <p className="muted">Начните обсуждение.</p>}
              {activity.comments.length === 50 && (
                <p className="field-hint">Показаны последние 50 комментариев.</p>
              )}
            </>
          )}
          {data.user ? (
            <form
              className="inline-form"
              onSubmit={(e) => {
                e.preventDefault();
                void change('comments', { text });
              }}
            >
              <input
                aria-label="Комментарий"
                required
                maxLength={1000}
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="Ваш комментарий…"
              />
              <button className="primary-btn" disabled={busy || !text.trim()}>
                Ответить
              </button>
            </form>
          ) : (
            <Link className="link-btn" to="/auth">
              Войдите, чтобы участвовать
            </Link>
          )}
        </div>
      )}
    </>
  );
}
export function CommunityPage() {
  const { data, refresh, notice } = useApp();
  const [text, setText] = useState(''),
    [tags, setTags] = useState(''),
    [filter, setFilter] = useState(''),
    [busy, setBusy] = useState(false),
    [deleting, setDeleting] = useState(''),
    [media, setMedia] = useState<MediaItem[]>([]),
    [uploads, setUploads] = useState(0),
    [page, setPage] = useState(1);
  const result = useCatalog<Post>(
    'posts',
    new URLSearchParams({ tag: filter, page: String(page) }).toString(),
    data.posts,
  );
  const allTags = [...new Set(data.posts.flatMap((p) => p.tags))];
  async function publish(e: FormEvent) {
    e.preventDefault();
    if (uploads) return;
    setBusy(true);
    try {
      await api('/posts', 'POST', { text, tags: splitList(tags), portfolio: media });
      await refresh();
      setText('');
      setTags('');
      setMedia([]);
      setPage(1);
      notice('Публикация добавлена');
    } catch (e) {
      notice((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  }
  async function remove(id: string) {
    setBusy(true);
    try {
      await api(`/posts/${id}`, 'DELETE');
      await refresh();
      setDeleting('');
    } catch (e) {
      notice((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="page-shell container">
      <div className="section-header">
        <div>
          <div className="eyebrow">Обменивайтесь идеями</div>
          <h1>Сообщество</h1>
          <p className="muted">Новые записи, знакомства и вдохновение от музыкантов.</p>
        </div>
        <button
          className="ghost-btn"
          onClick={() => void refresh().catch((e) => notice(e.message, true))}
        >
          Обновить ленту
        </button>
      </div>
      <div className="community-layout">
        <div className="community-feed">
          {data.user ? (
            <form className="panel-card composer" onSubmit={publish}>
              <label>
                О чём хотите рассказать?
                <textarea
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  required
                  maxLength={2000}
                  rows={3}
                  placeholder="Поделитесь записью, спросите совет или предложите сыграть вместе…"
                />
              </label>
              <label>
                Теги через запятую
                <input
                  value={tags}
                  onChange={(e) => setTags(e.target.value)}
                  maxLength={500}
                  placeholder="джем, вокал, Алматы"
                />
              </label>
              <details>
                <summary className="link-btn">Добавить фото, аудио или видео</summary>
                <MediaEditor
                  items={media}
                  onChange={setMedia}
                  onUploadState={(active) => setUploads((n) => n + (active ? 1 : -1))}
                />
              </details>
              <button className="primary-btn" disabled={busy || uploads > 0 || !text.trim()}>
                {busy ? 'Подождите…' : 'Опубликовать'}
              </button>
            </form>
          ) : (
            <div className="panel-card">
              <p>Присоединитесь, чтобы участвовать в беседе.</p>
              <Link className="primary-btn" to="/auth">
                Войти
              </Link>
            </div>
          )}
          {result.error && <p role="alert">{result.error}</p>}
          {result.loading ? (
            <SkeletonCards />
          ) : (
            result.items.map((p) => {
              const author = data.profiles.find((u) => u.id === p.ownerId);
              return (
                <article className="panel-card message-card" key={p.id}>
                  <div className="message-header">
                    <Avatar name={author?.name || p.author} photo={author?.photo} />
                    <div>
                      {p.ownerId ? (
                        <Link to={`/profile/${p.ownerId}`}>
                          <h3>{author?.name || p.author}</h3>
                        </Link>
                      ) : (
                        <h3>{p.author}</h3>
                      )}
                      <span className="muted">
                        {p.isDemo ? 'Пример публикации' : formatDate(p.createdAt)}
                      </span>
                    </div>
                  </div>
                  <p className="preserve-text">{p.text}</p>
                  {!!p.portfolio?.length && (
                    <div className="post-media">
                      <Portfolio items={p.portfolio} />
                    </div>
                  )}
                  <div className="tags">
                    {p.tags.map((t) => (
                      <button
                        className="tag"
                        key={t}
                        onClick={() => {
                          setFilter(t);
                          setPage(1);
                        }}
                      >
                        #{t}
                      </button>
                    ))}
                  </div>
                  <PostActivity postId={p.id} />
                  {p.ownerId === data.user?.id && (
                    <div className="listing-actions">
                      {deleting === p.id ? (
                        <>
                          <span>Удалить публикацию?</span>
                          <button
                            className="danger-btn"
                            disabled={busy}
                            onClick={() => void remove(p.id)}
                          >
                            Удалить
                          </button>
                          <button className="link-btn" onClick={() => setDeleting('')}>
                            Отмена
                          </button>
                        </>
                      ) : (
                        <button className="link-btn danger" onClick={() => setDeleting(p.id)}>
                          Удалить
                        </button>
                      )}
                    </div>
                  )}
                </article>
              );
            })
          )}
          {!result.loading && !result.items.length && (
            <Empty title="Пока тихо" text="Начните новую беседу или выберите другой тег." />
          )}
          <Pagination page={result.page} pages={result.pages} onChange={setPage} />
        </div>
        <aside className="panel-card sidebar-panel">
          <div className="eyebrow">Темы сообщества</div>
          <h2>Что обсуждаем</h2>
          <div className="tags">
            <button
              className={`tag ${!filter ? 'active' : ''}`}
              onClick={() => {
                setFilter('');
                setPage(1);
              }}
            >
              Все темы
            </button>
            {allTags.map((t) => (
              <button
                className={`tag ${filter === t ? 'active' : ''}`}
                key={t}
                onClick={() => {
                  setFilter(t);
                  setPage(1);
                }}
              >
                #{t}
              </button>
            ))}
          </div>
          <p className="muted">
            Будьте доброжелательны, уважайте авторство и поддерживайте новые идеи.
          </p>
          <Link to="/events" className="link-btn">
            Найти ближайший джем ↗
          </Link>
        </aside>
      </div>
    </div>
  );
}
