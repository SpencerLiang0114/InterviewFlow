'use client';

import { useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { RESUME_LIMIT_BYTES, RESUME_LIMIT_MIB, RESUME_TYPE, resumeHref } from '@/lib/resume';

export function ApplicationResume({
  applicationId,
  resumeId,
  pending,
  setPending,
  onChange,
}: {
  applicationId: string;
  resumeId: string | null;
  pending: boolean;
  setPending: (pending: boolean) => void;
  onChange: (resumeId: string | null) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [fileInvalid, setFileInvalid] = useState(false);
  const href = resumeHref(applicationId);

  async function changeResume(attachment?: File) {
    if (pending) return;
    setStatus('');
    setError('');
    setFileInvalid(false);
    if (attachment && attachment.size > RESUME_LIMIT_BYTES) {
      setError(`Choose a PDF up to ${RESUME_LIMIT_MIB} MiB.`);
      setFileInvalid(true);
      input.current?.focus();
      return;
    }

    setPending(true);
    setStatus(attachment ? 'Uploading résumé…' : 'Removing résumé…');
    try {
      const response = await fetch(
        href,
        attachment
          ? {
              method: 'POST',
              body: attachment,
              headers: { 'Content-Type': attachment.type || RESUME_TYPE },
            }
          : { method: 'DELETE' },
      );
      const result = await response.json();
      if (!response.ok) {
        setError(result.error);
        setFileInvalid(response.status === 415 || response.status === 413);
        setStatus('');
        return;
      }
      onChange(result.resumeId);
      if (attachment) {
        setFile(null);
        if (input.current) input.current.value = '';
      }
      setStatus(attachment ? 'Résumé attached.' : 'Résumé removed.');
    } catch {
      setError('The résumé change could not be confirmed. Try again.');
      setStatus('');
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="field resume-field">
      <label htmlFor="application-resume">
        Résumé <span className="muted">Optional</span>
      </label>
      <p id="resume-hint" className="field-hint">
        One PDF, up to {RESUME_LIMIT_MIB} MiB.
      </p>
      <input
        ref={input}
        type="file"
        id="application-resume"
        name="resume"
        accept={RESUME_TYPE}
        aria-describedby={fileInvalid ? 'resume-hint resume-error' : 'resume-hint'}
        aria-invalid={fileInvalid}
        disabled={pending}
        onChange={(event) => {
          setFile(event.target.files?.[0] ?? null);
          setError('');
          setFileInvalid(false);
          setStatus('');
        }}
      />
      {resumeId && (
        <a href={href} className="document-link resume-link">
          Download attached résumé (PDF)
        </a>
      )}
      <div className="resume-actions">
        <Button
          type="button"
          variant="outline"
          disabled={!file || pending}
          onClick={() => file && void changeResume(file)}
        >
          {resumeId ? 'Replace résumé' : 'Upload résumé'}
        </Button>
        {resumeId && (
          <Button
            type="button"
            variant="outline"
            disabled={pending}
            onClick={() => void changeResume()}
          >
            Remove résumé
          </Button>
        )}
      </div>
      <div role="status" className="small muted">
        {status}
      </div>
      <div role="alert" id="resume-error" className="error-text">
        {error}
      </div>
    </div>
  );
}
