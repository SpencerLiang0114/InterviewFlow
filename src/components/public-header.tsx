import Link from 'next/link';
import { Brand } from '@/components/brand';
import { activeMemberships, identity } from '@/modules/identity/service';

export async function PublicHeader() {
  const { user } = await identity();
  const showWorkspace = !user || (await activeMemberships()).length > 0;
  return (
    <header className="public-header">
      <Brand />
      <nav aria-label="Main">
        <Link href="/dashboard">My applications</Link>
        {showWorkspace && <Link href="/workspace">Team workspace</Link>}
      </nav>
    </header>
  );
}
