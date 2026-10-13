import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '@/shared/api';
import { useApp } from '@/app/AppProvider';
import type { Profile } from '@/shared/types';
import { LoginRequired, EntityCard } from '@/components/UI';
import { ImageField, MediaEditor } from '@/components/MediaEditor';
import { TagPicker } from '@/components/TagPicker';
import { MusicPlayer } from '@/components/MusicPlayer';
import { genresList, rolesList } from '@/shared/catalog';
import { musicSource } from '@/shared/music';
export function MyProfilePage() {
  const { data } = useApp();
  const profile = data.profiles.find((p) => p.id === data.user?.id);
  return (
    <div className="page-shell container">
      {profile ? (
        <ProfileEditor key={profile.id} initial={profile} />
      ) : (
        <LoginRequired text="Создайте аккаунт, чтобы рассказать о себе и показать свои работы." />
      )}
    </div>
  );
}
function ProfileEditor({ initial }: { initial: Profile }) {
  const { refresh, notice, data } = useApp();
  const [params, setParams] = useSearchParams();
  const step = ['basic', 'music', 'collaboration'].includes(params.get('step') || '')
    ? params.get('step')!
    : 'basic';
  const [draft, setDraft] = useState(initial),
    [busy, setBusy] = useState(false),
    [uploads, setUploads] = useState(0),
    [error, setError] = useState(''),
    [preview, setPreview] = useState(false);
  const update = <K extends keyof Profile>(key: K, value: Profile[K]) =>
    setDraft((p) => ({ ...p, [key]: value }));
  const uploadState = (active: boolean) => setUploads((n) => n + (active ? 1 : -1));
  const completed = [
    Boolean(draft.name && draft.city && draft.role),
    Boolean(draft.description),
    Boolean(draft.photo),
    Boolean(draft.genres.length),
    Boolean(draft.portfolio.length),
  ].filter(Boolean).length;
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy || uploads) return;
    if (!draft.name.trim() || !draft.city.trim() || draft.role.length < 2) {
      setParams({ step: 'basic' });
      setError('Заполните имя, город и роль.');
      return;
    }
    if (draft.music?.url && !musicSource(draft.music.url)) {
      setParams({ step: 'music' });
      setError('Добавьте HTTPS-ссылку на музыку.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await api('/profile', 'PUT', draft);
      await refresh();
      notice('Профиль сохранён');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <div className="section-header">
        <div>
          <div className="eyebrow">Ваш звук и ваши идеи</div>
          <h1>Мой профиль</h1>
          <p className="muted">{data.user?.email}</p>
        </div>
        <Link to={`/profile/${draft.id}`} className="ghost-btn">
          Посмотреть профиль ↗
        </Link>
      </div>
      <div className="profile-completion">
        <div>
          <strong>Ваш профиль готов на {completed * 20}%</strong>
          <span className="muted">
            {completed < 5
              ? 'Добавьте фото, описание, жанры и первую работу — так проще познакомиться.'
              : 'Ваш звук готов к новым знакомствам.'}
          </span>
        </div>
        <progress max="5" value={completed} />
      </div>
      <div className="editor-with-preview">
        <form className="panel-card editor" onSubmit={save} noValidate>
          <nav className="editor-steps" aria-label="Шаги профиля">
            {[
              ['basic', 'Основное'],
              ['music', 'Музыка'],
              ['collaboration', 'Сотрудничество'],
            ].map(([v, t], i) => (
              <button
                type="button"
                key={v}
                aria-current={step === v ? 'step' : undefined}
                className={step === v ? 'active' : ''}
                onClick={() => setParams({ step: v })}
              >
                <span>{i + 1}</span>
                {t}
              </button>
            ))}
          </nav>
          <div hidden={step !== 'basic'}>
            <div className="editor-grid">
              <label>
                Имя
                <input
                  required
                  minLength={2}
                  maxLength={80}
                  value={draft.name}
                  onChange={(e) => update('name', e.target.value)}
                />
              </label>
              <label>
                Город
                <input
                  required
                  minLength={2}
                  maxLength={80}
                  value={draft.city}
                  onChange={(e) => update('city', e.target.value)}
                />
              </label>
              <label>
                Тип профиля
                <select
                  value={draft.type}
                  onChange={(e) => update('type', e.target.value as Profile['type'])}
                >
                  <option value="musician">Музыкант</option>
                  <option value="specialist">Специалист</option>
                </select>
              </label>
              <label>
                Роль
                <input
                  required
                  list="profile-roles"
                  minLength={2}
                  maxLength={80}
                  value={draft.role}
                  onChange={(e) => update('role', e.target.value)}
                  placeholder="Гитарист, продюсер…"
                />
                <datalist id="profile-roles">
                  {rolesList.map((r) => (
                    <option key={r} value={r} />
                  ))}
                </datalist>
              </label>
              <label>
                Опыт
                <select
                  value={draft.experience}
                  onChange={(e) => update('experience', e.target.value as Profile['experience'])}
                >
                  {['Начинающий', 'Любитель', 'Опытный', 'Профи'].map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              </label>
              <label className="full-width">
                О себе
                <textarea
                  maxLength={3000}
                  value={draft.description}
                  onChange={(e) => update('description', e.target.value)}
                  rows={4}
                  placeholder="Какую музыку любите и что хотели бы создать?"
                />
              </label>
              <ImageField
                label="Фото"
                value={draft.photo}
                onChange={(v) => update('photo', v)}
                onUploadState={uploadState}
              />
              <ImageField
                label="Обложка"
                value={draft.cover}
                onChange={(v) => update('cover', v)}
                onUploadState={uploadState}
              />
            </div>
          </div>
          <div hidden={step !== 'music'}>
            <TagPicker
              label="Жанры"
              value={draft.genres}
              options={genresList}
              onChange={(v) => update('genres', v)}
            />
            <TagPicker
              label="Навыки и инструменты"
              value={draft.instruments || []}
              options={['Гитара', 'Вокал', 'Бас', 'Барабаны', 'Клавиши', 'Сведение', 'Аранжировка']}
              onChange={(v) => update('instruments', v)}
              max={20}
            />
            <section className="personal-music">
              <h2>Ваша пластинка</h2>
              <p className="muted">
                Этот трек будет звучать в вашем профиле и на главной после входа. Другие участники
                выбирают свою музыку.
              </p>
              <label>
                Название трека
                <input
                  maxLength={120}
                  value={draft.music?.title || ''}
                  placeholder="Исполнитель — название"
                  onChange={(e) =>
                    update('music', { url: draft.music?.url || '', title: e.target.value })
                  }
                />
              </label>
              <label>
                Ссылка на музыку
                <input
                  type="url"
                  maxLength={2000}
                  value={draft.music?.url || ''}
                  placeholder="YouTube, SoundCloud, Spotify или HTTPS-ссылка на MP3"
                  onChange={(e) =>
                    update('music', {
                      title: draft.music?.title || 'Моя музыка',
                      url: e.target.value,
                    })
                  }
                />
              </label>
              <p className="field-hint">
                Площадки могут ограничивать доступ или встраивание отдельных треков. Воспроизведение
                запускается нажатием.
              </p>
              <button type="button" className="link-btn" onClick={() => update('music', undefined)}>
                Вернуть музыку по умолчанию
              </button>
              <MusicPlayer track={draft.music?.url ? draft.music : undefined} />
            </section>
            <MediaEditor
              items={draft.portfolio}
              onChange={(v) => update('portfolio', v)}
              onUploadState={uploadState}
            />
          </div>
          <div hidden={step !== 'collaboration'}>
            <label>
              Кого или что ищете
              <input
                maxLength={200}
                value={draft.lookingFor || ''}
                onChange={(e) => update('lookingFor', e.target.value)}
                placeholder="Ищу барабанщика для инди-группы"
              />
            </label>
            <label>
              Доступность
              <input
                maxLength={200}
                value={draft.availability || ''}
                onChange={(e) => update('availability', e.target.value)}
                placeholder="Репетиции по выходным, онлайн…"
              />
            </label>
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={Boolean(draft.openToProjects)}
                onChange={(e) => update('openToProjects', e.target.checked)}
              />
              Открыт к проектам
            </label>
            <label>
              Ссылки — каждая с новой строки
              <textarea
                value={draft.links?.join('\n') || ''}
                onChange={(e) => update('links', e.target.value.split('\n'))}
                rows={3}
                placeholder="https://soundcloud.com/your-name"
              />
            </label>
          </div>
          {error && (
            <p role="alert" className="form-error">
              {error}
            </p>
          )}
          <div className="form-actions">
            <button className="primary-btn" disabled={busy || uploads > 0}>
              {busy ? 'Сохраняем…' : 'Сохранить профиль'}
            </button>
            {step !== 'collaboration' && (
              <button
                type="button"
                className="ghost-btn"
                onClick={() => setParams({ step: step === 'basic' ? 'music' : 'collaboration' })}
              >
                Следующий шаг →
              </button>
            )}
          </div>
        </form>
        <aside className="profile-preview">
          <button className="link-btn" onClick={() => setPreview((v) => !v)}>
            {preview ? 'Скрыть' : 'Предпросмотр карточки'}
          </button>
          {preview && <EntityCard item={draft} />}
          <p className="muted">
            Покажите свой характер: настоящее фото, несколько слов о себе и запись вашей музыки.
          </p>
        </aside>
      </div>
      <section className="section-block">
        <div className="section-header">
          <h2>Мои группы</h2>
          <Link to="/groups/new" className="ghost-btn">
            Создать группу
          </Link>
        </div>
        {data.groups
          .filter((g) => g.ownerId === data.user?.id)
          .map((g) => (
            <Link className="owned-row" key={g.id} to={`/group/${g.id}`}>
              {g.name} ↗
            </Link>
          ))}
      </section>
    </>
  );
}
