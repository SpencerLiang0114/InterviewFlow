export type ScreeningSnapshot = {
  version: string;
  reviewers: { id: string; name: string; pending: number }[];
  applications: { id: string; name: string; missing: number; candidates: string[] }[];
};

export type ScreeningChoice = { application_id: string; reviewer_id: string };

export function balanceScreeningAssignments({ applications, reviewers }: ScreeningSnapshot) {
  const workload = new Map(reviewers.map(({ id, pending }) => [id, pending]));
  return Object.fromEntries(
    applications.map(({ id, missing, candidates }) => {
      // The database orders applications oldest first and candidates by ID.
      const available = new Set(candidates);
      const slots = Array.from({ length: missing }, () => {
        let chosen = '';
        for (const candidate of available) {
          if (!chosen || workload.get(candidate)! < workload.get(chosen)!) chosen = candidate;
        }
        if (chosen) {
          available.delete(chosen);
          workload.set(chosen, workload.get(chosen)! + 1);
        }
        return chosen;
      });
      return [id, slots];
    }),
  );
}
