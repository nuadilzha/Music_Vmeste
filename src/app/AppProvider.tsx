import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { Snapshot } from '@/shared/types';
import { api } from '@/shared/api';
type Context = {
  data: Snapshot;
  refresh: () => Promise<void>;
  notice: (message: string, error?: boolean) => void;
  toggleFavorite: (kind: string, id: string) => Promise<void>;
};
const AppContext = createContext<Context | null>(null);
export function useApp() {
  const context = useContext(AppContext);
  if (!context) throw new Error('AppProvider missing');
  return context;
}
export function AppProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<Snapshot | null>(null),
    [error, setError] = useState(''),
    [toast, setToast] = useState<{ message: string; error: boolean } | null>(null);
  const latestRequest = useRef(0);
  const refresh = useCallback(async () => {
    const requestId = ++latestRequest.current;
    const next = await api<Snapshot>('/bootstrap');
    if (requestId === latestRequest.current) {
      setData(next);
      setError('');
    }
  }, []);
  const notice = useCallback(
    (message: string, isError = false) => setToast({ message, error: isError }),
    [],
  );
  useEffect(() => {
    refresh().catch((e) => setError(e.message));
  }, [refresh]);
  const accountId = data?.user?.id;
  useEffect(() => {
    if (!accountId || typeof EventSource === 'undefined') return;
    const events = new EventSource('/api/live');
    const receive = () => window.dispatchEvent(new window.Event('music-vmeste:update'));
    events.addEventListener('update', receive);
    return () => events.close();
  }, [accountId]);
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 6000);
    return () => window.clearTimeout(timer);
  }, [toast]);
  useEffect(() => {
    const handler = () => {
      refresh().catch(() => {});
    };
    window.addEventListener('focus', handler);
    return () => window.removeEventListener('focus', handler);
  }, [refresh]);
  const toggleFavorite = async (kind: string, id: string) => {
    if (!data?.user) {
      notice('Войдите, чтобы сохранять избранное.', true);
      return;
    }
    try {
      const saved = !data.favorites.some((f) => f.kind === kind && f.id === id);
      await api('/favorites', 'POST', { kind, id, saved });
      await refresh();
      notice(saved ? 'Добавлено в избранное' : 'Удалено из избранного');
    } catch (e) {
      notice((e as Error).message, true);
    }
  };
  if (!data)
    return (
      <div className="startup">
        <div className="brand-mark">♫</div>
        <h1>Музыка вместе</h1>
        {error ? (
          <>
            <p role="alert">{error}</p>
            <button
              className="primary-btn"
              onClick={() => refresh().catch((e) => setError(e.message))}
            >
              Повторить
            </button>
          </>
        ) : (
          <p role="status">Загружаем сообщество…</p>
        )}
      </div>
    );
  return (
    <AppContext.Provider value={{ data, refresh, notice, toggleFavorite }}>
      {children}
      {toast && (
        <div
          className={`toast ${toast.error ? 'error' : ''}`}
          role={toast.error ? 'alert' : 'status'}
        >
          {toast.message}
          <button aria-label="Закрыть уведомление" onClick={() => setToast(null)}>
            ×
          </button>
        </div>
      )}
    </AppContext.Provider>
  );
}
