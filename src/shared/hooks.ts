import { useEffect, useState } from 'react';
import { api } from './api';
import type { CatalogResult } from './types';

export function useCatalog<T>(kind: string, params: string, revision?: unknown) {
  const [result, setResult] = useState<CatalogResult<T>>({
    items: [],
    total: 0,
    page: 1,
    pages: 0,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    const timer = window.setTimeout(() => {
      void api<CatalogResult<T>>(`/catalog/${kind}?${params}`, 'GET', undefined, controller.signal)
        .then((value) => {
          if (!controller.signal.aborted) setResult(value);
        })
        .catch((e) => {
          if (!controller.signal.aborted) setError(e.message);
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    }, 150);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [kind, params, revision]);
  return { ...result, loading, error };
}
export function useEntity<T>(kind: string, id?: string, initial?: T) {
  const [state, setState] = useState<{ id?: string; value?: T; error: string; loading: boolean }>({
    id,
    value: initial,
    error: '',
    loading: !initial,
  });
  useEffect(() => {
    const controller = new AbortController();
    setState({ id, value: initial, error: '', loading: !initial });
    if (id)
      void api<T>(
        `/entities/${kind}/${encodeURIComponent(id)}`,
        'GET',
        undefined,
        controller.signal,
      )
        .then((value) => {
          if (!controller.signal.aborted) setState({ id, value, error: '', loading: false });
        })
        .catch((e) => {
          if (!controller.signal.aborted) setState({ id, error: e.message, loading: false });
        });
    return () => controller.abort();
  }, [kind, id, initial]);
  return state.id === id ? state : { id, value: initial, error: '', loading: !initial };
}
