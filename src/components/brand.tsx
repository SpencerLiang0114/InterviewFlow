import Link from 'next/link';
export function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <Link href="/" className="brand" aria-label="InterviewFlow home">
      <span className="brand-mark" aria-hidden="true">
        <span />
        <span />
        <span />
      </span>
      {!compact && (
        <span>
          Interview<span className="brand-light">Flow</span>
        </span>
      )}
    </Link>
  );
}
