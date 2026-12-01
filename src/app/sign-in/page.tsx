import { Brand } from '@/components/brand';
import { SignInForm } from '@/components/sign-in-form';
import { safeReturnPath } from '@/lib/domain';
export const metadata = { title: 'Sign in' };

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
        <SignInForm next={safeReturnPath(next, '/')} />
      </div>
    </main>
  );
}
