# InterviewFlow

Milestone 1 proves a real applicant submission followed by two independent reviews. The fictional Fieldwork Collective is the Cornell-audience pilot fixture; it has no university affiliation. People may apply in one organization and review in another.

Applicants own drafts and immutable submitted copies. Active staff cannot apply in their organization; a pending applicant cannot become staff. Owners and leads can read submitted applications in their organization. Reviewers can read only active assignments. Application ownership always excludes private staff material, even after a later membership grant.

Application lifecycle: draft → submitted → withdrawn. Internal workflow is a separate staff-only record. Review drafts belong only to their authorized author. Submitted reviews are immutable. The discussion gate records exactly two completed distinct screening reviewers, freezes their assignment/review IDs, and never resets after revocation. Revocation removes future access but preserves completed contributions.

This milestone includes OTP authentication, a public cycle, acknowledged/versioned drafts, receipt, applicant dashboard, a paginated staff table, review queue, anchored evaluations, and unlocked evidence. Only Applications and My reviews appear in staff navigation. Cycle editing, assignment management, invitations, discussion posting, interviews, decisions, email delivery, and résumés belong to subsequent milestones. No placeholder controls or production demo login.

Data is fictional; seed addresses use example.test. Proposed pilot retention is deletion 12 months after closure; the deletion implementation is a Milestone 4 prerequisite, not a present guarantee.
