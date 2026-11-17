'use server';
import type { ScreeningChoice } from '@/lib/screening-assignments';
import * as identity from '@/modules/identity/mutations';
import * as invitations from '@/modules/identity/invitations';
export async function sendCode(email: string) {
  return identity.sendCode(email);
}
export async function verifyCode(email: string, token: string, next: string) {
  return identity.verifyCode(email, token, next);
}
export async function signOut() {
  return identity.signOut();
}
export async function manageMembership(
  orgId: string,
  userId: string,
  revision: number,
  role: string,
  active: boolean,
) {
  return identity.manageMembership(orgId, userId, revision, role, active);
}
export async function createStaffInvitation(orgId: string, email: string, role: string) {
  return invitations.createStaffInvitation(orgId, email, role);
}
export async function revokeStaffInvitation(orgId: string, invitationId: string) {
  return invitations.revokeStaffInvitation(orgId, invitationId);
}
export async function acceptStaffInvitation(invitationId: string, token: string) {
  return invitations.acceptStaffInvitation(invitationId, token);
}
import * as applications from '@/modules/applications/mutations';
export async function startApplication(cycleId: string) {
  return applications.startApplication(cycleId);
}
export async function saveApplication(id: string, version: number, input: unknown) {
  return applications.saveApplication(id, version, input);
}
export async function submitApplication(id: string, version: number, resumeId: string | null) {
  return applications.submitApplication(id, version, resumeId);
}
export async function withdrawApplication(id: string) {
  return applications.withdrawApplication(id);
}
export async function loadApplicationDraft(id: string) {
  return applications.loadApplicationDraft(id);
}
import * as reviews from '@/modules/reviews/mutations';
export async function saveReview(
  assignmentId: string,
  version: number,
  input: unknown,
  submit = false,
) {
  return reviews.saveReview(assignmentId, version, input, submit);
}
export async function loadReviewDraft(id: string) {
  return reviews.loadReviewDraft(id);
}
export async function postDiscussion(applicationId: string, requestId: string, input: unknown) {
  return reviews.postDiscussion(applicationId, requestId, input);
}
export async function closeScreeningAssignment(id: string, state: 'recused' | 'revoked') {
  return reviews.closeScreeningAssignment(id, state);
}
export async function previewScreening(orgId: string, cycleId: string, applicationIds: string[]) {
  return reviews.previewScreening(orgId, cycleId, applicationIds);
}
export async function commitScreening(
  orgId: string,
  cycleId: string,
  applicationIds: string[],
  version: string,
  assignments: ScreeningChoice[],
) {
  return reviews.commitScreening(orgId, cycleId, applicationIds, version, assignments);
}
import * as cycles from '@/modules/cycles/mutations';
export async function saveCycle(orgId: string, id: string | null, version: number, input: unknown) {
  return cycles.saveCycle(orgId, id, version, input);
}
export async function publishCycle(id: string, version: number) {
  return cycles.publishCycle(id, version);
}
export async function manageCycle(id: string, version: number, state: string, deadline: string) {
  return cycles.manageCycle(id, version, state, deadline);
}
export async function saveOrganizationProfile(
  id: string,
  version: number,
  description: string,
  contact: string,
) {
  return cycles.saveOrganizationProfile(id, version, description, contact);
}
