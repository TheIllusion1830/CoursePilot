// Tool registry. Every tool has a JSON schema (so an LLM agent can call it), an
// executor, the set of agents allowed to use it, and an approval flag for tools with
// external consequences (registration, e-mail). The engine records every call in the trace.
import { COURSES, COURSE_MAP, sectionToString } from "../kb/courses";
import { PROGRAMS } from "../kb/programs";
import { retrieve } from "../rag";
import { addEvidence, trace, uid } from "../state";
import type { AgentName, Candidate, Constraints, SessionState } from "../types";
import { calculate } from "./calculator";
import { solveSchedule } from "./solver";

export class ToolError extends Error {
  constructor(message: string, public retryable = false) {
    super(message);
  }
}

export interface ToolDef {
  name: string;
  description: string;
  input_schema: { type: "object"; properties: Record<string, unknown>; required?: string[] };
  agents: AgentName[];
  requiresApproval?: boolean;
  run: (input: any, state: SessionState, agent: AgentName) => unknown;
}

// ----------------------------------------------------------------------------------
// Simulated external systems
// ----------------------------------------------------------------------------------
/** Live registrar data differs from the catalog snapshot for some sections. */
const LIVE_SEAT_DELTA: Record<string, number> = { "CS345-01": -1, "CS320-01": -2, "ENG101-02": 4, "CS340-01": -1 };

export function liveSeatsFor(sectionId: string): number | undefined {
  for (const c of COURSES) {
    const s = c.sections.find((x) => x.id === sectionId);
    if (s) return Math.max(0, s.seats + (LIVE_SEAT_DELTA[sectionId] ?? 0));
  }
  return undefined;
}

export function eligibility(code: string, completed: string[], earned: number, overrides: Record<string, string[]>) {
  const c = COURSE_MAP[code];
  if (!c) return { eligible: false, missing: [`unknown course ${code}`], alreadyCompleted: false };
  if (completed.includes(code)) return { eligible: false, missing: [], alreadyCompleted: true };
  const missing: string[] = [];
  for (const group of c.prereqs) if (!group.some((p) => completed.includes(p))) missing.push(group.join(" or "));
  for (const extra of overrides[code] ?? []) if (!completed.includes(extra)) missing.push(`${extra} (added by catalog addendum)`);
  if (c.minCredits && earned < c.minCredits) missing.push(`${c.minCredits} earned credits (you have ${earned})`);
  return { eligible: missing.length === 0, missing, alreadyCompleted: false };
}

export function earnedCredits(completed: string[]): number {
  return completed.reduce((a, c) => a + (COURSE_MAP[c]?.credits ?? 3), 0);
}

