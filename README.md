# ANVAYA

**Deterministic incident cause analysis for Jira, Rovo, and MCP.**

> Connection. Logical Relationship. Traced.

ANVAYA turns a P1 incident into a ranked, evidence-cited list of likely causes. It reads the context around an incident — deployments, pull requests, feature flags, past incidents, runbooks — scores every candidate with a transparent formula, and shows *why* each one ranked where it did. The same core powers a Jira Custom UI panel, a Rovo agent, and an MCP server.

No external ML. No external LLM calls. No UI component library. Just Forge, TypeScript, React, and deterministic scoring.

---

## Why this matters

During an incident, the answer is usually already in the workspace: a deploy that shipped ten minutes ago, a PR that changed a connection pool, a runbook written after the last outage. The problem is not missing information — it is the time and tab-switching needed to find it.

| Moment | Without ANVAYA | With ANVAYA |
| --- | --- | --- |
| Incident just opened | Responders open Jira, CI, code host, Confluence | Ranked suspects appear in the issue |
| Deciding rollback vs fix-forward | Guess based on the most recent deploy | Scores, confidence, and links to the actual objects |
| Post-incident review | The decision lives in chat | The cause is recorded with its evidence |
| Debugging in an AI client | Copy-paste context manually | Call the same engine as an MCP tool |

The differentiator is **proof, not prose**: every claim links to a source object, the ranking is deterministic, and the agent says "I don't have enough evidence" instead of guessing.

---

## What judges can verify

- **Live panel:** an Incident issue with a change timeline, top-five suspects, score bars, confidence badges, and evidence links.
- **Rovo agent:** `ANVAYA` answers `What caused MOBL-58?`, `Show me the timeline for MOBL-58`, and `Any similar incidents to MOBL-58?` with citations.
- **MCP server:** three read-only tools exposed through `rovo:mcp`, with a documented JSON schema and OAuth flow.
- **Tests:** 40 passing Node tests covering ranking, abstention, providers, Rovo formatting, and MCP JSON.
- **Fallback:** Teamwork Graph first, Jira REST when the graph is unavailable — verified in `forge logs`.

---

## Try it out — current verified demo

| Item | Value |
| --- | --- |
| Demo site | `https://one-atlas-ghiq.atlassian.net` |
| Seeded incident | `MOBL-58` — *Checkout API returns 500 after payments deploy* |
| Service label | `checkout` |
| Provider seen in the demo | **Jira REST Fallback** |
| Rovo agent | Select the **blue ANVAYA** agent in the agent picker |

Prompts to try in Rovo:

```text
What caused MOBL-58?
Show me the timeline for MOBL-58
Any similar incidents to MOBL-58?
```

Install link template (copy into Devpost after sharing is enabled):

```text
https://developer.atlassian.com/platform/forge/install-apps/?appId=ari:cloud:ecosystem::app/d8c3308e-1efc-4c67-ba47-6b87067bbabf&product=jira
```

The app ID is the real registered ID in `manifest.yml`. See **Deploy to production and share** below for the steps to make this link installable by judges.

---

## Architecture

```text
Jira Incident (type = Incident)
        │
        ▼
Custom UI panel  ── invoke('score-resolver') ──►  scoreHandler
                                                    │
                                                    ├─ read incident (Jira REST v3)
                                                    ├─ getCandidates()
                                                    │     ├─ TeamworkGraphProvider  (primary, GraphQL)
                                                    │     ├─ JiraRestProvider       (fallback, JQL + links + comments)
                                                    │     └─ Confluence REST        (legacy panel provider)
                                                    ├─ cause-ranking engine
                                                    └─ top 5 + abstention
                                                              │
                          ┌───────────────────────────────────┼───────────────────────────────────┐
                          ▼                                   ▼                                   ▼
                  Jira issue panel                    Rovo agent actions                   MCP tools (strict JSON)
```

One resolver result shape feeds all three surfaces:

```json
{
  "incident": { "key": "MOBL-58", "summary": "...", "created": "...", "labels": ["checkout"], "service": "checkout" },
  "ranked": [{
    "id": "pastIncident:MOBL-59",
    "type": "pastIncident",
    "timestamp": "2026-06-01T11:42:00.000Z",
    "summary": "Checkout timeout on payment step",
    "url": "https://.../browse/MOBL-59",
    "score": 0.71,
    "confidence": "High",
    "metadata": { "resolution": "Done", "labels": ["checkout"] }
  }],
  "provider": "jira-rest",
  "errors": [],
  "abstain": false
}
```

---

## Scoring engine

The resolver, Rovo actions, and MCP tools use `src/cause-ranking/engine.ts`:

