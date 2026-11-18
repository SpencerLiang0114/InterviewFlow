'use client';

import { useState, useTransition } from 'react';
import { Button } from '@/components/ui/button';
import type { CodingQuestion } from '@/modules/coding/model';

type Case = CodingQuestion['examples'][number];
function CaseFields({ name, initial }: { name: 'examples' | 'private_cases'; initial?: Case[] }) {
  const [items, setItems] = useState(() =>
    (initial ?? [{ input: '', output: '' }]).map((c, i) => ({ ...c, id: String(i) })),
  );
  const label = name === 'examples' ? 'Example' : 'Private grading case';
  return (
    <fieldset className="plain-fieldset coding-cases">
      <legend>{name === 'examples' ? 'Visible examples' : 'Private grading cases'}</legend>
      {items.map((item, index) => (
        <fieldset className="cycle-subteam" key={item.id}>
          <legend>
            {label} {index + 1}
          </legend>
          <div className="field-grid">
            <label className="field">
              Input
              <textarea
                name={`${name}-input`}
                rows={3}
                maxLength={4096}
                defaultValue={item.input}
              />
            </label>
            <label className="field">
              Expected output
              <textarea
                name={`${name}-output`}
                rows={3}
                maxLength={4096}
                defaultValue={item.output}
              />
            </label>
          </div>
          {items.length > 1 && (
            <Button
              type="button"
              variant="outline"
              aria-label={`Remove ${label.toLowerCase()} ${index + 1}`}
              onClick={() => setItems(items.filter(({ id }) => id !== item.id))}
            >
              Remove
            </Button>
          )}
        </fieldset>
      ))}
      {items.length < 20 && (
        <Button
          type="button"
          variant="outline"
          onClick={() => setItems([...items, { id: crypto.randomUUID(), input: '', output: '' }])}
        >
          Add {label.toLowerCase()}
        </Button>
      )}
    </fieldset>
  );
}

function readCases(data: FormData, name: string) {
  const outputs = data.getAll(`${name}-output`);
  return data
    .getAll(`${name}-input`)
    .map((input, index) => ({ input: String(input), output: String(outputs[index]) }));
}

export function CodingQuestionEditor({
  initial,
  buttonLabel,
  onSave,
}: {
  initial?: CodingQuestion;
  buttonLabel: string;
  onSave: (definition: CodingQuestion) => Promise<{ ok: true } | { ok: false; error: string }>;
}) {
  const [error, setError] = useState('');
  const [pending, startTransition] = useTransition();
  return (
    <form
      aria-label="Coding question"
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const definition = {
          title: String(data.get('title')),
          prompt: String(data.get('prompt')),
          input_format: String(data.get('input_format')),
          output_format: String(data.get('output_format')),
          examples: readCases(data, 'examples'),
          private_cases: readCases(data, 'private_cases'),
        };
        setError('');
        startTransition(async () => {
          const result = await onSave(definition).catch(() => null);
          if (!result?.ok) setError(result?.error ?? 'Unable to save. Please try again.');
        });
      }}
    >
      <fieldset className="plain-fieldset" disabled={pending}>
        <label className="field">
          Title
          <input name="title" defaultValue={initial?.title} required maxLength={160} />
        </label>
        <label className="field">
          Problem statement
          <textarea
            name="prompt"
            rows={5}
            defaultValue={initial?.prompt}
            required
            maxLength={8000}
          />
        </label>
        <label className="field">
          Input format
          <textarea
            name="input_format"
            rows={2}
            defaultValue={initial?.input_format}
            required
            maxLength={2000}
          />
        </label>
        <label className="field">
          Output format
          <textarea
            name="output_format"
            rows={2}
            defaultValue={initial?.output_format}
            required
            maxLength={2000}
          />
        </label>
        <CaseFields name="examples" initial={initial?.examples} />
        <CaseFields name="private_cases" initial={initial?.private_cases} />
        <div className="cycle-actions">
          <Button type="submit">{buttonLabel}</Button>
        </div>
      </fieldset>
      {error && (
        <p role="alert" className="error-summary">
          {error}
        </p>
      )}
    </form>
  );
}
