// Researcher Agent - the RAG specialist. Finds candidate courses and policies with cited
// evidence, detects conflicting information between sources (e.g. the 2026-27 catalog vs
// the November 2026 addendum) and answers factual questions using retrieved evidence only.
import { COURSE_MAP, extractCodes } from "../kb/courses";
import { INTEREST_TAGS, PROGRAMS } from "../kb/programs";
import { llmEnabled, llmToolLoop } from "../llm";
import { addEvidence, sendAgentMessage, trace, uid } from "../state";
import { callTool } from "../tools";
import type { Candidate, KBFact, SessionState, Task } from "../types";
import { checkGrounding } from "./critic";
import type { Handler } from "./common";
import { policyLimits } from "./common";

function addCandidate(list: Candidate[], c: Candidate) {
  const ex = list.find((x) => x.code === c.code);
  if (ex) {
    if (c.priority > ex.priority) { ex.priority = c.priority; ex.category = c.category; ex.reason = c.reason; }
    ex.citations = Array.from(new Set([...ex.citations, ...c.citations]));
    return;
  }
  list.push(c);
}

/** Compare structured facts from newer documents with the catalog; record conflicts and overrides. */
export function detectConflicts(state: SessionState, taskId: string, codes: string[]) {
  const r = callTool(state, "Researcher", "search_knowledge_base", { query: `catalog addendum updates prerequisite changes section cancellations Spring 2027 ${codes.slice(0, 8).join(" ")}`, k: 6, kinds: ["addendum"] }, taskId);
  if (!r.ok) return;
  for (const res of r.output.results as { id: string; facts?: KBFact[]; title: string }[]) {
    for (const f of res.facts ?? []) {
      if (f.type === "prereq_add") {
        const course = COURSE_MAP[f.course];
        const listed = course?.prereqs.flat() ?? [];
        if (course && !listed.includes(f.prereq)) {
          const cur = state.blackboard.prereqOverrides[f.course] ?? [];
          if (!cur.includes(f.prereq)) state.blackboard.prereqOverrides[f.course] = [...cur, f.prereq];
          if (!state.conflicts.some((c) => c.topic === `${f.course} prerequisites`)) {
            state.conflicts.push({
              id: uid("cf"),
              topic: `${f.course} prerequisites`,
              sourceA: `CAT-${f.course.replace(" ", "")} (Catalog 2026-27): ${course.prereqs.map((g) => g.join(" or ")).join(" + ")}`,
              sourceB: `${res.id} (Addendum, effective ${f.effective}): adds ${f.prereq}`,
              detail: `The catalog and the newer addendum disagree on the prerequisites for ${f.course}.`,
              resolution: `Applied the newer, more specific source (${res.id}): ${f.prereq} is now required for ${f.course}.`,
            });
            trace(state, { agent: "Researcher", type: "decision", title: `Conflict detected: ${f.course} prerequisites`, detail: `Catalog lists ${listed.join(", ")}; addendum ${res.id} adds ${f.prereq}. Resolution: prefer newer source.`, taskId });
            addEvidence(state, `CAT-${f.course.replace(" ", "")}`, 5, "Researcher");
          }
        }
      } else if (f.type === "section_cancelled") {
        if (!state.blackboard.cancelledSections.includes(f.section)) {
          state.blackboard.cancelledSections.push(f.section);
          const code = Object.values(COURSE_MAP).find((c) => c.sections.some((s) => s.id === f.section))?.code;
          state.conflicts.push({
            id: uid("cf"),
            topic: `Section ${f.section}`,
            sourceA: `CAT-${(code ?? "").replace(" ", "")} (Catalog snapshot): ${f.section} is listed as open`,
            sourceB: `${res.id} (Addendum, effective ${f.effective}): ${f.section} is cancelled`,
            detail: `The schedule snapshot still lists ${f.section}, but the addendum cancels it.`,
            resolution: `Excluded ${f.section} from scheduling (newer source wins).`,
          });
          trace(state, { agent: "Researcher", type: "decision", title: `Conflict detected: ${f.section} cancelled`, detail: `Catalog lists the section; addendum ${res.id} cancels it. Excluding it.`, taskId });
        }
      }
    }
  }
}

