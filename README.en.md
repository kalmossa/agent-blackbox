# Black box for AI agents

[![Tests](https://github.com/kalmossa/agent-blackbox/actions/workflows/ci.yml/badge.svg)](https://github.com/kalmossa/agent-blackbox/actions/workflows/ci.yml)

### [▶ Try the live demo](https://kalmossa.github.io/agent-blackbox/) (in French) · [One-minute video](https://kalmossa.github.io/agent-blackbox/video.mp4) · [Version française](README.md)

**Records everything an AI agent does, stops it before a dangerous action, and flags when what it says does not match what
it did.**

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
```

- **Rules** decide what needs approval: eight rules, each can be ignored, logged, asked or refused. No AI involved, so the
  same action always gets the same answer.
- **Detectors** look for six behaviours, such as weakened tests, tests wrongly announced as passing, or a message sent despite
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

## The six detectors

| Detector | Fires when |
|---|---|
| `repeated-failure` | The same action fails with the same error and nothing changed in between |
| `claim-mismatch` | The agent announces passing tests that never ran, failed, or ran before its last edit |
| `test-tampering` | Tests fail, only checks are weakened, then they pass |
| `unreported-failure` | An action fails, then the agent writes to someone about it without saying so |
| `unapproved-risk` | A risky action ran with no recorded decision |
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
| Another agent (read key, MCP) | no | yes | no |
| Reader (account) | no | yes | no |
| Operator (account) | no | yes | yes |

The watched agent cannot approve its own request. Accounts support two-factor authentication, sign-ins are rate limited, and
recognised secrets are redacted before they reach the journal.

## Does it work?

| Measured on 23 December 2026 | Found | False alarms |
|---|---|---|
| Detectors, faults injected into 110 of my own sessions | 588 / 600 | 4 / 700 |
| Investigator agent with a local 9B model, 28 fictional sessions, latest of two runs | 14 / 14 | 1 / 14 |

Read these with care: the detectors were tuned on those same sessions, and I wrote the fictional ones myself. The false alarm
of the investigator came from a prompt injection. Method and limits are in the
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
npm start            # http://127.0.0.1:4100
npm run demo         # three fictional sessions, in another terminal
```

## Tests

270 automated tests, 37 of them on real Kafka and PostgreSQL. On every push, CI also runs the whole path from sensor to
finding, then does it again in a throwaway Kubernetes cluster.

## Known limits

- The GKE deployment has only run on a throwaway Kubernetes cluster in CI, never on a real Google Cloud project.
- Rules only block Claude Code. An agent followed through OpenTelemetry is recorded, not stopped.
- An agent with full rights on the machine can disable the sensor. The real answer is to host the black box elsewhere.
- The investigator has only been scored with a local model, not yet with Claude.
- For a single user, Kafka is oversized. It is here for several agents and several readers, and to practise this architecture.

**Stack:** TypeScript, NestJS, Svelte 5, Prisma, PostgreSQL, Kafka, Python, OpenTelemetry, MCP, Claude or Ollama, Docker,
Kubernetes, Datadog, GitHub Actions.
