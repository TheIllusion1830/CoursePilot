// CoursePilot orchestration engine.
// The engine is event-driven and stateless between requests: it receives the session
// state + one event (user message, approval decision, or "continue"), lets the agents
// act, and returns the new state. Each "continue" executes exactly one task chosen by
// the Planner, so the agentic process is visible step-by-step in the UI.
import { clarifyingQuestion, missingFields, runIntake } from "./agents/intake";
import { createPlan, insertTask, invalidate, nextTask, reopenTask } from "./agents/planner";
import { ResearcherHandlers } from "./agents/researcher";
import { AuditorHandlers } from "./agents/auditor";
import { SchedulerHandlers } from "./agents/scheduler";
import { CriticHandlers, checkGrounding } from "./agents/critic";
import { RegistrarHandlers, selectedOption } from "./agents/registrar";
import type { Handler, TaskOutcome } from "./agents/common";
import { policyLimits } from "./agents/common";
import { sectionToString } from "./kb/courses";
import { llmEnabled, llmText } from "./llm";
import { now, say, sendAgentMessage, trace, uid } from "./state";
import { callTool } from "./tools";
import type { AgentEvent, SessionState, Task } from "./types";

// ------------------------------------------------------------------ Planner-owned tasks
const reviewPlan: Handler = async (state, task) => {
  const opts = state.blackboard.scheduleOptions;
  if (!opts.length) return { status: "failed", note: "Nothing to review" };
  const v = state.blackboard.validation;
  state.pendingApproval = {
    id: uid("ap"),
    kind: "plan_review",
    title: "Review your proposed Spring 2027 schedule",
    description: "Pick an option to approve, or describe what to change (e.g. \"no Friday classes\", \"swap CS 330 for an AI course\", \"make it 12 credits\"). Nothing is submitted until you approve registration separately.",
    taskId: task.id,
    consequence: "none",
    payload: { options: opts, validation: v, conflicts: state.conflicts },
  };
  const best = opts[0];
  const warn = v?.issues.filter((i) => i.severity !== "info") ?? [];
  say(state,
    `I've built **${opts.length} schedule option${opts.length > 1 ? "s" : ""}** that pass the Critic's checks. The top option:\n\n${best.items.map((i) => `- **${i.code}** ${i.title} — ${i.section.id}, ${sectionToString(i.section)} (${i.credits} cr)`).join("\n")}\n\n**${best.credits} credits**, ~${best.workload} h/week, ${best.campusDays} campus days.` +
      (warn.length ? `\n\n⚠️ ${warn.map((w) => `${w.message}${w.citation ? ` [${w.citation}]` : ""}`).join("\n⚠️ ")}` : "") +
      (state.conflicts.length ? `\n\nℹ️ I resolved ${state.conflicts.length} conflict(s) between sources — see the **Sources** tab.` : "") +
      `\n\nPlease review the options in the approval card.`,
    { citations: Array.from(new Set(best.items.map((i) => `CAT-${i.code.replace(" ", "")}`))) }
  );
  return { status: "waiting", note: "Waiting for student review" };
};

