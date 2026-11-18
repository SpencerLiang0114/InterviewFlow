'use client';

import { useRouter } from 'next/navigation';
import { CodingQuestionEditor } from './coding-question-editor';
import { saveBankQuestion } from '@/modules/coding/actions';
import type { CodingQuestion } from '@/modules/coding/model';

export function BankQuestionForm({
  organizationId,
  initial,
  version,
  bankHref,
}: {
  organizationId: string;
  initial?: CodingQuestion;
  version?: { id: string; revision: number };
  bankHref: string;
}) {
  const router = useRouter();
  return (
    <CodingQuestionEditor
      initial={initial}
      buttonLabel="Save question"
      onSave={async (question) => {
        const result = await saveBankQuestion(organizationId, question, version);
        if (result.ok) router.push(bankHref);
        return result;
      }}
    />
  );
}
