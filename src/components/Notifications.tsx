import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bell } from 'lucide-react';
import { useApp } from '@/app/AppProvider';
import { api } from '@/shared/api';
import { Empty, LoginRequired } from './UI';
type Notifications = {
  unread: number;
  invites: { id: string; group_id: string; groupName: string }[];
};
export function useNotifications() {
  const { data } = useApp();
  const [value, setValue] = useState<Notifications>({ unread: 0, invites: [] });
  const [error, setError] = useState('');
  const userId = data.user?.id;
  useEffect(() => {
    if (!userId) {
      setValue({ unread: 0, invites: [] });
      return;
    }
    let stopped = false,
      busy = false;
    const controller = new AbortController();
    const load = async () => {
      if (busy || document.hidden) return;
      busy = true;
      try {
        const next = await api<Notifications>(
          '/notifications',
          'GET',
          undefined,
          controller.signal,
        );
        if (!stopped) {
          setValue(next);
          setError('');
        }
      } catch (e) {
        if (!stopped) setError((e as Error).message);
      } finally {
        busy = false;
      }
    };
    void load();
    const timer = window.setInterval(() => void load(), 30000);
    window.addEventListener('music-vmeste:update', load);
    window.addEventListener('music-vmeste:read', load);
    window.addEventListener('focus', load);
    return () => {
      stopped = true;
      controller.abort();
      clearInterval(timer);
      window.removeEventListener('music-vmeste:update', load);
      window.removeEventListener('music-vmeste:read', load);
      window.removeEventListener('focus', load);
    };
  }, [userId]);
  return { ...value, error };
}
export function NotificationBell() {
  const { data } = useApp();
  const state = useNotifications();
  if (!data.user) return null;
  const count = state.unread + state.invites.length;
  return (
    <Link
      className="icon-btn"
      to="/notifications"
      aria-label={`Уведомления${count ? `: ${count}` : ''}`}
    >
      <Bell size={19} />
      {count > 0 && <span className="badge-count">{count > 99 ? '99+' : count}</span>}
    </Link>
  );
}
export function NotificationsPage() {
  const { data, refresh, notice } = useApp();
  const state = useNotifications();
  const [busy, setBusy] = useState('');
  async function answer(id: string, accept: boolean) {
    setBusy(id);
    try {
      await api(`/invites/${id}`, 'POST', { accept });
      await refresh();
      window.dispatchEvent(new window.Event('music-vmeste:update'));
      notice(accept ? 'Вы присоединились к группе' : 'Приглашение отклонено');
    } catch (e) {
      notice((e as Error).message, true);
    } finally {
      setBusy('');
    }
  }
  return (
    <div className="page-shell container">
      <div className="section-header">
        <h1>Уведомления</h1>
      </div>
      {!data.user ? (
        <LoginRequired />
      ) : (
        <>
          {state.error && <p role="alert">{state.error}</p>}
          {state.unread > 0 && (
            <Link className="owned-row" to="/messages">
              Новые сообщения: {state.unread} →
            </Link>
          )}
          {state.invites.map((i) => (
            <div className="panel-card notification-item" key={i.id}>
              <p>
                Вас приглашают в{' '}
                <Link className="link-btn" to={`/group/${i.group_id}`}>
                  {i.groupName}
                </Link>
              </p>
              <button
                className="primary-btn"
                disabled={busy === i.id}
                onClick={() => void answer(i.id, true)}
              >
                Принять
              </button>
              <button
                className="ghost-btn"
                disabled={busy === i.id}
                onClick={() => void answer(i.id, false)}
              >
                Отклонить
              </button>
            </div>
          ))}
          {!state.unread && !state.invites.length && (
            <Empty
              title="Всё прочитано"
              text="Здесь появятся приглашения в группы и новые сообщения."
            />
          )}
        </>
      )}
    </div>
  );
}
