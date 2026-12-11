# CoursePilot ✈︎ — an agentic AI course planner

CoursePilot is a **multi-agent, retrieval-augmented, tool-using AI application** that plans a university
student's semester end to end. It understands the student's goal, asks for missing information, retrieves the
relevant academic policies and catalog data, builds a dependency-aware task plan, calls tools (degree audit,
prerequisite checker, live seat API, constraint solver, calculator, calendar export, registrar), lets an
independent Critic agent verify the result, and **asks for explicit approval before any action with external
consequences** (registering for classes, e-mailing an advisor). It re-plans when requirements change, when tools
fail, or when sources disagree.

> Built for *THA 3 – Design and Development of an Agentic AI Application*.
> 🌐 Live deployment: **https://coursenav-six.vercel.app**
> 📄 Full technical report: [`docs/CoursePilot_Technical_Report.pdf`](docs/CoursePilot_Technical_Report.pdf)
> All university data (Northbridge Institute of Technology) is **synthetic**. No real registration happens.

![CoursePilot plan review](docs/screenshots/02-plan-review.png)

---

## Highlights (mapped to the assignment requirements)

| Requirement | Where / how |
|---|---|
| **1. Requirement understanding** | `Intake` agent (`lib/agents/intake.ts`): Claude structured-output extraction merged with a rule-based parser; detects intent, missing fields (program, completed courses, credits, GPA when an overload is requested), records assumptions, asks clarifying questions, and reports *which fields changed* on every new message. |
| **2. RAG** | `lib/rag` – 70 chunks (33 sections from 6 policy/program/addendum/advising documents + 37 catalog entries), Okapi BM25 with query expansion and course-code boosting, relevance threshold (refuses when nothing relevant), citations `[POL-2]`, conflict detection between the catalog and a newer addendum, Critic grounding check (citations exist, are lexically supported, course codes are real). |
| **3. Multi-agent (7 agents)** | Intake, Planner, Researcher, Auditor, Scheduler, Critic, Registrar. Agents have **different tools and permissions**, share a blackboard, send each other hand-off messages, and the Critic can reject the Scheduler's work (feedback loop). |
| **4. Tool calling (10 tools)** | `search_knowledge_base`, `query_course_catalog`, `check_prerequisites`, `degree_progress`, `seat_availability` (live, can fail), `build_schedule` (CSP solver), `calculator` (safe parser), `export_calendar` (.ics), `submit_registration` 🔒, `send_advisor_email` 🔒. With an API key the Researcher runs a real Claude tool-use loop and decides which tools to call. |
| **5. Planning & execution** | Planner decomposes the goal into a task DAG (Claude chooses tasks from a task library; guardrails add mandatory verification/review steps), executes one ready task per step, tracks status, retries, inserts tasks (overload e-mail, registration repair), and performs **dependency-aware invalidation** when requirements change (only affected tasks re-run). |
| **6. Human-in-the-loop** | Plan review (approve / request changes / reject), advisor e-mail approval (editable draft), registration approval, replacement-registration approval, constraint relaxation choices. Tools marked 🔒 are blocked by the engine unless an approval was given. |
| **7. Evaluation** | `npm run eval` runs 13 scripted scenarios (happy path, incomplete info, changing requirements, transient & persistent tool failures, conflicting sources, policy conflicts, infeasible constraints, plan modification, registration race condition, RAG Q&A, out-of-scope question) → [`docs/evaluation/results.md`](docs/evaluation/results.md). |

## Architecture

![Architecture](docs/architecture.svg)

* **Frontend** – Next.js 16 / React 19 / Tailwind 4. Chat + approval cards on the left; live *Plan*, *Agent trace*,
  *Schedule*, *Sources* and *Knowledge base* views on the right so the agentic process is visible.
* **Backend** – a single stateless API route (`app/api/agent/route.ts`). The browser sends the session state and one
  event (`user_message`, `approval`, or `continue`); the engine (`lib/engine.ts`) runs **one Planner-selected task** and
  returns the new state. The client keeps calling `continue` while the status is `running`, which keeps each
  serverless invocation short and makes every step visible.
* **LLM** – Claude via the official `@anthropic-ai/sdk` (model `claude-opus-5-5` by default, low effort for speed,
  server-side refusal fallback enabled). **Every LLM decision has a deterministic fallback**, so the app runs fully
  without an API key ("offline reasoning mode") and evaluations are reproducible.

## Quick start (local)

Requirements: **Node.js 20+** and npm.

```bash
git clone https://github.com/TheIllusion1830/CoursePilot.git
cd CoursePilot
npm install
cp .env.example .env.local      # optional: add ANTHROPIC_API_KEY for LLM reasoning
npm run dev                     # http://localhost:3000
```

