import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useApp } from '@/app/AppProvider';
import { api, RequestError } from '@/shared/api';
import type { Chat, ChatHistory, ChatMessage, Profile } from '@/shared/types';
import { useCatalog } from '@/shared/hooks';
import { Avatar, LoginRequired, formatDate } from '@/components/UI';

export function ChatsPage() {
  const { data } = useApp();
  return (
    <div className="page-shell container">
      <div className="section-header">
        <div>
          <div className="eyebrow">Общайтесь и собирайте команду</div>
          <h1>Чаты</h1>
          <p className="muted">Общий чат для всех участников и закрытые чаты вашей команды.</p>
        </div>
        <Link className="ghost-btn" to="/messages">
          Личные сообщения
        </Link>
      </div>
      {data.user ? (
        <ChatRooms key={data.user.id} userId={data.user.id} />
      ) : (
        <LoginRequired text="Войдите, чтобы участвовать в общем чате и создавать свои чаты." />
      )}
    </div>
  );
}

function MemberPicker({
  selected,
  onChange,
  excluded = [],
}: {
  selected: string[];
  onChange: (ids: string[]) => void;
  excluded?: string[];
}) {
  const [search, setSearch] = useState('');
  const catalog = useCatalog<Profile>(
    'profiles',
    new URLSearchParams({ q: search, real: '1', limit: '36' }).toString(),
  );
  const available = catalog.items.filter((p) => !excluded.includes(p.id));
  return (
    <fieldset className="chat-members-picker">
      <legend>Участники</legend>
      <label>
        Поиск участников
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Имя участника"
        />
      </label>
      <div className="chat-member-options">
        {available
          .filter((p) => p.name.toLocaleLowerCase().includes(search.toLocaleLowerCase()))
          .map((p) => (
            <label key={p.id} className="chat-member-option">
              <input
                type="checkbox"
                checked={selected.includes(p.id)}
                disabled={!selected.includes(p.id) && selected.length >= 50 - excluded.length}
                onChange={(e) =>
                  onChange(
                    e.target.checked ? [...selected, p.id] : selected.filter((id) => id !== p.id),
                  )
                }
              />
              {p.name}
            </label>
          ))}
      </div>
      {!available.length && (
        <p className="muted">Других участников пока нет. Вы сможете добавить их позже.</p>
      )}
      <p className="muted">
        Выбрано: {selected.length}. Можно добавить до {Math.max(0, 50 - excluded.length)}{' '}
        участников.
      </p>
    </fieldset>
  );
}

