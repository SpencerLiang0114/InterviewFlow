import { Brand } from '@/components/brand';
import Link from 'next/link';
export default function NotFound() {
  return (
    <main id="main" className="state-page">
      <Brand />
      <h1>Page unavailable</h1>
      <Link href="/" className="button">
        Go to InterviewFlow
      </Link>
    </main>
  );
}
