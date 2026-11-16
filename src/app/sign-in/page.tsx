import { Brand } from '@/components/brand';
import { SignInForm } from '@/components/sign-in-form';
import { safeReturnPath } from '@/lib/domain';
export default async function SignIn({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const { next } = await searchParams;
  return (
    <main id="main" className="auth-page">
      <Brand />
      <div className="auth-card">
        <h1>A good place to start</h1>
        <p className="muted">
          Sign in to your applications and team workspace with a code sent to your email.
        </p>
        <SignInForm next={safeReturnPath(next)} />
      </div>
      <p className="small muted">
        Your email verifies your identity. Team access is granted separately.
      </p>
    </main>
  );
}