const composeSummary: Handler = async (state, task) => {
  const opt = selectedOption(state);
  const reg = state.blackboard.registration;
  const p = state.profile;
  const facts = {
    schedule: opt?.items.map((i) => ({ code: i.code, title: i.title, section: i.section.id, time: sectionToString(i.section), credits: i.credits, citation: `CAT-${i.code.replace(" ", "")}` })),
    credits: opt?.credits,
    registration: reg,
    advisorEmails: state.blackboard.emails.map((e) => e.subject),
    conflictsResolved: state.conflicts.map((c) => `${c.topic}: ${c.resolution}`),
    warnings: state.blackboard.validation?.issues.map((i) => `${i.message} [${i.citation ?? "-"}]`),
    remainingCoreAfterThisTerm: state.blackboard.audit?.remainingCore.filter((c) => !opt?.items.some((i) => i.code === c)),
    deadlines: "Add/drop until 22 January 2027; withdrawal with W until 26 March 2027 [POL-7]",
    calendarExported: !!state.blackboard.ics,
  };
  let text = "";
  if (llmEnabled(state)) {
    try {
      text = await llmText(state, "Planner", {
        system: "You are the Planner agent of CoursePilot. Write the final summary for the student in Markdown (max 220 words): what was planned, registration outcome, decisions made on their behalf (conflicts resolved, constraints applied), warnings, and next steps with deadlines. Use only the given facts and keep their bracketed citation ids, e.g. [POL-7].",
        prompt: JSON.stringify(facts),
        maxTokens: 1500,
      });
      const g = checkGrounding(state, text, task.id);
      if (!g.ok && g.unsupported.length) text = "";
    } catch (e: any) {
      trace(state, { agent: "Planner", type: "error", title: "LLM summary failed - using template", detail: String(e?.message ?? e), taskId: task.id });
    }
  }
  if (!text) {
    const lines: string[] = ["### ✅ Your Spring 2027 plan is complete"];
    if (opt) {
      lines.push(`**${opt.credits} credits** — ${opt.items.map((i) => `${i.code} (${i.section.id})`).join(", ")}.`);
    }
    if (reg) {
      if (reg.status === "registered") lines.push(`**Registration:** confirmed for all ${reg.results.length} sections (confirmation **${reg.confirmation}**).`);
      else if (reg.status === "partial") lines.push(`**Registration:** partially complete (${reg.results.filter((r) => r.ok).length}/${reg.results.length}). Failed: ${reg.results.filter((r) => !r.ok).map((r) => r.section).join(", ")}.`);
      else if (reg.status === "deferred") lines.push(`**Registration:** deferred — the registrar system was unavailable. Your approved plan is saved; say *retry registration* to try again.`);
      else lines.push("**Registration:** failed.");
    } else lines.push("**Registration:** not submitted (you declined or it was not needed).");
    if (state.blackboard.emails.length) lines.push(`**Advisor e-mail sent:** "${state.blackboard.emails[state.blackboard.emails.length - 1].subject}" (overload approved: ${state.blackboard.overloadApproved ? "yes" : "pending"}).`);
    if (state.conflicts.length) lines.push(`**Conflicts I resolved:**\n${state.conflicts.map((c) => `- ${c.topic}: ${c.resolution}`).join("\n")}`);
    const warn = state.blackboard.validation?.issues.filter((i) => i.severity === "warning") ?? [];
    if (warn.length) lines.push(`**Warnings:**\n${warn.map((w) => `- ${w.message}${w.citation ? ` [${w.citation}]` : ""}`).join("\n")}`);
    if (facts.remainingCoreAfterThisTerm?.length) lines.push(`**Still to plan later:** ${facts.remainingCoreAfterThisTerm.join(", ")}.`);
    lines.push(`**Next steps:** import the calendar file (Schedule tab). Add/drop closes **22 January 2027**; withdrawal with a W closes **26 March 2027** [POL-7].`);
    text = lines.join("\n\n");
  }
  if (p) void p;
  return { status: "done", note: "Summary delivered", message: text };
};

const HANDLERS: Record<string, Handler> = {
  ...ResearcherHandlers,
  ...AuditorHandlers,
  ...SchedulerHandlers,
  ...CriticHandlers,
  ...RegistrarHandlers,
  review_plan: reviewPlan,
  compose_summary: composeSummary,
};

// ------------------------------------------------------------------ status helpers
function refreshStatus(state: SessionState) {
  if (state.pendingApproval) {
    // side questions may still be answered while an approval card is open
    const sideQ = state.tasks.some((t) => t.type === "answer_question" && t.status === "pending");
    state.status = sideQ ? "running" : "awaiting_approval";
    return;
  }
  if (state.status === "needs_input") return;
  const pending = state.tasks.filter((t) => t.status === "pending");
  if (pending.length) { state.status = "running"; return; }
  state.status = state.tasks.length ? "done" : "idle";
}

function skipDownstream(state: SessionState, failed: Task) {
  const ids = new Set([failed.id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const t of state.tasks) if (!ids.has(t.id) && t.status === "pending" && t.dependsOn.some((d) => ids.has(d)) && t.type !== "compose_summary") { ids.add(t.id); t.status = "skipped"; t.note = `Skipped: depends on failed "${failed.title}"`; grew = true; }
  }
}