function ChatRooms({ userId }: { userId: string }) {
  const { notice, refresh } = useApp();
  const [params, setParams] = useSearchParams();
  const selected = params.get('room') ?? 'general';
  const [chats, setChats] = useState<Chat[]>([]);
  const [error, setError] = useState('');
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [memberIds, setMemberIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const revision = useRef(0);
  useEffect(() => {
    const controller = new AbortController();
    let stopped = false;
    let loading = false;
    async function load() {
      if (loading) return;
      loading = true;
      const version = revision.current;
      try {
        const next = await api<Chat[]>('/chats', 'GET', undefined, controller.signal);
        if (!stopped && version === revision.current) {
          setChats(next);
          setError('');
        }
      } catch (e) {
        if (!stopped) {
          setError((e as Error).message);
          if (e instanceof RequestError && e.status === 401) void refresh().catch(() => {});
        }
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
  }, [refresh]);
  async function create(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    revision.current++;
    try {
      const chat = await api<Chat>('/chats', 'POST', { name, memberIds });
      revision.current++;
      setChats((old) => [...old.filter((c) => c.id !== chat.id), chat]);
      setParams({ room: chat.id });
      setCreating(false);
      setName('');
      setMemberIds([]);
      notice('Чат создан');
    } catch (e) {
      notice((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  }
  const chat = chats.find((c) => c.id === selected);
  return (
    <>
      {error && (
        <p className="form-error" role="alert">
          {error} Повторяем подключение…
        </p>
      )}
      {creating && (
        <form className="panel-card chat-create" onSubmit={create}>
          <h2>Новый чат</h2>
          <label>
            Название чата
            <input required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <MemberPicker selected={memberIds} onChange={setMemberIds} excluded={[userId]} />
          <p className="muted">
            Переписку видят только участники. Создатель может добавить других участников позже; им
            будет доступна вся история.
          </p>
          <div className="listing-actions">
            <button className="primary-btn" disabled={busy || !name.trim()}>
              {busy ? 'Создаём…' : 'Создать чат'}
            </button>
            <button type="button" className="ghost-btn" onClick={() => setCreating(false)}>
              Отмена
            </button>
          </div>
        </form>
      )}
      <div className={`inbox ${selected ? 'has-selection' : ''}`}>
        <aside className="panel-card conversation-list">
          <h2>Ваши чаты</h2>
          <button className="primary-btn" onClick={() => setCreating(true)}>
            Новый чат
          </button>
          {[...chats]
            .sort((a, b) =>
              a.id === 'general'
                ? -1
                : b.id === 'general'
                  ? 1
                  : (b.lastMessage?.createdAt || b.createdAt).localeCompare(
                      a.lastMessage?.createdAt || a.createdAt,
                    ),
            )
            .map((c) => (
              <button
                className={`conversation ${selected === c.id ? 'active' : ''}`}
                key={c.id}
                onClick={() => setParams({ room: c.id })}
              >
                <Avatar name={c.name} />
                <div>
                  <strong>{c.name}</strong>
                  <span>{c.lastMessage?.text || `${c.memberCount} участников`}</span>
                </div>
              </button>
            ))}
        </aside>
        {chat ? (
          <Room
            key={chat.id}
            chat={chat}
            userId={userId}
            onBack={() => setParams({ room: '' })}
            onUpdate={(next) => {
              revision.current++;
              setChats((old) => old.map((c) => (c.id === next.id ? { ...c, ...next } : c)));
            }}
          />
        ) : (
          <p role="status" className="panel-card">
            {chats.length ? 'Чат недоступен. Выберите чат из списка.' : 'Загружаем чаты…'}
          </p>
        )}
      </div>
    </>
  );
}

function Room({
  chat,
  userId,
  onUpdate,
  onBack,
}: {
  chat: Chat;
  userId: string;
  onBack: () => void;
  onUpdate: (chat: Pick<Chat, 'id'> & Partial<Chat>) => void;
}) {
  const { data, notice, refresh } = useApp();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [adding, setAdding] = useState(false);
  const [memberIds, setMemberIds] = useState<string[]>([]);
  const [membersBusy, setMembersBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const mounted = useRef(true);
  const historyLoaded = useRef(false);
  const cursor = useRef<number | null>(null);
  const latestId = messages.at(-1)?.id;
  const merge = (next: ChatMessage[]) => {
    if (!next.length) return;
    setMessages((old) =>
      [...new Map([...old, ...next].map((m) => [m.id, m])).values()].sort(
        (a, b) => a.sequence - b.sequence,
      ),
    );
  };
  useEffect(() => {
    const controller = new AbortController();
    mounted.current = true;
    let loading = false;
    async function load() {
      if (loading) return;
      loading = true;
      try {
        let more = true;
        while (more && !controller.signal.aborted) {
          const incremental = cursor.current !== null;
          const next = await api<ChatHistory>(
            `/chats/${chat.id}/messages${incremental ? `?after=${cursor.current}` : ''}`,
            'GET',
            undefined,
            controller.signal,
          );
          if (mounted.current && !controller.signal.aborted) {
            merge(next.messages);
            if (!incremental && !historyLoaded.current) setHasMore(next.hasMore);
            cursor.current = next.messages.at(-1)?.sequence ?? cursor.current ?? 0;
            setLoaded(true);
            setError('');
          }
          more = incremental && next.hasMore;
        }
      } catch (e) {
        if (mounted.current && !controller.signal.aborted) {
          setError((e as Error).message);
          if (e instanceof RequestError && e.status === 401) void refresh().catch(() => {});
        }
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
      mounted.current = false;
      controller.abort();
      window.clearInterval(timer);
      window.removeEventListener('music-vmeste:update', update);
      window.removeEventListener('focus', update);
    };
  }, [chat.id, refresh]);
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'nearest' });
  }, [latestId]);
  async function older() {
    setLoadingOlder(true);
    try {
      const next = await api<ChatHistory>(
        `/chats/${chat.id}/messages?before=${messages[0].sequence}`,
      );
      if (mounted.current) {
        merge(next.messages);
        historyLoaded.current = true;
        setHasMore(next.hasMore);
      }
    } catch (e) {
      notice((e as Error).message, true);
    } finally {
      if (mounted.current) setLoadingOlder(false);
    }
  }
  async function send(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const message = await api<ChatMessage>(`/chats/${chat.id}/messages`, 'POST', { text });
      if (mounted.current) {
        merge([message]);
        setText('');
        setError('');
        onUpdate({ id: chat.id, lastMessage: message });
      }
    } catch (e) {
      notice((e as Error).message, true);
    } finally {
      if (mounted.current) setBusy(false);
    }
  }
  async function addMembers(e: FormEvent) {
    e.preventDefault();
    setMembersBusy(true);
    try {
      const next = await api<Chat>(`/chats/${chat.id}/members`, 'POST', { memberIds });
      if (mounted.current) {
        onUpdate(next);
        setMemberIds([]);
        setAdding(false);
        notice('Участники добавлены');
      }
    } catch (e) {
      notice((e as Error).message, true);
    } finally {
      if (mounted.current) setMembersBusy(false);
    }
  }
  return (
    <section className="chat-panel">
      <div className="chat-header">
        <button className="icon-btn mobile-back" aria-label="К списку чатов" onClick={onBack}>
          ←
        </button>
        <Avatar name={chat.name} />
        <div>
          <h2>{chat.name}</h2>
          <span className="muted">
            {chat.id === 'general'
              ? 'Доступен всем зарегистрированным участникам'
              : `${chat.memberCount} участников · Закрытый чат`}
          </span>
        </div>
        {chat.ownerId === userId && (
          <button className="ghost-btn" onClick={() => setAdding((v) => !v)}>
            Добавить участников
          </button>
        )}
      </div>
      {chat.id !== 'general' && (
        <details className="chat-member-details">
          <summary>Участники чата ({chat.memberCount})</summary>
          <div className="tags">
            {chat.memberIds.map((id) => (
              <Link key={id} className="tag" to={`/profile/${id}`}>
                {data.profiles.find((p) => p.id === id)?.name || 'Участник'}
                {id === chat.ownerId ? ' · создатель' : ''}
              </Link>
            ))}
          </div>
        </details>
      )}
      {adding && (
        <form className="chat-add-members" onSubmit={addMembers}>
          <MemberPicker selected={memberIds} onChange={setMemberIds} excluded={chat.memberIds} />
          <button className="primary-btn" disabled={membersBusy || !memberIds.length}>
            Добавить выбранных
          </button>
        </form>
      )}
      {error && (
        <p role="alert" className="form-error">
          {error} Повторяем подключение…
        </p>
      )}
      <div className="chat-messages" role="log" aria-label="Переписка чата">
        {hasMore && (
          <button className="ghost-btn" disabled={loadingOlder} onClick={() => void older()}>
            {loadingOlder ? 'Загружаем…' : 'Показать ранние сообщения'}
          </button>
        )}
        {!loaded ? (
          <p role="status">Загружаем сообщения…</p>
        ) : (
          !messages.length && <p className="muted">Сообщений пока нет. Начните разговор!</p>
        )}
        {messages.map((m) => {
          const author = data.profiles.find((p) => p.id === m.sender);
          return (
            <div className={`chat-bubble ${m.sender === userId ? 'mine' : ''}`} key={m.id}>
              <Link to={`/profile/${m.sender}`} className="chat-author">
                {m.authorName || author?.name || 'Участник'}
              </Link>
              <p>{m.text}</p>
              <time dateTime={m.createdAt}>{formatDate(m.createdAt)}</time>
            </div>
          );
        })}
        <div ref={end} />
      </div>
      <form className="chat-compose" onSubmit={send}>
        <label className="sr-only" htmlFor="chat-message">
          Сообщение в чат
        </label>
        <textarea
          id="chat-message"
          required
          maxLength={2000}
          rows={2}
          placeholder="Ваше сообщение…"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <button className="primary-btn" disabled={!loaded || busy || !text.trim()}>
          {busy ? 'Отправляем…' : 'Отправить'}
        </button>
      </form>
    </section>
  );
}
