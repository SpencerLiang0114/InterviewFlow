export const RESUME_LIMIT_MIB = 3;
export const RESUME_LIMIT_BYTES = RESUME_LIMIT_MIB * 1024 * 1024;
export const RESUME_TYPE = 'application/pdf';

export function resumeHref(applicationId: string) {
  return `/applications/${applicationId}/resume`;
}
