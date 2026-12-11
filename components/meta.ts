import type { AgentName } from "@/lib/types";

export const AGENTS: { name: AgentName; role: string; color: string; bg: string; icon: string }[] = [
  { name: "Intake", role: "Understands the request, finds missing info", color: "text-sky-700", bg: "bg-sky-100 border-sky-300", icon: "🧭" },
  { name: "Planner", role: "Builds & adapts the task graph", color: "text-indigo-700", bg: "bg-indigo-100 border-indigo-300", icon: "🗺️" },
  { name: "Researcher", role: "RAG over policies & catalog", color: "text-emerald-700", bg: "bg-emerald-100 border-emerald-300", icon: "📚" },
  { name: "Auditor", role: "Degree audit & prerequisites", color: "text-amber-700", bg: "bg-amber-100 border-amber-300", icon: "🎓" },
  { name: "Scheduler", role: "Seats & constraint solver", color: "text-violet-700", bg: "bg-violet-100 border-violet-300", icon: "🗓️" },
  { name: "Critic", role: "Validates policy & grounding", color: "text-rose-700", bg: "bg-rose-100 border-rose-300", icon: "🛡️" },
  { name: "Registrar", role: "External actions (approval-gated)", color: "text-teal-700", bg: "bg-teal-100 border-teal-300", icon: "🏛️" },
];

export const AGENT_MAP = Object.fromEntries(AGENTS.map((a) => [a.name, a]));

export const COURSE_COLORS = [
  "bg-indigo-100 border-indigo-400 text-indigo-900",
  "bg-emerald-100 border-emerald-400 text-emerald-900",
  "bg-amber-100 border-amber-400 text-amber-900",
  "bg-rose-100 border-rose-400 text-rose-900",
  "bg-sky-100 border-sky-400 text-sky-900",
  "bg-violet-100 border-violet-400 text-violet-900",
  "bg-lime-100 border-lime-400 text-lime-900",
  "bg-orange-100 border-orange-400 text-orange-900",
];

export interface DemoScenario {
  label: string;
  text: string;
  settings?: { seatApiFailure?: "none" | "transient" | "persistent"; registrationConflict?: boolean };
  hint: string;
}

const JUNIOR = "I'm a junior Computer Science major. I've completed CS 101, CS 102, CS 210, MATH 120, MATH 130, MATH 150 and ENG 101.";

export const DEMOS: DemoScenario[] = [
  { label: "Full semester plan", text: `I'm a junior Computer Science major. I've completed CS 101, CS 102, CS 210, CS 220, MATH 120, MATH 130, MATH 150 and ENG 101. I'm interested in AI. Plan 15 credits for Spring 2027 with no classes on Fridays.`, hint: "Complete request → RAG, conflicts, solver, approvals, registration" },
  { label: "Incomplete request", text: "Can you help me plan my next semester?", hint: "Intake asks clarifying questions" },
  { label: "Conflicting sources", text: "Can I take CS 340 next semester? I've completed CS 101, CS 102, CS 220, MATH 120, MATH 130, MATH 150 and MATH 220.", hint: "Catalog vs. addendum disagreement" },
  { label: "Overload, GPA 3.0", text: `${JUNIOR} My GPA is 3.0. I want 21 credits next semester.`, hint: "Critic rejects, planner adapts" },
  { label: "Overload, GPA 3.6", text: `${JUNIOR} I'm interested in AI. My GPA is 3.6 and I want 21 credits.`, hint: "Advisor e-mail approval (HITL)" },
  { label: "Impossible constraints", text: `${JUNIOR} Plan 15 credits but I only want classes on Tuesdays and Thursdays, no classes before 11am and no classes after 2pm.`, hint: "Solver infeasible → asks to relax" },
  { label: "Registrar outage", text: `${JUNIOR} Plan 15 credits for Spring 2027.`, settings: { seatApiFailure: "persistent" }, hint: "Tool failure → retries, fallback, deferral" },
  { label: "Flaky registrar API", text: `${JUNIOR} Plan 15 credits for Spring 2027.`, settings: { seatApiFailure: "transient" }, hint: "Transient failure → retry succeeds" },
  { label: "Section fills up", text: `${JUNIOR} Plan 15 credits for Spring 2027.`, settings: { registrationConflict: true }, hint: "Partial registration → repair + re-approval" },
  { label: "Policy question", text: "What is the last day to drop a course without getting a W?", hint: "RAG answer with citations" },
  { label: "Out-of-scope question", text: "How much does a campus parking permit cost?", hint: "Refuses to hallucinate" },
];

export const FOLLOW_UPS = [
  "Actually, I can't do classes before 10am, and please make it 12 credits.",
  "Swap CS 230 for something AI-related",
  "What's the waitlist policy?",
  "No classes on Mondays",
];
