"use client";
import React, { useState } from "react";
import type { Day, SessionState } from "@/lib/types";
import { COURSE_COLORS } from "./meta";

const DAYS: Day[] = ["M", "T", "W", "R", "F"];
const DAY_LABEL: Record<Day, string> = { M: "Mon", T: "Tue", W: "Wed", R: "Thu", F: "Fri" };
const START = 8 * 60;
const END = 20 * 60;
const PX = 0.9; // px per minute
const toMin = (t: string) => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };

export default function ScheduleView({ state }: { state: SessionState }) {
  const opts = state.blackboard.scheduleOptions;
  const [picked, setPicked] = useState<string | undefined>(undefined);
  const selId = picked ?? state.blackboard.selectedOptionId ?? opts[0]?.id;
  const opt = opts.find((o) => o.id === selId);
  const reg = state.blackboard.registration;

  if (!opts.length) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
        No schedule yet.{state.blackboard.infeasible && <div className="mt-2 text-rose-700">Solver: {state.blackboard.infeasible.reason}</div>}
      </div>
    );
  }
  const colorOf = (code: string) => COURSE_COLORS[opt!.items.findIndex((i) => i.code === code) % COURSE_COLORS.length];
  const download = () => {
    if (!state.blackboard.ics) return;
    const blob = new Blob([state.blackboard.ics], { type: "text/calendar" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "coursepilot-spring-2027.ics";
    a.click();
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {opts.map((o, i) => (
          <button key={o.id} onClick={() => setPicked(o.id)} className={`rounded-lg px-3 py-1.5 text-sm ${o.id === selId ? "bg-indigo-600 text-white" : "border border-slate-300 bg-white"}`}>
            Option {i + 1} · {o.credits} cr{o.id === state.blackboard.selectedOptionId ? " ✓ approved" : ""}
          </button>
        ))}
        <div className="ml-auto flex items-center gap-2">
          {reg && <span className={`rounded-full px-2 py-1 text-xs font-semibold ${reg.status === "registered" ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"}`}>Registration: {reg.status}{reg.confirmation ? ` · ${reg.confirmation}` : ""}</span>}
          <button onClick={download} disabled={!state.blackboard.ics} className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm disabled:opacity-40">⬇ Download .ics</button>
        </div>
      </div>
      {opt && (
        <>
          <div className="text-sm text-slate-600">{opt.rationale}</div>
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white p-3">
            <div className="grid min-w-[640px]" style={{ gridTemplateColumns: "48px repeat(5, 1fr)" }}>
              <div />
              {DAYS.map((d) => <div key={d} className="pb-1 text-center text-xs font-semibold text-slate-600">{DAY_LABEL[d]}</div>)}
              <div className="relative" style={{ height: (END - START) * PX }}>
                {Array.from({ length: (END - START) / 60 + 1 }, (_, i) => (
                  <div key={i} className="absolute right-1 -translate-y-1/2 text-[10px] text-slate-400" style={{ top: i * 60 * PX }}>{8 + i}:00</div>
                ))}
              </div>
              {DAYS.map((d) => (
                <div key={d} className="relative border-l border-slate-100" style={{ height: (END - START) * PX }}>
                  {Array.from({ length: (END - START) / 60 }, (_, i) => <div key={i} className="absolute w-full border-t border-slate-100" style={{ top: i * 60 * PX }} />)}
                  {state.profile.constraints.daysOff.includes(d) && <div className="absolute inset-0 bg-[repeating-linear-gradient(45deg,#f1f5f9,#f1f5f9_6px,#fff_6px,#fff_12px)]" title="Day off" />}
                  {opt.items.filter((i) => i.section.days.includes(d)).map((i) => {
                    const top = (toMin(i.section.start) - START) * PX;
                    const h = (toMin(i.section.end) - toMin(i.section.start)) * PX;
                    const failed = reg?.results.find((r) => r.section === i.section.id && !r.ok);
                    return (
                      <div key={i.section.id} className={`absolute left-1 right-1 overflow-hidden rounded-md border-l-4 px-1.5 py-0.5 text-[10.5px] leading-tight shadow-sm ${colorOf(i.code)} ${failed ? "opacity-50 line-through" : ""}`} style={{ top, height: h }} title={`${i.code} ${i.title}\n${i.section.id} · ${i.section.instructor}`}>
                        <div className="font-bold">{i.code}</div>
                        <div>{i.section.start}–{i.section.end}</div>
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
          <table className="w-full overflow-hidden rounded-xl border border-slate-200 bg-white text-[12.5px]">
            <thead className="bg-slate-50 text-left text-slate-500">
              <tr><th className="p-2">Course</th><th>Section</th><th>Time</th><th>Instructor</th><th>Seats (live)</th><th>Why</th></tr>
            </thead>
            <tbody>
              {opt.items.map((i) => (
                <tr key={i.section.id} className="border-t border-slate-100">
                  <td className="p-2"><b>{i.code}</b> {i.title} <span className="text-slate-400">({i.credits} cr)</span></td>
                  <td>{i.section.id}</td>
                  <td>{i.section.days.length ? `${i.section.days.join("")} ${i.section.start}–${i.section.end}` : "Online"}</td>
                  <td>{i.section.instructor}</td>
                  <td>{state.blackboard.liveSeats[i.section.id] ?? `${i.section.seats} (snapshot)`}</td>
                  <td className="pr-2 text-slate-600">{i.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      {state.blackboard.emails.length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-white p-3 text-sm">
          <div className="mb-1 font-semibold">Simulated outbox</div>
          {state.blackboard.emails.map((e, i) => (
            <details key={i}><summary className="cursor-pointer">{e.subject} → {e.to}</summary><pre className="whitespace-pre-wrap text-[11.5px] text-slate-600">{e.body}</pre></details>
          ))}
        </div>
      )}
    </div>
  );
}
