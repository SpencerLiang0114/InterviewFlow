'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { importLeetCode } from '@/modules/coding/leetcode';
import type { CodingQuestion } from '@/modules/coding/model';
import { type CodingLanguage } from '@/modules/coding/languages';

export function LeetCodeImport({ onImport }: { onImport: (q: CodingQuestion) => void }) {
  const [text, setText] = useState('');
  const [starter, setStarter] = useState('');
  const [language, setLanguage] = useState<CodingLanguage>('cpp');
  const [error, setError] = useState('');
  return (
    <details className="coding-assignment">
      <summary>Import from LeetCode</summary>
      <label className="field">
        Problem text or question JSON
        <textarea
          rows={5}
          value={text}
          maxLength={100000}
          onChange={(e) => setText(e.target.value)}
          placeholder={'Title\nDescription\nExample 1:\nInput: …\nOutput: …'}
        />
      </label>
      <label className="field">
        Question file
        <input
          type="file"
          accept=".json,.txt"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            if (file.size > 100000) {
              setError('Choose a question file under 100 KB.');
              return;
            }
            try {
              setText(await file.text());
              setError('');
            } catch {
              setError('Could not read the question file.');
            }
          }}
        />
      </label>
      <label className="field">
        Pasted starter language
        <select value={language} onChange={(e) => setLanguage(e.target.value as CodingLanguage)}>
          <option value="cpp">C++20</option>
          <option value="python3">Python 3</option>
          <option value="java">Java</option>
        </select>
      </label>
      <label className="field">
        LeetCode starter (optional with question JSON)
        <textarea
          rows={4}
          value={starter}
          maxLength={65536}
          onChange={(e) => setStarter(e.target.value)}
          placeholder={language === 'python3' ? 'class Solution: …' : 'class Solution { … }'}
        />
      </label>
      <Button
        type="button"
        variant="outline"
        disabled={!text.trim()}
        onClick={() => {
          try {
            const question = importLeetCode(text, starter, language);
            onImport(question);
            setError('');
          } catch (err) {
            setError(err instanceof Error ? err.message : 'Could not import the question.');
          }
        }}
      >
        Import into editor
      </Button>
      {error && (
        <p role="alert" className="error-text">
          {error}
        </p>
      )}
    </details>
  );
}