// ----------------------------------------------------------------------------------
export const TOOLS: ToolDef[] = [
  {
    name: "search_knowledge_base",
    description: "Retrieve passages from the NIT knowledge base (academic policies, degree requirements, catalog addendum, advising guide, FAQ and course catalog entries). Returns ranked passages with citation ids. Use for any factual claim about rules, requirements or courses.",
    input_schema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Natural-language search query" },
        k: { type: "number", description: "Number of passages (default 4)" },
        kinds: { type: "array", items: { type: "string", enum: ["policy", "program", "catalog", "addendum", "advising"] }, description: "Optional filter on document type" },
      },
      required: ["query"],
    },
    agents: ["Researcher", "Critic", "Auditor", "Planner"],
    run: (inp: { query: string; k?: number; kinds?: any[] }, state, agent) => {
      const hits = retrieve(inp.query, Math.min(inp.k ?? 4, 8), inp.kinds);
      const relevant = hits.filter((h) => h.relevant);
      for (const h of relevant) addEvidence(state, h.chunk.id, h.score, agent);
      return {
        results: relevant.map((h) => ({ id: h.chunk.id, title: `${h.chunk.docTitle} — ${h.chunk.section}`, effective: h.chunk.effective, text: h.chunk.text, score: Math.round(h.score * 100) / 100, facts: h.chunk.facts })),
        note: relevant.length ? undefined : "No passage met the relevance threshold - the knowledge base may not cover this.",
      };
    },
  },
  {
    name: "query_course_catalog",
    description: "Structured query over the Spring 2027 course catalog database. Filter by course code, department, level range or topic tag. Returns course facts, prerequisites and sections (catalog snapshot, seats may be stale).",
    input_schema: {
      type: "object",
      properties: {
        code: { type: "string", description: "Exact course code, e.g. 'CS 340'" },
        dept: { type: "string" },
        minLevel: { type: "number" },
        maxLevel: { type: "number" },
        tag: { type: "string", description: "Topic tag such as ai, security, systems, data, web, theory, gened" },
      },
    },
    agents: ["Researcher", "Auditor", "Scheduler"],
    run: (q: { code?: string; dept?: string; minLevel?: number; maxLevel?: number; tag?: string }, state, agent) => {
      const rows = COURSES.filter((c) =>
        (!q.code || c.code === q.code.toUpperCase().replace(/([A-Z]+)\s*(\d+)/, "$1 $2")) &&
        (!q.dept || c.dept === q.dept.toUpperCase()) &&
        (!q.minLevel || c.level >= q.minLevel) &&
        (!q.maxLevel || c.level <= q.maxLevel) &&
        (!q.tag || c.tags.includes(q.tag.toLowerCase()))
      ).slice(0, 15);
      for (const c of rows.slice(0, 6)) addEvidence(state, `CAT-${c.code.replace(" ", "")}`, 5, agent);
      return {
        count: rows.length,
        courses: rows.map((c) => ({
          code: c.code, title: c.title, credits: c.credits, level: c.level, tags: c.tags, workload: c.workload,
          prerequisites: c.prereqs.map((g) => g.join(" or ")), minEarnedCredits: c.minCredits,
          sections: c.sections.map((s) => ({ id: s.id, time: sectionToString(s), instructor: s.instructor, catalogSeats: s.seats })),
          citation: `CAT-${c.code.replace(" ", "")}`,
        })),
      };
    },
  },
  {
    name: "check_prerequisites",
    description: "Check whether the student is eligible for a course given completed courses, applying any prerequisite changes from newer sources (catalog addendum). Returns eligibility and missing prerequisites.",
    input_schema: {
      type: "object",
      properties: { course: { type: "string" }, completed: { type: "array", items: { type: "string" } } },
      required: ["course"],
    },
    agents: ["Auditor", "Researcher", "Critic"],
    run: (inp: { course: string; completed?: string[] }, state) => {
      const completed = inp.completed ?? state.profile.completed ?? [];
      const code = inp.course.toUpperCase().replace(/([A-Z]+)\s*(\d+)/, "$1 $2");
      const r = eligibility(code, completed, earnedCredits(completed), state.blackboard.prereqOverrides);
      return { course: code, ...r, appliedOverrides: state.blackboard.prereqOverrides[code] ?? [] };
    },
  },
  {
    name: "degree_progress",
    description: "Degree audit: computes earned credits, remaining core courses, remaining electives and general-education requirements, and track progress for a program.",
    input_schema: {
      type: "object",
      properties: { program: { type: "string", enum: ["BS Computer Science", "BS Data Science"] }, completed: { type: "array", items: { type: "string" } } },
      required: ["program", "completed"],
    },
    agents: ["Auditor"],
    run: (inp: { program: string; completed: string[] }, state, agent) => {
      const prog = PROGRAMS[inp.program];
      if (!prog) throw new ToolError(`Unknown program ${inp.program}`);
      const done = inp.completed;
      const electivesDone = done.filter((c) => prog.electives.pool(c)).length;
      const genEdRemaining = prog.genEd.required.filter((c) => !done.includes(c));
      const chosen = prog.genEd.chooseTwo.filter((c) => done.includes(c)).length;
      if (chosen < 2) genEdRemaining.push(`${2 - chosen} of ${prog.genEd.chooseTwo.join("/")}`);
      const trackProgress: Record<string, string[]> = {};
      for (const [k, t] of Object.entries(prog.tracks)) trackProgress[k] = t.courses.filter((c) => !done.includes(c));
      addEvidence(state, prog.coreCitation, 5, agent);
      addEvidence(state, prog.electives.citation, 5, agent);
      addEvidence(state, prog.genEd.citation, 5, agent);
      return {
        program: prog.name,
        earnedCredits: earnedCredits(done),
        remainingCore: prog.core.filter((c) => !done.includes(c)),
        electivesRemaining: Math.max(0, prog.electives.count - electivesDone),
        genEdRemaining,
        capstoneRemaining: prog.capstone && !done.includes(prog.capstone) ? prog.capstone : null,
        trackProgress,
        citations: [prog.coreCitation, prog.electives.citation, prog.genEd.citation],
      };
    },
  },
  {
    name: "seat_availability",
    description: "Query the LIVE registrar system for current open seats in specific sections. More current than the catalog snapshot. May be unavailable (HTTP 503) during peak load.",
    input_schema: { type: "object", properties: { sections: { type: "array", items: { type: "string" } } }, required: ["sections"] },
    agents: ["Scheduler", "Registrar"],
    run: (inp: { sections: string[] }, state) => {
      const mode = state.settings.seatApiFailure;
      const attempts = ((state.blackboard as any)._seatAttempts = ((state.blackboard as any)._seatAttempts ?? 0) + 1);
      if (mode === "persistent" || (mode === "transient" && attempts === 1)) {
        throw new ToolError("Registrar API error 503: Service Unavailable (peak registration load)", true);
      }
      const seats: Record<string, number> = {};
      for (const id of inp.sections) {
        const v = liveSeatsFor(id);
        if (v !== undefined) seats[id] = v;
      }
      return { asOf: new Date().toISOString(), seats };
    },
  },
  {
    name: "build_schedule",
    description: "Constraint solver: builds conflict-free schedules (one section per course) from eligible candidate courses, respecting credit range, days off, time windows, live seat counts, cancelled sections and must-include courses. Returns up to 3 ranked options, or an infeasibility analysis with suggested relaxations.",
    input_schema: {
      type: "object",
      properties: {
        minCredits: { type: "number" }, maxCredits: { type: "number" }, targetCredits: { type: "number" },
        avoidPairs: { type: "array", items: { type: "array", items: { type: "string" } } },
      },
      required: ["minCredits", "maxCredits"],
    },
    agents: ["Scheduler"],
    run: (inp: { minCredits: number; maxCredits: number; targetCredits?: number; avoidPairs?: [string, string][]; candidates?: Candidate[]; constraints?: Constraints }, state) => {
      const p = state.profile;
      return solveSchedule({
        candidates: inp.candidates ?? state.blackboard.candidates,
        minCredits: inp.minCredits,
        maxCredits: inp.maxCredits,
        targetCredits: inp.targetCredits ?? inp.maxCredits,
        constraints: inp.constraints ?? p.constraints,
        mustInclude: p.mustInclude.filter((m) => state.blackboard.candidates.some((c) => c.code === m && c.eligible !== false)),
        cancelledSections: state.blackboard.cancelledSections,
        liveSeats: state.blackboard.liveSeats,
        interests: p.interests,
        avoidPairs: inp.avoidPairs,
      });
    },
  },
  {
    name: "calculator",
    description: "Evaluate an arithmetic expression exactly (credits totals, GPA, workload hours). Supports + - * / ^ ( ) and sum(), avg(), min(), max(), round(x, digits).",
    input_schema: { type: "object", properties: { expression: { type: "string" } }, required: ["expression"] },
    agents: ["Researcher", "Auditor", "Critic", "Scheduler", "Planner"],
    run: (inp: { expression: string }) => {
      try {
        return { expression: inp.expression, result: calculate(inp.expression) };
      } catch (e: any) {
        throw new ToolError(`Calculator error: ${e.message}`);
      }
    },
  },
  {
    name: "export_calendar",
    description: "Generate an iCalendar (.ics) file for the approved schedule so the student can import it into Google/Outlook/Apple Calendar.",
    input_schema: { type: "object", properties: { optionId: { type: "string" } }, required: ["optionId"] },
    agents: ["Registrar"],
    run: (inp: { optionId: string }, state) => {
      const opt = state.blackboard.scheduleOptions.find((o) => o.id === inp.optionId);
      if (!opt) throw new ToolError(`No schedule option ${inp.optionId}`);
      const dayMap: Record<string, string> = { M: "MO", T: "TU", W: "WE", R: "TH", F: "FR" };
      const firstDate: Record<string, string> = { M: "20270111", T: "20270112", W: "20270113", R: "20270114", F: "20270115" };
      const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//CoursePilot//NIT Spring 2027//EN", "CALSCALE:GREGORIAN"];
      for (const it of opt.items) {
        const s = it.section;
        if (!s.days.length) continue;
        const d0 = firstDate[s.days[0]];
        lines.push(
          "BEGIN:VEVENT",
          `UID:${s.id}-${state.id}@coursepilot`,
          `SUMMARY:${it.code} ${it.title}`,
          `DTSTART;TZID=America/New_York:${d0}T${s.start.replace(":", "")}00`,
          `DTEND;TZID=America/New_York:${d0}T${s.end.replace(":", "")}00`,
          `RRULE:FREQ=WEEKLY;UNTIL=20270430T235959Z;BYDAY=${s.days.map((d) => dayMap[d]).join(",")}`,
          `DESCRIPTION:Section ${s.id} with ${s.instructor} (${s.mode})`,
          "END:VEVENT"
        );
      }
      lines.push("END:VCALENDAR");
      const ics = lines.join("\r\n");
      state.blackboard.ics = ics;
      return { file: "coursepilot-spring-2027.ics", events: opt.items.filter((i) => i.section.days.length).length, bytes: ics.length };
    },
  },
  {
    name: "submit_registration",
    description: "Submit a registration request for the given sections to the NIT registrar system. EXTERNAL ACTION - requires explicit user approval.",
    input_schema: { type: "object", properties: { sections: { type: "array", items: { type: "string" } } }, required: ["sections"] },
    agents: ["Registrar"],
    requiresApproval: true,
    run: (inp: { sections: string[] }, state) => {
      if (state.settings.seatApiFailure === "persistent") throw new ToolError("Registrar API error 503: Service Unavailable", true);
      const results = inp.sections.map((id) => ({ section: id, ok: true, message: "Enrolled" }));
      if (state.settings.registrationConflict && !(state.blackboard as any)._conflictUsed) {
        // a section fills up between planning and submission (race with other students)
        let worst = results[0];
        let min = Infinity;
        for (const r of results) {
          const seats = state.blackboard.liveSeats[r.section] ?? liveSeatsFor(r.section) ?? 99;
          if (seats < min) { min = seats; worst = r; }
        }
        if (worst) { worst.ok = false; worst.message = "Section full - the last seat was taken before your request was processed"; }
        (state.blackboard as any)._conflictUsed = true;
      }
      const ok = results.filter((r) => r.ok).length;
      return { confirmation: ok ? `NIT-REG-${uid("c").slice(-6).toUpperCase()}` : undefined, results };
    },
  },
  {
    name: "send_advisor_email",
    description: "Send an e-mail to the student's academic advisor (e.g. to request credit-overload approval). EXTERNAL ACTION - requires explicit user approval.",
    input_schema: { type: "object", properties: { to: { type: "string" }, subject: { type: "string" }, body: { type: "string" } }, required: ["to", "subject", "body"] },
    agents: ["Registrar"],
    requiresApproval: true,
    run: (inp: { to: string; subject: string; body: string }, state) => {
      const msg = { ...inp, sentAt: new Date().toISOString() };
      state.blackboard.emails.push(msg);
      return { status: "queued in simulated outbox", messageId: uid("mail") };
    },
  },
];

