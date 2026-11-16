// Explicit database administrator tool, never imported by the application.
import postgres from 'postgres';
import { z } from 'zod';
import { id, ORG } from './fixtures';
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const [command, arg, ...rest] = process.argv.slice(2);
try {
  if (command === 'assign-local') {
    if (!['localhost', '127.0.0.1'].includes(new URL(process.env.DATABASE_URL!).hostname))
      throw new Error('assign-local only supports a local database.');
    const app = z.uuid().parse(arg);
    await sql.begin(async (tx) => {
      const [row] =
        await tx`select id,organization_id from public.applications where id=${app} and lifecycle='submitted' for update`;
      if (!row || row.organization_id !== ORG)
        throw new Error('Expected a submitted local Fieldwork application.');
      for (const n of [1, 2])
        await tx`insert into public.review_assignments(organization_id,application_id,reviewer_id) values(${ORG},${app},${id(`reviewer:${n}`)}) on conflict(application_id,reviewer_id,kind) do nothing`;
    });
    console.log('Seeded reviewer1 and reviewer2 assignments. Sign in through email OTP.');
  } else if (command === 'organization') {
    const [name, email] = rest;
    const slug = z
      .string()
      .regex(/^[a-z0-9-]+$/)
      .parse(arg);
    z.string().min(1).parse(name);
    z.email().parse(email);
    await sql.begin(async (tx) => {
      const [user] =
        await tx`select id from auth.users where email=${email} and email_confirmed_at is not null`;
      if (!user)
        throw new Error('The owner must first verify their email through the application.');
      const [org] =
        await tx`insert into public.organizations(slug,name,description,contact_email) values(${slug},${name},'',${email}) returning id`;
      await tx`insert into public.memberships(organization_id,user_id,role,display_name) values(${org.id},${user.id},'owner',${name + ' owner'})`;
    });
    console.log('Created organization and owner membership. Open /workspace and choose Cycles & profile to create a draft.');
  } else
    throw new Error(
      'Usage: pnpm bootstrap assign-local <application-uuid> OR organization <slug> <name> <verified-owner-email>',
    );
} finally {
  await sql.end();
}
