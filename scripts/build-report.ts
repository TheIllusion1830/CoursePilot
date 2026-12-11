/* Builds docs/CoursePilot_Technical_Report.pdf from docs/report/report.html.
 * - Regenerates two execution traces by running the real engine (offline mode)
 * - Pulls evaluation results from docs/evaluation/results.json (run `npm run eval` first)
 * - Renders the HTML to PDF with Playwright/Chromium
 * Usage: npx tsx scripts/build-report.ts      (requires Playwright + Chromium installed)
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { handleEvent } from "../lib/engine";
import { newSession } from "../lib/state";
import type { SessionState, Settings } from "../lib/types";
import { allChunks } from "../lib/rag";
import { TOOLS } from "../lib/tools";

process.env.ANTHROPIC_API_KEY = "";
const ROOT = process.cwd();
const JUNIOR = "I'm a junior Computer Science major. I've completed CS 101, CS 102, CS 210, MATH 120, MATH 130, MATH 150 and ENG 101.";

async function run(steps: (string | { approve: string } | { modify: string })[], settings?: Partial<Settings>) {
  const s = newSession(settings);
  const drive = async () => { let n = 0; while (s.status === "running" && n++ < 80) await handleEvent(s, { type: "continue" }); };
  for (const st of steps) {
    if (typeof st === "string") await handleEvent(s, { type: "user_message", text: st });
    else if ("approve" in st) await handleEvent(s, { type: "approval", approvalId: s.pendingApproval!.id, decision: "approve" });
    else await handleEvent(s, { type: "approval", approvalId: s.pendingApproval!.id, decision: "modify", feedback: st.modify });
    await drive();
  }
  return s;
}

const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function traceLines(s: SessionState, from = 0, max = 200): string {
  const out: string[] = [];
  let prereq = 0;
  const evs = s.trace.slice(from);
  for (let i = 0; i < evs.length && out.length < max; i++) {
    const t = evs[i];
    if (t.type === "tool_result" || (t.type === "message" && t.agent === "User")) continue;
    if (t.type === "thought" && t.agent === "Intake") continue;
    if (t.type === "tool_call" && t.title === "check_prerequisites") { prereq++; if (evs[i + 2]?.title === "check_prerequisites") continue; out.push(`${"Auditor".padEnd(10)} tool_call  check_prerequisites × ${prereq} (one per candidate course)`); prereq = 0; continue; }
    if (t.type === "tool_call" && t.title === "calculator" && evs[i + 2]?.title === "calculator") continue;
    let d = (t.detail ?? "").replace(/\s+/g, " ");
    if (t.type === "tool_call") d = JSON.stringify(t.data ?? {}).slice(0, 95);
    out.push(`${t.agent.padEnd(10)} ${t.type.padEnd(10)} ${t.title}${d ? `  | ${d.slice(0, 120)}` : ""}`);
  }
  return esc(out.join("\n"));
}

async function main() {
  const results = JSON.parse(readFileSync(path.join(ROOT, "docs/evaluation/results.json"), "utf8"));
  const s7 = await run([`${JUNIOR} My GPA is 3.0. I want 21 credits next semester.`]);
  const s3 = await run([`${JUNIOR} I'm interested in security. Plan 15 credits for next semester.`, "Actually, I can't do classes before 10am, and please make it 12 credits."]);
  const idx3 = s3.trace.findIndex((t) => t.agent === "User" && t.detail?.startsWith("Actually"));
  const s5 = await run([`${JUNIOR} Plan 15 credits for Spring 2027.`, { approve: "x" }, { approve: "x" }], { seatApiFailure: "persistent" });
  const seatIdx = s5.trace.findIndex((t) => t.title === "Next: Check live seat availability → Scheduler");
  const regIdx = s5.trace.findIndex((t) => t.title.startsWith("APPROVE: Submit registration"));
  const chunks = allChunks();
  const R = results.results as any[];
  const nPass = R.filter((r) => r.passed).length;
  const nChecks = R.reduce((a, r) => a + r.checks.length, 0);
  const nOk = R.reduce((a, r) => a + r.checks.filter((c: any) => c.ok).length, 0);
  const sum = (k: string) => R.reduce((a, r) => a + r.metrics[k], 0);

  const tpl = readFileSync(path.join(ROOT, "docs/report/report.template.html"), "utf8");
  const evalRows = R.map((r) => `<tr><td>${r.id}</td><td>${esc(r.title)}</td><td>${esc(r.category)}</td><td class="${r.passed ? "ok" : "bad"}">${r.passed ? "PASS" : "FAIL"} (${r.checks.filter((c: any) => c.ok).length}/${r.checks.length})</td><td>${r.metrics.steps}</td><td>${r.metrics.toolCalls}</td><td>${r.metrics.distinctTools}</td><td>${r.metrics.planVersions}</td><td>${r.metrics.agentHandoffs}</td><td>${r.metrics.approvals}</td><td>${r.metrics.conflicts}</td></tr>`).join("\n");
  const evalChecks = R.map((r) => `<div class="chk"><b>${r.id}</b> ${r.checks.map((c: any) => `<span class="${c.ok ? "ok" : "bad"}">${c.ok ? "✓" : "✗"} ${esc(c.name)}</span>`).join(" · ")}</div>`).join("\n");
  const toolRows = TOOLS.map((t) => `<tr><td><code>${t.name}</code>${t.requiresApproval ? " 🔒" : ""}</td><td>${esc(t.description)}</td><td>${t.agents.join(", ")}</td></tr>`).join("\n");

  const html = tpl
    .replaceAll("{{DATE}}", new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }))
    .replaceAll("{{N_CHUNKS}}", String(chunks.length))
    .replaceAll("{{N_CATALOG}}", String(chunks.filter((c) => c.kind === "catalog").length))
    .replaceAll("{{N_DOCCHUNKS}}", String(chunks.filter((c) => c.kind !== "catalog").length))
    .replaceAll("{{EVAL_PASS}}", `${nPass}/${R.length}`)
    .replaceAll("{{EVAL_CHECKS}}", `${nOk}/${nChecks}`)
    .replaceAll("{{TOTAL_TOOLCALLS}}", String(sum("toolCalls")))
    .replaceAll("{{TOTAL_REPLANS}}", String(sum("replans")))
    .replaceAll("{{TOTAL_HANDOFFS}}", String(sum("agentHandoffs")))
    .replaceAll("{{TOTAL_APPROVALS}}", String(sum("approvals")))
    .replace("{{EVAL_ROWS}}", evalRows)
    .replace("{{EVAL_CHECKS_LIST}}", evalChecks)
    .replace("{{TOOL_ROWS}}", toolRows)
    .replace("{{TRACE_S7}}", traceLines(s7, 0, 70))
    .replace("{{TRACE_S3}}", traceLines(s3, idx3, 26))
    .replace("{{TRACE_S5}}", traceLines(s5, seatIdx, 12) + "\n   …\n" + traceLines(s5, regIdx, 8));
  mkdirSync(path.join(ROOT, "docs/report"), { recursive: true });
  const out = path.join(ROOT, "docs/report/report.html");
  writeFileSync(out, html);

  const require = createRequire(import.meta.url);
  const { chromium } = require("playwright");
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.goto("file://" + out, { waitUntil: "load" });
  await page.pdf({
    path: path.join(ROOT, "docs/CoursePilot_Technical_Report.pdf"),
    format: "A4",
    printBackground: true,
    margin: { top: "16mm", bottom: "18mm", left: "15mm", right: "15mm" },
    displayHeaderFooter: true,
    headerTemplate: "<div></div>",
    footerTemplate: '<div style="font-size:8px;width:100%;text-align:center;color:#64748b;font-family:Helvetica">CoursePilot — Technical Report · page <span class="pageNumber"></span> / <span class="totalPages"></span></div>',
  });
  await browser.close();
  console.log("Wrote docs/report/report.html and docs/CoursePilot_Technical_Report.pdf");
}

main();
