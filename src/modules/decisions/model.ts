export const decisionOutcomes = {
  accepted: 'Accepted',
  waitlisted: 'Waitlisted',
  rejected: 'Rejected',
} as const;

export function decisionLabel(outcome: string) {
  return decisionOutcomes[outcome as keyof typeof decisionOutcomes];
}

export const decisionTextLimit = 5000;
