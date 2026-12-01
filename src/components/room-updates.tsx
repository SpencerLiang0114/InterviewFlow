'use client';
import { useEffect, useEffectEvent } from 'react';
import { useRouter } from 'next/navigation';
import { enterRoom } from '@/modules/coding/actions';

export function RoomUpdates({
  applicationId,
  version,
  staff = false,
}: {
  applicationId: string;
  version: string;
  staff?: boolean;
}) {
  const router = useRouter();
  const refreshIfChanged = useEffectEvent((next: string | null) => {
    if (next !== version) router.refresh();
  });
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const url = `/api/applications/${applicationId}/interview-room${staff ? '?view=staff' : ''}`;
    let timer: ReturnType<typeof setTimeout>;
    let entered = staff;
    async function poll() {
      try {
        if (!document.hidden && navigator.onLine) {
          if (!entered) entered = await enterRoom(applicationId);
          if (signal.aborted) return;
          const response = await fetch(url, { cache: 'no-store', signal });
          if (response.ok || response.status === 401 || response.status === 404) {
            const next = response.ok ? (await response.json()).version : null;
            if (!signal.aborted) refreshIfChanged(next);
          }
        }
      } catch {
        /* Retry after reconnecting. */
      }
      if (!signal.aborted) timer = setTimeout(poll, 3500);
    }
    void poll();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [applicationId, staff]);
  return null;
}
