# CoursePilot evaluation results (offline deterministic mode)

**13/13 scenarios passed — 50/50 checks.**

| ID | Scenario | Category | Result | Steps | Tool calls | Distinct tools | Plan versions | Replans | Hand-offs | Approvals | Conflicts |
|---|---|---|---|---|---|---|---|---|---|---|---|
| S1 | Complete request → plan, approve, register | Happy path | ✅ pass | 12 | 32 | 9 | 1 | 0 | 6 | 2 | 2 |
| S2 | Incomplete request → clarifying questions | Incomplete information | ✅ pass | 11 | 29 | 7 | 1 | 0 | 6 | 2 | 3 |
| S3 | Requirements change mid-plan (time window + credit load) | Changing requirements | ✅ pass | 18 | 43 | 9 | 3 | 2 | 11 | 2 | 3 |
| S4 | Transient registrar outage → retry succeeds | Tool failure | ✅ pass | 14 | 35 | 8 | 2 | 1 | 8 | 2 | 3 |
| S5 | Persistent registrar outage → graceful degradation | Tool failure | ✅ pass | 14 | 37 | 8 | 2 | 1 | 10 | 2 | 2 |
| S6 | Catalog vs addendum conflict (CS 340 prerequisites) | Conflicting information | ✅ pass | 3 | 4 | 3 | 1 | 0 | 1 | 0 | 2 |
| S7 | Overload request with GPA 3.0 → Critic rejects, Planner caps at 18 | Policy conflict | ✅ pass | 14 | 35 | 8 | 2 | 1 | 8 | 2 | 3 |
| S8 | Overload with GPA 3.6 → advisor e-mail approval (HITL) | Human-in-the-loop | ✅ pass | 13 | 34 | 10 | 2 | 1 | 6 | 3 | 2 |
| S9 | Infeasible constraints → explain + ask to relax | Infeasible request | ✅ pass | 13 | 31 | 8 | 2 | 1 | 7 | 2 | 3 |
| S10 | User modifies plan at review (swap a course) | Human-in-the-loop | ✅ pass | 19 | 59 | 8 | 3 | 2 | 12 | 3 | 3 |
| S11 | Section fills during registration → repair with approval | Unexpected situation | ✅ pass | 17 | 36 | 8 | 4 | 3 | 10 | 3 | 3 |
| S12 | Policy question answered from the knowledge base | RAG Q&A | ✅ pass | 1 | 1 | 1 | 1 | 0 | 0 | 0 | 0 |
| S13 | Out-of-scope question → no hallucination | RAG Q&A | ✅ pass | 1 | 1 | 1 | 1 | 0 | 0 | 0 | 0 |

## Checks
### S1 — Complete request → plan, approve, register
- ✅ no clarifying question needed
- ✅ registration confirmed
- ✅ no Friday sections
- ✅ credits within 13-16
- ✅ calendar exported
- ✅ ≥ 5 distinct tools used
- ✅ session done

### S2 — Incomplete request → clarifying questions
- ✅ asked for program, completed courses and credits
- ✅ no plan built before details were known
- ✅ registration NOT submitted after rejection
- ✅ calendar still exported

### S3 — Requirements change mid-plan (time window + credit load)
- ✅ plan revised (≥ 2 versions)
- ✅ degree audit reused (ran once)
- ✅ no section before 10:00
- ✅ credits ≈ 12 (10-13)
- ✅ registered

### S4 — Transient registrar outage → retry succeeds
- ✅ seat API failed then retried
- ✅ live data used (not stale)
- ✅ registered

### S5 — Persistent registrar outage → graceful degradation
- ✅ fell back to catalog snapshot
- ✅ critic flagged stale data
- ✅ registration deferred, not faked
- ✅ user told + retry offered
- ✅ calendar still exported

### S6 — Catalog vs addendum conflict (CS 340 prerequisites)
- ✅ conflict detected
- ✅ newer source applied → not eligible
- ✅ answer cites the addendum
- ✅ short plan (≤ 3 tasks)

### S7 — Overload request with GPA 3.0 → Critic rejects, Planner caps at 18
- ✅ critic rejected first plan
- ✅ final plan ≤ 18 credits
- ✅ student informed with citation
- ✅ registered

### S8 — Overload with GPA 3.6 → advisor e-mail approval (HITL)
- ✅ advisor e-mail required approval
- ✅ e-mail sent only after approval
- ✅ plan > 18 credits
- ✅ registered

### S9 — Infeasible constraints → explain + ask to relax
- ✅ solver reported infeasibility
- ✅ asked user with relaxation options
- ✅ recovered and registered

### S10 — User modifies plan at review (swap a course)
- ✅ CS 230 excluded
- ✅ AI interest recorded
- ✅ plan revised

### S11 — Section fills during registration → repair with approval
- ✅ partial failure detected
- ✅ replacement needed second approval
- ✅ all sections registered in the end

### S12 — Policy question answered from the knowledge base
- ✅ cites POL-7
- ✅ mentions 22 January 2027
- ✅ grounding check passed

### S13 — Out-of-scope question → no hallucination
- ✅ declines to guess
- ✅ no fabricated citation
