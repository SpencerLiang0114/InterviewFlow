import Link from 'next/link';
export default function NotFound() {
  return (
    <main id="main" className="state-page">
      <h1>Page unavailable</h1>
      <p>This link may be incomplete or the page may no longer be available.</p>
      <Link href="/" className="button">
        Go to InterviewFlow
      </Link>
    </main>
  );
}
