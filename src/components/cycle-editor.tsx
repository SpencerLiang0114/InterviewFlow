'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { saveCycle, manageCycle, saveOrganizationProfile } from '@/app/actions';
import { Button } from '@/components/ui/button';
import type { Database } from '@/lib/database.types';
import type { Subteam } from '@/lib/domain';

type Cycle = Database['public']['Tables']['cycles']['Row'];
type Organization = Database['public']['Tables']['organizations']['Row'];
function SaveMessage({ message, conflict }: { message: string; conflict: boolean }) {
  return (
    <div role="status" aria-live="polite">
      {message}
      {conflict && (
        <p>
          Your changes are still in the form. Copy them before{' '}
          <button type="button" className="text-button" onClick={() => window.location.reload()}>
            loading the saved version
          </button>
          .
        </p>
      )}
    </div>
  );
}
const deadlineValue = (value: string) => new Date(value).toISOString().slice(0, 16);
export function CycleEditor({ orgId, cycle }: { orgId: string; cycle: Cycle | null }) {
  const router = useRouter();
  const [saved, setSaved] = useState(cycle);
  const [subteams, setSubteams] = useState<Subteam[]>(
    (cycle?.subteams as unknown as Subteam[]) ?? [{ id: '', name: '', description: '' }],
  );
  const [message, setMessage] = useState('');
  const [conflict, setConflict] = useState(false);
  const [pending, startTransition] = useTransition();
  const draft = !saved || saved.state === 'draft';
  const archived = saved?.state === 'archived';
  function submit(form: FormData) {
    startTransition(async () => {
      setMessage('');
      setConflict(false);
      const deadline =
        saved && form.get('deadline') === deadlineValue(saved.deadline)
          ? saved.deadline
          : new Date(`${form.get('deadline')}:00Z`).toISOString();
      try {
        const result = draft
          ? await saveCycle(orgId, saved?.id ?? null, saved?.revision ?? 0, {
              slug: form.get('slug'),
              title: form.get('title'),
              eligibility: form.get('eligibility'),
              timezone: form.get('timezone'),
              deadline,
              subteams,
            })
          : await manageCycle(saved!.id, saved!.revision, String(form.get('state')), deadline);
        if (!result.ok) {
          setMessage(result.error);
          setConflict(result.conflict);
          return;
        }
        setSaved(result.data);
        setMessage('Cycle saved.');
        if (!saved) router.replace(`/workspace/cycles?org=${orgId}&cycle=${result.data.id}`);
        router.refresh();
      } catch {
        setMessage('Unable to save. Your changes are still here; try again.');
      }
    });
  }
  return (
    <section className="cycle-section" aria-labelledby="cycle-heading">
      <h2 id="cycle-heading">{saved ? saved.title : 'Create a recruitment draft'}</h2>
      <p className="section-description">
        {draft
          ? 'Drafts are private to your team. Save now and return to finish configuration later. Form and rubric configuration will be added separately.'
          : 'Published configuration is frozen. You can extend the deadline, close applications, then archive the cycle. Closing and archiving preserve applications and allow ongoing reviews to finish. Archive is permanent.'}
      </p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          submit(new FormData(event.currentTarget));
        }}
      >
        <fieldset disabled={pending || archived} className="plain-fieldset">
          <div className="field">
            <label htmlFor="cycle-title">Title</label>
            <input
              id="cycle-title"
              name="title"
              required
              maxLength={160}
              defaultValue={cycle?.title}
              readOnly={!draft}
            />
          </div>
          <div className="field">
            <label htmlFor="cycle-slug">Cycle slug</label>
            <input
              id="cycle-slug"
              name="slug"
              required
              maxLength={80}
              pattern="[a-z0-9]+(-[a-z0-9]+)*"
              defaultValue={cycle?.slug}
              readOnly={!draft}
            />
            <p className="field-hint">
              Lowercase letters and numbers, separated by hyphens. Unique within your team.
            </p>
          </div>
          <div className="field">
            <label htmlFor="cycle-eligibility">Eligibility</label>
            <textarea
              id="cycle-eligibility"
              name="eligibility"
              required
              maxLength={4000}
              defaultValue={cycle?.eligibility}
              readOnly={!draft}
            />
          </div>
          <div className="field">
            <label htmlFor="cycle-timezone">Display timezone</label>
            <input
              id="cycle-timezone"
              name="timezone"
              required
              defaultValue={cycle?.timezone ?? 'America/New_York'}
              readOnly={!draft}
            />
            <p className="field-hint">Use a timezone such as America/New_York or Europe/London.</p>
          </div>
          <div className="field">
            <label htmlFor="cycle-deadline">Deadline (UTC)</label>
            <input
              id="cycle-deadline"
              name="deadline"
              type="datetime-local"
              required
              defaultValue={cycle ? deadlineValue(cycle.deadline) : ''}
              min={!draft && saved ? deadlineValue(saved.deadline) : undefined}
            />
            <p className="field-hint">
              Enter UTC time. Applicants see the deadline in the display timezone.
              {saved &&
                ` Saved: ${new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short', timeZone: saved.timezone }).format(new Date(saved.deadline))} (${saved.timezone}).`}
            </p>
          </div>
          <h3>Subteams</h3>
          {subteams.map((s, index) => (
            <fieldset key={index} className="cycle-subteam" disabled={!draft}>
              <legend>Subteam {index + 1}</legend>
              {(['id', 'name', 'description'] as const).map((field) => (
                <div className="field" key={field}>
                  <label htmlFor={`subteam-${index}-${field}`}>
                    {field === 'id' ? 'Identifier' : field === 'name' ? 'Name' : 'Description'}{' '}
                    {index + 1}
                  </label>
                  <input
                    id={`subteam-${index}-${field}`}
                    required={field !== 'description'}
                    maxLength={field === 'id' ? 80 : field === 'name' ? 120 : 2000}
                    pattern={field === 'id' ? '[a-z0-9]+(-[a-z0-9]+)*' : undefined}
                    value={s[field]}
                    onChange={(e) =>
                      setSubteams(
                        subteams.map((team, i) =>
                          i === index ? { ...team, [field]: e.target.value } : team,
                        ),
                      )
                    }
                  />
                </div>
              ))}
              {draft && subteams.length > 1 && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setSubteams(subteams.filter((_, i) => i !== index))}
                >
                  Remove subteam {index + 1}
                </Button>
              )}
            </fieldset>
          ))}
          {draft && subteams.length < 30 && (
            <Button
              type="button"
              variant="outline"
              onClick={() => setSubteams([...subteams, { id: '', name: '', description: '' }])}
            >
              Add subteam
            </Button>
          )}
          {!draft && (
            <div className="field">
              <label htmlFor="cycle-state">Cycle state</label>
              <select id="cycle-state" name="state" defaultValue={saved!.state} key={saved!.state}>
                <option value={saved!.state}>{saved!.state}</option>
                {saved!.state === 'open' && (
                  <option value="closed">closed — stop applications and submissions</option>
                )}
                {saved!.state === 'closed' && (
                  <option value="archived">archived — permanent</option>
                )}
              </select>
            </div>
          )}
          {!archived && (
            <div className="field">
              <Button type="submit">
                {pending ? 'Saving…' : draft ? 'Save draft' : 'Save cycle changes'}
              </Button>
            </div>
          )}
        </fieldset>
        <SaveMessage message={message} conflict={conflict} />
      </form>
    </section>
  );
}
export function OrganizationEditor({ organization }: { organization: Organization }) {
  const [revision, setRevision] = useState(organization.revision);
  const [message, setMessage] = useState('');
  const [conflict, setConflict] = useState(false);
  const [pending, startTransition] = useTransition();
  return (
    <section className="cycle-section" aria-labelledby="profile-heading">
      <h2 id="profile-heading">Public organization profile</h2>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          startTransition(async () => {
            setMessage('');
            setConflict(false);
            try {
              const result = await saveOrganizationProfile(
                organization.id,
                revision,
                String(form.get('description')),
                String(form.get('contact')),
              );
              if (!result.ok) {
                setMessage(result.error);
                setConflict(result.conflict);
                return;
              }
              setRevision(result.data.revision);
              setMessage('Public profile saved.');
            } catch {
              setMessage('Unable to save. Your changes are still here; try again.');
            }
          });
        }}
      >
        <fieldset disabled={pending} className="plain-fieldset">
          <div className="field">
            <label htmlFor="org-description">Public description</label>
            <textarea
              id="org-description"
              name="description"
              maxLength={4000}
              defaultValue={organization.description}
            />
          </div>
          <div className="field">
            <label htmlFor="org-contact">Contact email</label>
            <input
              id="org-contact"
              name="contact"
              type="email"
              required
              maxLength={254}
              defaultValue={organization.contact_email}
            />
          </div>
          <Button type="submit">{pending ? 'Saving…' : 'Save public profile'}</Button>
        </fieldset>
        <SaveMessage message={message} conflict={conflict} />
      </form>
    </section>
  );
}
