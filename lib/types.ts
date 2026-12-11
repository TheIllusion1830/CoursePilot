// Core shared types for CoursePilot.
// The whole agent session is a serialisable JSON object so the server can stay
// stateless (Vercel serverless) and the browser can persist it in localStorage.

export type Day = "M" | "T" | "W" | "R" | "F";

export interface Section {
  id: string; // e.g. "CS340-01"
  days: Day[];
  start: string; // "HH:MM" 24h
  end: string;
  instructor: string;
  seats: number; // catalog snapshot of open seats
  capacity: number;
  mode: "in-person" | "online" | "hybrid";
}

export interface Course {
  code: string; // "CS 340"
  title: string;
  dept: string;
  level: number; // 100, 200, ...
  credits: number;
  prereqs: string[][]; // AND of OR-groups: [["CS 220"],["MATH 220"]]
  minCredits?: number; // standing requirement (e.g. capstone needs 90 earned credits)
  description: string;
  tags: string[];
  workload: number; // estimated hours / week including class time
  offered: string[]; // terms
  sections: Section[];
}

export interface DocChunk {
  id: string; // stable citation id, e.g. "POL-2"
  docId: string;
  docTitle: string;
  section: string;
  text: string;
  source: string; // human readable source label
  effective?: string; // ISO date the information is effective from
  kind: "policy" | "program" | "catalog" | "addendum" | "advising";
  facts?: KBFact[]; // structured facts extracted from the document (used for conflict detection)
}

export type KBFact =
  | { type: "prereq_add"; course: string; prereq: string; effective: string }
  | { type: "section_cancelled"; section: string; effective: string };

export interface Evidence {
  id: string; // chunk id
  title: string;
  snippet: string;
  score: number;
  kind: DocChunk["kind"];
  usedBy: string[]; // agent names that used this evidence
}

export interface Constraints {
  noBefore?: string; // "10:00"
  noAfter?: string; // "17:00"
  daysOff: Day[];
  onlyDays?: Day[];
}

export interface StudentProfile {
  name?: string;
  program?: "BS Computer Science" | "BS Data Science";
  standing?: "freshman" | "sophomore" | "junior" | "senior";
  completed?: string[]; // undefined = unknown, [] = none
  gpa?: number;
  targetCredits?: number;
  interests: string[];
  mustInclude: string[];
  exclude: string[];
  constraints: Constraints;
  scholarship?: boolean;
  term: string;
  assumptions: string[];
}

export type Intent = "plan_semester" | "check_eligibility" | "question";

export type TaskType =
  | "audit_progress"
  | "research_courses"
  | "research_policies"
  | "check_eligibility"
  | "check_seats"
  | "build_schedule"
  | "validate_plan"
  | "review_plan"
  | "request_overload_approval"
  | "submit_registration"
  | "export_calendar"
  | "answer_question"
  | "repair_registration"
  | "compose_summary";

export type AgentName =
  | "Intake"
  | "Planner"
  | "Researcher"
  | "Auditor"
  | "Scheduler"
  | "Critic"
  | "Registrar";

export type TaskStatus = "pending" | "running" | "done" | "failed" | "waiting" | "skipped";

export interface Task {
  id: string;
  type: TaskType;
  title: string;
  agent: AgentName;
  dependsOn: string[];
  status: TaskStatus;
  attempts: number;
  note?: string; // last result summary
  params?: Record<string, unknown>;
}

export interface PlanRevision {
  version: number;
  at: string;
  reason: string;
  changes: string[];
}

export interface ScheduledItem {
  code: string;
  title: string;
  credits: number;
  section: Section;
  reason: string;
}

export interface ScheduleOption {
  id: string;
  items: ScheduledItem[];
  credits: number;
  workload: number;
  score: number;
  campusDays: number;
  rationale: string;
}

export interface Candidate {
  code: string;
  title: string;
  credits: number;
  priority: number; // higher = more important
  reason: string;
  category: "required" | "must_include" | "elective" | "gen_ed" | "interest";
  citations: string[];
  eligible?: boolean;
  missing?: string[];
}

export interface ConflictNote {
  id: string;
  topic: string;
  sourceA: string;
  sourceB: string;
  detail: string;
  resolution: string;
}

export interface Issue {
  severity: "error" | "warning" | "info";
  message: string;
  citation?: string;
}

export interface ValidationReport {
  verdict: "pass" | "pass_with_warnings" | "fail";
  issues: Issue[];
  optionId: string;
}

export interface ApprovalRequest {
  id: string;
  kind: "plan_review" | "registration" | "advisor_email";
  title: string;
  description: string;
  taskId: string;
  payload: Record<string, unknown>;
  consequence: "none" | "external"; // external = affects systems outside the app
}

export interface TraceEvent {
  id: string;
  at: string;
  agent: AgentName | "User" | "System";
  type: "thought" | "tool_call" | "tool_result" | "message" | "plan" | "replan" | "decision" | "error" | "approval" | "handoff";
  title: string;
  detail?: string;
  data?: unknown;
  taskId?: string;
}

export interface AgentMessage {
  from: AgentName;
  to: AgentName;
  content: string;
  at: string;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  at: string;
  citations?: string[];
  quickReplies?: string[];
}

export interface Blackboard {
  audit?: {
    earnedCredits: number;
    remainingCore: string[];
    electivesRemaining: number;
    genEdRemaining: string[];
    trackProgress: Record<string, string[]>;
  };
  candidates: Candidate[];
  prereqOverrides: Record<string, string[]>; // course -> extra prereqs (from newer sources)
  cancelledSections: string[];
  liveSeats: Record<string, number>;
  seatDataStale?: boolean;
  policyNotes: { id: string; text: string }[];
  scheduleOptions: ScheduleOption[];
  selectedOptionId?: string;
  validation?: ValidationReport;
  criticFeedback?: string[];
  infeasible?: { reason: string; relaxations: string[] };
  maxCreditsOverride?: number;
  minCreditsOverride?: number;
  avoidPairs: [string, string][];
  criticRounds: number;
  overloadApproved?: boolean;
  registration?: { status: "registered" | "partial" | "failed" | "deferred"; confirmation?: string; results: { section: string; ok: boolean; message: string }[] };
  emails: { to: string; subject: string; body: string; sentAt: string }[];
  ics?: string;
  answer?: string;
}

export interface Settings {
  forceOffline: boolean;
  seatApiFailure: "none" | "transient" | "persistent";
  registrationConflict: boolean;
}

export interface SessionState {
  id: string;
  createdAt: string;
  status: "idle" | "needs_input" | "running" | "awaiting_approval" | "done";
  intent?: Intent;
  goal?: string;
  profile: StudentProfile;
  missing: string[];
  tasks: Task[];
  planVersion: number;
  revisions: PlanRevision[];
  blackboard: Blackboard;
  evidence: Evidence[];
  conflicts: ConflictNote[];
  messages: ChatMessage[];
  trace: TraceEvent[];
  agentMessages: AgentMessage[];
  pendingApproval?: ApprovalRequest;
  settings: Settings;
  stepCount: number;
  llmCalls: number;
}

export type AgentEvent =
  | { type: "user_message"; text: string }
  | { type: "continue" }
  | { type: "approval"; approvalId: string; decision: "approve" | "reject" | "modify"; feedback?: string; optionId?: string; editedBody?: string };
