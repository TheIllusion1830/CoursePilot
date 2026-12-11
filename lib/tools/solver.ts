// Constraint-satisfaction schedule builder (depth-first search with pruning).
// Picks one section per chosen course, honouring credit range, time windows,
// days off, seat availability and must-include courses, and ranks solutions.
import { COURSE_MAP } from "../kb/courses";
import type { Candidate, Constraints, Day, ScheduleOption, ScheduledItem, Section } from "../types";

const DAY_NAMES: Record<Day, string> = { M: "Monday", T: "Tuesday", W: "Wednesday", R: "Thursday", F: "Friday" };

const toMin = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
};

export function overlaps(a: Section, b: Section): boolean {
  if (!a.days.length || !b.days.length) return false; // asynchronous online
  if (!a.days.some((d) => b.days.includes(d))) return false;
  return toMin(a.start) < toMin(b.end) && toMin(b.start) < toMin(a.end);
}

export function sectionFits(sec: Section, c: Constraints): string | null {
  if (!sec.days.length) return null;
  if (c.daysOff.some((d) => sec.days.includes(d))) return `meets on a day off (${sec.days.join("")})`;
  if (c.onlyDays && c.onlyDays.length && sec.days.some((d) => !c.onlyDays!.includes(d))) return `meets outside allowed days (${sec.days.join("")})`;
  if (c.noBefore && toMin(sec.start) < toMin(c.noBefore)) return `starts before ${c.noBefore}`;
  if (c.noAfter && toMin(sec.end) > toMin(c.noAfter)) return `ends after ${c.noAfter}`;
  return null;
}

export interface SolverInput {
  candidates: Candidate[];
  minCredits: number;
  maxCredits: number;
  targetCredits: number;
  constraints: Constraints;
  mustInclude: string[];
  cancelledSections: string[];
  liveSeats: Record<string, number>;
  interests: string[];
  avoidPairs?: [string, string][];
}

export interface SolverResult {
  options: ScheduleOption[];
  explored: number;
  infeasible?: { reason: string; relaxations: string[] };
  rejectedSections: { section: string; reason: string }[];
}

function usableSections(code: string, inp: SolverInput, rejected: { section: string; reason: string }[]): Section[] {
  const course = COURSE_MAP[code];
  if (!course) return [];
  return course.sections.filter((sec) => {
    if (inp.cancelledSections.includes(sec.id)) { rejected.push({ section: sec.id, reason: "cancelled (catalog addendum)" }); return false; }
    const seats = inp.liveSeats[sec.id] ?? sec.seats;
    if (seats <= 0) { rejected.push({ section: sec.id, reason: "full" }); return false; }
    const why = sectionFits(sec, inp.constraints);
    if (why) { rejected.push({ section: sec.id, reason: why }); return false; }
    return true;
  });
}