const researchCourses: Handler = async (state, task) => {
  const p = state.profile;
  const completed = p.completed ?? [];
  const list: Candidate[] = [];

  // Eligibility-only plans: just research the specific course
  if (state.intent === "check_eligibility") {
    const code = (task.params?.targetCourse as string) ?? p.mustInclude[0];
    if (!code) return { status: "failed", note: "No target course identified" };
    const r = callTool(state, "Researcher", "query_course_catalog", { code }, task.id);
    if (!r.ok || !r.output.count) return { status: "failed", note: `${code} not found in the catalog` };
    addCandidate(list, { code, title: COURSE_MAP[code].title, credits: COURSE_MAP[code].credits, priority: 100, reason: "Course asked about", category: "must_include", citations: [`CAT-${code.replace(" ", "")}`] });
    callTool(state, "Researcher", "search_knowledge_base", { query: `${code} ${COURSE_MAP[code].title} prerequisite`, k: 3 }, task.id);
    detectConflicts(state, task.id, [code]);
    state.blackboard.candidates = list;
    sendAgentMessage(state, "Researcher", "Auditor", `Please verify prerequisites for ${code}${state.blackboard.prereqOverrides[code] ? ` — note the addendum adds ${state.blackboard.prereqOverrides[code].join(", ")}` : ""}.`);
    return { status: "done", note: `Researched ${code}` };
  }

  const audit = state.blackboard.audit;
  const prog = p.program ? PROGRAMS[p.program] : undefined;
  if (!audit || !prog) return { status: "failed", note: "Degree audit missing" };

  // 1) must-include courses requested by the student
  for (const code of p.mustInclude) {
    const c = COURSE_MAP[code];
    if (c) addCandidate(list, { code, title: c.title, credits: c.credits, priority: 100, reason: "Requested by you", category: "must_include", citations: [`CAT-${code.replace(" ", "")}`] });
  }
  // 2) remaining core requirements, lower levels first
  for (const code of audit.remainingCore) {
    const c = COURSE_MAP[code];
    if (!c || !c.offered.includes(p.term)) continue;
    addCandidate(list, { code, title: c.title, credits: c.credits, priority: 70 - c.level / 20, reason: `Required core course (${p.program})`, category: "required", citations: [prog.coreCitation] });
  }
  if (prog.capstone && !completed.includes(prog.capstone)) {
    const c = COURSE_MAP[prog.capstone];
    addCandidate(list, { code: c.code, title: c.title, credits: c.credits, priority: 62, reason: "Required senior capstone", category: "required", citations: ["BSCS-5"] });
  }

  // 3) interest-driven electives: RAG over the advising guide + structured catalog queries
  let llmPicked = false;
  if (llmEnabled(state) && p.interests.length && audit.electivesRemaining > 0) {
    try {
      const res = await llmToolLoop(state, "Researcher", {
        taskId: task.id,
        system: "You are the Researcher agent of CoursePilot. Use the tools to find upper-division ELECTIVE courses that match the student's interests and count toward their degree. Ground every recommendation in retrieved evidence (cite passage ids). Do not invent courses. When done, call submit_candidates once.",
        prompt: `Program: ${p.program}. Completed: ${completed.join(", ") || "none"}. Interests: ${p.interests.join(", ")}. Electives still needed: ${audit.electivesRemaining}. Excluded by the student: ${p.exclude.join(", ") || "none"}. Term: ${p.term}. Already shortlisted (core): ${list.map((c) => c.code).join(", ")}.`,
        tools: ["search_knowledge_base", "query_course_catalog"],
        maxIters: 4,
        finishTool: {
          name: "submit_candidates",
          description: "Submit the shortlisted elective courses (max 6) with reasons and citation ids.",
          input_schema: { type: "object", properties: { candidates: { type: "array", items: { type: "object", properties: { code: { type: "string" }, reason: { type: "string" }, citations: { type: "array", items: { type: "string" } } }, required: ["code", "reason"] } } }, required: ["candidates"] },
        },
      });
      for (const c of (res.finish?.candidates ?? []) as { code: string; reason: string; citations?: string[] }[]) {
        const code = extractCodes(c.code)[0];
        const course = code ? COURSE_MAP[code] : undefined;
        if (!course || completed.includes(code!) || p.exclude.includes(code!)) continue; // guard against hallucinated / invalid picks
        addCandidate(list, { code: code!, title: course.title, credits: course.credits, priority: 50, reason: c.reason, category: "interest", citations: (c.citations ?? []).filter((id) => state.evidence.some((e) => e.id === id)) });
        llmPicked = true;
      }
    } catch (e: any) {
      trace(state, { agent: "Researcher", type: "error", title: "LLM research failed - using retrieval heuristics", detail: String(e?.message ?? e), taskId: task.id });
    }
  }
  if (!llmPicked) {
    for (const interest of p.interests) {
      const kb = callTool(state, "Researcher", "search_knowledge_base", { query: `courses recommended for students interested in ${interest === "ai" ? "artificial intelligence machine learning" : interest}`, k: 3, kinds: ["advising", "program"] }, task.id);
      const advCites = kb.ok ? (kb.output.results as { id: string }[]).map((x) => x.id) : [];
      for (const tag of INTEREST_TAGS[interest] ?? [interest]) {
        const r = callTool(state, "Researcher", "query_course_catalog", { tag, minLevel: 200 }, task.id);
        if (!r.ok) continue;
        for (const c of r.output.courses as { code: string; title: string; credits: number }[]) {
          if (!prog.electives.pool(c.code) && !audit.remainingCore.includes(c.code)) continue;
          const inTrack = Object.values(prog.tracks).some((t) => t.courses.includes(c.code) || t.chooseOne?.includes(c.code));
          addCandidate(list, { code: c.code, title: c.title, credits: c.credits, priority: 45 + (inTrack ? 5 : 0), reason: `Matches your interest in ${interest}${inTrack ? " (counts toward a specialisation track)" : ""}`, category: "interest", citations: [`CAT-${c.code.replace(" ", "")}`, ...advCites.slice(0, 1)] });
        }
      }
    }
  }
  // 4) general education still required
  for (const g of PROGRAMS[p.program!].genEd.required) if (!completed.includes(g)) {
    const c = COURSE_MAP[g];
    addCandidate(list, { code: g, title: c.title, credits: c.credits, priority: 35, reason: "Required general education", category: "gen_ed", citations: [prog.genEd.citation] });
  }
  const chooseDone = prog.genEd.chooseTwo.filter((g) => completed.includes(g)).length;
  if (chooseDone < 2) for (const g of prog.genEd.chooseTwo) if (!completed.includes(g)) {
    const c = COURSE_MAP[g];
    addCandidate(list, { code: g, title: c.title, credits: c.credits, priority: 28, reason: "Social science / humanities elective", category: "gen_ed", citations: [prog.genEd.citation] });
  }
  // 5) generic electives as a fallback pool
  if (audit.electivesRemaining > 0) for (const c of Object.values(COURSE_MAP)) {
    if (prog.electives.pool(c.code) && !list.some((x) => x.code === c.code)) addCandidate(list, { code: c.code, title: c.title, credits: c.credits, priority: 20, reason: "Upper-division elective", category: "elective", citations: [prog.electives.citation] });
  }

  const filtered = list.filter((c) => !completed.includes(c.code) && !p.exclude.includes(c.code));
  filtered.sort((a, b) => b.priority - a.priority);
  state.blackboard.candidates = filtered.slice(0, 18);

  detectConflicts(state, task.id, state.blackboard.candidates.map((c) => c.code));
  const n = state.blackboard.candidates.length;
  sendAgentMessage(state, "Researcher", "Auditor", `Shortlisted ${n} candidate courses (${state.blackboard.candidates.slice(0, 6).map((c) => c.code).join(", ")}…). ${state.conflicts.length ? `Heads-up: ${state.conflicts.length} source conflict(s) found — apply addendum overrides when checking prerequisites.` : ""}`);
  return { status: "done", note: `${n} candidates, ${state.conflicts.length} conflict(s)` };
};

