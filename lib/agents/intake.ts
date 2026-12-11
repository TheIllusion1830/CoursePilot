// Intake Agent - requirement understanding.
// Turns free-text messages into a structured StudentProfile, detects the user's intent,
// finds missing or ambiguous information, and reports exactly which fields changed so
// the Planner can invalidate only the affected parts of the plan.
import { COURSE_MAP, extractCodes } from "../kb/courses";
import { llmEnabled, llmJSON } from "../llm";
import { trace } from "../state";
import type { Day, Intent, SessionState, StudentProfile } from "../types";

const DAY_WORDS: [RegExp, Day][] = [
  [/\bmon(day)?s?\b/, "M"], [/\btue(s|sday)?s?\b/, "T"], [/\bwed(nesday)?s?\b/, "W"], [/\bthu(rs|rsday)?s?\b/, "R"], [/\bfri(day)?s?\b/, "F"],
];

function daysIn(text: string): Day[] {
  const out: Day[] = [];
  for (const [re, d] of DAY_WORDS) if (re.test(text)) out.push(d);
  return out;
}

function toTime(h: string, m: string | undefined, ampm: string | undefined, defaultPmBelow = 8): string {
  let hour = Number(h);
  if (ampm === "pm" && hour < 12) hour += 12;
  if (!ampm && hour < defaultPmBelow) hour += 12; // "after 5" => 17:00
  return `${String(hour).padStart(2, "0")}:${m ?? "00"}`;
}

export interface ParseResult {
  patch: Partial<StudentProfile>;
  intent?: Intent;
  isQuestion: boolean;
  targetCourse?: string;
  retryRegistration?: boolean;
  notes: string[];
}

