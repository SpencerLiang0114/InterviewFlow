import Link from 'next/link';
import { Brand } from '@/components/brand';
import { activeMemberships, identity } from '@/modules/identity/service';

export async function PublicHeader({
  applicationsCurrent = false,
}: {
  applicationsCurrent?: boolean;
}) {
  const { user } = await identity();
  const showWorkspace = user && (await activeMemberships()).length > 0;
  return (
    <header className="public-header">
      <Brand />
      <nav aria-label="Main">
        {user ? (
          <Link href="/dashboard" aria-current={applicationsCurrent ? 'page' : undefined}>
            My applications
          </Link>
        ) : (
          <Link href="/sign-in">Sign in</Link>
        )}
        {showWorkspace && <Link href="/workspace">Team workspace</Link>}
      </nav>
    </header>
  );
}
