// Critic Agent - independent verification. Re-checks every proposed schedule against
// retrieved policies (credit limits, overload, probation, scholarship), prerequisites,
// time conflicts, seats and workload guidance, and checks that generated answers are
// grounded in retrieved evidence. Failing plans are sent back to the Scheduler with
// concrete feedback (critic-scheduler loop).
import { COURSE_MAP, extractCodes } from "../kb/courses";
import { addEvidence, sendAgentMessage, trace } from "../state";
import { getChunk, tokenize } from "../rag";
import { callTool, eligibility, earnedCredits } from "../tools";
import { overlaps } from "../tools/solver";
import type { Issue, ScheduleOption, SessionState } from "../types";
import type { Handler } from "./common";
import { policyLimits } from "./common";

export function validateOption(state: SessionState, o: ScheduleOption, taskId?: string): Issue[] {
  const p = state.profile;
  const lim = policyLimits(state);
  const issues: Issue[] = [];
  const cr = callTool(state, "Critic", "calculator", { expression: `sum(${o.items.map((i) => i.credits).join(",")})` }, taskId);
  const credits = cr.ok ? cr.output.result : o.credits;

  if (lim.onProbation && credits > 13) issues.push({ severity: "error", message: `On academic probation (GPA ${p.gpa?.toFixed(2)}) the limit is 13 credits; plan has ${credits}.`, citation: "POL-3" });
  if (credits > 21) issues.push({ severity: "error", message: `${credits} credits exceeds the absolute maximum of 21.`, citation: "POL-2" });
  else if (credits > 18 && !lim.onProbation) {
    if (p.gpa === undefined) issues.push({ severity: "error", message: "Overload requested but GPA is unknown.", citation: "POL-2" });
    else if (!lim.overloadEligible) issues.push({ severity: "error", message: `${credits} credits is an overload; requires GPA ≥ 3.30 (yours: ${p.gpa.toFixed(2)}).`, citation: "POL-2" });
    else if (!state.blackboard.overloadApproved) issues.push({ severity: "warning", message: `${credits} credits is an overload: allowed with your GPA (${p.gpa.toFixed(2)}) but needs written advisor approval before registration.`, citation: "POL-2" });
  }
  if (credits < 12) issues.push({ severity: "warning", message: `${credits} credits is below full-time status (12).`, citation: "POL-1" });
  if (lim.scholarshipMin && credits < lim.scholarshipMin) issues.push({ severity: "error", message: `Merit scholarship requires at least ${lim.scholarshipMin} credits; plan has ${credits}.`, citation: "POL-4" });

  const completed = p.completed ?? [];
  for (const it of o.items) {
    const e = eligibility(it.code, completed, earnedCredits(completed), state.blackboard.prereqOverrides);
    if (!e.eligible) issues.push({ severity: "error", message: `${it.code}: prerequisites not met (${e.missing.join(", ") || "already completed"}).`, citation: "POL-5" });
    if (state.blackboard.cancelledSections.includes(it.section.id)) issues.push({ severity: "error", message: `${it.section.id} has been cancelled.`, citation: "ADD-2" });
    if ((state.blackboard.liveSeats[it.section.id] ?? 1) <= 0) issues.push({ severity: "error", message: `${it.section.id} is full.` });
  }
  for (let i = 0; i < o.items.length; i++) for (let j = i + 1; j < o.items.length; j++) {
    if (overlaps(o.items[i].section, o.items[j].section)) issues.push({ severity: "error", message: `Time conflict: ${o.items[i].section.id} overlaps ${o.items[j].section.id}.`, citation: "POL-6" });
  }
  const codes = o.items.map((i) => i.code);
  if (codes.includes("CS 310") && codes.includes("CS 220") && (p.gpa === undefined || p.gpa < 3.5)) {
    issues.push({ severity: "warning", message: "CS 310 and CS 220 in the same term is discouraged unless GPA ≥ 3.5.", citation: "ADV-2" });
  }
  if (o.workload > 50) issues.push({ severity: "warning", message: `Estimated workload ${o.workload} h/week exceeds the recommended 50.`, citation: "ADV-2" });
  const missingMust = p.mustInclude.filter((m) => !codes.includes(m));
  for (const m of missingMust) {
    const c = state.blackboard.candidates.find((x) => x.code === m);
    issues.push({ severity: "warning", message: c && c.eligible === false ? `${m} could not be included: missing ${c.missing?.join(", ")}.` : `${m} could not be fitted into a conflict-free schedule.`, citation: c && c.eligible === false ? "POL-5" : undefined });
  }
  if (state.blackboard.seatDataStale) issues.push({ severity: "info", message: "Seat counts come from the catalog snapshot because the live registrar API was unavailable." });
  for (const i of issues) if (i.citation) addEvidence(state, i.citation, 3, "Critic");
  return issues;
}

