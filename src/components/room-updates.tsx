'use client';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { enterRoom, roomVersion } from '@/modules/coding/actions';

export function RoomUpdates({
  id,
  version,
  staff = false,
}: {
  id: string;
  version: string;
  staff?: boolean;
}) {
  const router = useRouter();
  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    let entered = staff;
    async function poll() {
      try {
        if (!document.hidden && navigator.onLine) {
          if (!entered) entered = await enterRoom(id);
          if ((await roomVersion(id, staff)) !== version && active) router.refresh();
        }
      } catch {
        /* Retry after reconnecting. */
      }
      if (active) timer = setTimeout(poll, 3500);
    }
    void poll();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [id, version, staff, router]);
  return null;
}
