'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { withdrawApplication } from '@/modules/applications/actions';
import { Button } from '@/components/ui/button';
export function Withdraw({ id }: { id: string }) {
  const [confirm, setConfirm] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const router = useRouter();
  return (
    <div className="withdraw-block">
      {confirm ? (
        <>
          <p>
            Withdraw this application? The team will stop reviewing it. Your submitted copy will
            remain available.
          </p>
          <Button
            variant="outline"
            disabled={pending}
            onClick={async () => {
              setPending(true);
              try {
                const r = await withdrawApplication(id);
                if (r.ok) router.refresh();
                else setError(r.error);
              } catch {
                setError('Withdrawal was not confirmed. Try again.');
              } finally {
                setPending(false);
              }
            }}
          >
            Confirm withdrawal
          </Button>
          <button className="text-button" onClick={() => setConfirm(false)}>
            Keep application
          </button>
        </>
      ) : (
        <button className="text-button" onClick={() => setConfirm(true)}>
          Withdraw application
        </button>
      )}
      {error && (
        <p role="alert" className="error-text">
          {error}
        </p>
      )}
    </div>
  );
}
