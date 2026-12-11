// Scheduler Agent - live seat checks (with retry + graceful degradation on registrar
// outages) and constraint-based timetable construction. Also repairs registrations
// when a section fills up between planning and submission.
import { COURSE_MAP, sectionToString } from "../kb/courses";
import { llmEnabled, llmText } from "../llm";
import { sendAgentMessage, trace, uid } from "../state";
import { callTool, liveSeatsFor } from "../tools";
import { overlaps, sectionFits } from "../tools/solver";
import type { ScheduleOption, SessionState } from "../types";
import type { Handler } from "./common";
import { policyLimits } from "./common";

const MAX_ATTEMPTS = 3;

const checkSeats: Handler = async (state, task) => {
  const sections = state.blackboard.candidates.filter((c) => c.eligible).flatMap((c) => COURSE_MAP[c.code]?.sections.map((s) => s.id) ?? []);
  if (!sections.length) return { status: "done", note: "No eligible sections to check" };
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const r = callTool(state, "Scheduler", "seat_availability", { sections }, task.id);
    if (r.ok) {
      state.blackboard.liveSeats = r.output.seats;
      state.blackboard.seatDataStale = false;
      // compare live data with the catalog snapshot (conflicting information)
      const diffs: string[] = [];
      for (const [id, live] of Object.entries(r.output.seats as Record<string, number>)) {
        const course = Object.values(COURSE_MAP).find((c) => c.sections.some((s) => s.id === id));
        const snap = course?.sections.find((s) => s.id === id)?.seats ?? live;
        if (snap > 0 && live === 0) {
          diffs.push(id);
          if (!state.conflicts.some((c) => c.topic === `Seats in ${id}`)) state.conflicts.push({
            id: uid("cf"), topic: `Seats in ${id}`,
            sourceA: `CAT-${course!.code.replace(" ", "")} (catalog snapshot): ${snap} open seats`,
            sourceB: `Live registrar API: 0 open seats (full)`,
            detail: `${id} appears open in the catalog snapshot but the live registrar reports it full.`,
            resolution: "Used the live registrar data (more current); the section is excluded or would need a waitlist.",
          });
        }
      }
      return { status: "done", note: `Live seats for ${sections.length} sections${attempt > 1 ? ` (succeeded on attempt ${attempt})` : ""}${diffs.length ? `; ${diffs.length} section(s) now full` : ""}` };
    }
    if (!r.retryable || attempt === MAX_ATTEMPTS) break;
    trace(state, { agent: "Scheduler", type: "decision", title: `Registrar API unavailable - retry ${attempt}/${MAX_ATTEMPTS - 1}`, detail: `Backing off ${attempt * 2}s before retrying (simulated).`, taskId: task.id });
  }
  // graceful degradation: fall back to the catalog snapshot but flag it
  state.blackboard.liveSeats = {};
  state.blackboard.seatDataStale = true;
  trace(state, { agent: "Scheduler", type: "decision", title: "Fallback: using catalog seat snapshot", detail: "Live seat data is unavailable after retries. Continuing with the catalog snapshot; seats will be re-verified at registration.", taskId: task.id });
  sendAgentMessage(state, "Scheduler", "Planner", "Live registrar API is down. I continued with (possibly stale) catalog seat counts — registration must re-verify seats.");
  return { status: "done", note: "Registrar API down — used catalog snapshot (stale)" };
};

function describeOption(o: ScheduleOption): string {
  return o.items.map((i) => `${i.code} (${sectionToString(i.section)})`).join(", ");
}

