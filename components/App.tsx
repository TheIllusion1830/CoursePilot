"use client";
import React, { useCallback, useEffect, useRef, useState } from "react";
import type { AgentEvent, SessionState, Settings } from "@/lib/types";
import { AGENTS, DEMOS, FOLLOW_UPS } from "./meta";
import ChatPanel from "./ChatPanel";
import PlanView from "./PlanView";
import TraceView from "./TraceView";
import ScheduleView from "./ScheduleView";
import SourcesView from "./SourcesView";
import KnowledgeView from "./KnowledgeView";

const STORAGE_KEY = "coursepilot-session-v1";
type Tab = "plan" | "agents" | "schedule" | "sources" | "knowledge";

const DEFAULT_SETTINGS: Settings = { forceOffline: false, seatApiFailure: "none", registrationConflict: false };

export default function App() {
  const [state, setState] = useState<SessionState | null>(null);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("plan");
  const [focusSource, setFocusSource] = useState<string | null>(null);
  const [llm, setLlm] = useState<{ llm: boolean; model: string | null } | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [speed, setSpeed] = useState(450);
  const [resume, setResume] = useState(false);
  const stateRef = useRef<SessionState | null>(null);
  stateRef.current = state;

  useEffect(() => {
    fetch("/api/agent").then((r) => r.json()).then(setLlm).catch(() => setLlm({ llm: false, model: null }));
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const s = JSON.parse(raw) as SessionState;
        setState(s);
        setSettings(s.settings);
        if (s.status === "running") setResume(true);
      }
    } catch { /* ignore */ }
  }, []);

  useEffect(() => {
    if (state) localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }, [state]);

  const post = useCallback(async (s: SessionState | null, event: AgentEvent, st: Settings): Promise<SessionState> => {
    const res = await fetch("/api/agent", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ state: s, event, settings: st }) });
    const json = await res.json();
    if (!res.ok || json.error) throw new Error(json.error ?? `HTTP ${res.status}`);
    return json.state as SessionState;
  }, []);

  const send = useCallback(async (event: AgentEvent, overrideSettings?: Settings, fresh = false) => {
    setBusy(true);
    setError(null);
    const st = overrideSettings ?? settings;
    try {
      let s = await post(fresh ? null : stateRef.current, event, st);
      setState(s);
      let guard = 0;
      while (s.status === "running" && guard++ < 60) {
        await new Promise((r) => setTimeout(r, speed));
        s = await post(s, { type: "continue" }, st);
        setState(s);
      }
    } catch (e: any) {
      setError(e.message ?? String(e));
    } finally {
      setBusy(false);
    }
  }, [post, settings, speed]);

  // resume a run that was interrupted by a page reload
  useEffect(() => {
    if (resume && !busy) { setResume(false); send({ type: "continue" }); }
  }, [resume, busy, send]);

  const reset = () => {
    localStorage.removeItem(STORAGE_KEY);
    setState(null);
    setError(null);
    setTab("plan");
  };

  const runDemo = (i: number) => {
    const d = DEMOS[i];
    const st: Settings = { ...settings, seatApiFailure: d.settings?.seatApiFailure ?? "none", registrationConflict: d.settings?.registrationConflict ?? false };
    setSettings(st);
    setState(null);
    setTab("plan");
    send({ type: "user_message", text: d.text }, st, true);
  };

  const openCite = (id: string) => {
    setFocusSource(id);
    setTab("sources");
  };

  const activeTask = state?.tasks.find((t) => t.status === "running") ?? (busy ? state?.tasks.find((t) => t.status === "pending") : undefined);
  const lastTrace = state?.trace[state.trace.length - 1];
  const activeAgent = busy ? (activeTask?.agent ?? (lastTrace && lastTrace.agent !== "User" && lastTrace.agent !== "System" ? lastTrace.agent : undefined)) : undefined;
  const done = state?.tasks.filter((t) => t.status === "done" || t.status === "skipped").length ?? 0;

  return (
    <div className="flex h-screen flex-col">
      {/* Header */}
      <header className="flex items-center gap-4 border-b border-slate-200 bg-white px-5 py-2.5">
        <div className="flex items-center gap-2">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-600 to-violet-600 text-lg text-white shadow">✈︎</div>
          <div>
            <div className="text-[17px] font-bold leading-tight">CoursePilot</div>
            <div className="text-[11px] text-slate-500">Agentic course planner · Northbridge Institute of Technology <span className="italic">(fictional data)</span></div>
          </div>
        </div>
        <div className="ml-2 hidden items-center gap-1.5 lg:flex">
          {AGENTS.map((a) => (
            <div key={a.name} title={`${a.name}: ${a.role}`} className={`flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium transition ${a.bg} ${a.color} ${activeAgent === a.name ? "agent-active scale-105" : "opacity-60"}`}>
              <span>{a.icon}</span>
              {a.name}
            </div>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-2">
          <span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${llm?.llm && !settings.forceOffline ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200" : "bg-amber-50 text-amber-700 ring-1 ring-amber-200"}`} title={llm?.llm ? `LLM: ${llm.model}` : "No ANTHROPIC_API_KEY configured: agents use deterministic reasoning"}>
            {llm?.llm && !settings.forceOffline ? `LLM: ${llm.model}` : "Offline reasoning mode"}
          </span>
          <div className="relative">
            <button onClick={() => setShowSettings((v) => !v)} className="rounded-lg border border-slate-200 px-3 py-1.5 text-sm hover:bg-slate-50">⚙︎ Settings</button>
            {showSettings && (
              <div className="absolute right-0 z-30 mt-2 w-80 rounded-xl border border-slate-200 bg-white p-4 text-sm shadow-xl">
                <div className="mb-2 font-semibold">Failure injection & mode</div>
                <label className="mb-2 block">
                  <span className="text-slate-600">Live registrar (seat) API</span>
                  <select className="mt-1 w-full rounded border border-slate-300 px-2 py-1" value={settings.seatApiFailure} onChange={(e) => setSettings({ ...settings, seatApiFailure: e.target.value as Settings["seatApiFailure"] })}>
                    <option value="none">Healthy</option>
                    <option value="transient">Fails once (transient 503)</option>
                    <option value="persistent">Down (persistent 503)</option>
                  </select>
                </label>
                <label className="mb-2 flex items-center gap-2"><input type="checkbox" checked={settings.registrationConflict} onChange={(e) => setSettings({ ...settings, registrationConflict: e.target.checked })} /> A section fills up during registration</label>
                <label className="mb-2 flex items-center gap-2"><input type="checkbox" checked={settings.forceOffline} onChange={(e) => setSettings({ ...settings, forceOffline: e.target.checked })} /> Force offline (deterministic) reasoning</label>
                <label className="block">
                  <span className="text-slate-600">Step animation delay: {speed} ms</span>
                  <input type="range" min={0} max={1500} step={50} value={speed} onChange={(e) => setSpeed(Number(e.target.value))} className="w-full" />
                </label>
                <p className="mt-2 text-[11px] text-slate-500">Settings apply to the next request. Demo scenarios set the failure options automatically.</p>
              </div>
            )}
          </div>
          <button onClick={reset} className="rounded-lg border border-slate-200 px-3 py-1.5 text-sm hover:bg-slate-50">↺ New session</button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        {/* Chat */}
        <section className="flex w-full min-w-0 flex-col border-r border-slate-200 bg-white md:w-[44%] xl:w-[40%]">
          <ChatPanel
            state={state}
            busy={busy}
            error={error}
            onSend={(text) => send({ type: "user_message", text })}
            onApproval={(ev) => send(ev)}
            onCite={openCite}
            demos={DEMOS}
            onDemo={runDemo}
            followUps={FOLLOW_UPS}
          />
        </section>

        {/* Agentic process */}
        <section className="hidden min-w-0 flex-1 flex-col md:flex">
          <div className="flex items-center gap-1 border-b border-slate-200 bg-white px-3 pt-2">
            {([
              ["plan", `Plan${state ? ` v${state.planVersion}` : ""}`],
              ["agents", `Agent trace${state ? ` (${state.trace.length})` : ""}`],
              ["schedule", "Schedule"],
              ["sources", `Sources${state ? ` (${state.evidence.length})` : ""}`],
              ["knowledge", "Knowledge base"],
            ] as [Tab, string][]).map(([k, label]) => (
              <button key={k} onClick={() => setTab(k)} className={`rounded-t-lg px-3 py-2 text-sm font-medium ${tab === k ? "border border-b-white border-slate-200 bg-white text-indigo-700" : "text-slate-500 hover:text-slate-800"}`} style={tab === k ? { marginBottom: -1 } : undefined}>
                {label}
              </button>
            ))}
            {state && state.tasks.length > 0 && (
              <div className="ml-auto flex items-center gap-2 pb-1.5 text-xs text-slate-500">
                <div className="h-1.5 w-28 overflow-hidden rounded bg-slate-200"><div className="h-full bg-indigo-500 transition-all" style={{ width: `${(done / state.tasks.length) * 100}%` }} /></div>
                {done}/{state.tasks.length} tasks · {state.status.replace("_", " ")}
              </div>
            )}
          </div>
          <div className="scroll-thin min-h-0 flex-1 overflow-y-auto p-4">
            {!state && <Welcome onDemo={runDemo} />}
            {state && tab === "plan" && <PlanView state={state} />}
            {state && tab === "agents" && <TraceView state={state} />}
            {state && tab === "schedule" && <ScheduleView state={state} />}
            {state && tab === "sources" && <SourcesView state={state} focus={focusSource} />}
            {tab === "knowledge" && <KnowledgeView focus={focusSource} />}
          </div>
        </section>
      </div>
    </div>
  );
}

function Welcome({ onDemo }: { onDemo: (i: number) => void }) {
  return (
    <div className="mx-auto max-w-3xl space-y-5 py-6">
      <div>
        <h1 className="text-2xl font-bold">Plan a semester with a team of AI agents</h1>
        <p className="mt-1 text-slate-600">
          CoursePilot understands your goal, asks for missing details, retrieves policies and catalog data (RAG), plans tasks with dependencies, calls tools
          (degree audit, prerequisite checker, live seat API, constraint solver, calculator, calendar export, registrar), lets a Critic agent verify everything,
          and asks for your approval before anything with real consequences.
        </p>
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {AGENTS.map((a) => (
          <div key={a.name} className={`rounded-xl border p-3 ${a.bg}`}>
            <div className={`text-sm font-semibold ${a.color}`}>{a.icon} {a.name}</div>
            <div className="mt-0.5 text-xs text-slate-600">{a.role}</div>
          </div>
        ))}
      </div>
      <div>
        <div className="mb-2 text-sm font-semibold text-slate-700">Try a demo scenario</div>
        <div className="grid grid-cols-1 gap-2 lg:grid-cols-2">
          {DEMOS.map((d, i) => (
            <button key={d.label} onClick={() => onDemo(i)} className="rounded-xl border border-slate-200 bg-white p-3 text-left hover:border-indigo-300 hover:shadow-sm">
              <div className="text-sm font-semibold">{d.label}</div>
              <div className="text-xs text-slate-500">{d.hint}</div>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
