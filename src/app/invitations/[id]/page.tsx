import { notFound } from 'next/navigation';
import { z } from 'zod';
import { Brand } from '@/components/brand';
import { InvitationAcceptance } from '@/components/invitation-acceptance';
import { identity } from '@/modules/identity/service';

export const metadata = { title: 'Staff invitation' };

export default async function InvitationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const { user } = await identity();
  return (
    <main id="main" className="auth-page">
      <Brand />
      <div className="auth-card">
        <h1>Staff invitation</h1>
        <InvitationAcceptance id={id} email={user?.email ?? null} />
      </div>
    </main>
  );
}
