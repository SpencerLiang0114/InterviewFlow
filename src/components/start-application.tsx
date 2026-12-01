'use client';
import { useState } from 'react';
import { startApplication } from '@/modules/applications/actions';
import { Button } from '@/components/ui/button';
export function StartApplication({
  cycleId,
  label = 'Start application',
}: {
  cycleId: string;
  label?: string;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  return (
    <>
      <Button
        disabled={pending}
        onClick={async () => {
          setPending(true);
          setError('');
          try {
            const result = await startApplication(cycleId);
            if (!result.ok) setError(result.error);
          } catch {
            setError('Could not start your application. Please try again.');
          } finally {
            setPending(false);
          }
        }}
      >
        {pending ? 'Opening application…' : label}
      </Button>
      {error && (
        <p role="alert" className="error-text">
          {error}
        </p>
      )}
    </>
  );
}
