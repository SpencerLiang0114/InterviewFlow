'use client';

import { useState, useTransition } from 'react';
import { LeetCodeImport } from './leetcode-import';
import { Button } from '@/components/ui/button';
import {
  languageLabels,
  languageDefaults,
  languageOptions,
  type CodingLanguage,
  type LanguageOptions,
} from '@/modules/coding/languages';
import type { CodingQuestion } from '@/modules/coding/model';

type Case = CodingQuestion['examples'][number];
function CaseFields({ name, initial }: { name: 'examples' | 'private_cases'; initial?: Case[] }) {
  const [items, setItems] = useState(() =>
    (initial ?? (name === 'examples' ? [{ input: '', output: '' }] : [])).map((c, i) => ({
      ...c,
      id: String(i),
    })),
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
          {(items.length > 1 || name === 'private_cases') && (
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

function LanguageFields({ values }: { values?: CodingQuestion }) {
  const initial = values ? languageOptions(values) : { cpp: { starter_code: '', driver_code: '' } };
  const [offered, setOffered] = useState<CodingLanguage[]>(
    () => Object.keys(initial) as CodingLanguage[],
  );
  return (
    <fieldset className="plain-fieldset">
      <legend>Offered languages</legend>
      {(['cpp', 'python3', 'java'] as const).map((language) => (
        <div key={language}>
          <label>
            <input
              type="checkbox"
              name="offered_language"
              value={language}
              checked={offered.includes(language)}
              onChange={(event) =>
                setOffered(
                  event.target.checked
                    ? [...offered, language]
                    : offered.filter((value) => value !== language),
                )
              }
            />{' '}
            Offer {languageLabels[language]}
          </label>
          <div hidden={!offered.includes(language)}>
            <label className="field">
              {languageLabels[language]} starter code
              <textarea
                name={`${language}-starter_code`}
                rows={6}
                maxLength={65536}
                spellCheck={false}
                defaultValue={initial[language]?.starter_code ?? languageDefaults[language]}
              />
            </label>
            <label className="field">
              {language === 'cpp' ? 'C++' : languageLabels[language]} test driver (included in the
              offline kit)
              <textarea
                name={`${language}-driver_code`}
                rows={3}
                maxLength={32768}
                spellCheck={false}
                defaultValue={initial[language]?.driver_code ?? ''}
              />
            </label>
          </div>
        </div>
      ))}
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
  const [imported, setImported] = useState<{ question: CodingQuestion; version: number } | null>(
    null,
  );
  const values = imported?.question ?? initial;
  const [error, setError] = useState('');
  const [pending, startTransition] = useTransition();
  return (
    <>
      <LeetCodeImport
        onImport={(question) => {
          setImported((previous) => ({ question, version: (previous?.version ?? 0) + 1 }));
          setError('');
        }}
      />
      <form
        key={imported?.version ?? 0}
        aria-label="Coding question"
        onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          const languages: LanguageOptions = {};
          for (const language of data.getAll('offered_language') as CodingLanguage[]) {
            languages[language] = {
              starter_code: String(data.get(`${language}-starter_code`)),
              driver_code: String(data.get(`${language}-driver_code`)),
            };
          }
          if (!Object.keys(languages).length) {
            setError('Offer at least one language.');
            return;
          }
          const definition: CodingQuestion = {
            languages,
            starter_code: languages.cpp?.starter_code ?? '',
            driver_code: languages.cpp?.driver_code ?? '',
            comparison: String(data.get('comparison')) as CodingQuestion['comparison'],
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
            <input name="title" defaultValue={values?.title} required maxLength={160} />
          </label>
          <label className="field">
            Problem statement
            <textarea
              name="prompt"
              rows={5}
              defaultValue={values?.prompt}
              required
              maxLength={8000}
            />
          </label>
          <label className="field">
            Input format
            <textarea
              name="input_format"
              rows={2}
              defaultValue={values?.input_format}
              required
              maxLength={2000}
            />
          </label>
          <label className="field">
            Output format
            <textarea
              name="output_format"
              rows={2}
              defaultValue={values?.output_format}
              required
              maxLength={2000}
            />
          </label>
          <LanguageFields key={imported?.version ?? 0} values={values} />
          <details className="coding-assignment">
            <summary>Grading settings</summary>
            <label className="field">
              Compare output
              <select name="comparison" defaultValue={values?.comparison ?? 'text'}>
                <option value="text">Text</option>
                <option value="json">JSON value</option>
                <option value="unordered">JSON array in any order</option>
                <option value="nested_unordered">JSON arrays in any order at every level</option>
              </select>
            </label>
          </details>
          <CaseFields name="examples" initial={values?.examples} />
          <CaseFields name="private_cases" initial={values?.private_cases} />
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
    </>
  );
}
