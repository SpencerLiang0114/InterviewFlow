'use client';
import { Button } from '@/components/ui/button';
export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <main id="main" className="state-page">
      <h1>We couldn’t load this page</h1>
      <p>Your saved work is still on the server. Check your connection and try again.</p>
      <Button onClick={reset}>Try again</Button>
      <p className="small muted">
        For local setup, start Supabase and run <code>pnpm local:env</code>.
      </p>
    </main>
  );
}