const researchPolicies: Handler = async (state, task) => {
  const p = state.profile;
  const queries = ["full-time status standard maximum credit load per semester", "time conflicts overlapping sections registration", "registration windows add drop deadline Spring 2027"];
  if ((p.targetCredits ?? 0) > 18) queries.push("credit overload GPA advisor approval more than 18 credits");
  if (p.scholarship) queries.push("merit scholarship minimum enrolled credits");
  if (p.gpa !== undefined && p.gpa < 2) queries.push("academic probation credit limit");
  const notes: { id: string; text: string }[] = [];
  for (const q of queries) {
    const r = callTool(state, "Researcher", "search_knowledge_base", { query: q, k: 2, kinds: ["policy"] }, task.id);
    if (r.ok) for (const res of r.output.results as { id: string; text: string }[]) if (!notes.some((n) => n.id === res.id)) notes.push({ id: res.id, text: res.text });
  }
  state.blackboard.policyNotes = notes;
  const lim = policyLimits(state);
  sendAgentMessage(state, "Researcher", "Scheduler", `Policy constraints: full-time ≥ 12, standard max ${lim.standardMax} credits${lim.onProbation ? " (probation)" : ""}; overloads (19–21) need GPA ≥ 3.30 + advisor approval [POL-2]${lim.scholarshipMin ? `; scholarship requires ≥ ${lim.scholarshipMin} credits [POL-4]` : ""}.`);
  return { status: "done", note: `${notes.length} policy passages retrieved` };
};

const ANSWER_SYSTEM = `You are the Researcher agent of CoursePilot, an academic advising assistant for the (fictional) Northbridge Institute of Technology.
Answer the student's question using ONLY information returned by your tools (knowledge-base passages, catalog records, prerequisite checks, calculator).
Rules:
- Cite every factual sentence with the passage id in square brackets, e.g. [POL-2] or [CAT-CS340].
- If the tools return nothing relevant, say clearly that the knowledge base does not cover it and suggest who to contact. Never guess.
- If sources conflict, say so and prefer the newer document (check the "effective" date).
- Be concise (under 180 words), use short paragraphs or bullets.`;

