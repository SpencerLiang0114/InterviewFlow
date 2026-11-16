import 'server-only';
import { z } from 'zod';
import { revalidatePath } from 'next/cache';
import { identity } from '@/modules/identity/service';
import { failure } from '@/lib/action-error';
import { formDefinitionSchema, rubricDefinitionSchema } from '@/lib/domain';

const identifier = z
  .string()
  .max(80)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);
const revision = z.number().int().nonnegative();
const metadata = z.strictObject({
  slug: identifier,
  title: z.string().trim().min(1).max(160),
  eligibility: z.string().trim().min(1).max(4000),
  deadline: z.iso.datetime({ offset: true }),
  timezone: z.string().min(1).max(100),
  form_definition: formDefinitionSchema,
  rubric: rubricDefinitionSchema,
  subteams: z
    .array(
      z.strictObject({
        id: identifier,
        name: z.string().trim().min(1).max(120),
        description: z.string().max(2000),
      }),
    )
    .min(1)
    .max(30),
});
function refresh() {
  revalidatePath('/workspace', 'layout');
  revalidatePath('/teams', 'layout');
}
export async function saveCycle(orgId: string, id: string | null, version: number, input: unknown) {
  const parsed = metadata.safeParse(input);
  if (
    !z.uuid().safeParse(orgId).success ||
    (id !== null && !z.uuid().safeParse(id).success) ||
    !revision.safeParse(version).success
  )
    return failure({
      message: 'Invalid cycle fields. Check the identifiers, deadline and required fields.',
    });
  if (!parsed.success)
    return failure({ message: 'Invalid cycle fields. Check the draft details.' });
  const { db, user } = await identity();
  if (!user) return failure({ message: 'Sign in again to save your work.' });
  // The RPC checks live owner/lead membership, timezone, deadline and revision under locks.
  const { data, error } = await db.rpc('save_cycle', {
    p_organization_id: orgId,
    p_id: id!,
    p_revision: version,
    p_data: parsed.data,
  });
  if (error) return failure(error);
  refresh();
  return { ok: true as const, data };
}
export async function publishCycle(id: string, version: number) {
  if (!z.uuid().safeParse(id).success || !revision.safeParse(version).success)
    return failure({ message: 'Invalid cycle or revision.' });
  const { db, user } = await identity();
  if (!user) return failure({ message: 'Sign in again to publish.' });
  const { data, error } = await db.rpc('publish_cycle', { p_id: id, p_revision: version });
  if (error) return failure(error);
  refresh();
  return { ok: true as const, data };
}
export async function manageCycle(id: string, version: number, state: string, deadline: string) {
  if (
    !z.uuid().safeParse(id).success ||
    !revision.safeParse(version).success ||
    !z.enum(['open', 'closed', 'archived']).safeParse(state).success ||
    !z.iso.datetime({ offset: true }).safeParse(deadline).success
  )
    return failure({ message: 'Invalid cycle transition or deadline.' });
  const { db, user } = await identity();
  if (!user) return failure({ message: 'Sign in again to save your work.' });
  const { data, error } = await db.rpc('manage_cycle', {
    p_id: id,
    p_revision: version,
    p_state: state,
    p_deadline: deadline,
  });
  if (error) return failure(error);
  refresh();
  return { ok: true as const, data };
}
export async function saveOrganizationProfile(
  id: string,
  version: number,
  description: string,
  contact: string,
) {
  if (
    !z.uuid().safeParse(id).success ||
    !revision.safeParse(version).success ||
    !z.string().max(4000).safeParse(description).success ||
    !z.email().max(254).safeParse(contact).success
  )
    return failure({ message: 'Invalid organization profile.' });
  const { db, user } = await identity();
  if (!user) return failure({ message: 'Sign in again to save your work.' });
  const { data, error } = await db.rpc('save_organization_profile', {
    p_id: id,
    p_revision: version,
    p_description: description,
    p_contact_email: contact,
  });
  if (error) return failure(error);
  refresh();
  return { ok: true as const, data };
}
