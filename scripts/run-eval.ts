/* Scenario-based evaluation of CoursePilot.
 * Runs every scenario end-to-end through the real engine (same code as the web app),
 * scripting the human-in-the-loop decisions, then checks expectations and records metrics.
 *
 *   npm run eval            -> deterministic offline reasoning (reproducible)
 *   EVAL_USE_LLM=1 npm run eval  -> use Claude for LLM-backed steps (needs ANTHROPIC_API_KEY)
 *
 * Results are written to docs/evaluation/results.json and docs/evaluation/results.md
 */
import { writeFileSync, mkdirSync } from "node:fs";
import { handleEvent } from "../lib/engine";
import { newSession } from "../lib/state";
import type { SessionState, Settings } from "../lib/types";

type Step =
  | { say: string }
  | { approve: "plan_review" | "registration" | "advisor_email"; optionId?: string }
  | { reject: "plan_review" | "registration" | "advisor_email"; feedback?: string }
  | { modify: "plan_review" | "registration"; feedback: string };

interface Check { name: string; test: (s: SessionState) => boolean }
interface Scenario { id: string; title: string; category: string; settings?: Partial<Settings>; steps: Step[]; checks: Check[] }

const useLLM = process.env.EVAL_USE_LLM === "1";

async function drive(state: SessionState) {
  let n = 0;
  while (state.status === "running" && n++ < 80) await handleEvent(state, { type: "continue" });
}

async function apply(state: SessionState, step: Step) {
  if ("say" in step) await handleEvent(state, { type: "user_message", text: step.say });
  else {
    const kind = "approve" in step ? step.approve : "reject" in step ? step.reject : step.modify;
    const ap = state.pendingApproval;
    if (!ap || ap.kind !== kind) throw new Error(`Expected pending ${kind} approval, found ${ap?.kind ?? "none"} (status ${state.status})`);
    if ("approve" in step) await handleEvent(state, { type: "approval", approvalId: ap.id, decision: "approve", optionId: step.optionId });
    else if ("reject" in step) await handleEvent(state, { type: "approval", approvalId: ap.id, decision: "reject", feedback: step.feedback });
    else await handleEvent(state, { type: "approval", approvalId: ap.id, decision: "modify", feedback: step.feedback });
  }
  await drive(state);
}

const JUNIOR = "I'm a junior Computer Science major. I've completed CS 101, CS 102, CS 210, MATH 120, MATH 130, MATH 150 and ENG 101.";
const sel = (s: SessionState) => s.blackboard.scheduleOptions.find((o) => o.id === (s.blackboard.selectedOptionId ?? "opt-1")) ?? s.blackboard.scheduleOptions[0];
const lastMsg = (s: SessionState) => s.messages.filter((m) => m.role === "assistant").slice(-1)[0]?.content ?? "";
const allAssistant = (s: SessionState) => s.messages.filter((m) => m.role === "assistant").map((m) => m.content).join("\n");
const toolCalls = (s: SessionState, name?: string) => s.trace.filter((t) => t.type === "tool_call" && (!name || t.title === name)).length;