// ------------------------------------------------------------------ planner reactions (adaptive replanning)
function react(state: SessionState, task: Task, out: TaskOutcome) {
  const bb = state.blackboard;
  if (task.type === "validate_plan" && out.status === "failed") {
    if (bb.criticRounds > 3) {
      task.status = "done";
      task.note = "Accepted with unresolved issues after 3 revision rounds";
      trace(state, { agent: "Planner", type: "decision", title: "Stop revising — escalate issues to the student at review" });
      return;
    }
    const issues = bb.validation?.issues ?? [];
    const fixes: string[] = [];
    const lim = policyLimits(state);
    if (issues.some((i) => i.citation === "POL-2" && i.severity === "error") || issues.some((i) => i.citation === "POL-3" && i.severity === "error")) {
      bb.maxCreditsOverride = lim.standardMax;
      fixes.push(`cap credits at ${lim.standardMax}`);
      say(state, `⚠️ You asked for ${state.profile.targetCredits} credits, but ${lim.onProbation ? "students on academic probation are limited to 13 credits [POL-3]" : `a credit overload requires a cumulative GPA of at least 3.30 [POL-2] (yours is ${state.profile.gpa?.toFixed(2)})`}. I'm re-planning with a maximum of **${lim.standardMax} credits**.`, { citations: ["POL-2"] });
    }
    if (issues.some((i) => i.citation === "POL-4" && i.severity === "error")) { bb.minCreditsOverride = 15; fixes.push("keep ≥ 15 credits for scholarship"); }
    if (issues.some((i) => i.citation === "ADV-2" && i.message.includes("CS 310"))) { bb.avoidPairs = [...bb.avoidPairs, ["CS 310", "CS 220"]]; fixes.push("avoid CS 310 + CS 220 together"); }
    if (!fixes.length) fixes.push("exclude the failing combination");
    sendAgentMessage(state, "Critic", "Scheduler", `Please rebuild: ${fixes.join("; ")}.`);
    reopenTask(state, "build_schedule", `Critic rejected the plan → ${fixes.join("; ")}`);
    return;
  }
  if (task.type === "build_schedule" && out.status === "waiting") {
    const inf = bb.infeasible;
    state.status = "needs_input";
    const quick = (inf?.relaxations ?? []).slice(0, 4).map((r) => r.charAt(0).toUpperCase() + r.slice(1));
    say(state, `I couldn't find any conflict-free schedule that meets all your constraints. ${inf?.reason ?? ""}\n\n${quick.length ? `Any one of these changes would make it feasible:\n${quick.map((q) => `- ${q}`).join("\n")}\n\nWhich would you like?` : "Could you relax one of your constraints (days off, time window or credit target)?"}`, { quickReplies: quick });
    return;
  }
  if (task.type === "submit_registration" && out.status === "done") {
    const reg = bb.registration;
    if (reg?.status === "partial" || reg?.status === "failed") {
      const repair = insertTask(state, "repair_registration", { dependsOn: [task.id], reason: "Registration partially failed → find replacement sections", blocks: ["export_calendar"] });
      void repair;
    } else if (reg?.status === "deferred") {
      say(state, "⚠️ The registrar system is unavailable right now, so I could **not** submit your registration. Nothing was changed. Your approved plan is saved — I'll still export your calendar.", { quickReplies: ["Retry registration"] });
    }
    return;
  }
  if (task.type === "repair_registration" && out.status === "done") {
    const swaps = (task.params?.swaps ?? []) as { from: string; to: string; code: string }[];
    if (swaps.length) {
      say(state, `Section ${swaps.map((s) => s.from).join(", ")} filled up before your request was processed. The Scheduler found a replacement: ${swaps.map((s) => `**${s.to}** (${s.code})`).join(", ")}. Please approve the replacement registration.`);
      insertTask(state, "submit_registration", { dependsOn: [task.id], params: { sections: swaps.map((s) => s.to), repair: true }, title: "Register replacement section", reason: "Repair proposal needs a new registration (approval required)", blocks: ["export_calendar"] });
    } else {
      say(state, "One section could not be registered and no alternative fits your constraints. You can join the waitlist (max two sections) [POL-8] or adjust your plan.");
    }
    return;
  }
  if (out.status === "failed" && task.type !== "validate_plan") {
    if (task.attempts < 2) {
      task.status = "pending";
      trace(state, { agent: "Planner", type: "decision", title: `Retrying "${task.title}"`, detail: out.note });
    } else {
      skipDownstream(state, task);
      trace(state, { agent: "Planner", type: "replan", title: `Giving up on "${task.title}" — skipped dependent tasks`, detail: out.note });
      say(state, `I couldn't complete **${task.title}** (${out.note}). I've skipped the steps that depend on it.`);
    }
  }
}