```text
score(c) = w_type(c) × (
    0.40 × exp(-dt / τ_type)
  + 0.30 × (1 / (1 + d))
  + 0.20 × sim(c)
  + 0.10 × risk(c)
)
```

| Term | Meaning |
| --- | --- |
| `dt` | Absolute hours between candidate and incident timestamps |
| `τ_type` | Deployment 6h · Pull request 24h · Feature flag 12h · Past incident 48h · Runbook 72h |
| `d` | Graph hops: `0` same service, `1` linked service, `2` otherwise |
| `sim(c)` | BM25 text similarity + Jaccard overlap of shared labels, clamped to `0..1` |
| `risk(c)` | Production `+0.3`, large change `+0.2`, few reviewers `+0.2`, after-hours `+0.1`, failed build `+0.2` |
| `w_type` | Deployment `1.0` · Pull request `0.9` · Past incident `0.8` · Feature flag `0.7` · Runbook `0.5` |

`rankCauses()` abstains when the top score is below `0.35` or there are fewer than two evidence objects. `scoreHandler` also reports `abstain: true` when no candidates are returned. The panel and agent then show the closest possibilities without claiming a cause.

A separate, older seven-signal scorer in `src/scoring/engine.ts` still backs the creation trigger and `getScoreData` helper. It uses BM25, Jaccard, recency, project/service matches, source authority, and severity with weights that sum to `1.0`. Both engines are pure and deterministic.

---

## Provider layer

`getCandidates(incidentKey, serviceName, context)` returns a standardised `Candidate` contract:

```ts
{
  id, type, timestamp, summary, description, linkedService, url,
  metadata: { environment?, prSize?, reviewerCount?, isAfterHours?, buildStatus?, resolution?, labels? }
}
```

| Provider | Role | Notes |
| --- | --- | --- |
| `TeamworkGraphProvider` | Primary | Persisted `customQuery` via GraphQL. Selects commits, merged PRs, deployments, changed feature flags, past Jira incidents, and Confluence runbooks. Change artefacts are limited to 48 hours. |
| `JiraRestProvider` | Fallback | JQL `labels in (serviceName) OR component = serviceName`, issue links, recent comments, deployment custom fields. Skips the current incident. |
| `Confluence REST` | Legacy panel fallback | CQL page search for the older `getScoreData` path. |

The router always tries Teamwork Graph first; empty results, GraphQL errors, missing keys, and 5-second timeouts fall back to Jira. Provider choice and reason are logged. Missing Teamwork Graph scopes fail closed — results are simply empty, never leaked.

Commits have no dedicated `Candidate.type`, so they are returned as `pullRequest` with `metadata.kind = 'commit'`.

---

## Forge modules

| Module | Key | Purpose |
| --- | --- | --- |
| `jira:issuePanel` | `anvaya-root-cause-panel` | Custom UI panel, shown only on `Incident` issues |
| `action` | `get-blast-radius`, `get-deployment-context`, `get-similar-incidents` | Rovo actions (manifest key is `action`, documented as *rovo:action*) |
| `rovo:agent` | `anvaya-agent` | Agent named **ANVAYA**, wired to the three actions |
| `rovo:mcp` | `anvaya-mcp` | Exposes the same three actions as MCP tools |
| `function` | 5 handlers | Panel resolver, trigger, and three action handlers |
| `trigger` | `anvaya-highest-incident-created` | `avi:jira:created:issue`, filtered to Incident + Highest |

Naming details that matter:

- Forge's YAML key for the Rovo action module is `action`; the docs page is named `rovo-action`.
- The full Jira creation event is `avi:jira:created:issue`.
- The trigger expression is null-safe: `issueType?.name == 'Incident' && priority?.name == 'Highest'`.
- The **panel** renders on every `Incident` regardless of priority. Only the optional precompute **trigger** is gated to `Highest`.

---

## Custom UI panel

`static/src/App.tsx` calls:

```ts
const result = await invoke('score-resolver', { issueKey });
```

It reads the issue key from `view.getContext()` and falls back to `INC-101` outside a Jira host. Exported components live in `static/src/components.tsx`:

- `Header` — `ANVAYA / Incident Cause Analysis`, incident key, service, provider badge
- `Timeline` — single-row, colour-coded strip with relative times
- `SuspectList` / `SuspectItem` — rank, type emoji, two-line summary, score bar, confidence badge, evidence link
- `LoadingState` — three-row CSS shimmer
- `EmptyState` — actionable "No incident context found" message
- `ErrorBanner` — first provider error
- `AbstentionBanner` — "Insufficient evidence to determine a likely cause."
- `RetryButton` — re-invoke the resolver

