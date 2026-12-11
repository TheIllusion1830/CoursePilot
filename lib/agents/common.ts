import type { SessionState, Task } from "../types";

export interface TaskOutcome {
  status: "done" | "failed" | "waiting" | "skipped";
  note: string;
  message?: string; // user-facing message produced by the task
  quickReplies?: string[];
}

export type Handler = (state: SessionState, task: Task) => Promise<TaskOutcome>;

export function policyLimits(state: SessionState) {
  const p = state.profile;
  const onProbation = p.gpa !== undefined && p.gpa < 2.0;
  const overloadEligible = p.gpa !== undefined && p.gpa >= 3.3;
  const hardMax = onProbation ? 13 : 21;
  const standardMax = onProbation ? 13 : 18;
  const scholarshipMin = p.scholarship ? 15 : undefined;
  return { onProbation, overloadEligible, hardMax, standardMax, scholarshipMin };
}