export function solveSchedule(inp: SolverInput): SolverResult {
  const rejected: { section: string; reason: string }[] = [];
  const pool = inp.candidates.filter((c) => c.eligible !== false).sort((a, b) => b.priority - a.priority).slice(0, 14);
  const secMap = new Map<string, Section[]>();
  for (const c of pool) secMap.set(c.code, usableSections(c.code, inp, rejected));

  const missingMust = inp.mustInclude.filter((m) => !pool.some((p) => p.code === m) || !(secMap.get(m)?.length));
  const solutions: { items: ScheduledItem[]; credits: number }[] = [];
  let explored = 0;
  const LIMIT = 60000;

  const chosen: ScheduledItem[] = [];
  function dfs(i: number, credits: number) {
    if (explored++ > LIMIT) return;
    if (credits >= inp.minCredits && credits <= inp.maxCredits) {
      const hasMust = inp.mustInclude.every((m) => chosen.some((x) => x.code === m) || missingMust.includes(m));
      if (hasMust) solutions.push({ items: [...chosen], credits });
    }
    if (i >= pool.length || credits >= inp.maxCredits) return;
    const cand = pool[i];
    const course = COURSE_MAP[cand.code];
    if (course && credits + course.credits <= inp.maxCredits) {
      for (const sec of secMap.get(cand.code) ?? []) {
        if (chosen.some((x) => overlaps(x.section, sec))) continue;
        if (inp.avoidPairs?.some(([a, b]) => (a === cand.code && chosen.some((x) => x.code === b)) || (b === cand.code && chosen.some((x) => x.code === a)))) continue;
        chosen.push({ code: cand.code, title: course.title, credits: course.credits, section: sec, reason: cand.reason });
        dfs(i + 1, credits + course.credits);
        chosen.pop();
      }
    }
    // skip this candidate (unless must-include and available)
    if (!(inp.mustInclude.includes(cand.code) && (secMap.get(cand.code)?.length ?? 0) > 0)) dfs(i + 1, credits);
  }
  dfs(0, 0);

  const prio = new Map(pool.map((p) => [p.code, p.priority]));
  const scored = solutions.map((s) => {
    const days = new Set<Day>();
    s.items.forEach((x) => x.section.days.forEach((d) => days.add(d)));
    const workload = s.items.reduce((a, x) => a + (COURSE_MAP[x.code]?.workload ?? 8), 0);
    const prioScore = s.items.reduce((a, x) => a + (prio.get(x.code) ?? 0), 0);
    const interestHits = s.items.filter((x) => COURSE_MAP[x.code]?.tags.some((t) => inp.interests.includes(t))).length;
    const creditPenalty = Math.abs(s.credits - inp.targetCredits) * 6;
    const workloadPenalty = Math.max(0, workload - 50) * 2;
    const score = prioScore + interestHits * 4 - creditPenalty - days.size * 1.5 - workloadPenalty;
    return { ...s, score, campusDays: days.size, workload };
  });
  scored.sort((a, b) => b.score - a.score);

  // pick up to 3 options with distinct course sets
  const options: ScheduleOption[] = [];
  const seen = new Set<string>();
  for (const s of scored) {
    const key = s.items.map((x) => x.code).sort().join("|");
    if (seen.has(key)) continue;
    seen.add(key);
    options.push({
      id: `opt-${options.length + 1}`,
      items: s.items,
      credits: s.credits,
      workload: s.workload,
      score: Math.round(s.score * 10) / 10,
      campusDays: s.campusDays,
      rationale: "",
    });
    if (options.length === 3) break;
  }

  let infeasible: SolverResult["infeasible"];
  if (!options.length) {
    const relaxations: string[] = [];
    const tryRelax = (label: string, patch: Partial<SolverInput>) => {
      const r = solveScheduleNoRelax({ ...inp, ...patch });
      if (r) relaxations.push(label);
    };
    if (inp.constraints.daysOff.length) tryRelax(`allow classes on ${inp.constraints.daysOff.map((d) => DAY_NAMES[d]).join(" and ")}`, { constraints: { ...inp.constraints, daysOff: [] } });
    if (inp.constraints.onlyDays?.length) tryRelax("allow classes on any weekday", { constraints: { ...inp.constraints, onlyDays: undefined } });
    if (inp.constraints.noBefore) tryRelax(`allow classes before ${inp.constraints.noBefore}`, { constraints: { ...inp.constraints, noBefore: undefined } });
    if (inp.constraints.noAfter) tryRelax(`allow classes after ${inp.constraints.noAfter}`, { constraints: { ...inp.constraints, noAfter: undefined } });
    if (inp.minCredits > 12) tryRelax(`lower the credit target to 12`, { minCredits: 12, targetCredits: 12 });
    if (inp.mustInclude.length) tryRelax(`drop the must-include course(s) ${inp.mustInclude.join(", ")}`, { mustInclude: [] });
    infeasible = {
      reason: `No combination of available sections reaches ${inp.minCredits}-${inp.maxCredits} credits under the current constraints (explored ${explored} partial schedules).`,
      relaxations,
    };
  }
  return { options, explored, infeasible, rejectedSections: rejected };
}

function solveScheduleNoRelax(inp: SolverInput): boolean {
  const r = solveScheduleInner(inp);
  return r;
}

// light-weight feasibility check used for relaxation analysis (no ranking, no recursion into relaxations)
function solveScheduleInner(inp: SolverInput): boolean {
  const rejected: { section: string; reason: string }[] = [];
  const pool = inp.candidates.filter((c) => c.eligible !== false).sort((a, b) => b.priority - a.priority).slice(0, 14);
  const secs = pool.map((c) => ({ c, s: usableSections(c.code, inp, rejected), cr: COURSE_MAP[c.code]?.credits ?? 3 }));
  let found = false;
  let n = 0;
  const chosen: Section[] = [];
  const chosenCodes: string[] = [];
  function dfs(i: number, credits: number) {
    if (found || n++ > 30000) return;
    if (credits >= inp.minCredits && credits <= inp.maxCredits && inp.mustInclude.every((m) => chosenCodes.includes(m))) { found = true; return; }
    if (i >= secs.length) return;
    const { c, s, cr } = secs[i];
    if (credits + cr <= inp.maxCredits) for (const sec of s) {
      if (chosen.some((x) => overlaps(x, sec))) continue;
      chosen.push(sec); chosenCodes.push(c.code);
      dfs(i + 1, credits + cr);
      chosen.pop(); chosenCodes.pop();
    }
    dfs(i + 1, credits);
  }
  dfs(0, 0);
  return found;
}
