// Registrar Agent - executes actions with external consequences (registration, advisor
// e-mail) strictly after explicit human approval, and generates the calendar export.
import { sectionToString } from "../kb/courses";
import { llmEnabled, llmText } from "../llm";
import { sendAgentMessage, trace, uid } from "../state";
import { callTool } from "../tools";
import type { SessionState } from "../types";
import type { Handler } from "./common";

export function selectedOption(state: SessionState) {
  return state.blackboard.scheduleOptions.find((o) => o.id === state.blackboard.selectedOptionId);
}

const requestOverload: Handler = async (state, task) => {
  const opt = selectedOption(state);
  if (!opt) return { status: "skipped", note: "No selected plan" };
  if (task.params?.sent) return { status: "done", note: "Advisor e-mail sent" };
  const p = state.profile;
  let body = `Dear Advisor,\n\nI am requesting approval for a credit overload of ${opt.credits} credits for ${p.term}. My cumulative GPA is ${p.gpa?.toFixed(2)}, which meets the 3.30 minimum in the Academic Policies Handbook (Credit overload).\n\nProposed schedule:\n${opt.items.map((i) => `- ${i.code} ${i.title} (${i.credits} cr) — ${i.section.id}, ${sectionToString(i.section)}`).join("\n")}\n\nEstimated workload: about ${opt.workload} hours per week. I have reviewed the advising guidance on workload and believe this load is manageable.\n\nThank you for considering my request.\n\nBest regards,\n${p.name ?? "[Your name]"}`;
  if (llmEnabled(state)) {
    try {
      body = await llmText(state, "Registrar", {
        system: "You are the Registrar agent. Polish this overload-request e-mail to an academic advisor. Keep every fact (credits, GPA, courses, sections) exactly as given; do not add new facts. Plain text, under 200 words. Return only the e-mail body.",
        prompt: body,
        maxTokens: 800,
      });
    } catch (e: any) {
      trace(state, { agent: "Registrar", type: "error", title: "LLM drafting failed - using template e-mail", detail: String(e?.message ?? e), taskId: task.id });
    }
  }
  state.pendingApproval = {
    id: uid("ap"),
    kind: "advisor_email",
    title: "Send overload request to your advisor?",
    description: `Your plan has ${opt.credits} credits. Policy POL-2 requires written advisor approval for 19–21 credits. CoursePilot drafted this e-mail — review/edit it. It will only be sent if you approve.`,
    taskId: task.id,
    consequence: "external",
    payload: { to: "advisor@nit.example.edu", subject: `Credit overload request — ${p.term}`, body },
  };
  trace(state, { agent: "Registrar", type: "approval", title: "Awaiting approval: advisor e-mail", taskId: task.id });
  return { status: "waiting", note: "Waiting for approval to send e-mail" };
};

const submitRegistration: Handler = async (state, task) => {
  const opt = selectedOption(state);
  if (!opt) return { status: "skipped", note: "No approved plan" };
  const sections: string[] = (task.params?.sections as string[]) ?? opt.items.map((i) => i.section.id);
  if (!task.params?.approved) {
    state.pendingApproval = {
      id: uid("ap"),
      kind: "registration",
      title: task.params?.repair ? "Approve the replacement registration?" : "Submit registration to the registrar?",
      description: task.params?.repair
        ? `Some sections could not be registered. The Scheduler found replacements. CoursePilot will submit only these sections to the NIT registrar.`
        : `This will submit a real registration request (simulated NIT registrar) for ${sections.length} section(s), ${opt.credits} credits. You can still add/drop until 22 January 2027 [POL-7].`,
      taskId: task.id,
      consequence: "external",
      payload: { sections, items: opt.items.filter((i) => sections.includes(i.section.id)).map((i) => ({ code: i.code, title: i.title, section: i.section.id, time: sectionToString(i.section), credits: i.credits })) },
    };
    trace(state, { agent: "Registrar", type: "approval", title: "Awaiting approval: registration", taskId: task.id });
    return { status: "waiting", note: "Waiting for registration approval" };
  }
  // approved → execute, with one retry on a transient outage
  let r = callTool(state, "Registrar", "submit_registration", { sections }, task.id, { approved: true });
  if (!r.ok && r.retryable) {
    trace(state, { agent: "Registrar", type: "decision", title: "Registrar unavailable — retrying once", taskId: task.id });
    r = callTool(state, "Registrar", "submit_registration", { sections }, task.id, { approved: true });
  }
  const prev = state.blackboard.registration?.results.filter((x) => x.ok && !sections.includes(x.section)) ?? [];
  if (!r.ok) {
    state.blackboard.registration = { status: "deferred", results: [...prev, ...sections.map((s) => ({ section: s, ok: false, message: r.error ?? "error" }))] };
    sendAgentMessage(state, "Registrar", "Planner", `Registration could not be submitted: ${r.error}. Your approved plan is saved; registration is deferred.`);
    return { status: "done", note: "Deferred — registrar unavailable" };
  }
  const results = [...prev, ...(r.output.results as { section: string; ok: boolean; message: string }[])];
  const failed = results.filter((x) => !x.ok);
  state.blackboard.registration = {
    status: failed.length === 0 ? "registered" : failed.length === results.length ? "failed" : "partial",
    confirmation: r.output.confirmation ?? state.blackboard.registration?.confirmation,
    results,
  };
  if (failed.length) sendAgentMessage(state, "Registrar", "Scheduler", `Registration partially failed: ${failed.map((f) => `${f.section} (${f.message})`).join("; ")}. Please find a replacement.`);
  return { status: "done", note: failed.length ? `${results.length - failed.length}/${results.length} sections registered` : `Registered ${results.length} sections (${r.output.confirmation})` };
};

const exportCalendar: Handler = async (state, task) => {
  const opt = selectedOption(state);
  if (!opt) return { status: "skipped", note: "No approved plan" };
  const r = callTool(state, "Registrar", "export_calendar", { optionId: opt.id }, task.id);
  if (!r.ok) return { status: "failed", note: r.error ?? "export failed" };
  return { status: "done", note: `${r.output.events} recurring events → ${r.output.file}` };
};

export const RegistrarHandlers: Record<string, Handler> = {
  request_overload_approval: requestOverload,
  submit_registration: submitRegistration,
  export_calendar: exportCalendar,
};
