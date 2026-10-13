import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useApp } from '@/app/AppProvider';
import { useCatalog } from '@/shared/hooks';
import { api } from '@/shared/api';
import type { MusicEvent } from '@/shared/types';
import { Empty, formatDate } from '@/components/UI';
import { Pagination, SkeletonCards } from '@/components/CatalogUI';
export function EventsPage() {
  const { data, notice } = useApp();
  const [city, setCity] = useState(''),
    [page, setPage] = useState(1),
    [revision, setRevision] = useState(0),
    [editing, setEditing] = useState<Partial<MusicEvent> | null>(null),
    [busy, setBusy] = useState(false),
    [deleting, setDeleting] = useState('');
  const result = useCatalog<MusicEvent>(
    'events',
    new URLSearchParams({ city, page: String(page) }).toString(),
    revision,
  );
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    try {
      const values = Object.fromEntries(new FormData(e.currentTarget));
      await api(`/events${editing?.id ? '/' + editing.id : ''}`, editing?.id ? 'PUT' : 'POST', {
        ...values,
        startsAt: new Date(String(values.startsAt)).toISOString(),
      });
      setEditing(null);
      setRevision((v) => v + 1);
      notice('Встреча сохранена');
    } catch (e) {
      notice((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  }
  async function remove(id: string) {
    setBusy(true);
    try {
      await api(`/events/${id}`, 'DELETE');
      setRevision((v) => v + 1);
      setDeleting('');
    } catch (e) {
      notice((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  }
  const localDate = (value?: string) => {
    if (!value) return '';
    const date = new Date(value);
    date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
    return date.toISOString().slice(0, 16);
  };
  return (
    <div className="page-shell container">
      <div className="section-header">
        <div>
          <div className="eyebrow">Из онлайна на сцену</div>
          <h1>Джемы и встречи</h1>
          <p className="muted">Играйте, знакомьтесь и пробуйте новое вместе.</p>
        </div>
        {data.user ? (
          <button className="primary-btn" onClick={() => setEditing({})}>
            Организовать встречу
          </button>
        ) : (
          <Link className="primary-btn" to="/auth">
            Войти и организовать
          </Link>
        )}
      </div>
      <label className="event-city">
        Город
        <input
          placeholder="Все города"
          value={city}
          onChange={(e) => {
            setCity(e.target.value);
            setPage(1);
          }}
        />
      </label>
      {editing && (
        <form className="panel-card editor" onSubmit={save} key={editing.id || 'new'}>
          <h2>{editing.id ? 'Редактировать встречу' : 'Новая встреча'}</h2>
          <div className="editor-grid">
            <label>
              Название
              <input
                name="title"
                required
                minLength={3}
                maxLength={160}
                defaultValue={editing.title}
              />
            </label>
            <label>
              Город
              <input
                name="city"
                required
                minLength={2}
                maxLength={80}
                defaultValue={editing.city || city}
              />
            </label>
            <label>
              Дата и время
              <input
                name="startsAt"
                type="datetime-local"
                required
                defaultValue={localDate(editing.startsAt)}
              />
            </label>
            <label>
              Место
              <input
                name="place"
                required
                minLength={2}
                maxLength={200}
                defaultValue={editing.place}
              />
            </label>
            <label className="full-width">
              Описание
              <textarea
                name="description"
                required
                minLength={10}
                maxLength={3000}
                defaultValue={editing.description}
                rows={4}
              />
            </label>
          </div>
          <div className="form-actions">
            <button className="primary-btn" disabled={busy}>
              Сохранить встречу
            </button>
            <button type="button" className="ghost-btn" onClick={() => setEditing(null)}>
              Отмена
            </button>
          </div>
        </form>
      )}
      {result.error && <p role="alert">{result.error}</p>}
      {result.loading ? (
        <SkeletonCards />
      ) : (
        <div className="opportunity-grid section-block">
          {result.items.map((event) => (
            <article key={event.id} className="panel-card">
              <div className="event-date">
                {formatDate(event.startsAt)}
                {Date.parse(event.startsAt) < Date.now() ? ' · Завершено' : ''}
              </div>
              <h2>{event.title}</h2>
              <div className="meta-row">
                <span>{event.city}</span>
                <span>{event.place}</span>
              </div>
              <p className="preserve-text">{event.description}</p>
              {event.ownerId === data.user?.id ? (
                <div className="listing-actions">
                  <button className="ghost-btn" onClick={() => setEditing(event)}>
                    Редактировать
                  </button>
                  {deleting === event.id ? (
                    <>
                      <button
                        className="danger-btn"
                        disabled={busy}
                        onClick={() => void remove(event.id)}
                      >
                        Подтвердить удаление
                      </button>
                      <button className="link-btn" onClick={() => setDeleting('')}>
                        Отмена
                      </button>
                    </>
                  ) : (
                    <button className="link-btn danger" onClick={() => setDeleting(event.id)}>
                      Удалить
                    </button>
                  )}
                </div>
              ) : (
                <Link
                  className="primary-btn"
                  to={data.user ? `/messages?to=${event.ownerId}` : '/auth'}
                >
                  Написать организатору
                </Link>
              )}
            </article>
          ))}
        </div>
      )}
      {!result.loading && !result.items.length && (
        <Empty
          title="Создайте первую встречу"
          text="Пригласите музыкантов на джем, открытую репетицию или творческую встречу."
        />
      )}
      <Pagination page={result.page} pages={result.pages} onChange={setPage} />
    </div>
  );
}
