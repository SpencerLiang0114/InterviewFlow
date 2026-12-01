'use client';
import { useState } from 'react';
import { QuestionMarkdownEditor } from '@/components/question-markdown-editor';
import { ApplicationForm } from '@/components/application-form';
import { ReviewCriterion } from '@/components/review-criterion';
import { Button } from '@/components/ui/button';
import {
  assessmentLevels,
  emptyDraft,
  maxCriteria,
  maxQuestions,
  questionTypes,
  type Criterion,
  type Question,
  type ReviewContent,
  type Subteam,
} from '@/lib/domain';

export type QuestionFields = Omit<Question, 'options'> & { optionLines: string };

export function CycleDefinitions({
  questions,
  setQuestions,
  rubric,
  setRubric,
}: {
  questions: QuestionFields[];
  setQuestions: (questions: QuestionFields[]) => void;
  rubric: Criterion[];
  setRubric: (rubric: Criterion[]) => void;
}) {
  function updateQuestion(id: string, patch: Partial<QuestionFields>) {
    setQuestions(questions.map((q) => (q.id === id ? { ...q, ...patch } : q)));
  }
  function moveQuestion(index: number, offset: number) {
    const ordered = [...questions];
    const [question] = ordered.splice(index, 1);
    ordered.splice(index + offset, 0, question);
    setQuestions(ordered);
  }
  return (
    <>
      <h3>Application questions</h3>
      <QuestionMarkdownEditor
        label="Application questions Markdown"
        questions={questions}
        onChange={setQuestions}
        create={() => ({
          id: `q-${crypto.randomUUID()}`,
          label: '',
          hint: '',
          type: 'short_text' as const,
          required: false,
          limit: 200,
          optionLines: '',
        })}
      />
      {questions.map((q, index) => (
        <fieldset className="cycle-subteam" key={q.id}>
          <legend>Question {index + 1}</legend>
          <label className="field">
            Question text
            <input
              required
              maxLength={200}
              value={q.label}
              onChange={(e) => updateQuestion(q.id, { label: e.target.value })}
            />
          </label>
          <label className="field">
            Help text (optional)
            <textarea
              rows={2}
              maxLength={1000}
              value={q.hint}
              onChange={(e) => updateQuestion(q.id, { hint: e.target.value })}
            />
          </label>
          <div className="field-grid">
            <label className="field">
              Question type
              <select
                value={q.type}
                onChange={(e) => updateQuestion(q.id, { type: e.target.value as Question['type'] })}
              >
                {Object.entries(questionTypes).map(([type, label]) => (
                  <option key={type} value={type}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              {q.type.endsWith('_select') ? 'Characters per option' : 'Character limit'}
              <input
                required
                type="number"
                min={1}
                max={4000}
                value={Number.isNaN(q.limit) ? '' : q.limit}
                onChange={(e) => updateQuestion(q.id, { limit: e.target.valueAsNumber })}
              />
            </label>
          </div>
          {q.type.endsWith('_select') && (
            <label className="field">
              Options (2–20, one per line)
              <textarea
                rows={4}
                required
                value={q.optionLines}
                onChange={(e) => updateQuestion(q.id, { optionLines: e.target.value })}
              />
            </label>
          )}
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={q.required}
              onChange={(e) => updateQuestion(q.id, { required: e.target.checked })}
            />
            Required question
          </label>
          <div className="cycle-actions">
            <Button
              type="button"
              variant="outline"
              aria-label={`Move question ${index + 1} up`}
              disabled={index === 0}
              onClick={() => moveQuestion(index, -1)}
            >
              Move up
            </Button>
            <Button
              type="button"
              variant="outline"
              aria-label={`Move question ${index + 1} down`}
              disabled={index === questions.length - 1}
              onClick={() => moveQuestion(index, 1)}
            >
              Move down
            </Button>
            <Button
              type="button"
              variant="outline"
              aria-label={`Remove question ${index + 1}`}
              onClick={() => setQuestions(questions.filter((item) => item.id !== q.id))}
            >
              Remove
            </Button>
          </div>
        </fieldset>
      ))}
      <Button
        type="button"
        variant="outline"
        disabled={questions.length >= maxQuestions}
        onClick={() =>
          setQuestions([
            ...questions,
            {
              id: `q-${crypto.randomUUID()}`,
              type: 'short_text' as const,
              label: '',
              hint: '',
              required: false,
              limit: 200,
              optionLines: '',
            },
          ])
        }
      >
        Add question
      </Button>

      <h3>Reviewer rubric</h3>
      <RubricFields rubric={rubric} setRubric={setRubric} />
    </>
  );
}

export function RubricFields({
  rubric,
  setRubric,
}: {
  rubric: Criterion[];
  setRubric: (rubric: Criterion[]) => void;
}) {
  function updateCriterion(id: string, patch: Partial<Criterion>) {
    setRubric(
      rubric.map((criterion) => (criterion.id === id ? { ...criterion, ...patch } : criterion)),
    );
  }
  return (
    <>
      {rubric.map((criterion, index) => (
        <fieldset className="cycle-subteam" key={criterion.id}>
          <legend>Criterion {index + 1}</legend>
          <label className="field">
            Criterion name
            <input
              required
              maxLength={160}
              value={criterion.name}
              onChange={(e) => updateCriterion(criterion.id, { name: e.target.value })}
            />
          </label>
          <label className="field">
            Criterion description
            <textarea
              rows={2}
              required
              maxLength={1000}
              value={criterion.description}
              onChange={(e) => updateCriterion(criterion.id, { description: e.target.value })}
            />
          </label>
          {criterion.levels.map((level) => {
            const updateLevel = (patch: { label?: string; description?: string }) =>
              updateCriterion(criterion.id, {
                levels: criterion.levels.map((item) =>
                  item.value === level.value ? { ...item, ...patch } : item,
                ),
              });
            return (
              <fieldset className="cycle-level" key={level.value}>
                <legend>Level {level.value}</legend>
                <label className="field">
                  Level {level.value} label
                  <input
                    required
                    maxLength={120}
                    value={level.label}
                    onChange={(e) => updateLevel({ label: e.target.value })}
                  />
                </label>
                <label className="field">
                  Level {level.value} description
                  <textarea
                    rows={2}
                    required
                    maxLength={1000}
                    value={level.description}
                    onChange={(e) => updateLevel({ description: e.target.value })}
                  />
                </label>
              </fieldset>
            );
          })}
          <Button
            type="button"
            variant="outline"
            onClick={() => setRubric(rubric.filter((item) => item.id !== criterion.id))}
          >
            Remove criterion {index + 1}
          </Button>
        </fieldset>
      ))}
      <Button
        type="button"
        variant="outline"
        disabled={rubric.length >= maxCriteria}
        onClick={() =>
          setRubric([
            ...rubric,
            {
              id: `c-${crypto.randomUUID()}`,
              name: '',
              description: '',
              levels: assessmentLevels.map((value) => ({ value, label: '', description: '' })),
            },
          ])
        }
      >
        Add criterion
      </Button>
    </>
  );
}

export function CyclePreview({
  timezone,
  questions,
  rubric,
  subteams,
}: {
  timezone: string;
  questions: Question[];
  rubric: Criterion[];
  subteams: Subteam[];
}) {
  const [assessments, setAssessments] = useState<ReviewContent['criteria']>({});
  return (
    <>
      <details className="cycle-preview">
        <summary>Applicant form preview</summary>
        <ApplicationForm
          id={null}
          initial={emptyDraft}
          revision={0}
          updatedAt=""
          timezone={timezone}
          email="applicant@example.test"
          questions={questions}
          subteams={subteams}
        />
      </details>
      <details className="cycle-preview">
        <summary>Reviewer rubric preview</summary>
        {rubric.length === 0 && (
          <p className="field-hint">Add a criterion to preview the rubric.</p>
        )}
        {rubric.map((criterion, index) => (
          <ReviewCriterion
            key={criterion.id}
            criterion={criterion}
            index={index}
            heading="h4"
            value={assessments[criterion.id]}
            onChange={(value) => setAssessments({ ...assessments, [criterion.id]: value })}
          />
        ))}
      </details>
    </>
  );
}