Styling uses inline styles plus one CSS file with `--anvaya-*` custom properties, dark-mode defaults, `system-ui` font, and a 600px max height with internal scrolling.

> Forge issue panels are opt-in. If the panel is hidden, use the Jira Apps / issue panel menu to add **ANVAYA**, or enable it via the issue property for the panel module.

---

## Rovo agent

The agent is named **ANVAYA** and uses only the three actions — it never invents a source.

| Question | Action | Response |
| --- | --- | --- |
| `What caused INC-101?` | `get-blast-radius` | Ranked suspects with score, confidence, timing, and markdown links |
| `Show me the timeline for INC-101` | `get-deployment-context` | Chronological changes with relative times and links |
| `Any similar incidents to INC-101?` | `get-similar-incidents` | Past incidents with resolutions and links |

Abstention, sources, and confidence are stated explicitly. The agent prompt forbids inventing issue keys, summaries, scores, resolutions, or URLs.

---

## MCP server

`src/mcp/tools.ts` exposes the same logic as strict JSON. `src/mcp/schema.md` is the full external-client reference.

| External tool name | Manifest action key | Output |
| --- | --- | --- |
| `get_blast_radius` | `get-blast-radius` | Top-five ranked suspects, or `candidates` when abstaining |
| `get_deployment_context` | `get-deployment-context` | Chronological changes with `timeBeforeIncident` |
| `get_similar_incidents` | `get-similar-incidents` | Past incidents with `resolution` and `similarity` |

Every response includes `success`, `incidentKey`, `service`, `provider`, `data`, `abstain`, and `citations`. Errors return `{ "success": false, "error": "..." }`.

Endpoint:

```text
https://mcp.atlassian.com/forge/d8c3308e-1efc-4c67-ba47-6b87067bbabf
```

An admin enables exposure in **Atlassian Administration → Sites → one-atlas-ghiq.atlassian.net → Connected apps → ANVAYA (Jira) → Enable tools**. The client then completes an OAuth 2.1 consent flow.

---

## Verification

| Check | Status |
| --- | --- |
| `npm run typecheck` | ✅ pass |
| `npm test` | ✅ 40/40 tests pass |
| `npm run build` | ✅ backend typecheck + Custom UI bundle |
| `forge lint` | ✅ no issues |
| `forge version list` | ✅ major version 2, 5 functions, 3 actions, agent, MCP, trigger, license `false` |
| `forge install list` | ✅ development install on Jira and Confluence, up to date |
| Manual panel check | ✅ `MOBL-58` shows timeline, ranked suspects, score bars, and evidence links |
| Manual Rovo check | ✅ blue ANVAYA answered all three prompts with citations |
| `forge logs` | ✅ resolver invoked with `issueKey=MOBL-58`; Jira fallback returned candidates |
| External MCP client | ⚠ admin exposure enabled; external client test still pending |
| Teamwork Graph path | ⚠ query key not configured in this demo, so Jira fallback was exercised |
| Accuracy scorecard | ⚠ not measured yet; see Known limitations |

Run the checks yourself:

```powershell
cd D:\extrafiles\anvaya
npm install
npm --prefix static install
npm run typecheck
npm test
npm run build
forge lint
```

---

## Local setup

Requirements: a Node version supported by the current Forge CLI (`22.23.4+`, `24.22.1+`, or `26.12.1+`) and the Forge CLI (`npm install -g @forge/cli@latest`). The deployed runtime is `nodejs24.x`.

```bash
forge login
npm install
npm --prefix static install
npm run build
forge deploy
forge install
```

For hot reload:

```bash
npm --prefix static run build
forge tunnel
```

Keep the tunnel in its own terminal and refresh the Jira issue. If you see `Forge proxy authorization expired`, stop and restart the tunnel — that is a stale tunnel token, not an app error.

### Environment variables

```bash
forge variables set --environment development ANVAYA_SITE_URL https://one-atlas-ghiq.atlassian.net
forge variables set --environment development ANVAYA_TWG_SERVICE_QUERY_KEY <saved-query-key>
forge variables set --environment development ANVAYA_TWG_QUERY_KEY <saved-query-key>
forge deploy
```

- `ANVAYA_TWG_SERVICE_QUERY_KEY` — primary incident-context provider.
- `ANVAYA_TWG_QUERY_KEY` — legacy panel provider.
- `ANVAYA_SITE_URL` — base URL for generated evidence links.

