import React, { useEffect, useState } from 'react';

const PAGE_SIZE = 6;

export default function PaginatedList({ items, children, label = 'elementos', resetKey = '', busy = false }) {
  const [position, setPosition] = useState({ page: 1, resetKey });
  const pageCount = Math.max(1, Math.ceil(items.length / PAGE_SIZE));
  const page = position.resetKey === resetKey ? Math.min(position.page, pageCount) : 1;
  const start = (page - 1) * PAGE_SIZE;
  const first = Math.max(1, Math.min(page - 2, pageCount - 4));
  const numbers = Array.from({ length: Math.min(5, pageCount) }, (_, index) => first + index);
  useEffect(() => {
    setPosition(current => current.resetKey === resetKey && current.page <= pageCount
      ? current : { page: current.resetKey === resetKey ? Math.min(current.page, pageCount) : 1, resetKey });
  }, [pageCount, resetKey]);
  const go = next => setPosition({ page: Math.max(1, Math.min(next, pageCount)), resetKey });
  const numberButton = number => <button key={number} type="button" className="table-page-button" aria-label={`Ir a la página ${number}`} aria-current={page === number ? 'page' : undefined} disabled={busy} onClick={() => go(number)}>{number}</button>;

  return <>
    {children(items.slice(start, start + PAGE_SIZE))}
    {items.length > 0 && <div className="table-pagination">
      <span className="table-pagination-summary" role="status" aria-live="polite">Mostrando {start + 1}–{Math.min(start + PAGE_SIZE, items.length)} de {items.length} {label}</span>
      <nav aria-label={`Paginación de ${label}`} className="table-pagination-controls">
        <button type="button" className="btn btn-outline btn-sm" disabled={busy || page === 1} onClick={() => go(page - 1)}>Anterior</button>
        {first > 1 && <>{numberButton(1)}{first > 2 && <span aria-hidden="true">…</span>}</>}
        {numbers.map(numberButton)}
        {numbers.at(-1) < pageCount && <>{numbers.at(-1) < pageCount - 1 && <span aria-hidden="true">…</span>}{numberButton(pageCount)}</>}
        <button type="button" className="btn btn-outline btn-sm" disabled={busy || page === pageCount} onClick={() => go(page + 1)}>Siguiente</button>
      </nav>
    </div>}
  </>;
}