/** Deterministic natural-language parser (also used to validate/merge LLM extraction). */
export function ruleParse(text: string, profile: StudentProfile, awaiting: string[] = []): ParseResult {
  const lower = text.toLowerCase();
  const patch: Partial<StudentProfile> = {};
  const notes: string[] = [];

  // ---- program & standing
  if (/data science (major|student|degree|program)|major(ing)? in data science|(b\.?s\.?|bs) (in )?data science|\bds (major|student)\b/.test(lower)) patch.program = "BS Data Science";
  else if (/computer science|comp ?sci|\bcs (major|student|degree|program)\b|(b\.?s\.?|bs) (in )?cs\b/.test(lower)) patch.program = "BS Computer Science";
  else if (awaiting.includes("program") && /\bcs\b/.test(lower)) patch.program = "BS Computer Science";
  else if (awaiting.includes("program") && /\bds\b|data science/.test(lower)) patch.program = "BS Data Science";
  const st = lower.match(/\b(freshman|first[- ]year|1st[- ]year|sophomore|second[- ]year|2nd[- ]year|junior|third[- ]year|3rd[- ]year|senior|fourth[- ]year|4th[- ]year)\b/);
  if (st) {
    const w = st[1];
    patch.standing = /fresh|first|1st/.test(w) ? "freshman" : /soph|second|2nd/.test(w) ? "sophomore" : /junior|third|3rd/.test(w) ? "junior" : "senior";
  }

  // ---- courses, clause by clause
  const completed = new Set(profile.completed ?? []);
  let completedTouched = false;
  const must = new Set(profile.mustInclude);
  const exclude = new Set(profile.exclude);
  let targetCourse: string | undefined;
  const clauses = text.split(/[.;!?\n]|,\s*(?:but|and also|however)\b/i);
  for (const clause of clauses) {
    const cl = clause.toLowerCase();
    const codes = extractCodes(clause).filter((c) => COURSE_MAP[c]);
    const swap = clause.match(/(?:swap|replace|switch)\s+(?:out\s+)?([A-Za-z]+\s*-?\s*\d{3})\s+(?:for|with)\s+(.*)/i);
    if (swap) {
      const out = extractCodes(swap[1])[0];
      if (out) { exclude.add(out); must.delete(out); }
      for (const c of extractCodes(swap[2])) if (COURSE_MAP[c]) { must.add(c); exclude.delete(c); }
      continue;
    }
    if (!codes.length) continue;
    if (/\b(taken|took|completed|finished|passed|done with|already (have|did|took)|have had|credit for)\b/.test(cl)) {
      codes.forEach((c) => completed.add(c)); completedTouched = true;
    } else if (/\b(can i|am i eligible|eligible for|allowed to take|qualify)\b/.test(cl)) {
      targetCourse = codes[0];
    } else if (/\b(don'?t want|do not want|avoid|drop|remove|exclude|without|skip|no)\b/.test(cl)) {
      codes.forEach((c) => { exclude.add(c); must.delete(c); });
    } else if (/\b(want|need|must|include|add|register for|take|taking|interested in)\b/.test(cl)) {
      codes.forEach((c) => { must.add(c); exclude.delete(c); });
    } else if (awaiting.includes("completed")) {
      codes.forEach((c) => completed.add(c)); completedTouched = true;
    }
  }
  if (/\b(haven'?t taken any|no courses (yet|so far)|none so far|incoming (freshman|student)|just starting|first semester)\b/.test(lower) || (awaiting.includes("completed") && /^\s*(none|nothing|no)\b/.test(lower))) {
    patch.completed = []; completedTouched = true;
    if (!patch.standing) patch.standing = "freshman";
  }
  if (completedTouched && patch.completed === undefined) patch.completed = [...completed];
  if ([...must].join() !== profile.mustInclude.join()) patch.mustInclude = [...must];
  if ([...exclude].join() !== profile.exclude.join()) patch.exclude = [...exclude];

  // ---- GPA
  const gpa = lower.match(/gpa[^0-9]{0,12}(\d(?:\.\d{1,2})?)/) || lower.match(/(\d\.\d{1,2})\s*(?:cumulative\s*)?gpa/);
  if (gpa) { const v = Number(gpa[1]); if (v >= 0 && v <= 4) patch.gpa = v; }
  else if (awaiting.includes("gpa")) { const m = lower.match(/\b([0-4]\.\d{1,2})\b/); if (m) patch.gpa = Number(m[1]); }

  // ---- credits
  const range = lower.match(/(\d{1,2})\s*(?:-|to|–)\s*(\d{1,2})\s*(?:credits?|credit hours|units|cr\b)/);
  const single = lower.match(/(?<!earned\s)(?<!have\s)\b(\d{1,2})\s*(?:credits?|credit hours|units|cr\b)/);
  const tgt = lower.match(/credit (?:target|load)?\s*(?:to|of)\s*(\d{1,2})\b/);
  if (tgt && !range) { const v = Number(tgt[1]); if (v >= 3 && v <= 30) patch.targetCredits = v; }
  else if (range) { const hi = Number(range[2]); if (hi >= 3 && hi <= 30) patch.targetCredits = hi; }
  else if (single) { const v = Number(single[1]); if (v >= 3 && v <= 30) patch.targetCredits = v; }
  else if (awaiting.includes("targetCredits")) { const m = lower.match(/\b(\d{1,2})\b/); if (m && Number(m[1]) >= 3 && Number(m[1]) <= 30) patch.targetCredits = Number(m[1]); }
  if (patch.targetCredits === undefined) {
    if (/\blight (semester|load|schedule)\b/.test(lower)) { patch.targetCredits = 12; notes.push('Interpreted "light semester" as 12 credits'); }
    else if (/\b(heavy|max(imum)?) (semester|load|schedule)\b/.test(lower)) { patch.targetCredits = 18; notes.push('Interpreted "heavy semester" as 18 credits'); }
    else if (/\b(full|normal|regular|standard) (semester|load|schedule)\b/.test(lower)) { patch.targetCredits = 15; notes.push('Interpreted "normal load" as 15 credits'); }
  }

  if (/merit scholarship|on (a )?scholarship|scholarship (student|recipient)/.test(lower)) patch.scholarship = true;

  // ---- interests
  const interests = new Set(profile.interests);
  const I: [RegExp, string][] = [
    [/\bai\b|artificial intelligence|machine learning|\bml\b|deep learning|\bnlp\b|language models?|ai[- ]related/, "ai"],
    [/security|cyber|cryptograph/, "security"],
    [/\bsystems\b|operating systems|distributed|cloud|networking/, "systems"],
    [/\bdata\b|analytics|databases?\b/, "data"],
    [/\bweb\b|full[- ]stack|front[- ]?end|back[- ]?end/, "web"],
    [/\btheory\b|theoretical/, "theory"],
    [/entrepreneur|startup|business/, "business"],
    [/\bethics\b/, "ethics"],
  ];
  const interestCtx = /interest|like|love|enjoy|into|focus|passion|career|want|prefer|swap|something|more|specializ|track/.test(lower);
  if (interestCtx) for (const [re, tag] of I) if (re.test(lower) && !/not (into|interested in)/.test(lower)) interests.add(tag);
  if ([...interests].join() !== profile.interests.join()) patch.interests = [...interests];

  // ---- schedule constraints
  const c = { ...profile.constraints, daysOff: [...profile.constraints.daysOff] };
  let cTouched = false;
  const before = lower.match(/(?:no|can'?t|cannot|don'?t want|not)\s+(?:do\s+|have\s+|take\s+|want\s+)?(?:any\s+)?(?:classes?|lectures?)?\s*(?:before|earlier than)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/) || lower.match(/(?:start|begin)\s*(?:after|no earlier than)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/);
  if (before) { c.noBefore = toTime(before[1], before[2], before[3], 7); cTouched = true; }
  else if (/no (early|morning) classes|not a morning person|sleep in|no 8 ?am/.test(lower)) { c.noBefore = "10:00"; cTouched = true; notes.push('Interpreted "no morning classes" as nothing before 10:00'); }
  const after = lower.match(/(?:no|can'?t|cannot|don'?t want|not)\s+(?:do\s+|have\s+|take\s+|want\s+)?(?:any\s+)?(?:classes?|lectures?)?\s*(?:after|later than)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/) || lower.match(/(?:done|finish(?:ed)?|free)\s*by\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/);
  if (after) { c.noAfter = toTime(after[1], after[2], after[3]); cTouched = true; }
  else if (/no (evening|night) classes/.test(lower)) { c.noAfter = "17:00"; cTouched = true; }
  if (/(allow|fine with|ok with|okay with|remove|drop|relax|forget|lift).{0,30}(early|morning|before)/.test(lower)) { c.noBefore = undefined; cTouched = true; }
  if (/(allow|fine with|ok with|okay with|remove|drop|relax|forget|lift).{0,30}(evening|after|late)/.test(lower)) { c.noAfter = undefined; cTouched = true; }

  for (const clause of lower.split(/[.;!?\n]|,\s*(?:but|and)\b/)) {
    const ds = daysIn(clause);
    if (!ds.length) continue;
    if (/(allow|fine|ok\b|okay|remove|drop|relax|forget|lift|can do|is fine|are fine|works)/.test(clause) && !/no class/.test(clause)) {
      c.daysOff = c.daysOff.filter((d) => !ds.includes(d));
      if (c.onlyDays) c.onlyDays = undefined;
      cTouched = true;
    } else if (/\bonly\b/.test(clause) && /(class|campus|on)/.test(clause)) {
      c.onlyDays = ds; cTouched = true;
    } else if (/(off|free|no class|no classes|without class|avoid|can'?t|cannot|work on|working on|busy)/.test(clause)) {
      for (const d of ds) if (!c.daysOff.includes(d)) c.daysOff.push(d);
      cTouched = true;
    }
  }
  if (/any day (is )?(fine|ok)|no day restrictions|any weekday/.test(lower)) { c.daysOff = []; c.onlyDays = undefined; cTouched = true; }
  if (cTouched) patch.constraints = c;

  // ---- intent
  let intent: Intent | undefined;
  const planWords = /\b(plan|schedule|timetable|register|enrol|enroll|next semester|this semester|spring|what (courses )?should i take|which courses|build|course load)\b/.test(lower);
  const isQuestion = /\?\s*$/.test(text.trim()) || /^(what|how|when|where|why|is|are|can|do|does|who|which|explain|tell me)\b/.test(lower.trim());
  const strongPlan = /\b(plan|schedule|timetable|build|register me|enrol me|enroll me)\b/.test(lower);
  if (targetCourse && !strongPlan) intent = "check_eligibility";
  else if (planWords && !(isQuestion && /^(what|when|how|is|are|who|why)\b/.test(lower.trim()) && !/should i take|which courses/.test(lower))) intent = "plan_semester";
  else if (isQuestion) intent = "question";

  const retryRegistration = /retry (the )?registration|try (registering|registration) again|register again/.test(lower);
  return { patch, intent, isQuestion, targetCourse, retryRegistration, notes };
}

// Deliberately simple schema (no nullable unions): sentinel values mean "not stated".
const PROFILE_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    intent: { type: "string", enum: ["plan_semester", "check_eligibility", "question", "none"] },
    is_question: { type: "boolean" },
    program: { type: "string", enum: ["BS Computer Science", "BS Data Science", "unknown"] },
    standing: { type: "string", enum: ["freshman", "sophomore", "junior", "senior", "unknown"] },
    completed_courses_stated: { type: "boolean" },
    completed_courses: { type: "array", items: { type: "string" } },
    gpa: { type: "number", description: "-1 if not stated" },
    target_credits: { type: "number", description: "0 if not stated" },
    interests: { type: "array", items: { type: "string", enum: ["ai", "security", "systems", "data", "web", "theory", "business", "ethics"] } },
    must_include: { type: "array", items: { type: "string" } },
    exclude: { type: "array", items: { type: "string" } },
    ambiguities: { type: "array", items: { type: "string" } },
  },
  required: ["intent", "is_question", "program", "standing", "completed_courses_stated", "completed_courses", "gpa", "target_credits", "interests", "must_include", "exclude", "ambiguities"],
};

export interface IntakeResult {
  intent?: Intent;
  changed: string[];
  isQuestion: boolean;
  targetCourse?: string;
  retryRegistration?: boolean;
}

/** Run the Intake agent on a user message, mutating the session profile. */
export async function runIntake(state: SessionState, text: string): Promise<IntakeResult> {
  const before = JSON.parse(JSON.stringify(state.profile)) as StudentProfile;
  const r = ruleParse(text, state.profile, state.missing);
  trace(state, { agent: "Intake", type: "thought", title: "Parsed request (rule-based extractor)", data: { patch: r.patch, intent: r.intent, notes: r.notes } });

  let llmAmbiguities: string[] = [];
  if (llmEnabled(state)) {
    try {
      const out = await llmJSON<any>(state, "Intake", {
        system:
          "You are the Intake agent of CoursePilot, a university course-planning assistant for Northbridge Institute of Technology. Extract ONLY what the student explicitly states in the NEW message; use 'unknown', -1, 0 or [] for anything not stated (do not guess). Course codes look like 'CS 340' or 'MATH 210'. completed_courses = courses already passed. must_include = courses they want next term. exclude = courses they don't want / want to drop or swap out. intent: plan_semester (wants a semester plan / schedule / registration), check_eligibility (asks whether they can take a specific course), question (asks a factual question about policies or courses), or none when the message only supplies information or feedback. List genuine ambiguities briefly.",
        prompt: `Current known profile: ${JSON.stringify(state.profile)}\nInformation we were waiting for: ${state.missing.join(", ") || "nothing"}\n\nNEW student message:\n"""${text}"""`,
        schema: PROFILE_SCHEMA,
      });
      // merge: validate every course code against the catalog so hallucinated codes are dropped
      const valid = (arr: string[] | null) => (arr ?? []).map((c) => extractCodes(c)[0]).filter((c): c is string => !!c && !!COURSE_MAP[c]);
      if (out.program && out.program !== "unknown" && !r.patch.program) r.patch.program = out.program;
      if (out.standing && out.standing !== "unknown" && !r.patch.standing) r.patch.standing = out.standing;
      if (out.completed_courses_stated && out.completed_courses?.length === 0 && r.patch.completed === undefined && state.profile.completed === undefined) r.patch.completed = [];
      if (out.completed_courses_stated && out.completed_courses && out.completed_courses.length) r.patch.completed = Array.from(new Set([...(r.patch.completed ?? state.profile.completed ?? []), ...valid(out.completed_courses)]));
      if (typeof out.gpa === "number" && out.gpa >= 0 && out.gpa <= 4 && r.patch.gpa === undefined) r.patch.gpa = out.gpa;
      if (typeof out.target_credits === "number" && out.target_credits >= 3 && out.target_credits <= 30 && r.patch.targetCredits === undefined) r.patch.targetCredits = out.target_credits;
      if (out.interests?.length) r.patch.interests = Array.from(new Set([...(r.patch.interests ?? state.profile.interests), ...out.interests]));
      const mi = valid(out.must_include);
      const ex = valid(out.exclude);
      if (mi.length || ex.length) {
        const must = new Set(r.patch.mustInclude ?? state.profile.mustInclude);
        const exc = new Set(r.patch.exclude ?? state.profile.exclude);
        mi.forEach((c) => { must.add(c); exc.delete(c); });
        ex.forEach((c) => { exc.add(c); must.delete(c); });
        r.patch.mustInclude = [...must];
        r.patch.exclude = [...exc];
      }
      if (!r.intent && out.intent && out.intent !== "none") r.intent = out.intent;
      if (out.is_question && !r.isQuestion) r.isQuestion = true;
      llmAmbiguities = out.ambiguities ?? [];
    } catch (e: any) {
      trace(state, { agent: "Intake", type: "error", title: "LLM extraction failed - using rule-based result", detail: String(e?.message ?? e) });
    }
  }

  // apply patch
  Object.assign(state.profile, r.patch);
  state.profile.assumptions = Array.from(new Set([...state.profile.assumptions, ...r.notes]));
  if (state.profile.completed && state.profile.mustInclude.length) {
    state.profile.mustInclude = state.profile.mustInclude.filter((c) => !state.profile.completed!.includes(c));
  }
  if (llmAmbiguities.length) trace(state, { agent: "Intake", type: "thought", title: "Ambiguities noticed", data: llmAmbiguities });

  const changed: string[] = [];
  for (const k of Object.keys(state.profile) as (keyof StudentProfile)[]) {
    if (k === "assumptions") continue;
    if (JSON.stringify(before[k]) !== JSON.stringify(state.profile[k])) changed.push(k);
  }
  if (changed.length) trace(state, { agent: "Intake", type: "decision", title: `Profile updated: ${changed.join(", ")}`, data: Object.fromEntries(changed.map((k) => [k, (state.profile as any)[k]])) });
  return { intent: r.intent, changed, isQuestion: r.isQuestion, targetCourse: r.targetCourse, retryRegistration: r.retryRegistration };
}

/** Which information is still required for the current intent? */
export function missingFields(state: SessionState): string[] {
  const p = state.profile;
  const miss: string[] = [];
  if (state.intent === "plan_semester") {
    if (!p.program) miss.push("program");
    if (p.completed === undefined) miss.push("completed");
    if (!p.targetCredits) miss.push("targetCredits");
    if (p.targetCredits && p.targetCredits > 18 && p.gpa === undefined) miss.push("gpa");
  } else if (state.intent === "check_eligibility") {
    if (p.completed === undefined) miss.push("completed");
  }
  return miss;
}

export function clarifyingQuestion(missing: string[], state: SessionState): { text: string; quick: string[] } {
  const qs: string[] = [];
  const quick: string[] = [];
  if (missing.includes("program")) { qs.push("Which degree program are you in — **B.S. Computer Science** or **B.S. Data Science**?"); quick.push("I'm a Computer Science major"); }
  if (missing.includes("completed")) { qs.push("Which courses have you **already completed**? (e.g. CS 101, CS 102, MATH 120) — or say *none* if this is your first semester."); quick.push("I've completed CS 101, CS 102, MATH 120 and MATH 150"); }
  if (missing.includes("targetCredits")) { qs.push("How many **credits** do you want to take this term? (full-time is 12–18)"); quick.push("15 credits"); }
  if (missing.includes("gpa")) { qs.push(`You asked for ${state.profile.targetCredits} credits, which is a **credit overload**. Overloads depend on cumulative GPA — what is your current GPA?`); quick.push("My GPA is 3.6"); }
  const intro = qs.length > 1 ? "Before I can build a reliable plan I need a few details:" : "One more detail before I continue:";
  return { text: `${intro}\n\n${qs.map((q, i) => `${i + 1}. ${q}`).join("\n")}`, quick };
}