Register a persisted Cypher query in the [Teamwork Graph Query Builder](https://teamwork-graph.atlassian.com/query-builder) before setting the keys. The projection should expose the fields listed in `src/providers/teamwork-graph.ts`.

---

## Deploy to production and share

The manifest has **no licensing block** (`forge version list` reports `License: false`), which is required for a shareable dev app.

```powershell
cd D:\extrafiles\anvaya
forge deploy -e production
forge install -e production
```

Then:

1. Open [Developer Console → My apps](https://developer.atlassian.com/console/myapps/).
2. Select ANVAYA → **Distribution**.
3. Change **Sharing status** from *Private* to **Sharing**.
4. Copy the **Installation URL**.
5. Test it in an incognito window on a fresh site.
6. Save it in `INSTALL_LINK.txt` and paste it into the Devpost **Try it out** field.

Do **not** choose Marketplace listing for Codegeist — sharing is sufficient, and Marketplace review takes days.

---

## Project structure

```text
anvaya/
├── manifest.yml                  Forge modules, scopes, trigger
├── package.json                  Backend scripts and dependencies
├── tsconfig.json
├── README.md
├── src/
│   ├── index.tsx                 Forge functions: resolver, trigger, action exports
│   ├── scoring/                  Legacy seven-signal panel scorer + tests
│   ├── cause-ranking/            Primary cause-ranking formula + 5 seeded incidents + tests
│   ├── providers/                Teamwork Graph, Jira REST, Confluence REST, router, tests
│   ├── resolvers/                score-resolver, graph query, confirm cause
│   ├── rovo/                     Rovo actions, tool definitions, formatter tests
│   ├── mcp/                      MCP JSON tools, schema.md, tests
│   └── utils/                    BM25, Jaccard, formatters
├── static/
│   ├── src/                      React Custom UI (App, components, types, styles)
│   ├── public/index.html
│   ├── build.mjs                 esbuild build script
│   ├── build/                    Generated Custom UI bundle (resource `main`)
│   └── package.json
└── devpost/
    ├── writeup.md
    └── video-script.md
```

---

## Known limitations

We state these plainly rather than overclaiming:

- The verified demo used the **Jira REST fallback**. Teamwork Graph needs a saved query key and admin-granted object scopes to return commits, deploys, and flags.
- No measured accuracy scorecard exists yet. The 40 tests prove determinism and correctness of components, not ranking accuracy against a labelled dataset.
- The current Custom UI does not expose a confirm-cause button. A `confirmCause` resolver exists, but wiring it into the panel is next-step work.
- External MCP exposure is enabled, but an external client (Claude/Cursor) has not yet been run against the endpoint in this repo's verification.
- Demo candidates are synthetic Jira issues created minutes apart, so scores can tie. That is a data limitation, not an engine defect.
- Teamwork Graph and `rovo:mcp` are preview features; schemas may change.

---

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| Panel not visible | Issue type must be exactly `Incident`; add ANVAYA from the Apps / issue panel menu |
| Blank panel | Check `static/build/index.html`, `index.js`, and `index.css` exist after `npm run build` |
| `invoke` returns undefined | Confirm the manifest function and `invoke('score-resolver', ...)` names match |
| Provider badge says Jira REST Fallback | Expected when the Teamwork Graph query key is unset or scopes were not granted |
| `Forge proxy authorization expired` in tunnel | Stop and restart `forge tunnel`; refresh the issue |
| Rovo used built-in Jira search instead of ANVAYA | Select the **blue ANVAYA** agent in the agent picker |
| Panel appears on any Incident | Correct — the panel is display-conditioned on `Incident` only. The optional precompute trigger is the part filtered to Highest priority |
| Rovo agent not visible after install | It may take 2–3 minutes to appear in chat after installation |
| Install link says "App not found" | Developer Console → Distribution → Sharing status must be **Sharing** |

---

## Prize alignment

| Target | Why ANVAYA fits |
| --- | --- |
| Apps for Software Teams | Solves a concrete on-call problem with a working product, not a concept |
| Best Agents — Rovo | Agent cites sources, abstains, and uses three real actions |
| Best app with Atlassian MCP | Three read-only tools, strict JSON, documented OAuth and schema |
| Best Teamwork Graph integration | The graph provider is the primary data path, with REST only as fallback |

The demo video script is in `devpost/video-script.md`; the longer narrative is in `devpost/writeup.md`.

---

## Design notes

ANVAYA is decision support, not an oracle. It says *likely cause*, never *the cause*. Every score has a breakdown and every claim has a citation. If evidence is thin, it abstains. Providers fail independently, the ranking is deterministic, and the same resolver result is rendered as a panel, a chat answer, or a JSON tool response.

> We do not promise magic. We promise proof.
