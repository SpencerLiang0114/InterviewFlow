import Link from 'next/link';
import { Brand } from '@/components/brand';
export function PublicHeader() {
  return (
    <header className="public-header">
      <Brand />
      <nav aria-label="Main">
        <Link href="/dashboard">My applications</Link>
        <Link href="/workspace">Team workspace</Link>
      </nav>
    </header>
  );
}
