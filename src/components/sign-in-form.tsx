'use client';
import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { sendCode, verifyCode } from '@/modules/identity/actions';
import { Button } from '@/components/ui/button';
export function SignInForm({ next }: { next: string }) {
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const router = useRouter();
  const emailField = useRef<HTMLInputElement>(null);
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
      <h1>{sent ? 'Check your email' : 'Sign in'}</h1>
      {!sent ? (
        <div className="auth-field">
          <label htmlFor="email">Email address</label>
          <input
            ref={emailField}
            id="email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
            required
            placeholder="you@example.com"
          />
        </div>
      ) : (
        <>
          <p className="muted" role="status">
            We sent a six-digit code to <strong>{email}</strong>.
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
            requestAnimationFrame(() => emailField.current?.focus());
          }}
        >
          Use a different email
        </button>
      )}
    </form>
  );
}
