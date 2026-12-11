// Auditor Agent - degree audit and prerequisite verification (deterministic tools, so
// eligibility decisions are exact and explainable rather than generated).
import { COURSE_MAP } from "../kb/courses";
import { sendAgentMessage } from "../state";
import { callTool, earnedCredits } from "../tools";
import type { Handler } from "./common";

const auditProgress: Handler = async (state, task) => {
  const p = state.profile;
  if (!p.program || p.completed === undefined) return { status: "failed", note: "Program or completed courses unknown" };
  const r = callTool(state, "Auditor", "degree_progress", { program: p.program, completed: p.completed }, task.id);
  if (!r.ok) return { status: "failed", note: r.error ?? "audit failed" };
  const o = r.output;
  state.blackboard.audit = { earnedCredits: o.earnedCredits, remainingCore: o.remainingCore, electivesRemaining: o.electivesRemaining, genEdRemaining: o.genEdRemaining, trackProgress: o.trackProgress };
  // Infer standing from credits when the student didn't say
  if (!p.standing) {
    const e = o.earnedCredits;
    p.standing = e >= 90 ? "senior" : e >= 60 ? "junior" : e >= 30 ? "sophomore" : "freshman";
    p.assumptions = Array.from(new Set([...p.assumptions, `Standing inferred as ${p.standing} from ${e} earned credits`]));
  }
  sendAgentMessage(state, "Auditor", "Researcher", `Audit: ${o.earnedCredits} credits earned. Remaining core: ${o.remainingCore.join(", ") || "none"}. Electives remaining: ${o.electivesRemaining}. Gen-ed remaining: ${o.genEdRemaining.join(", ") || "none"}.`);
  return { status: "done", note: `${o.earnedCredits} credits earned, ${o.remainingCore.length} core courses left` };
};

const checkEligibility: Handler = async (state, task) => {
  const completed = state.profile.completed ?? [];
  const cands = state.blackboard.candidates;
  if (!cands.length) return { status: "failed", note: "No candidates to check" };
  let ok = 0;
  const blocked: string[] = [];
  for (const c of cands) {
    const r = callTool(state, "Auditor", "check_prerequisites", { course: c.code, completed }, task.id);
    if (!r.ok) continue;
    c.eligible = r.output.eligible;
    c.missing = r.output.missing;
    if (c.eligible) ok++;
    else blocked.push(`${c.code} (needs ${r.output.missing.join(", ")})`);
  }
  // must-include courses that are blocked are surfaced to the student, not silently dropped
  const blockedMust = cands.filter((c) => c.category === "must_include" && !c.eligible);
  if (state.intent === "plan_semester") {
    sendAgentMessage(state, "Auditor", "Scheduler", `${ok}/${cands.length} candidates are eligible. Ineligible: ${blocked.slice(0, 6).join("; ") || "none"}.${blockedMust.length ? ` Requested course(s) ${blockedMust.map((c) => c.code).join(", ")} cannot be scheduled.` : ""}`);
  }
  const earned = earnedCredits(completed);
  void COURSE_MAP; void earned;
  return { status: "done", note: `${ok} eligible, ${blocked.length} blocked` };
};

export const AuditorHandlers: Record<string, Handler> = {
  audit_progress: auditProgress,
  check_eligibility: checkEligibility,
};
