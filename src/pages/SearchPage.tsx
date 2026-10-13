import { useSearchParams, Link } from 'react-router-dom';
import { Search, SlidersHorizontal, X } from 'lucide-react';
import { useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { genresList, rolesList } from '@/shared/catalog';
import { EntityCard, Empty } from '@/components/UI';
import { Pagination, SkeletonCards } from '@/components/CatalogUI';
import { useCatalog } from '@/shared/hooks';
import type { Profile, Group } from '@/shared/types';
export function SearchPage() {
  const [params, setParams] = useSearchParams();
  const [filters, setFilters] = useState(false);
  const tab = ['profiles', 'groups', 'specialists'].includes(params.get('tab') || '')
    ? params.get('tab')!
    : 'profiles';
  const update = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key !== 'page') next.delete('page');
    if (key === 'tab') next.delete('role');
    setParams(next, { replace: key === 'q' });
  };
  const query = new URLSearchParams(params);
  query.delete('tab');
  if (tab !== 'groups') query.set('type', tab === 'specialists' ? 'specialist' : 'musician');
  const result = useCatalog<Profile | Group>(
    tab === 'groups' ? 'groups' : 'profiles',
    query.toString(),
  );
  const active = [...params.entries()].filter(
    ([k, v]) => v && ['city', 'genre', 'role', 'real', 'open', 'audio'].includes(k),
  );
  const labels: Record<string, string> = {
    real: 'Реальные участники',
    open: 'Открыты к проектам',
    audio: 'С аудио',
  };
  const fields = (
    <div className="filter-grid">
      <label>
        Город
        <input
          value={params.get('city') || ''}
          onChange={(e) => update('city', e.target.value)}
          placeholder="Все города"
        />
      </label>
      <label>
        Жанр
        <select value={params.get('genre') || ''} onChange={(e) => update('genre', e.target.value)}>
          <option value="">Все жанры</option>
          {genresList.map((g) => (
            <option key={g}>{g}</option>
          ))}
        </select>
      </label>
      {tab !== 'groups' && (
        <label>
          Роль
          <select value={params.get('role') || ''} onChange={(e) => update('role', e.target.value)}>
            <option value="">Все роли</option>
            {rolesList.map((r) => (
              <option key={r}>{r}</option>
            ))}
          </select>
        </label>
      )}
      {[
        ['real', 'Только реальные участники'],
        ['audio', 'Есть аудиоработы'],
        ...(tab !== 'groups' ? [['open', 'Открыт к проектам']] : []),
      ].map(([k, label]) => (
        <label className="checkbox-label" key={k}>
          <input
            type="checkbox"
            checked={params.get(k) === '1'}
            onChange={(e) => update(k, e.target.checked ? '1' : '')}
          />
          {label}
        </label>
      ))}
      <button className="link-btn" onClick={() => setParams({ tab })}>
        Сбросить фильтры
      </button>
    </div>
  );
  return (
    <div className="page-shell container">
      <div className="section-header">
        <div>
          <div className="eyebrow">На одной волне</div>
          <h1>Найдите свою команду</h1>
          <p className="muted">Сначала послушайте. Затем познакомьтесь.</p>
        </div>
        {tab === 'groups' && (
          <Link className="primary-btn" to="/groups/new">
            Создать группу
          </Link>
        )}
      </div>
      <section className="panel-card search-panel">
        <div className="search-row">
          <div className="searchbar">
            <Search size={19} />
            <input
              aria-label="Поиск"
              placeholder="Имя, роль, город или направление…"
              value={params.get('q') || ''}
              onChange={(e) => update('q', e.target.value)}
            />
          </div>
          <Dialog.Root open={filters} onOpenChange={setFilters}>
            <Dialog.Trigger className="ghost-btn">
              <SlidersHorizontal size={17} />
              Фильтры {active.length > 0 && `· ${active.length}`}
            </Dialog.Trigger>
            <Dialog.Portal>
              <Dialog.Overlay className="dialog-overlay" />
              <Dialog.Content className="filter-dialog">
                <Dialog.Title>Настройте поиск</Dialog.Title>
                <Dialog.Description className="muted">
                  Найдите людей для вашей следующей идеи.
                </Dialog.Description>
                <Dialog.Close className="icon-btn dialog-close" aria-label="Закрыть фильтры">
                  <X size={20} />
                </Dialog.Close>
                {fields}
                <Dialog.Close className="primary-btn full">Показать результаты</Dialog.Close>
              </Dialog.Content>
            </Dialog.Portal>
          </Dialog.Root>
        </div>
        <div className="tabs" role="group" aria-label="Категории поиска">
          {[
            ['profiles', 'Музыканты'],
            ['groups', 'Группы'],
            ['specialists', 'Специалисты'],
          ].map(([v, t]) => (
            <button
              key={v}
              className={`tab ${tab === v ? 'active' : ''}`}
              aria-pressed={tab === v}
              onClick={() => update('tab', v)}
            >
              {t}
            </button>
          ))}
        </div>
      </section>
      <div className="results-toolbar">
        <span className="muted" role="status">
          {result.loading ? 'Ищем вашу команду…' : `Найдено: ${result.total}`}
        </span>
        <label className="sort-field">
          <span className="sr-only">Сортировка</span>
          <select
            aria-label="Сортировка"
            value={params.get('sort') || 'new'}
            onChange={(e) => update('sort', e.target.value)}
          >
            <option value="new">Сначала новые</option>
            <option value="name">По имени</option>
          </select>
        </label>
      </div>
      {!!active.length && (
        <div className="tags active-filters">
          {active.map(([k, v]) => (
            <button key={k} className="tag active" onClick={() => update(k, '')}>
              {labels[k] || v}
              <X size={12} />
            </button>
          ))}
        </div>
      )}
      {result.error ? (
        <Empty title="Не удалось загрузить каталог" text={result.error} />
      ) : result.loading ? (
        <SkeletonCards />
      ) : result.items.length ? (
        <>
          <div className="card-grid">
            {result.items.map((p) => (
              <EntityCard key={p.id} item={p} />
            ))}
          </div>
          <Pagination
            page={result.page}
            pages={result.pages}
            onChange={(p) => update('page', String(p))}
          />
        </>
      ) : (
        <>
          <Empty
            title="Пока никого не нашли"
            text="Попробуйте другой инструмент или ближайший город."
          />
          <button className="ghost-btn" onClick={() => setParams({ tab })}>
            Сбросить фильтры
          </button>
        </>
      )}
    </div>
  );
}
