"use client";
import React, { useEffect, useRef, useState } from "react";
import type { AgentEvent, ApprovalRequest, ScheduleOption, SessionState, ValidationReport } from "@/lib/types";
import Markdown from "./Markdown";
import type { DemoScenario } from "./meta";

const daysStr = (d: string[]) => (d.length ? d.join("") : "Online");

export default function ChatPanel(props: {
  state: SessionState | null;
  busy: boolean;
  error: string | null;
  onSend: (text: string) => void;
  onApproval: (ev: AgentEvent) => void;
  onCite: (id: string) => void;
  demos: DemoScenario[];
  onDemo: (i: number) => void;
  followUps: string[];
}) {
  const { state, busy, error, onSend, onApproval, onCite, demos, onDemo, followUps } = props;
  const [text, setText] = useState("");
  const bottom = useRef<HTMLDivElement>(null);
  useEffect(() => { bottom.current?.scrollIntoView({ behavior: "smooth" }); }, [state?.messages.length, state?.pendingApproval?.id, busy]);

  const submit = (t?: string) => {
    const v = (t ?? text).trim();
    if (!v || busy) return;
    onSend(v);
    setText("");
  };
  const lastAssistant = state ? [...state.messages].reverse().find((m) => m.role === "assistant") : undefined;
  const quick = state?.status === "needs_input" || state?.status === "done" ? lastAssistant?.quickReplies ?? [] : [];
  const current = state?.tasks.find((t) => t.status === "running");

  return (
    <>
      <div className="scroll-thin min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-4">
        {!state && (
          <div className="rounded-xl border border-dashed border-slate-300 p-4 text-sm text-slate-600">
            <div className="mb-1 font-semibold text-slate-800">👋 Hi! I'm CoursePilot.</div>
            Tell me about your degree, the courses you&apos;ve completed and what you want next semester — or ask a policy question. Pick a demo on the right (or below) to see the agents at work.
            <div className="mt-3 flex flex-wrap gap-1.5">
              {demos.slice(0, 6).map((d, i) => (
                <button key={d.label} onClick={() => onDemo(i)} className="rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-xs text-indigo-700 hover:bg-indigo-100">{d.label}</button>
              ))}
            </div>
          </div>
        )}
        {state?.messages.map((m) => (
          <div key={m.id} className={`fade-in flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
            <div className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-[13.5px] shadow-sm ${m.role === "user" ? "bg-indigo-600 text-white" : "border border-slate-200 bg-white"}`}>
              {m.role === "assistant" ? <Markdown text={m.content} onCite={onCite} /> : <div className="whitespace-pre-wrap">{m.content}</div>}
            </div>
          </div>
        ))}
        {state?.pendingApproval && !busy && <ApprovalCard key={state.pendingApproval.id} ap={state.pendingApproval} onApproval={onApproval} />}
        {busy && (
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <span className="inline-block h-2 w-2 animate-pulse rounded-full bg-indigo-500" />
            {current ? <>Working: <b>{current.title}</b> ({current.agent})</> : "Thinking…"}
          </div>
        )}
        {error && <div className="rounded-lg border border-rose-200 bg-rose-50 p-2 text-xs text-rose-700">Error: {error}</div>}
        <div ref={bottom} />
      </div>
      <div className="border-t border-slate-200 p-3">
        {quick.length > 0 && !busy && (
          <div className="mb-2 flex flex-wrap gap-1.5">
            {quick.map((q) => (
              <button key={q} onClick={() => submit(q)} className="rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-xs text-indigo-700 hover:bg-indigo-100">{q}</button>
            ))}
          </div>
        )}
        {state && state.intent === "plan_semester" && !busy && (
          <div className="mb-2 flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-slate-400">Try:</span>
            {followUps.map((q) => (
              <button key={q} onClick={() => setText(q)} className="rounded-full border border-slate-200 px-2 py-0.5 text-[11px] text-slate-600 hover:bg-slate-50">{q}</button>
            ))}
          </div>
        )}
        <div className="flex gap-2">
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); submit(); } }}
            rows={2}
            placeholder={state?.status === "awaiting_approval" ? "Describe a change to the plan, or ask a question…" : "Describe your goal, answer a question, or change a requirement…"}
            className="min-h-[44px] flex-1 resize-none rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100"
          />
          <button onClick={() => submit()} disabled={busy || !text.trim()} className="rounded-xl bg-indigo-600 px-4 text-sm font-semibold text-white disabled:opacity-40">Send</button>
        </div>
        <div className="mt-1.5 flex items-center gap-2">
          <select className="rounded border border-slate-200 px-1.5 py-0.5 text-[11px] text-slate-600" value="" onChange={(e) => e.target.value !== "" && onDemo(Number(e.target.value))} disabled={busy}>
            <option value="">▶ Run a demo scenario…</option>
            {demos.map((d, i) => <option key={d.label} value={i}>{d.label} — {d.hint}</option>)}
          </select>
          <span className="text-[11px] text-slate-400">Data is synthetic; no real registration happens.</span>
        </div>
      </div>
    </>
  );
}