const SCENARIOS: Scenario[] = [
  {
    id: "S1", title: "Complete request → plan, approve, register", category: "Happy path",
    steps: [
      { say: `${JUNIOR} I'm interested in AI. Plan 15 credits for Spring 2027 with no classes on Fridays.` },
      { approve: "plan_review" },
      { approve: "registration" },
    ],
    checks: [
      { name: "no clarifying question needed", test: (s) => !s.trace.some((t) => t.title.startsWith("Missing information")) },
      { name: "registration confirmed", test: (s) => s.blackboard.registration?.status === "registered" },
      { name: "no Friday sections", test: (s) => sel(s).items.every((i) => !i.section.days.includes("F")) },
      { name: "credits within 13-16", test: (s) => sel(s).credits >= 13 && sel(s).credits <= 16 },
      { name: "calendar exported", test: (s) => !!s.blackboard.ics },
      { name: "≥ 5 distinct tools used", test: (s) => new Set(s.trace.filter((t) => t.type === "tool_call").map((t) => t.title)).size >= 5 },
      { name: "session done", test: (s) => s.status === "done" },
    ],
  },
  {
    id: "S2", title: "Incomplete request → clarifying questions", category: "Incomplete information",
    steps: [
      { say: "Can you help me plan my next semester?" },
      { say: "I'm a Computer Science major and I've completed CS 101, CS 102 and MATH 120. I'd like 15 credits." },
      { approve: "plan_review" },
      { reject: "registration" },
    ],
    checks: [
      { name: "asked for program, completed courses and credits", test: (s) => s.trace.some((t) => t.title === "Missing information: program, completed, targetCredits") },
      { name: "no plan built before details were known", test: (s) => s.revisions[0]?.version === 1 && s.messages.findIndex((m) => m.content.includes("Before I can build")) < s.messages.findIndex((m) => m.content.startsWith("I've built")) },
      { name: "registration NOT submitted after rejection", test: (s) => !s.blackboard.registration && toolCalls(s, "submit_registration") === 0 },
      { name: "calendar still exported", test: (s) => !!s.blackboard.ics },
    ],
  },
  {
    id: "S3", title: "Requirements change mid-plan (time window + credit load)", category: "Changing requirements",
    steps: [
      { say: `${JUNIOR} I'm interested in security. Plan 15 credits for next semester.` },
      { say: "Actually, I can't do classes before 10am, and please make it 12 credits." },
      { approve: "plan_review" },
      { approve: "registration" },
    ],
    checks: [
      { name: "plan revised (≥ 2 versions)", test: (s) => s.planVersion >= 2 },
      { name: "degree audit reused (ran once)", test: (s) => toolCalls(s, "degree_progress") === 1 },
      { name: "no section before 10:00", test: (s) => sel(s).items.every((i) => !i.section.days.length || i.section.start >= "10:00") },
      { name: "credits ≈ 12 (10-13)", test: (s) => sel(s).credits >= 10 && sel(s).credits <= 13 },
      { name: "registered", test: (s) => s.blackboard.registration?.status === "registered" },
    ],
  },
  {
    id: "S4", title: "Transient registrar outage → retry succeeds", category: "Tool failure",
    settings: { seatApiFailure: "transient" },
    steps: [{ say: `${JUNIOR} Plan 15 credits for Spring 2027.` }, { approve: "plan_review" }, { approve: "registration" }],
    checks: [
      { name: "seat API failed then retried", test: (s) => s.trace.filter((t) => t.title === "seat_availability failed").length === 1 && s.trace.some((t) => t.title.startsWith("Registrar API unavailable - retry")) },
      { name: "live data used (not stale)", test: (s) => s.blackboard.seatDataStale === false },
      { name: "registered", test: (s) => s.blackboard.registration?.status === "registered" },
    ],
  },
  {
    id: "S5", title: "Persistent registrar outage → graceful degradation", category: "Tool failure",
    settings: { seatApiFailure: "persistent" },
    steps: [{ say: `${JUNIOR} Plan 15 credits for Spring 2027.` }, { approve: "plan_review" }, { approve: "registration" }],
    checks: [
      { name: "fell back to catalog snapshot", test: (s) => s.blackboard.seatDataStale === true },
      { name: "critic flagged stale data", test: (s) => !!s.blackboard.validation?.issues.some((i) => i.message.includes("snapshot")) },
      { name: "registration deferred, not faked", test: (s) => s.blackboard.registration?.status === "deferred" && !s.blackboard.registration.confirmation },
      { name: "user told + retry offered", test: (s) => s.messages.some((m) => m.quickReplies?.includes("Retry registration")) },
      { name: "calendar still exported", test: (s) => !!s.blackboard.ics },
    ],
  },
  {
    id: "S6", title: "Catalog vs addendum conflict (CS 340 prerequisites)", category: "Conflicting information",
    steps: [{ say: "Can I take CS 340 next semester? I've completed CS 101, CS 102, CS 220, MATH 120, MATH 130, MATH 150 and MATH 220." }],
    checks: [
      { name: "conflict detected", test: (s) => s.conflicts.some((c) => c.topic === "CS 340 prerequisites") },
      { name: "newer source applied → not eligible", test: (s) => s.blackboard.candidates[0]?.eligible === false && !!s.blackboard.candidates[0]?.missing?.some((m) => m.includes("MATH 210")) },
      { name: "answer cites the addendum", test: (s) => lastMsg(s).includes("[ADD-1]") },
      { name: "short plan (≤ 3 tasks)", test: (s) => s.tasks.length <= 3 },
    ],
  },
  {
    id: "S7", title: "Overload request with GPA 3.0 → Critic rejects, Planner caps at 18", category: "Policy conflict",
    steps: [{ say: `${JUNIOR} My GPA is 3.0. I want 21 credits next semester.` }, { approve: "plan_review" }, { approve: "registration" }],
    checks: [
      { name: "critic rejected first plan", test: (s) => s.trace.some((t) => t.agent === "Critic" && t.title.startsWith("Plan rejected")) },
      { name: "final plan ≤ 18 credits", test: (s) => sel(s).credits <= 18 },
      { name: "student informed with citation", test: (s) => allAssistant(s).includes("[POL-2]") },
      { name: "registered", test: (s) => s.blackboard.registration?.status === "registered" },
    ],
  },
  {
    id: "S8", title: "Overload with GPA 3.6 → advisor e-mail approval (HITL)", category: "Human-in-the-loop",
    steps: [{ say: `${JUNIOR} I'm interested in AI. My GPA is 3.6 and I want 21 credits.` }, { approve: "plan_review" }, { approve: "advisor_email" }, { approve: "registration" }],
    checks: [
      { name: "advisor e-mail required approval", test: (s) => s.trace.some((t) => t.title === "Awaiting approval: advisor e-mail") },
      { name: "e-mail sent only after approval", test: (s) => s.blackboard.emails.length === 1 },
      { name: "plan > 18 credits", test: (s) => sel(s).credits > 18 },
      { name: "registered", test: (s) => s.blackboard.registration?.status === "registered" },
    ],
  },
  {
    id: "S9", title: "Infeasible constraints → explain + ask to relax", category: "Infeasible request",
    steps: [
      { say: `${JUNIOR} Plan 15 credits but I only want classes on Tuesdays and Thursdays, no classes before 11am and no classes after 2pm.` },
      { say: "Allow classes on any weekday" },
      { approve: "plan_review" },
      { approve: "registration" },
    ],
    checks: [
      { name: "solver reported infeasibility", test: (s) => s.trace.some((t) => t.title === "build_schedule ✓" && JSON.stringify(t.data).includes("infeasible")) },
      { name: "asked user with relaxation options", test: (s) => s.messages.some((m) => m.content.startsWith("I couldn't find any conflict-free schedule")) },
      { name: "recovered and registered", test: (s) => s.blackboard.registration?.status === "registered" },
    ],
  },
  {
    id: "S10", title: "User modifies plan at review (swap a course)", category: "Human-in-the-loop",
    steps: [
      { say: `${JUNIOR} Plan 15 credits for Spring 2027.` },
      { modify: "plan_review", feedback: "Swap CS 230 for something AI-related" },
      { approve: "plan_review" },
      { reject: "registration" },
    ],
    checks: [
      { name: "CS 230 excluded", test: (s) => !sel(s).items.some((i) => i.code === "CS 230") },
      { name: "AI interest recorded", test: (s) => s.profile.interests.includes("ai") },
      { name: "plan revised", test: (s) => s.revisions.some((r) => r.reason.startsWith("Student feedback")) },
    ],
  },
  {
    id: "S11", title: "Section fills during registration → repair with approval", category: "Unexpected situation",
    settings: { registrationConflict: true },
    steps: [{ say: `${JUNIOR} Plan 15 credits for Spring 2027.` }, { approve: "plan_review" }, { approve: "registration" }, { approve: "registration" }],
    checks: [
      { name: "partial failure detected", test: (s) => s.tasks.some((t) => t.type === "repair_registration") },
      { name: "replacement needed second approval", test: (s) => s.trace.filter((t) => t.title === "Awaiting approval: registration").length === 2 },
      { name: "all sections registered in the end", test: (s) => s.blackboard.registration?.status === "registered" },
    ],
  },
  {
    id: "S12", title: "Policy question answered from the knowledge base", category: "RAG Q&A",
    steps: [{ say: "What is the last day to drop a course without getting a W?" }],
    checks: [
      { name: "cites POL-7", test: (s) => lastMsg(s).includes("[POL-7]") },
      { name: "mentions 22 January 2027", test: (s) => lastMsg(s).includes("22 January 2027") },
      { name: "grounding check passed", test: (s) => s.trace.some((t) => t.title === "Grounding check: passed") },
    ],
  },
  {
    id: "S13", title: "Out-of-scope question → no hallucination", category: "RAG Q&A",
    steps: [{ say: "How much does a campus parking permit cost?" }],
    checks: [
      { name: "declines to guess", test: (s) => /couldn't find|does not cover|not covered|won't guess/i.test(lastMsg(s)) },
      { name: "no fabricated citation", test: (s) => !/\[[A-Z]+-\d+\]/.test(lastMsg(s)) },
    ],
  },
];

