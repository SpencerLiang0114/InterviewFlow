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
        <h1>Sign in</h1>
        <SignInForm next={safeReturnPath(next, '/')} />
      </div>
    </main>
  );
}
