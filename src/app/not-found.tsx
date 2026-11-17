import Link from 'next/link';
export default function NotFound() {
  return (
    <main id="main" className="state-page">
      <h1>Page unavailable</h1>
      <Link href="/" className="button">
        Go to InterviewFlow
      </Link>
    </main>
  );
}