const answerQuestion: Handler = async (state, task) => {
  const question = (task.params?.question as string) ?? state.goal ?? "";
  const p = state.profile;
  // eligibility intent: build the answer from the Auditor's verified result
  if (state.intent === "check_eligibility" && state.blackboard.candidates.length && !task.params?.followUp) {
    const c = state.blackboard.candidates[0];
    const cite = `[CAT-${c.code.replace(" ", "")}]`;
    const conflict = state.conflicts.find((x) => x.topic.startsWith(c.code));
    let text = c.eligible
      ? `✅ **Yes — you meet the prerequisites for ${c.code} ${c.title}** ${cite}.`
      : `❌ **Not yet — you are missing ${c.missing?.join(", ")} for ${c.code} ${c.title}** ${cite}.`;
    if (conflict) text += `\n\n⚠️ **Conflicting sources:** ${conflict.detail} ${conflict.resolution} [${conflict.sourceB.split(" ")[0]}]`;
    if (!c.eligible) text += `\n\nA prerequisite can only be waived through an instructor-approved petition [POL-5]. Want me to plan a semester that gets you there? Just say *plan my semester*.`;
    addEvidence(state, "POL-5", 3, "Researcher");
    state.blackboard.answer = text;
    return { status: "done", note: c.eligible ? "Eligible" : "Not eligible", message: text, quickReplies: c.eligible ? [] : ["Plan my semester"] };
  }

  let answer = "";
  if (llmEnabled(state)) {
    try {
      const res = await llmToolLoop(state, "Researcher", {
        taskId: task.id,
        system: ANSWER_SYSTEM,
        prompt: `Student profile (may be partial): ${JSON.stringify({ program: p.program, completed: p.completed, gpa: p.gpa })}\nQuestion: ${question}`,
        tools: ["search_knowledge_base", "query_course_catalog", "check_prerequisites", "calculator"],
        maxIters: 4,
      });
      answer = res.text;
    } catch (e: any) {
      trace(state, { agent: "Researcher", type: "error", title: "LLM answer failed - using extractive answer", detail: String(e?.message ?? e), taskId: task.id });
    }
  }
  if (!answer) {
    // offline: extractive answer from the top retrieved passages
    const r = callTool(state, "Researcher", "search_knowledge_base", { query: question, k: 3 }, task.id);
    const hits = r.ok ? (r.output.results as { id: string; title: string; text: string; score: number }[]) : [];
    const codes = extractCodes(question).filter((c) => COURSE_MAP[c]);
    if (!hits.length && !codes.length) {
      answer = "I couldn't find anything about that in the NIT knowledge base (policies handbook, degree requirements, catalog, addendum, advising guide and FAQ), so I won't guess. Please contact the Registrar's Office or your academic advisor.";
    } else {
      const top = hits.filter((h, i) => i === 0 || h.score >= hits[0].score * 0.6).slice(0, 2);
      answer = top.map((h) => `**${h.title}** — ${h.text} [${h.id}]`).join("\n\n");
      if (codes.length && /can i take|eligible|prereq|allowed to take|qualify/.test(question.toLowerCase()) && p.completed) {
        const chk = callTool(state, "Researcher", "check_prerequisites", { course: codes[0], completed: p.completed }, task.id);
        if (chk.ok) {
          const cite = `[CAT-${codes[0].replace(" ", "")}]`;
          addEvidence(state, `CAT-${codes[0].replace(" ", "")}`, 5, "Researcher");
          answer = (chk.output.eligible ? `✅ Based on your completed courses you **meet the prerequisites for ${codes[0]}** ${cite}.` : chk.output.alreadyCompleted ? `You have already completed ${codes[0]} ${cite}.` : `❌ You are **missing ${chk.output.missing.join(", ")}** for ${codes[0]} ${cite}.`) + "\n\n" + answer;
        }
      }
      if (/how many|total|sum|gpa of|average/.test(question.toLowerCase()) && codes.length) {
        const expr = `sum(${codes.map((c) => COURSE_MAP[c].credits).join(",")})`;
        const calc = callTool(state, "Researcher", "calculator", { expression: expr }, task.id);
        if (calc.ok) answer += `\n\nTotal credits for ${codes.join(", ")}: **${calc.output.result}** (calculator).`;
      }
    }
  }
  const g = checkGrounding(state, answer, task.id);
  if (!g.ok && g.unsupported.length) answer += `\n\n_Note: the Critic could not verify ${g.unsupported.join(", ")} against retrieved sources._`;
  state.blackboard.answer = answer;
  return { status: "done", note: `Answered (${g.citations.length} citations)`, message: answer };
};

export const ResearcherHandlers: Record<string, Handler> = {
  research_courses: researchCourses,
  research_policies: researchPolicies,
  answer_question: answerQuestion,
};
export type { Task };
