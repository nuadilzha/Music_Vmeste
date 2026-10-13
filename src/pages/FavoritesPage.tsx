import { useState } from 'react';
import { useCatalog } from '@/shared/hooks';
import type { Profile, Group } from '@/shared/types';
import { Pagination, SkeletonCards } from '@/components/CatalogUI';
import { useApp } from '@/app/AppProvider';
import { EntityCard, Empty, LoginRequired } from '@/components/UI';
export function FavoritesPage() {
  const { data } = useApp();
  const [page, setPage] = useState(1);
  const result = useCatalog<Profile | Group>('favorites', `page=${page}`, data.favorites);
  const items = result.items;
  return (
    <div className="page-shell container">
      <div className="section-header">
        <div>
          <div className="eyebrow">Ваша подборка</div>
          <h1>Избранное</h1>
        </div>
      </div>
      {!data.user ? (
        <LoginRequired text="Сохраняйте участников и группы, чтобы вернуться к ним позже." />
      ) : result.error ? (
        <p role="alert">{result.error}</p>
      ) : result.loading ? (
        <SkeletonCards />
      ) : items.length ? (
        <div className="card-grid">
          {items.map((i) => (
            <EntityCard key={i.id} item={i} />
          ))}
        </div>
      ) : (
        <Empty
          title="Здесь будут ваши люди"
          text="Нажмите на сердечко в карточке участника или группы."
          to="/search"
        />
      )}
      <Pagination page={result.page} pages={result.pages} onChange={setPage} />
    </div>
  );
}
