import { useCallback, useEffect, useState } from 'react';
import { useApp } from './AppContext';

/** Loads data from the store; errors are reported through the app context. */
export function useLoad<T>(loader: () => Promise<T>, deps: unknown[]) {
  const { reportError } = useApp();
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const run = useCallback(loader, deps);

  const reload = useCallback(async () => {
    setLoading(true);
    setFailed(false);
    try {
      setData(await run());
    } catch (e) {
      setFailed(true);
      reportError(e);
    } finally {
      setLoading(false);
    }
  }, [run, reportError]);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { data, setData, loading, failed, reload };
}
