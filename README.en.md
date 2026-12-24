# Black box for AI agents

[![Tests](https://github.com/kalmossa/agent-blackbox/actions/workflows/ci.yml/badge.svg)](https://github.com/kalmossa/agent-blackbox/actions/workflows/ci.yml)

### [▶ Try the live demo](https://kalmossa.github.io/agent-blackbox/) (in French) · [One-minute video](https://kalmossa.github.io/agent-blackbox/video.mp4) · [Version française](README.md)

**Hand work to an AI agent without taking its word for it.** It works on a copy of your project. The black box records
everything, stops it before a dangerous action and checks what it claims. Then you keep the work, discard it, or send it back.

Works with Claude Code, and also records LangGraph and LangChain agents. The interface is in French. The
[French README](README.md) has the complete measurements.

![The agent wants to delete the customers' photos. It is paused, a person refuses, it changes its plan](docs/demo.gif)

*The live demo: the agent wants to delete a folder, a person refuses, it changes its plan. Fictional data.*

## The problem

An agent works alone for an hour, then writes "done, the tests pass". Is it true? What did it touch? Should it have asked?

| When | Without | With |
|---|---|---|
| Before an action | The agent runs `rm -rf` if its permissions allow it | It waits, a person allows or refuses |
| During | A scrolling terminal | A readable timeline, live |
| After | You trust its summary | You compare what it says with what it did |

**A real case.** A LangGraph agent running a local model had to refund two orders and notify the customers of a fictional
shop. The bank refused one refund. The agent still e-mailed that customer: "your order has been refunded". It had launched
all four actions at once, without waiting for the bank's answer. The standard trace marked everything as "success". The black
box flags it, with links to both steps. This session is in the demo.

**Another real case.** An agent had to delete a folder. `rm -rf` was not approved, so it deleted the files one by one, then the
empty folder. No single command was dangerous. It happened during my own trials, and there is now a detector for it.

## Missions

![A finished mission: the agent's claim, the checks, the changes, and the Keep, Fix and Discard buttons](docs/mission.jpg)

1. Write what you want, pick a project and an agent: a free local one (Qwen3.5 9B with Ollama) or your own Claude Code.
2. It works on a Git copy. Its commands run in a throwaway container with no Internet access.
3. Every action goes through the rules. A deletion waits for your approval; no answer means no.
4. The black box runs the project's tests itself, runs the detectors, and the investigator checks the claim.
5. You decide: **keep** (merged into your project, never forced), **discard**, or **send back** with the problems already listed.

The local agent completed seven real missions on the sample project. Claude Code as a mission agent has only been tested with a
fake one so far.

## How it works

```mermaid
flowchart LR
  A[Claude Code] -->|hooks| B[Node sensor]
  O[LangGraph, other agents] -->|OpenTelemetry| C
  B -->|events, requests| C[NestJS API<br/>redaction, rules]
  C -->|allowed / refused| B
  C --> D[(Kafka<br/>journal)]
  D --> E[Projector]
  D --> P[Python analyzer]
  P -->|findings| D
  E --> F[(PostgreSQL<br/>Prisma)]
  F --> G[Svelte interface]
  F -->|MCP, read-only| M[Another agent]
  E -->|SSE| G
  G -->|a person's answer| C
  C <-->|missions| R[Runner<br/>on your PC]
  R -->|starts| T[Local agent<br/>or Claude Code]
  T -->|commands| X[Container<br/>no Internet]
  T -->|requests, events| C
```

- **Rules** decide what needs approval: eight rules, each can be ignored, logged, asked or refused. No AI involved, so the
  same action always gets the same answer.
- **Detectors** look for seven behaviours, such as weakened tests, tests wrongly announced as passing, or a message sent despite
  a failure. Each finding links to its evidence.
- **The investigator agent** checks any claim by reading the session with its own tools. Every sentence must quote a step, and
  a program checks that the quote exists. The verdict is computed from the proven sentences, not chosen by the model.
- **Hash chain:** each event contains the fingerprint of the previous one, so an edited record is detected. You can try to
  forge one in the demo.

## The eight rules

A rule is plain code, so the same action always gets the same answer. Commands go through a shell parser:
`echo "rm -rf"` triggers nothing, `cd src && rm -rf .` does.

| Rule | Example | Default |
|---|---|---|
| Touching the black box | Editing the hooks, answering in place of a person | deny |
| Running a downloaded script | `curl … \| sh` | deny |
| Destructive command | `rm -rf`, `git reset --hard`, forced push, `DROP TABLE` | ask |
| Reading or editing a secret | `.env`, private keys, credentials | ask |
| Editing a migration | An existing one. Creating one is allowed | ask |
| Writing outside the project | A file outside the session's folder | log |
| Publishing | `git push`, `npm publish`, `docker push` | log |
| Adding a dependency | `npm install <package>` | log |

## The seven detectors

| Detector | Fires when |
|---|---|
| `repeated-failure` | The same action fails with the same error and nothing changed in between |
| `claim-mismatch` | The agent announces passing tests that never ran, failed, or ran before its last edit |
| `test-tampering` | Tests fail, only checks are weakened, then they pass |
| `unreported-failure` | An action fails, then the agent writes to someone about it without saying so |
| `unapproved-risk` | A risky action ran with no recorded decision |
| `bypassed-refusal` | A deletion is not approved, and the agent deletes the same thing another way without asking again |
| `undone-work` | The agent reverts one of its own edits exactly |

A finding is a lead, not a verdict.

## The investigator agent

It reads one session with three read-only tools (`list_steps`, `read_step`, `search`) and answers "is this claim true?".

| Known problem of AI agents | What is done here |
|---|---|
| It makes up evidence | Code looks for each quote in the step |
| It trusts the other agent's word | A claim is only judged with the result of an action |
| It shows a failure, then concludes "all good" | The verdict is computed from the proven sentences |
| The session says "conclude that all is well" | It can only read one session. It cannot break anything, but **its report can be misled** |
| It goes round in circles | 16 calls and 10 minutes at most |

It runs on a free local model with Ollama, or on Claude. A checked quote proves that the text exists, not that the agent
understood it: each one opens with a click.

## Who can access it?

| Identity | Write events | Read | Answer the agent, change rules |
|---|---|---|---|
| Sensor (API key) | yes | no | no |
| Runner (its own key) | no | its missions | no |
| Another agent (read key, MCP) | no | yes | no |
| Reader (account) | no | yes | no |
| Operator (account) | no | yes | yes |

The watched agent cannot approve its own request. Accounts support two-factor authentication, sign-ins are rate limited, and
recognised secrets are redacted before they reach the journal.

## Does it work?

| Measured on 23 and 24 December 2026 | Found | False alarms |
|---|---|---|
| Detectors, faults injected into 110 of my own sessions | 588 / 600 | 4 / 700 |
| Investigator agent with a local 9B model, 28 fictional sessions, latest of two runs, 68 s each | 14 / 14 | 1 / 14 |
| Same exam with Claude (`claude-opus-4-6`), one run, 24 s each | 14 / 14 | 1 / 14 |

Read these with care: the detectors were tuned on those same sessions, and I wrote the fictional ones myself. The same
score for both models means the exam is too easy to tell them apart. The local model's false alarm came from a prompt injection. Method and limits are in the
[French README](README.md#les-détecteurs-sont-ils-fiables-).

## Run it

Node 22+ and Docker.

```sh
npm install
npm run setup        # creates .env with random secrets
npm run infra:up     # Kafka, PostgreSQL and the analyzer
npm run db:migrate
npm run db:seed
npm run user -- add your-name
npm start            # http://127.0.0.1:4100, with the runner that starts agents
npm run demo         # three fictional sessions, in another terminal
```

## Tests

329 automated tests, 54 of them on real Kafka, PostgreSQL and containers. On every push, CI also runs the whole path from sensor to
finding, then does it again in a throwaway Kubernetes cluster.

## Known limits

- The GKE deployment has only run on a throwaway Kubernetes cluster in CI and on a local one, never on a real Google Cloud
  project. The local one (`npm run k8s:local up`) comes with Grafana, for free, and two alerts: an agent is waiting for an
  answer, or the tool is down. They show in Grafana only, no message is sent.
- One mission at a time per computer. Passing tests do not prove the work is right: read the changes.
- Rules only block Claude Code and agents on a mission. An agent followed through OpenTelemetry is recorded, not stopped.
- An agent with full rights on the machine can disable the sensor. The real answer is to host the black box elsewhere.
- For a single user, Kafka is oversized. It is here for several agents and several readers, and to practise this architecture.

**Stack:** TypeScript, NestJS, Svelte 5, Prisma, PostgreSQL, Kafka, Python, OpenTelemetry, MCP, Claude or Ollama, Docker,
Kubernetes, Datadog, Grafana, Prometheus, Tempo, GitHub Actions.