const buildSchedule: Handler = async (state, task) => {
  const p = state.profile;
  const target = p.targetCredits ?? 15;
  const lim = policyLimits(state);
  let max = state.blackboard.maxCreditsOverride ?? (target <= lim.standardMax ? Math.min(target + 1, lim.standardMax) : target);
  if (state.blackboard.maxCreditsOverride) max = Math.min(max, state.blackboard.maxCreditsOverride);
  const min = Math.min(max, Math.max(state.blackboard.minCreditsOverride ?? 0, Math.max(3, Math.min(target, max) - 2)));
  const r = callTool(state, "Scheduler", "build_schedule", { minCredits: min, maxCredits: max, targetCredits: Math.min(target, max), avoidPairs: state.blackboard.avoidPairs }, task.id);
  if (!r.ok) return { status: "failed", note: r.error ?? "solver error" };
  const out = r.output as { options: ScheduleOption[]; infeasible?: { reason: string; relaxations: string[] } };
  if (!out.options.length) {
    state.blackboard.infeasible = out.infeasible;
    sendAgentMessage(state, "Scheduler", "Planner", `No feasible schedule. ${out.infeasible?.reason} Possible relaxations: ${out.infeasible?.relaxations.join("; ") || "none found"}.`);
    return { status: "waiting", note: "Infeasible — needs the student to relax a constraint" };
  }
  state.blackboard.infeasible = undefined;
  for (const o of out.options) {
    const core = o.items.filter((i) => state.blackboard.candidates.find((c) => c.code === i.code)?.category === "required").map((i) => i.code);
    const interest = o.items.filter((i) => COURSE_MAP[i.code]?.tags.some((t) => p.interests.includes(t))).map((i) => i.code);
    o.rationale = `${o.credits} credits on ${o.campusDays} campus day(s), ~${o.workload} h/week. ${core.length ? `Covers core: ${core.join(", ")}. ` : ""}${interest.length ? `Interest matches: ${interest.join(", ")}.` : ""}`;
  }
  if (llmEnabled(state)) {
    try {
      const txt = await llmText(state, "Scheduler", {
        system: "You are the Scheduler agent. In 2-3 sentences per option, explain the trade-offs between the schedule options for the student (credits, workload, campus days, requirement coverage, interests). Use only the facts given. Format: 'opt-1: ...' on separate lines.",
        prompt: `Student: ${JSON.stringify({ interests: p.interests, constraints: p.constraints, target })}\nOptions:\n${out.options.map((o) => `${o.id}: ${describeOption(o)} | ${o.rationale}`).join("\n")}`,
        maxTokens: 1200,
      });
      for (const line of txt.split("\n")) {
        const m = line.match(/(opt-\d)\s*[:\-–]\s*(.+)/);
        const o = m && out.options.find((x) => x.id === m[1]);
        if (o) o.rationale = m![2].trim();
      }
    } catch (e: any) {
      trace(state, { agent: "Scheduler", type: "error", title: "LLM trade-off explanation failed - using template", detail: String(e?.message ?? e), taskId: task.id });
    }
  }
  state.blackboard.scheduleOptions = out.options;
  sendAgentMessage(state, "Scheduler", "Critic", `Built ${out.options.length} option(s). Best: ${describeOption(out.options[0])} (${out.options[0].credits} cr). Please validate.`);
  return { status: "done", note: `${out.options.length} option(s); best = ${out.options[0].credits} credits` };
};

/** After a partial registration failure: find a replacement section (same course) or a replacement course. */
const repairRegistration: Handler = async (state, task) => {
  const reg = state.blackboard.registration;
  const opt = state.blackboard.scheduleOptions.find((o) => o.id === state.blackboard.selectedOptionId);
  if (!reg || !opt) return { status: "skipped", note: "Nothing to repair" };
  const failed = reg.results.filter((r) => !r.ok).map((r) => r.section);
  if (!failed.length) return { status: "skipped", note: "Nothing to repair" };
  const swaps: { from: string; to: string; code: string }[] = [];
  const seatsCheck = callTool(state, "Scheduler", "seat_availability", { sections: Object.values(COURSE_MAP).flatMap((c) => c.sections.map((s) => s.id)) }, task.id);
  const live: Record<string, number> = seatsCheck.ok ? seatsCheck.output.seats : {};
  for (const secId of failed) {
    live[secId] = 0;
    state.blackboard.liveSeats[secId] = 0;
    const item = opt.items.find((i) => i.section.id === secId);
    if (!item) continue;
    const others = opt.items.filter((i) => i !== item);
    const course = COURSE_MAP[item.code];
    const alt = course.sections.find((s) => s.id !== secId && !state.blackboard.cancelledSections.includes(s.id) && (live[s.id] ?? liveSeatsFor(s.id) ?? 0) > 0 && !sectionFits(s, state.profile.constraints) && !others.some((o) => overlaps(o.section, s)));
    if (alt) {
      swaps.push({ from: secId, to: alt.id, code: item.code });
      item.section = alt;
      continue;
    }
    // try a different eligible candidate with the same credits
    const repl = state.blackboard.candidates.find((c) => c.eligible && !opt.items.some((i) => i.code === c.code) && COURSE_MAP[c.code].credits === item.credits &&
      COURSE_MAP[c.code].sections.some((s) => (live[s.id] ?? 0) > 0 && !state.blackboard.cancelledSections.includes(s.id) && !sectionFits(s, state.profile.constraints) && !others.some((o) => overlaps(o.section, s))));
    if (repl) {
      const s = COURSE_MAP[repl.code].sections.find((x) => (live[x.id] ?? 0) > 0 && !sectionFits(x, state.profile.constraints) && !others.some((o) => overlaps(o.section, x)))!;
      swaps.push({ from: secId, to: s.id, code: repl.code });
      const idx = opt.items.indexOf(item);
      opt.items[idx] = { code: repl.code, title: COURSE_MAP[repl.code].title, credits: COURSE_MAP[repl.code].credits, section: s, reason: `Replacement for ${item.code} (section full)` };
    }
  }
  if (!swaps.length) return { status: "done", note: "No alternative section found — will report to the student" };
  (task.params ??= {}).swaps = swaps;
  sendAgentMessage(state, "Scheduler", "Registrar", `Repair proposal: ${swaps.map((s) => `${s.from} → ${s.to}`).join(", ")}. Needs the student's approval before submitting.`);
  return { status: "done", note: `Proposed ${swaps.length} replacement(s): ${swaps.map((s) => `${s.from}→${s.to}`).join(", ")}` };
};

export const SchedulerHandlers: Record<string, Handler> = {
  check_seats: checkSeats,
  build_schedule: buildSchedule,
  repair_registration: repairRegistration,
};
export type { SessionState };
