import Link from 'next/link';
import { LockKeyhole } from 'lucide-react';
export function Denied({
  message = 'This application is unavailable or you do not have an active assignment.',
}: {
  message?: string;
}) {
  return (
    <main id="main" className="state-page">
      <LockKeyhole size={28} />
      <h1>Access unavailable</h1>
      <p>{message}</p>
      <Link className="button secondary" href="/dashboard">
        Return to your dashboard
      </Link>
    </main>
  );
}
export function Empty({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="empty-state">
      <h2>{title}</h2>
      {children ? <p>{children}</p> : null}
    </div>
  );
}
