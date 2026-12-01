import Link from 'next/link';
import { ArrowLeft, ChevronRight } from 'lucide-react';
import { z } from 'zod';
import { WorkspaceShell } from '@/components/workspace-shell';
import { BankQuestionForm } from '@/components/bank-question-form';
import { Denied, Empty } from '@/components/states';
import { staffCycleContext } from '@/modules/workspace/context';
import { listCodingQuestions } from '@/modules/coding/service';
import { questionDefinition } from '@/modules/coding/model';
import { staffHref, type SearchParams } from '@/lib/queue';

export const metadata = { title: 'Question bank' };

export default async function QuestionBank({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const p = await searchParams;
  const path = '/workspace/questions';
  const context = await staffCycleContext(p.org, p.cycle, staffHref(path, p));
  if (!context) return <Denied />;
  const { ctx, cycle } = context;
  const scope = { org: ctx.org.id, cycle: cycle?.id };
  const bankHref = staffHref(path, scope);
  const adding = p.question === 'new';
  let chosen;
  if (p.question !== undefined && !adding) {
    const id = z.uuid().safeParse(p.question);
    if (!id.success) return <Denied />;
    const { data, error } = await ctx.db
      .from('coding_questions')
      .select('*')
      .eq('id', id.data)
      .eq('organization_id', ctx.org.id)
      .maybeSingle();
    if (error) throw new Error('Unable to load the question.');
    if (!data) return <Denied />;
    chosen = data;
  }
  const questions = !adding && !chosen ? await listCodingQuestions(ctx.db, ctx.org.id) : [];
  return (
    <WorkspaceShell
      org={ctx.org.name}
      orgId={ctx.org.id}
      organizations={ctx.organizations}
      cycleId={cycle?.id}
      name={ctx.membership.display_name}
      role={ctx.membership.role}
      tab="questions"
    >
      <section className="staff-directory">
        {adding || chosen ? (
          <>
            <Link href={bankHref} className="back-link">
              <ArrowLeft size={15} /> Question bank
            </Link>
            <header className="management-heading">
              <h1>{adding ? 'Add question' : 'Edit question'}</h1>
            </header>
            <section className="cycle-section coding-editor">
              <BankQuestionForm
                key={chosen ? chosen.id + chosen.revision : 'new'}
                organizationId={ctx.org.id}
                initial={chosen ? questionDefinition.parse(chosen) : undefined}
                version={chosen ? { id: chosen.id, revision: chosen.revision } : undefined}
                bankHref={bankHref}
              />
            </section>
          </>
        ) : (
          <>
            <header className="management-heading management-section-heading">
              <h1>Question bank</h1>
              <Link className="button" href={staffHref(path, { ...scope, question: 'new' })}>
                Add question
              </Link>
            </header>
            {questions.length ? (
              <ul className="question-list">
                {questions.map((question) => (
                  <li key={question.id}>
                    <Link href={staffHref(path, { ...scope, question: question.id })}>
                      <span>{question.title}</span>
                      <small>Version {question.revision}</small>
                      <ChevronRight size={16} aria-hidden="true" />
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty title="No questions yet">
                Questions saved here can be assigned in an interview.
              </Empty>
            )}
          </>
        )}
      </section>
    </WorkspaceShell>
  );
}
