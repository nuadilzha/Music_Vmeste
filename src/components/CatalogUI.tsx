export function Pagination({
  page,
  pages,
  onChange,
}: {
  page: number;
  pages: number;
  onChange: (page: number) => void;
}) {
  if (pages < 2) return null;
  return (
    <nav className="pagination" aria-label="Страницы результатов">
      <button className="ghost-btn" disabled={page <= 1} onClick={() => onChange(page - 1)}>
        ← Назад
      </button>
      <span>
        {page} / {pages}
      </span>
      <button className="ghost-btn" disabled={page >= pages} onClick={() => onChange(page + 1)}>
        Далее →
      </button>
    </nav>
  );
}
export function SkeletonCards() {
  return (
    <div className="card-grid" role="status" aria-label="Загружаем результаты">
      {Array.from({ length: 6 }, (_, i) => (
        <div className="skeleton-card" key={i}>
          <div />
          <span />
          <span />
          <span />
        </div>
      ))}
    </div>
  );
}
