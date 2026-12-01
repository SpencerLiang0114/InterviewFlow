'use client';
import { Brand } from '@/components/brand';
import { Button } from '@/components/ui/button';
export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <main id="main" className="state-page">
      <Brand />
      <h1>Couldn’t load this page</h1>
      <p>Check your connection and try again.</p>
      <Button onClick={reset}>Try again</Button>
    </main>
  );
}