/** Execute exactly one task chosen by the Planner. */
export async function runStep(state: SessionState): Promise<void> {
  if (state.status !== "running") return;
  if (state.pendingApproval && !state.tasks.some((t) => t.type === "answer_question" && t.status === "pending")) { refreshStatus(state); return; }
  const task = state.pendingApproval ? state.tasks.find((t) => t.type === "answer_question" && t.status === "pending") : nextTask(state);
  if (!task) { refreshStatus(state); return; }
  state.stepCount++;
  task.status = "running";
  task.attempts++;
  trace(state, { agent: "Planner", type: "decision", title: `Next: ${task.title} → ${task.agent}`, detail: `Chosen because all dependencies are satisfied (${task.dependsOn.length} upstream).`, taskId: task.id });
  let out: TaskOutcome;
  try {
    out = await HANDLERS[task.type](state, task);
  } catch (e: any) {
    out = { status: "failed", note: `Unexpected error: ${e?.message ?? e}` };
    trace(state, { agent: task.agent, type: "error", title: `${task.title} crashed`, detail: String(e?.stack ?? e), taskId: task.id });
  }
  task.status = out.status;
  task.note = out.note;
  trace(state, { agent: task.agent, type: "message", title: `${task.title}: ${out.status}`, detail: out.note, taskId: task.id });
  if (out.message) say(state, out.message, { quickReplies: out.quickReplies, citations: Array.from(new Set((out.message.match(/\[([A-Z]+-[A-Z0-9]+)\]/g) ?? []).map((c) => c.slice(1, -1)))) });
  react(state, task, out);
  refreshStatus(state);
}

