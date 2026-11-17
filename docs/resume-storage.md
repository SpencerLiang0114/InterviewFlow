# Private résumé storage

Apply the Supabase migrations and set `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, and the server-only `SUPABASE_RESUME_SECRET_KEY` for the same project. Use a Supabase secret key for a hosted environment. Locally, rerun `pnpm local:env` to populate the key. The migration creates the private `application-resumes` bucket with a 3 MiB limit and a PDF MIME allowlist. [Supabase Storage access control](https://supabase.com/docs/guides/storage/security/access-control)

- The server authenticates the draft owner, enforces the byte limit on the upload stream, and checks the MIME declaration, PDF header, and end-of-file structure. It generates a new key of the form `<applicant-id>/<application-id>/<resume-id>.pdf` for every attempt. Storage denies direct browser access to the bucket.
- Finalization and submission lock the same application row. The submission must match the résumé selected in the applicant’s form and records that ID in the immutable snapshot. A failed upload leaves the previous selection and answer autosave intact.
- Downloads use the application's current row-level access policy on each request and return a private, non-cached PDF attachment. The application issues no signed URLs. Revocation applies to subsequent requests, and recipients can keep copies already downloaded.

## Cleanup and retention

Run `pnpm resumes:prune` hourly in the maintenance runtime with the Supabase URL and server key listed above. Each run sweeps up to 100 objects that are at least one hour old and have no current draft or submitted reference. The grace period also limits the lifetime of unfinalized uploads. Monitor exit status and run additional batches if needed. A failed sweep can be retried. Deletion goes through the Storage API. [Supabase Storage deletion](https://supabase.com/docs/guides/storage/management/delete-objects)

The retention and applicant-deletion procedure in [issue #16](https://github.com/SpencerLiang0114/InterviewFlow/issues/16) must include the entire `<applicant-id>/<application-id>/` prefix for each application being purged, covering its selected résumé and any unreferenced uploads. The sweep also catches files that outlive their application row, including interrupted deletions. Keep the purge scoped to the application's prefix when a person has applications in multiple organizations.
