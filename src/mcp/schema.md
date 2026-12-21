# ANVAYA MCP tools

External MCP-compatible clients can call ANVAYA's three tools. The Forge `rovo:mcp` module exposes them; the code lives in `src/mcp/tools.ts` and reuses the same `score-resolver` pipeline as the Jira panel and Rovo agent.

## Tools

| MCP tool name | Manifest action key | Description |
| --- | --- | --- |
| `get_blast_radius` | `get-blast-radius` | Ranked likely causes with scores, confidence, timing and citations. |
| `get_deployment_context` | `get-deployment-context` | Chronological changes with time relative to the incident. |
| `get_similar_incidents` | `get-similar-incidents` | Similar past incidents with resolutions and citations. |

Forge uses the manifest action keys as tool names. The table maps them to the underscore names used by external clients; adapt the client tool aliases accordingly.

## Input

All three tools take one required string parameter:

```json
{ "incidentKey": "MOBL-58" }
```

`issueKey` is accepted as an alias in code.

## Output

All tools return pure JSON — no markdown.

```json
{
  "success": true,
  "incidentKey": "MOBL-58",
  "service": "checkout",
  "provider": "Jira REST Fallback",
  "data": [
    {
      "rank": 1,
      "id": "MOBL-59",
      "type": "pastIncident",
      "summary": "Checkout timeout on payment step",
      "score": 71,
      "confidence": "High",
      "url": "https://one-atlas-ghiq.atlassian.net/browse/MOBL-59",
      "timeBeforeIncident": "1.5 hours",
      "why": "This past incident occurred 1.5 hours after the incident."
    }
  ],
  "abstain": false,
  "citations": [
    {
      "title": "MOBL-59",
      "url": "https://one-atlas-ghiq.atlassian.net/browse/MOBL-59",
      "type": "jira_issue"
    }
  ]
}
```

Tool-specific `data` items:

- `get_blast_radius`: `{ rank, id, type, summary, score, confidence, url, timeBeforeIncident, why }`. When `abstain` is true, `data` is empty and the closest items are returned in `candidates`.
- `get_deployment_context`: `{ timestamp, type, summary, url, timeBeforeIncident }`, sorted by timestamp.
- `get_similar_incidents`: `{ rank, id, summary, resolution, similarity, url }`.

Errors return:

```json
{ "success": false, "error": "message" }
```

`provider` is one of `Teamwork Graph`, `Jira REST Fallback`, or `No provider`. Citation types are `jira_issue`, `deployment`, `pull_request`, `feature_flag`, and `confluence_page`.

## Authentication

External MCP exposure is configured by a site/org admin:

1. Install the app on the site.
2. In Atlassian Administration, open **Apps → Sites → your site → Connected apps**, select ANVAYA, and enable external MCP tool exposure.
3. Add the remote MCP server URL to your client:

```text
https://mcp.atlassian.com/forge/<appId>
```

`<appId>` is the UUID portion of `app.id` in `manifest.yml`. On connect, the client opens an OAuth 2.1 consent screen. Grant the requested scopes (`read:jira-work`, `write:jira-work`, `read:confluence-content.all`, `search:confluence`, Teamwork Graph object scopes). Tools then run with the invoking user's permissions on that site.

For Forge-hosted agents, no extra setup is needed — the same actions are already listed in `rovo:agent.actions` and `rovo:mcp.tools`.
