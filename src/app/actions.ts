'use server';
import * as identity from '@/modules/identity/mutations';
export async function sendCode(email: string) {
  return identity.sendCode(email);
}
export async function verifyCode(email: string, token: string, next: string) {
  return identity.verifyCode(email, token, next);
}
export async function signOut() {
  return identity.signOut();
}
import * as applications from '@/modules/applications/mutations';
export async function startApplication(cycleId: string) {
  return applications.startApplication(cycleId);
}
export async function saveApplication(id: string, version: number, input: unknown) {
  return applications.saveApplication(id, version, input);
}
export async function submitApplication(id: string, version: number) {
  return applications.submitApplication(id, version);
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
