import { redirect } from 'next/navigation';
import { activeMemberships, identity } from '@/modules/identity/service';

export default async function Home() {
  const { user } = await identity();
  if (!user) redirect('/teams/fieldwork/fall-2026');
  redirect((await activeMemberships()).length ? '/workspace' : '/dashboard');
}