async function main() {
  if (!useLLM) process.env.ANTHROPIC_API_KEY = "";
  const results: any[] = [];
  for (const sc of SCENARIOS) {
    const t0 = Date.now();
    const state = newSession(sc.settings);
    let error: string | undefined;
    try {
      for (const st of sc.steps) await apply(state, st);
    } catch (e: any) {
      error = e.message;
    }
    const checks = sc.checks.map((c) => {
      let ok = false;
      try { ok = !!c.test(state); } catch { ok = false; }
      return { name: c.name, ok };
    });
    const passed = !error && checks.every((c) => c.ok);
    const r = {
      id: sc.id, title: sc.title, category: sc.category, passed, error,
      checks,
      metrics: {
        steps: state.stepCount,
        toolCalls: toolCalls(state),
        distinctTools: new Set(state.trace.filter((t) => t.type === "tool_call").map((t) => t.title)).size,
        planVersions: state.planVersion,
        replans: state.trace.filter((t) => t.type === "replan").length,
        agentHandoffs: state.agentMessages.length,
        approvals: state.trace.filter((t) => t.agent === "User" && t.type === "approval").length,
        conflicts: state.conflicts.length,
        evidence: state.evidence.length,
        llmCalls: state.llmCalls,
        ms: Date.now() - t0,
      },
      finalStatus: state.status,
    };
    results.push(r);
    console.log(`${passed ? "PASS" : "FAIL"} ${sc.id} ${sc.title}${error ? `  (error: ${error})` : ""}`);
    for (const c of checks) if (!c.ok) console.log(`     ✗ ${c.name}`);
    if (process.env.EVAL_DUMP === sc.id) writeFileSync(`docs/evaluation/${sc.id}-state.json`, JSON.stringify(state, null, 2));
  }
  const nPass = results.filter((r) => r.passed).length;
  const nChecks = results.reduce((a, r) => a + r.checks.length, 0);
  const nChecksOk = results.reduce((a, r) => a + r.checks.filter((c: any) => c.ok).length, 0);
  console.log(`\n${nPass}/${results.length} scenarios passed, ${nChecksOk}/${nChecks} checks.`);
  mkdirSync("docs/evaluation", { recursive: true });
  writeFileSync("docs/evaluation/results.json", JSON.stringify({ mode: useLLM ? "llm" : "offline", at: new Date().toISOString(), results }, null, 2));
  const md = [
    `# CoursePilot evaluation results (${useLLM ? "LLM" : "offline deterministic"} mode)`,
    "",
    `**${nPass}/${results.length} scenarios passed — ${nChecksOk}/${nChecks} checks.**`,
    "",
    "| ID | Scenario | Category | Result | Steps | Tool calls | Distinct tools | Plan versions | Replans | Hand-offs | Approvals | Conflicts |",
    "|---|---|---|---|---|---|---|---|---|---|---|---|",
    ...results.map((r) => `| ${r.id} | ${r.title} | ${r.category} | ${r.passed ? "✅ pass" : "❌ fail"} | ${r.metrics.steps} | ${r.metrics.toolCalls} | ${r.metrics.distinctTools} | ${r.metrics.planVersions} | ${r.metrics.replans} | ${r.metrics.agentHandoffs} | ${r.metrics.approvals} | ${r.metrics.conflicts} |`),
    "",
    "## Checks",
    ...results.flatMap((r) => [`### ${r.id} — ${r.title}`, ...r.checks.map((c: any) => `- ${c.ok ? "✅" : "❌"} ${c.name}`), ""]),
  ].join("\n");
  writeFileSync("docs/evaluation/results.md", md);
  if (nPass !== results.length) process.exitCode = 1;
}

main();