// ------------------------------------------------------------------ approvals (human-in-the-loop)
async function handleApproval(state: SessionState, ev: Extract<AgentEvent, { type: "approval" }>) {
  const ap = state.pendingApproval;
  if (!ap || ap.id !== ev.approvalId) {
    trace(state, { agent: "System", type: "error", title: "Stale approval ignored" });
    return;
  }
  const task = state.tasks.find((t) => t.id === ap.taskId);
  trace(state, { agent: "User", type: "approval", title: `${ev.decision.toUpperCase()}: ${ap.title}`, detail: ev.feedback, data: ev.optionId ? { optionId: ev.optionId } : undefined });
  state.messages.push({ id: uid("msg"), role: "user", content: ev.decision === "approve" ? `✅ Approved: ${ap.title}${ev.optionId ? ` (${ev.optionId})` : ""}` : ev.decision === "reject" ? `❌ Rejected: ${ap.title}${ev.feedback ? ` — ${ev.feedback}` : ""}` : `✏️ Change request: ${ev.feedback ?? ""}`, at: now() });
  state.pendingApproval = undefined;
  state.status = "running";

  if (ap.kind === "plan_review") {
    if (ev.decision === "approve") {
      state.blackboard.selectedOptionId = ev.optionId ?? state.blackboard.scheduleOptions[0]?.id;
      if (task) { task.status = "done"; task.note = `Approved ${state.blackboard.selectedOptionId}`; }
      const opt = selectedOption(state);
      if (opt && opt.credits > 18 && !state.blackboard.overloadApproved) {
        insertTask(state, "request_overload_approval", { dependsOn: task ? [task.id] : [], reason: `Approved plan has ${opt.credits} credits → policy POL-2 requires advisor approval before registration`, blocks: ["submit_registration"] });
      }
      return;
    }
    if (ev.decision === "reject") {
      if (task) { task.status = "skipped"; task.note = "Rejected by student"; }
      for (const t of state.tasks) if (t.status === "pending") { t.status = "skipped"; t.note = "Plan rejected"; }
      state.status = "needs_input";
      say(state, "Understood — I've stopped the plan and nothing was submitted. Tell me what you'd like to change (credits, days, courses to add or drop) and I'll re-plan only the affected steps.");
      return;
    }
    // modify
    await applyFeedback(state, ev.feedback ?? "", ap);
    return;
  }

  if (ap.kind === "advisor_email") {
    if (ev.decision === "reject") {
      if (task) { task.status = "skipped"; task.note = "Student chose not to request an overload"; }
      state.blackboard.maxCreditsOverride = 18;
      say(state, "OK — no e-mail was sent. Without advisor approval the policy limit is 18 credits [POL-2], so I'm re-planning your schedule within 18 credits.");
      reopenTask(state, "build_schedule", "Overload request declined → cap at 18 credits");
      return;
    }
    const body = ev.editedBody ?? (ap.payload.body as string);
    const r = callTool(state, "Registrar", "send_advisor_email", { to: ap.payload.to, subject: ap.payload.subject, body }, task?.id, { approved: true });
    if (r.ok) {
      // Simulated advisor response (the advisor system is outside the scope of this prototype)
      state.blackboard.overloadApproved = (state.profile.gpa ?? 0) >= 3.3;
      trace(state, { agent: "Registrar", type: "tool_result", title: "Advisor reply (simulated): overload approved", detail: "Simulated advisor approves because GPA ≥ 3.30 (POL-2)." });
      if (task) { task.status = "done"; task.note = "E-mail sent; advisor approved (simulated)"; task.params = { ...(task.params ?? {}), sent: true }; }
      if (state.blackboard.validation) state.blackboard.validation.issues = state.blackboard.validation.issues.filter((i) => !(i.citation === "POL-2" && i.severity === "warning"));
      say(state, "📧 E-mail sent to your advisor. (Simulated) Your advisor approved the overload, so registration can proceed.");
    } else if (task) { task.status = "failed"; task.note = r.error; }
    return;
  }

  if (ap.kind === "registration") {
    if (ev.decision === "approve") {
      if (task) { task.params = { ...(task.params ?? {}), approved: true }; task.status = "pending"; }
      return;
    }
    if (ev.decision === "reject") {
      if (task) { task.status = "skipped"; task.note = "Student declined registration"; }
      say(state, "No problem — I did **not** submit anything to the registrar. I'll still export your calendar so you can register yourself later.");
      return;
    }
    await applyFeedback(state, ev.feedback ?? "", ap);
  }
}

async function applyFeedback(state: SessionState, feedback: string, ap: NonNullable<SessionState["pendingApproval"]>) {
  const res = await runIntake(state, feedback);
  if (!res.changed.length) {
    state.pendingApproval = ap; // keep the approval open
    state.status = "awaiting_approval";
    say(state, "I couldn't map that feedback to a concrete change. Try something like *\"drop CS 330\"*, *\"add CS 345\"*, *\"no Friday classes\"*, *\"no classes before 10am\"* or *\"make it 12 credits\"*.");
    return;
  }
  const reopened = invalidate(state, res.changed, `Student feedback: "${feedback}"`);
  say(state, `Got it — updated **${res.changed.join(", ")}**. Re-running ${reopened.length} affected step(s) and reusing everything else.`);
}

