"use client";
import React from "react";
import type { SessionState, Task } from "@/lib/types";
import { AGENT_MAP } from "./meta";

const STATUS: Record<Task["status"], { icon: string; cls: string; label: string }> = {
  pending: { icon: "○", cls: "text-slate-400", label: "pending" },
  running: { icon: "◉", cls: "text-indigo-600 animate-pulse", label: "running" },
  done: { icon: "✓", cls: "text-emerald-600", label: "done" },
  failed: { icon: "✕", cls: "text-rose-600", label: "failed" },
  waiting: { icon: "⏸", cls: "text-amber-600", label: "waiting for you" },
  skipped: { icon: "⤼", cls: "text-slate-400", label: "skipped" },
};

export default function PlanView({ state }: { state: SessionState }) {
  const p = state.profile;
  const title = (id: string) => state.tasks.find((t) => t.id === id)?.title ?? id;
  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1fr_320px]">
      <div className="space-y-3">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-baseline gap-2">
            <div className="font-semibold">Task graph</div>
            <div className="text-xs text-slate-500">Goal: <i>{state.intent?.replaceAll("_", " ") ?? "—"}</i> · plan v{state.planVersion} · {state.stepCount} steps executed</div>
          </div>
          {!state.tasks.length && <div className="mt-3 text-sm text-slate-500">No plan yet — the Intake agent is gathering the information it needs.</div>}
          <ol className="mt-3 space-y-1.5">
            {state.tasks.map((t, i) => {
              const s = STATUS[t.status];
              const a = AGENT_MAP[t.agent];
              return (
                <li key={t.id} className={`fade-in flex items-start gap-3 rounded-lg border px-3 py-2 ${t.status === "running" ? "border-indigo-300 bg-indigo-50" : t.status === "waiting" ? "border-amber-300 bg-amber-50" : "border-slate-200 bg-white"}`}>
                  <div className={`mt-0.5 w-4 text-center text-base font-bold ${s.cls}`}>{s.icon}</div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[11px] text-slate-400">#{i + 1}</span>
                      <span className="text-sm font-medium">{t.title}</span>
                      <span className={`rounded-full border px-1.5 text-[10.5px] ${a.bg} ${a.color}`}>{a.icon} {t.agent}</span>
                      <span className={`text-[11px] ${s.cls}`}>{s.label}{t.attempts > 1 ? ` · attempt ${t.attempts}` : ""}</span>
                    </div>
                    {t.dependsOn.length > 0 && <div className="text-[11px] text-slate-400">after: {t.dependsOn.map(title).join(", ")}</div>}
                    {t.note && <div className="text-[12px] text-slate-600">{t.note}</div>}
                  </div>
                </li>
              );
            })}
          </ol>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="mb-2 font-semibold">Plan revisions (adaptation history)</div>
          <div className="space-y-2">
            {[...state.revisions].reverse().map((r) => (
              <div key={r.version} className="border-l-2 border-indigo-300 pl-3">
                <div className="text-sm"><b>v{r.version}</b> — {r.reason}</div>
                <div className="text-[11.5px] text-slate-500">{r.changes.slice(0, 12).join(" · ")}</div>
              </div>
            ))}
            {!state.revisions.length && <div className="text-sm text-slate-500">—</div>}
          </div>
        </div>
      </div>
      <div className="space-y-3">
        <div className="rounded-xl border border-slate-200 bg-white p-4 text-sm">
          <div className="mb-2 font-semibold">Student profile <span className="text-xs font-normal text-slate-500">(Intake agent)</span></div>
          <Row k="Program" v={p.program} />
          <Row k="Standing" v={p.standing} />
          <Row k="Completed" v={p.completed === undefined ? undefined : p.completed.length ? p.completed.join(", ") : "none"} />
          <Row k="GPA" v={p.gpa?.toFixed(2)} />
          <Row k="Target credits" v={p.targetCredits?.toString()} />
          <Row k="Interests" v={p.interests.join(", ") || "—"} />
          <Row k="Must include" v={p.mustInclude.join(", ") || "—"} />
          <Row k="Exclude" v={p.exclude.join(", ") || "—"} />
          <Row k="Days off" v={p.constraints.daysOff.join(", ") || "—"} />
          {p.constraints.onlyDays && <Row k="Only days" v={p.constraints.onlyDays.join(", ")} />}
          <Row k="Time window" v={`${p.constraints.noBefore ?? "any"} – ${p.constraints.noAfter ?? "any"}`} />
          {p.scholarship && <Row k="Scholarship" v="Merit scholarship" />}
          {state.missing.length > 0 && <div className="mt-2 rounded bg-amber-50 p-2 text-xs text-amber-800">Missing: {state.missing.join(", ")}</div>}
          {p.assumptions.length > 0 && <div className="mt-2 text-xs text-slate-500">Assumptions: {p.assumptions.join("; ")}</div>}
        </div>
        {state.blackboard.audit && (
          <div className="rounded-xl border border-slate-200 bg-white p-4 text-sm">
            <div className="mb-2 font-semibold">Degree audit <span className="text-xs font-normal text-slate-500">(Auditor)</span></div>
            <Row k="Earned credits" v={String(state.blackboard.audit.earnedCredits)} />
            <Row k="Core left" v={state.blackboard.audit.remainingCore.join(", ") || "none"} />
            <Row k="Electives left" v={String(state.blackboard.audit.electivesRemaining)} />
            <Row k="Gen-ed left" v={state.blackboard.audit.genEdRemaining.join(", ") || "none"} />
          </div>
        )}
        {state.agentMessages.length > 0 && (
          <div className="rounded-xl border border-slate-200 bg-white p-4 text-sm">
            <div className="mb-2 font-semibold">Agent hand-offs</div>
            <div className="space-y-2">
              {state.agentMessages.slice(-8).reverse().map((m, i) => (
                <div key={i} className="text-[12px]">
                  <span className={`font-semibold ${AGENT_MAP[m.from].color}`}>{m.from}</span> → <span className={`font-semibold ${AGENT_MAP[m.to].color}`}>{m.to}</span>
                  <div className="text-slate-600">{m.content}</div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function Row({ k, v }: { k: string; v?: string }) {
  return (
    <div className="flex gap-2 py-0.5 text-[12.5px]">
      <div className="w-28 shrink-0 text-slate-500">{k}</div>
      <div className={v ? "" : "italic text-slate-400"}>{v ?? "unknown"}</div>
    </div>
  );
}
