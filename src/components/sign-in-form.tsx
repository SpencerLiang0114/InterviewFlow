'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { sendCode, verifyCode } from '@/app/actions';
import { Button } from '@/components/ui/button';
export function SignInForm({ next }: { next: string }) {
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const router = useRouter();
  return (
    <form
      className="auth-form"
      onSubmit={async (e) => {
        e.preventDefault();
        setPending(true);
        setError('');
        try {
          if (sent) {
            const r = await verifyCode(email, code, next);
            if (!r.ok) setError(r.error);
            else router.refresh();
          } else {
            const r = await sendCode(email);
            if (r.ok) setSent(true);
            else setError(r.error);
          }
        } catch {
          setError('Could not connect. Check your connection and try again.');
        } finally {
          setPending(false);
        }
      }}
    >
      <label htmlFor="email">Email address</label>
      <input
        id="email"
        type="email"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        autoComplete="email"
        required
        readOnly={sent}
        placeholder="you@example.com"
      />
      {sent && (
        <>
          <p className="notice" role="status">
            We sent a one-time code to {email}. Enter it below to continue.
          </p>
          <label htmlFor="code">Six-digit code</label>
          <input
            id="code"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]{6}"
            maxLength={6}
            autoFocus
            required
          />
        </>
      )}
      {error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}
      <Button disabled={pending} type="submit">
        {pending ? 'Please wait…' : sent ? 'Verify and continue' : 'Email me a code'}
      </Button>
      {sent && (
        <button
          className="text-button"
          type="button"
          onClick={() => {
            setSent(false);
            setCode('');
            setError('');
          }}
        >
          Use a different email or request a new code
        </button>
      )}
    </form>
  );
}
