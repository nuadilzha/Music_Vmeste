import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '@/shared/api';
import { useApp } from '@/app/AppProvider';
import type { Message, Profile } from '@/shared/types';
import { Avatar, Empty, LoginRequired, formatDate } from '@/components/UI';
import { useEntity } from '@/shared/hooks';
type History = { messages: (Message & { sequence: number })[]; hasMore: boolean };
type Dialog = { profile: Profile; last: { text: string; createdAt: string } };
export function MessagesPage() {
  const { data } = useApp();
  return (
    <div className="page-shell container messages-page">
      <div className="section-header">
        <div>
          <div className="eyebrow">Первый шаг к совместной музыке</div>
          <h1>Сообщения</h1>
        </div>
        <Link className="ghost-btn" to="/chats">
          Общий чат и чаты команды
        </Link>
      </div>
      {data.user ? (
        <Inbox key={data.user.id} userId={data.user.id} />
      ) : (
        <LoginRequired text="Войдите, чтобы общаться с участниками и получать отклики." />
      )}
    </div>
  );
}
function Inbox({ userId }: { userId: string }) {
  const { data, notice } = useApp();
  const [params, setParams] = useSearchParams();
  const selected = params.get('to') || '';
  const [dialogs, setDialogs] = useState<Dialog[]>([]),
    [messages, setMessages] = useState<History['messages']>([]),
    [hasMore, setHasMore] = useState(false),
    [error, setError] = useState(''),
    [text, setText] = useState(''),
    [busy, setBusy] = useState(false),
    [olderBusy, setOlderBusy] = useState(false);
  const { value: peer } = useEntity<Profile>(
    'profiles',
    selected || undefined,
    data.profiles.find((p) => p.id === selected),
  );
  const valid = Boolean(peer?.ownerId && peer.id !== userId);
  const end = useRef<HTMLDivElement>(null);
  const currentPeer = useRef(selected);
  currentPeer.current = selected;
  useEffect(() => {
    setMessages([]);
    setText('');
    setHasMore(false);
    setError('');
    let stopped = false,
      loading = false,
      firstLoad = true;
    const controller = new AbortController();
    async function load() {
      if (loading) return;
      loading = true;
      try {
        const next = await api<Dialog[]>('/dialogs', 'GET', undefined, controller.signal);
        if (stopped) return;
        setDialogs(next.filter((d) => d.profile));
        if (selected) {
          const history = await api<History>(
            `/messages?peer=${encodeURIComponent(selected)}`,
            'GET',
            undefined,
            controller.signal,
          );
          if (stopped) return;
          setMessages((old) => {
            const byId = new Map([...old, ...history.messages].map((m) => [m.id, m]));
            return [...byId.values()].sort((a, b) => a.sequence - b.sequence);
          });
          if (firstLoad) {
            setHasMore(history.hasMore);
            firstLoad = false;
          }
          const incoming = [...history.messages].reverse().find((m) => m.receiver === userId);
          if (incoming && !document.hidden) {
            await api('/messages/read', 'POST', { peer: selected, messageId: incoming.id });
            if (!stopped) window.dispatchEvent(new window.Event('music-vmeste:read'));
          }
        }
        setError('');
      } catch (e) {
        if (!stopped) setError((e as Error).message);
      } finally {
        loading = false;
      }
    }
    void load();
    const update = () => {
      if (!document.hidden) void load();
    };
    const timer = window.setInterval(update, 30000);
    window.addEventListener('music-vmeste:update', update);
    window.addEventListener('focus', update);
    return () => {
      stopped = true;
      controller.abort();
      window.clearInterval(timer);
      window.removeEventListener('music-vmeste:update', update);
      window.removeEventListener('focus', update);
    };
  }, [selected, userId]);
  const latest = messages.at(-1)?.id;
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'nearest' });
  }, [latest]);
  async function older() {
    const first = messages[0]?.sequence;
    if (!first) return;
    const target = selected;
    setOlderBusy(true);
    try {
      const history = await api<History>(
        `/messages?peer=${encodeURIComponent(target)}&before=${first}`,
      );
      if (currentPeer.current !== target) return;
      setMessages((old) => [...history.messages, ...old]);
      setHasMore(history.hasMore);
    } catch (e) {
      notice((e as Error).message, true);
    } finally {
      setOlderBusy(false);
    }
  }
  async function send(e: FormEvent) {
    e.preventDefault();
    if (!valid) return;
    const target = selected,
      content = text;
    setBusy(true);
    try {
      await api<Message>('/messages', 'POST', { receiver: target, text: content });
      if (currentPeer.current === target) setText('');
      window.dispatchEvent(new window.Event('music-vmeste:update'));
    } catch (e) {
      notice((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      {error && (
        <p role="alert" className="form-error">
          {error} Повторяем подключение…
        </p>
      )}
      <div className={`inbox ${selected ? 'has-selection' : ''}`}>
        <aside className="panel-card conversation-list">
          <h2>Диалоги</h2>
          {dialogs.map((d) => (
            <button
              key={d.profile.id}
              className={`conversation ${selected === d.profile.id ? 'active' : ''}`}
              onClick={() => setParams({ to: d.profile.id })}
            >
              <Avatar name={d.profile.name} photo={d.profile.photo} />
              <div>
                <strong>{d.profile.name}</strong>
                <span>{d.last.text}</span>
              </div>
            </button>
          ))}
          {!dialogs.length && (
            <p className="muted">Откройте профиль участника и нажмите «Написать».</p>
          )}
          <Link className="link-btn" to="/search?real=1">
            Найти участников ↗
          </Link>
        </aside>
        {valid && peer ? (
          <section className="chat-panel">
            <div className="chat-header">
              <button
                className="icon-btn mobile-back"
                aria-label="К списку диалогов"
                onClick={() => setParams({})}
              >
                ←
              </button>
              <Avatar name={peer.name} photo={peer.photo} />
              <Link to={`/profile/${peer.id}`}>
                <strong>{peer.name}</strong>
                <span className="muted">{peer.role}</span>
              </Link>
            </div>
            <div className="chat-messages" role="log" aria-label="Переписка">
              {hasMore && (
                <button className="ghost-btn" disabled={olderBusy} onClick={() => void older()}>
                  {olderBusy ? 'Загружаем…' : 'Показать ранние сообщения'}
                </button>
              )}
              {!messages.length && (
                <p className="muted">Расскажите о своей идее и предложите познакомиться.</p>
              )}
              {messages.map((m) => (
                <div className={`chat-bubble ${m.sender === userId ? 'mine' : ''}`} key={m.id}>
                  <p>{m.text}</p>
                  <time dateTime={m.createdAt}>
                    {formatDate(m.createdAt)} {m.sender === userId ? '· Отправлено' : ''}
                  </time>
                </div>
              ))}
              <div ref={end} />
            </div>
            <form className="chat-compose" onSubmit={send}>
              <label className="sr-only" htmlFor="message-text">
                Сообщение
              </label>
              <textarea
                id="message-text"
                required
                maxLength={2000}
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="Ваше сообщение…"
                rows={2}
              />
              <button className="primary-btn" disabled={busy || !text.trim()}>
                {busy ? 'Отправляем…' : 'Отправить'}
              </button>
            </form>
          </section>
        ) : (
          <Empty
            title={selected ? 'Получатель недоступен' : 'Начните разговор'}
            text="Выберите диалог или найдите участника для нового проекта."
            to="/search?real=1"
          />
        )}
      </div>
    </>
  );
}
