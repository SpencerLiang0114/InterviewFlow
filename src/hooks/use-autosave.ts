'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Result } from '@/lib/result';
type Ack = { revision: number; updatedAt: string };
type SaveState = {
  kind: 'saved' | 'saving' | 'unsaved' | 'error' | 'conflict';
  at?: string;
  message?: string;
};
export function useAutosave<T>(
  initial: T,
  initialRevision: number,
  save: (revision: number, value: T) => Promise<Result<Ack>>,
  initialTime?: string,
) {
  const latest = useRef(initial);
  const acknowledged = useRef(JSON.stringify(initial));
  const version = useRef(initialRevision);
  const flight = useRef<Promise<boolean> | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const blocked = useRef(false);
  const saveFn = useRef(save);
  useEffect(() => {
    saveFn.current = save;
  }, [save]);
  const [state, setState] = useState<SaveState>({ kind: 'saved', at: initialTime });
  const flush = useCallback(async (): Promise<boolean> => {
    if (timer.current) clearTimeout(timer.current);
    if (blocked.current) return false;
    if (flight.current) return flight.current;
    const run = async () => {
      while (JSON.stringify(latest.current) !== acknowledged.current) {
        const value = structuredClone(latest.current);
        const serialized = JSON.stringify(value);
        setState({ kind: 'saving' });
        try {
          const result = await saveFn.current(version.current, value);
          if (!result.ok) {
            blocked.current = !!result.conflict;
            setState({ kind: result.conflict ? 'conflict' : 'error', message: result.error });
            return false;
          }
          version.current = result.data.revision;
          acknowledged.current = serialized;
          setState({ kind: 'saved', at: result.data.updatedAt });
        } catch {
          setState({
            kind: 'error',
            message: 'Your latest changes have not been saved. Check your connection and retry.',
          });
          return false;
        }
      }
      return true;
    };
    flight.current = run();
    try {
      return await flight.current;
    } finally {
      flight.current = null;
    }
  }, []);
  const change = useCallback(
    (value: T) => {
      latest.current = structuredClone(value);
      if (blocked.current) return;
      if (timer.current) clearTimeout(timer.current);
      if (JSON.stringify(value) !== acknowledged.current) {
        setState({ kind: 'unsaved' });
        timer.current = setTimeout(() => {
          void flush();
        }, 800);
      }
    },
    [flush],
  );
  const reset = useCallback((value: T, revision: number, at: string) => {
    latest.current = value;
    version.current = revision;
    acknowledged.current = JSON.stringify(value);
    blocked.current = false;
    setState({ kind: 'saved', at });
  }, []);
  useEffect(() => {
    const beforeUnload = (e: BeforeUnloadEvent) => {
      if (JSON.stringify(latest.current) !== acknowledged.current) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', beforeUnload);
    return () => {
      window.removeEventListener('beforeunload', beforeUnload);
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);
  return {
    state,
    change,
    flush,
    reset,
    revision: () => version.current,
    value: () => latest.current,
  };
}
