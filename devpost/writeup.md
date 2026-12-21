# ANVAYA — writeup

## Inspiration

During an incident, the useful information almost always already exists: a deployment that shipped minutes ago, a PR that changed a connection pool, a similar outage from last quarter, a runbook written afterward. What is missing is the few seconds it takes to find it while under pressure. ANVAYA puts those candidates directly in the Jira issue — ranked, scored, and cited — so the on-call engineer starts from evidence instead of a blank page.

## What it does

1. **Surfaces candidates in context.** A Custom UI panel on `Incident` issues shows a change timeline and up to five likely causes. Each suspect has a score, confidence, timing, and a link to the source object.
2. **Works before you ask.** A trigger on `avi:jira:created:issue` re-checks Incident + Highest priority and precomputes candidates, caching them on the issue. The panel itself renders on any Incident, regardless of priority.
3. **Explains itself.** The ranking is a deterministic weighted formula. The panel shows a score bar and plain-language reasons; Rovo and MCP return the same reasoning as text and JSON.
4. **Admits uncertainty.** When the top score is below `0.35` or there are fewer than two evidence objects, ANVAYA says "Insufficient evidence" instead of inventing a root cause.
5. **Meets people where they are.** One resolver result powers a Jira panel, a Rovo agent with three actions, and an MCP server with three tools.

## How we built it

- **Platform:** Atlassian Forge, `nodejs24.x` runtime.
- **Front end:** Custom UI with React and plain CSS, bundled by esbuild into `static/build`. No UI component library. Theme colours are `--anvaya-*` custom properties with dark-mode defaults.
- **Back end:** TypeScript throughout. A `score-resolver` handler fetches the issue, calls the provider router, scores candidates, and returns the shared result shape.
- **Data:** `TeamworkGraphProvider` runs a persisted GraphQL `customQuery` and degrades to empty on errors, missing keys, or missing scopes. `JiraRestProvider` falls back with JQL on labels/component, issue links, and recent comments. Confluence REST backs the older panel helper.
- **Scoring:** two pure engines. The primary cause-ranking formula uses type priors, time decay, graph distance, BM25 + Jaccard similarity, and risk flags. A legacy seven-signal scorer still backs the creation trigger.
- **Surfaces:** Rovo actions format markdown with citations; MCP tools return strict JSON with citations.
- **Testing:** Node's built-in test runner via `tsx` — 40 tests across scoring, providers, Rovo formatting, and MCP JSON. No Jest dependency.

## The scoring formula

```text
score(c) = w_type(c) × (
    0.40 × exp(-dt / τ_type)
  + 0.30 × (1 / (1 + d))
  + 0.20 × sim(c)
  + 0.10 × risk(c)
)
```

`τ_type` is 6h for deployments, 24h for pull requests, 12h for feature flags, 48h for past incidents, and 72h for runbooks. `w_type` priors are 1.0, 0.9, 0.7, 0.8, and 0.5 respectively. `d` is 0 for the same service, 1 for a linked service, and 2 otherwise. `sim(c)` combines BM25 text similarity with Jaccard label overlap. `risk(c)` adds flags for production, large changes, few reviewers, after-hours work, and failed builds.

The legacy panel scorer uses seven weights that sum to 1.0: BM25 `0.36`, Jaccard `0.14`, recency `0.12`, same project `0.10`, same service `0.10`, authority `0.10`, and severity `0.08`.

Both engines are deterministic: identical inputs always produce identical output, which makes regressions obvious in tests.

## Challenges we ran into

- **Action module naming.** Forge documents the Rovo action module at `rovo-action`, but the manifest key is `action`. We used the valid key and documented the mapping.
- **Event naming and filtering.** The creation event is `avi:jira:created:issue`. The first filter expression failed on null issue types, so we made it null-safe with `issueType?.name` and repeated the check in code.
- **Graph results fail silently.** Missing Teamwork Graph scopes return empty results, not errors. Provider status is logged and shown in the panel footer, and Jira REST takes over.
- **Panel visibility.** Forge issue panels are opt-in in the current Jira work item view. We used the issue panel menu and an issue property to make ANVAYA visible during testing.
- **Resolver response shape.** `@forge/bridge` v7 can wrap results in `{ body, metadata }`. The front end unwraps it so the panel works across bridge versions.
- **Tunnel tokens.** A long-running tunnel reused an expired proxy token. Restarting the tunnel fixed it; the code awaits all provider promises.

## What we learned

Keeping the scoring engines free of platform imports paid off: they are testable with plain Node, fast, and easy to explain to an incident commander. Separating providers from scoring meant adding a new source never touched the ranking logic. Showing the breakdown — rather than just a number — made the suggestions trustworthy enough to act on. And abstention is a feature: an honest "I do not know" is more credible than a confident guess.

## What's next

- Register a persisted Teamwork Graph query so commits, deployments, and feature flags are ranked in the live demo instead of the Jira fallback.
- Add a confirm-cause button to the panel and feed confirmations back into ranking priors.
- Measure top-1 and top-3 accuracy on a labelled set of seeded incidents against a "most recent deploy" baseline.
- Run an external MCP client against `https://mcp.atlassian.com/forge/<appId>` and record it in the video.
- Add an interactive blast-radius graph and a one-click post-incident evidence pack.

All demo data is synthetic. ANVAYA is decision support — it says *likely cause*, never *the cause*.