Other scripts:

```bash
npm run build && npm start      # production build
npm run lint                    # TypeScript type-check
npm run eval                    # run the 13 evaluation scenarios (offline, deterministic)
EVAL_USE_LLM=1 npm run eval     # same scenarios with Claude (needs ANTHROPIC_API_KEY)
```

### Environment variables

| Variable | Required | Default | Purpose |
|---|---|---|---|
| `ANTHROPIC_API_KEY` | no | – | Enables Claude for intake extraction, plan decomposition, tool-using research/Q&A, trade-off explanations, e-mail drafting and summaries. Without it the agents use deterministic reasoning. |
| `COURSEPILOT_MODEL` | no | `claude-opus-5-5` | Claude model id. |
| `COURSEPILOT_EFFORT` | no | `low` | `low`/`medium`/`high` – higher is slower per step. |

## Deploy to Vercel

1. Push this repository to GitHub (already done) and go to <https://vercel.com/new>.
2. **Import** the `CoursePilot` repository. Framework preset: **Next.js** (auto-detected). No build settings to change.
3. (Optional) In *Settings → Environment Variables* add `ANTHROPIC_API_KEY` to switch from offline reasoning to Claude.
4. Click **Deploy**. The app is fully serverless; there is no database to provision. Session state lives in the browser
   (`localStorage`).

The API route declares `maxDuration = 60` seconds; each request runs a single task, so steps stay well within limits.

## Reproducing the demonstrations

Open the app and pick a scenario from **"Try a demo scenario"** (or the ▶ dropdown under the chat box). Demo
scenarios automatically set the failure-injection switches (also available under ⚙︎ *Settings*).

| Demo | What to watch |
|---|---|
| Full semester plan | Plan tab: 11-task DAG executing; Sources tab: catalog-vs-addendum conflicts; approval cards; .ics download |
| Incomplete request | Intake asks for program / completed courses / credits before any planning |
| *(during any plan)* "Actually, I can't do classes before 10am, and please make it 12 credits." | Plan v2: only affected tasks re-open; degree audit is reused |
| Conflicting sources | CS 340: catalog says CS 220 + MATH 220; Nov-2026 addendum adds MATH 210 → newer source wins, cited |
| Overload, GPA 3.0 | Critic rejects 21 credits [POL-2] → Planner caps at 18 and re-plans |
| Overload, GPA 3.6 | Advisor e-mail drafted → you approve/edit → (simulated) approval → registration |
| Impossible constraints | Solver proves infeasibility, analyses which relaxation would work, asks you |
| Registrar outage / Flaky API | Retries with back-off, graceful fallback to catalog snapshot, registration deferred (never faked) |
| Section fills up | Registration partially fails → Scheduler finds replacement → new approval |
| Policy question / Out-of-scope question | Cited answer vs. refusal to guess |

## Project structure

```
app/                     Next.js app router (page + API routes)
  api/agent/route.ts     stateless agent endpoint (POST event → new state)
  api/kb/route.ts        knowledge-base browser endpoint
components/              UI (chat, approval cards, plan graph, trace, schedule grid, sources)
lib/
  engine.ts              orchestration: event handling, task execution, approvals, adaptive re-planning
  agents/                intake, planner, researcher, auditor, scheduler, critic, registrar
  tools/                 tool registry (+ permissions/approval gate), CSP schedule solver, safe calculator
  rag/                   chunking + BM25 retrieval
  kb/                    synthetic knowledge base: courses, programs, policy documents
  llm.ts                 Claude client: structured outputs, tool-use loop, fallbacks
scripts/run-eval.ts      scenario-based evaluation harness
docs/                    report (PDF), architecture diagram, screenshots, evaluation results
```

## Limitations (short version)

* Synthetic knowledge base for a fictional university; registrar, seat API and advisor are simulated.
* Lexical (BM25) retrieval – robust and explainable for this corpus, but no semantic matching of paraphrases.
* The rule-based fallback parser covers common phrasings only; with an API key Claude handles open-ended language.
* Session state is stored client-side (no accounts, no multi-device sync).

See the report for the full discussion and future work.

## Acknowledgements

* [Anthropic Claude API](https://docs.anthropic.com) and the `@anthropic-ai/sdk` TypeScript SDK (LLM reasoning, tool use, structured outputs).
* [Next.js](https://nextjs.org), [React](https://react.dev), [Tailwind CSS](https://tailwindcss.com) – application framework and styling.
* [Playwright](https://playwright.dev) – screenshots and PDF rendering of the report.
* Okapi BM25 ranking function (Robertson & Zaragoza, *The Probabilistic Relevance Framework: BM25 and Beyond*, 2009).
* All course, policy and student data were written for this project and are fictional.