export const TOOL_MAP: Record<string, ToolDef> = Object.fromEntries(TOOLS.map((t) => [t.name, t]));

export interface ToolCallResult { ok: boolean; output?: any; error?: string; retryable?: boolean }

/** Execute a tool on behalf of an agent, enforcing permissions and recording the call in the trace. */
export function callTool(state: SessionState, agent: AgentName, name: string, input: any, taskId?: string, opts?: { approved?: boolean }): ToolCallResult {
  const tool = TOOL_MAP[name];
  if (!tool) {
    trace(state, { agent, type: "error", title: `Unknown tool ${name}`, taskId });
    return { ok: false, error: `Unknown tool ${name}` };
  }
  if (!tool.agents.includes(agent)) {
    trace(state, { agent, type: "error", title: `${agent} is not permitted to use ${name}`, taskId });
    return { ok: false, error: `${agent} is not permitted to use ${name}` };
  }
  if (tool.requiresApproval && !opts?.approved) {
    trace(state, { agent, type: "error", title: `Blocked: ${name} requires user approval`, taskId });
    return { ok: false, error: "This action requires explicit user approval" };
  }
  const shownInput = name === "build_schedule" ? { ...input, candidates: undefined } : input;
  trace(state, { agent, type: "tool_call", title: `${name}`, data: shownInput, taskId });
  try {
    const output = tool.run(input, state, agent);
    trace(state, { agent, type: "tool_result", title: `${name} ✓`, data: summarizeOutput(name, output), taskId });
    return { ok: true, output };
  } catch (e: any) {
    const retryable = e instanceof ToolError ? e.retryable : false;
    trace(state, { agent, type: "error", title: `${name} failed`, detail: e.message, taskId });
    return { ok: false, error: e.message, retryable };
  }
}

function summarizeOutput(name: string, out: any) {
  if (name === "build_schedule") {
    return { options: out.options.map((o: any) => ({ id: o.id, credits: o.credits, courses: o.items.map((i: any) => i.section.id) })), explored: out.explored, infeasible: out.infeasible, rejectedSections: out.rejectedSections.slice(0, 12) };
  }
  if (name === "search_knowledge_base") return { results: out.results.map((r: any) => ({ id: r.id, title: r.title, score: r.score })), note: out.note };
  if (name === "query_course_catalog") return { count: out.count, courses: out.courses.map((c: any) => `${c.code} ${c.title}`) };
  return out;
}
