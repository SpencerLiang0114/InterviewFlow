import { publicCycle } from '@/modules/cycles/service';
import { requireIdentity } from '@/modules/identity/service';
import { StartApplication } from '@/components/start-application';
import { PublicHeader } from '@/components/public-header';
export default async function Apply({
  params,
}: {
  params: Promise<{ org: string; cycle: string }>;
}) {
  const p = await params;
  const c = await publicCycle(p.org, p.cycle);
  await requireIdentity(`/teams/${p.org}/${p.cycle}/apply`);
  return (
    <>
      <PublicHeader />
      <main id="main" className="state-page">
        <h1>Your application starts here</h1>
        <p>
          {c.org.name} · {c.title}
        </p>
        <p>
          We’ll save your progress as you write. You’ll review the complete application before
          submitting.
        </p>
        <StartApplication cycleId={c.id} />
      </main>
    </>
  );
}