function ApprovalCard({ ap, onApproval }: { ap: ApprovalRequest; onApproval: (ev: AgentEvent) => void }) {
  const [feedback, setFeedback] = useState("");
  const [mode, setMode] = useState<"none" | "modify">("none");
  const options = (ap.payload.options as ScheduleOption[] | undefined) ?? [];
  const validation = ap.payload.validation as ValidationReport | undefined;
  const [opt, setOpt] = useState(options[0]?.id);
  const [body, setBody] = useState((ap.payload.body as string) ?? "");
  const external = ap.consequence === "external";

  return (
    <div className={`fade-in rounded-2xl border-2 p-4 shadow ${external ? "border-amber-300 bg-amber-50/60" : "border-indigo-300 bg-indigo-50/50"}`}>
      <div className="flex items-center gap-2">
        <span className="text-lg">{external ? "⚠️" : "📝"}</span>
        <div className="font-semibold">{ap.title}</div>
        <span className={`ml-auto rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${external ? "bg-amber-200 text-amber-900" : "bg-indigo-200 text-indigo-900"}`}>{external ? "External action · approval required" : "Your review"}</span>
      </div>
      <p className="mt-1 text-[12.5px] text-slate-600">{ap.description}</p>

      {ap.kind === "plan_review" && (
        <div className="mt-3 space-y-2">
          <div className="flex gap-1">
            {options.map((o, i) => (
              <button key={o.id} onClick={() => setOpt(o.id)} className={`rounded-lg px-2.5 py-1 text-xs font-medium ${opt === o.id ? "bg-indigo-600 text-white" : "border border-slate-300 bg-white"}`}>
                Option {i + 1} · {o.credits} cr
              </button>
            ))}
          </div>
          {options.filter((o) => o.id === opt).map((o) => (
            <div key={o.id} className="rounded-lg border border-slate-200 bg-white p-2">
              <table className="w-full text-[12px]">
                <tbody>
                  {o.items.map((it) => (
                    <tr key={it.section.id} className="border-b border-slate-100 last:border-0">
                      <td className="py-1 pr-2 font-semibold">{it.code}</td>
                      <td className="pr-2">{it.title}</td>
                      <td className="pr-2 text-slate-500">{daysStr(it.section.days)} {it.section.days.length ? `${it.section.start}–${it.section.end}` : ""}</td>
                      <td className="text-right">{it.credits} cr</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="mt-1.5 text-[11.5px] text-slate-600">{o.rationale}</div>
            </div>
          ))}
          {validation && (
            <div className="text-[11.5px]">
              <span className={`font-semibold ${validation.verdict === "pass" ? "text-emerald-700" : validation.verdict === "fail" ? "text-rose-700" : "text-amber-700"}`}>Critic verdict: {validation.verdict.replaceAll("_", " ")}</span>
              {validation.issues.map((i, k) => (
                <div key={k} className="text-slate-600">{i.severity === "error" ? "⛔" : i.severity === "warning" ? "⚠️" : "ℹ️"} {i.message} {i.citation && <span className="font-mono text-emerald-700">[{i.citation}]</span>}</div>
              ))}
            </div>
          )}
        </div>
      )}

      {ap.kind === "registration" && (
        <div className="mt-3 rounded-lg border border-slate-200 bg-white p-2 text-[12px]">
          {((ap.payload.items as { code: string; title: string; section: string; time: string; credits: number }[]) ?? []).map((it) => (
            <div key={it.section} className="flex gap-2 border-b border-slate-100 py-1 last:border-0">
              <b>{it.section}</b><span>{it.code} {it.title}</span><span className="ml-auto text-slate-500">{it.time}</span>
            </div>
          ))}
        </div>
      )}

      {ap.kind === "advisor_email" && (
        <div className="mt-3 space-y-1 text-[12px]">
          <div><b>To:</b> {String(ap.payload.to)} &nbsp; <b>Subject:</b> {String(ap.payload.subject)}</div>
          <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={9} className="w-full rounded-lg border border-slate-300 bg-white p-2 font-mono text-[11.5px]" />
        </div>
      )}

      {mode === "modify" && (
        <textarea value={feedback} onChange={(e) => setFeedback(e.target.value)} rows={2} placeholder='e.g. "no Friday classes", "drop CS 330", "add CS 345", "12 credits"' className="mt-2 w-full rounded-lg border border-slate-300 p-2 text-sm" />
      )}

      <div className="mt-3 flex flex-wrap gap-2">
        <button
          onClick={() => onApproval({ type: "approval", approvalId: ap.id, decision: "approve", optionId: ap.kind === "plan_review" ? opt : undefined, editedBody: ap.kind === "advisor_email" ? body : undefined })}
          className="rounded-lg bg-emerald-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-emerald-700"
        >
          {ap.kind === "plan_review" ? "✓ Approve this option" : ap.kind === "registration" ? "✓ Approve & submit" : "✓ Approve & send"}
        </button>
        {ap.kind !== "advisor_email" && (mode === "modify" ? (
          <button onClick={() => feedback.trim() && onApproval({ type: "approval", approvalId: ap.id, decision: "modify", feedback })} className="rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-semibold text-white">Send changes</button>
        ) : (
          <button onClick={() => setMode("modify")} className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm">✎ Request changes</button>
        ))}
        <button onClick={() => onApproval({ type: "approval", approvalId: ap.id, decision: "reject" })} className="rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-sm text-rose-700">
          {ap.kind === "advisor_email" ? "Don't send" : ap.kind === "registration" ? "Don't register" : "Reject plan"}
        </button>
      </div>
    </div>
  );
}