const validatePlan: Handler = async (state, task) => {
  const opts = state.blackboard.scheduleOptions;
  if (!opts.length) return { status: "failed", note: "No schedule to validate" };
  const results = opts.map((o) => ({ o, issues: validateOption(state, o, task.id) }));
  const passing = results.filter((r) => !r.issues.some((i) => i.severity === "error"));
  const best = passing[0] ?? results[0];
  const pairWarn = best.issues.find((i) => i.citation === "ADV-2" && i.message.includes("CS 310"));

  // Critic → Scheduler feedback loop: ask for a better plan if a cleaner one may exist
  if (!passing.length || (pairWarn && state.blackboard.criticRounds < 1)) {
    state.blackboard.criticRounds += 1;
    const errors = best.issues.filter((i) => i.severity === "error" || i === pairWarn);
    state.blackboard.criticFeedback = errors.map((e) => e.message);
    state.blackboard.validation = { verdict: "fail", issues: best.issues, optionId: best.o.id };
    trace(state, { agent: "Critic", type: "decision", title: `Plan rejected (round ${state.blackboard.criticRounds})`, detail: errors.map((e) => `• ${e.message} [${e.citation ?? "-"}]`).join("\n"), taskId: task.id });
    return { status: "failed", note: `Rejected: ${errors.map((e) => e.message).join(" ")}` };
  }
  state.blackboard.scheduleOptions = [...passing.map((r) => r.o), ...results.filter((r) => !passing.includes(r)).map((r) => r.o)].slice(0, 3);
  const verdict = best.issues.some((i) => i.severity === "warning") ? "pass_with_warnings" : "pass";
  state.blackboard.validation = { verdict, issues: best.issues, optionId: best.o.id };
  sendAgentMessage(state, "Critic", "Planner", `Validation ${verdict}: ${best.issues.length ? best.issues.map((i) => i.message).join(" ") : "no issues"}`);
  return { status: "done", note: `${verdict} (${passing.length}/${opts.length} options pass)` };
};

/** Grounding check for generated answers: citations must reference retrieved evidence and course codes must exist. */
export function checkGrounding(state: SessionState, text: string, taskId?: string) {
  const cites = Array.from(new Set((text.match(/\[([A-Z]+-[A-Z0-9]+)\]/g) ?? []).map((c) => c.slice(1, -1))));
  const known = new Set(state.evidence.map((e) => e.id));
  const unknownCites = cites.filter((c) => !known.has(c));
  const badCodes = extractCodes(text).filter((c) => !COURSE_MAP[c]);
  // lexical support: each cited sentence must share content words with the passage it cites
  const weak: string[] = [];
  for (const sentence of text.split(/(?<=[.!?])\s+|\n+/)) {
    const ids = (sentence.match(/\[([A-Z]+-[A-Z0-9]+)\]/g) ?? []).map((c) => c.slice(1, -1)).filter((c) => known.has(c));
    if (!ids.length) continue;
    const st = new Set(tokenize(sentence.replace(/\[[^\]]+\]/g, "")));
    if (st.size < 3) continue;
    const best = Math.max(...ids.map((id) => { const ch = getChunk(id); return ch ? tokenize(`${ch.section} ${ch.text}`).filter((t) => st.has(t)).length : 0; }));
    if (best < 2) weak.push(`${ids.map((i) => `[${i}]`).join("")} (weak support)`);
  }
  const unsupported = [...unknownCites.map((c) => `[${c}]`), ...badCodes, ...weak];
  const ok = unsupported.length === 0 && (cites.length > 0 || /couldn'?t find|does not cover|not covered|won'?t guess/i.test(text));
  trace(state, { agent: "Critic", type: "decision", title: `Grounding check: ${ok ? "passed" : "issues found"}`, detail: `${cites.length} citation(s); unsupported: ${unsupported.join(", ") || "none"}`, taskId });
  return { ok, citations: cites, unsupported };
}

export const CriticHandlers: Record<string, Handler> = { validate_plan: validatePlan };
