import { redirect } from 'next/navigation';
import { publicCycle } from '@/modules/cycles/service';
import { requireIdentity } from '@/modules/identity/service';
import { ownCycleApplication } from '@/modules/applications/service';
import { acceptingApplications } from '@/lib/domain';
import { StartApplication } from '@/components/start-application';
import { PublicHeader } from '@/components/public-header';
export const metadata = { title: 'Start application' };

export default async function Apply({
  params,
}: {
  params: Promise<{ org: string; cycle: string }>;
}) {
  const p = await params;
  const c = await publicCycle(p.org, p.cycle);
  const cyclePath = `/teams/${p.org}/${p.cycle}`;
  await requireIdentity(`${cyclePath}/apply`);
  const { application, workspaceHref } = await ownCycleApplication(c.id, c.org.id);
  if (application) redirect(`/applications/${application.id}`);
  if (workspaceHref) redirect(workspaceHref);
  if (!acceptingApplications(c)) redirect(cyclePath);
  return (
    <>
      <PublicHeader />
      <main id="main" className="state-page">
        <h1>{c.title}</h1>
        <p>{c.org.name}</p>
        <StartApplication cycleId={c.id} />
      </main>
    </>
  );
}