// ------------------------------------------------------------------ user messages
async function handleUserMessage(state: SessionState, text: string) {
  state.messages.push({ id: uid("msg"), role: "user", content: text, at: now() });
  trace(state, { agent: "User", type: "message", title: "User message", detail: text });

  // A free-text reply while the plan review card is open is treated as modification feedback
  if (state.pendingApproval && state.pendingApproval.kind === "plan_review" && !/\?\s*$/.test(text.trim())) {
    const ap = state.pendingApproval;
    state.pendingApproval = undefined;
    await applyFeedback(state, text, ap);
    if (state.status !== "awaiting_approval") state.status = "running";
    return;
  }

  const prevIntent = state.intent;
  const res = await runIntake(state, text);

  if (res.retryRegistration) {
    const t = [...state.tasks].reverse().find((x) => x.type === "submit_registration");
    if (t && state.blackboard.registration?.status !== "registered") {
      t.status = "pending";
      t.params = { ...(t.params ?? {}), approved: false };
      state.status = "running";
      trace(state, { agent: "Planner", type: "replan", title: "Retry registration requested" });
      return;
    }
  }

  // Decide how the new message affects the current goal
  const hasPlan = state.tasks.length > 0;
  const intent = res.intent;
  const planFields = res.changed.filter((c) => ["program", "completed", "targetCredits", "constraints", "gpa", "scholarship", "exclude"].includes(c));

  if (prevIntent === "plan_semester" && hasPlan) {
    if ((intent === "question" || intent === "check_eligibility") && !planFields.length) {
      // side question during a plan: answer it without abandoning the plan
      if (res.targetCourse) state.profile.mustInclude = state.profile.mustInclude.filter((c) => c !== res.targetCourse);
      insertTask(state, "answer_question", { params: { question: text, followUp: true }, reason: "Side question from the student" });
      if (state.status !== "awaiting_approval") state.status = "running";
      return;
    }
    if (res.changed.length) {
      const reopened = invalidate(state, res.changed, `Requirements changed: ${res.changed.join(", ")}`);
      if (reopened.length) say(state, `Got it — updated **${res.changed.join(", ")}**. I'm re-running ${reopened.length} affected step(s) (${reopened.slice(0, 4).join(", ")}${reopened.length > 4 ? "…" : ""}) and reusing the rest of the work.`);
    } else if (state.status === "done" || state.status === "needs_input") {
      say(state, state.status === "done" ? "Your plan is complete. Tell me what you'd like to change (e.g. *drop CS 330*, *no Friday classes*, *12 credits*) or ask me a question." : "I still need a change to one of your constraints before I can continue (see the options above).");
      return;
    }
  } else {
    // new goal (or first message)
    let newIntent = intent;
    if (!newIntent) newIntent = prevIntent && !hasPlan ? prevIntent : planFields.length || res.changed.includes("interests") ? "plan_semester" : prevIntent ?? "question";
    if (newIntent !== prevIntent || hasPlan || !state.goal) {
      state.goal = newIntent === prevIntent && state.goal && !hasPlan ? state.goal : text;
      state.tasks = [];
      state.pendingApproval = undefined;
      state.blackboard.answer = undefined;
    }
    state.intent = newIntent;
    if (newIntent === "check_eligibility" && res.targetCourse) {
      state.profile.mustInclude = state.profile.mustInclude.filter((c) => c !== res.targetCourse);
      (state as any)._targetCourse = res.targetCourse;
    }
  }

  // Requirement understanding: ask for anything missing before planning
  state.missing = missingFields(state);
  if (state.missing.length) {
    const q = clarifyingQuestion(state.missing, state);
    state.status = "needs_input";
    trace(state, { agent: "Intake", type: "decision", title: `Missing information: ${state.missing.join(", ")}`, detail: "Asking a clarifying question instead of guessing." });
    say(state, q.text, { quickReplies: q.quick });
    return;
  }
  if (!state.tasks.length) {
    await createPlan(state, state.intent ?? "question", { question: state.intent === "question" ? text : state.goal, targetCourse: (state as any)._targetCourse });
    if (state.profile.assumptions.length && state.intent === "plan_semester") say(state, `Starting your plan. Assumptions I made (correct me any time): ${state.profile.assumptions.join("; ")}.`);
  }
  if (!state.tasks.some((t) => t.status === "pending")) {
    if (state.status === "needs_input") say(state, "I still need a change to one of your constraints before I can continue.");
    return;
  }
  state.status = "running";
}

export async function handleEvent(state: SessionState, ev: AgentEvent): Promise<SessionState> {
  if (ev.type === "user_message") await handleUserMessage(state, ev.text);
  else if (ev.type === "approval") await handleApproval(state, ev);
  else if (ev.type === "continue") await runStep(state);
  refreshStatus(state);
  return state;
}
