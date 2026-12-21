# ANVAYA — demo video script

Target length: 90–120 seconds. Use the seeded demo site `one-atlas-ghiq.atlassian.net` and the incident `MOBL-58`. All data shown is synthetic.

## 0:00–0:08 — Hook

**Voice:** "When production goes down, the answer is usually already in your workspace. ANVAYA finds it before you go looking."

**On screen:** `MOBL-58 — Checkout API returns 500 after payments deploy`, priority Critical, Incident issue type. Show the right-hand side without ANVAYA first.

## 0:08–0:22 — The panel

**Voice:** "On an Incident issue, ANVAYA adds a panel with a change timeline and ranked suspects. It tries Teamwork Graph first, then Jira REST when graph data is not available."

**On screen:** Add the **ANVAYA** panel from the Apps / issue panel menu if needed. Capture the three-row shimmer, then the loaded view: header, provider badge **Jira REST Fallback**, timeline, and two suspects.

## 0:22–0:40 — The ranking

**Voice:** "Every suspect has a score out of a hundred, a confidence level, and a link to the evidence. The score is a transparent formula: time since the change, graph distance, text similarity, and risk flags — not a guess from a language model."

**On screen:** Point at the timeline dots, the score bars, the **High** badges, and the **Open evidence** links. Open one link in a new tab briefly.

## 0:40–0:55 — Abstention

**Voice:** "When evidence is thin, ANVAYA says so. That is deliberate: an honest 'not enough evidence' beats a confident wrong answer."

**On screen:** Open an issue with no linked change data, or state the caption: *"With no matching candidates, the panel shows the empty state and the agent says it does not have enough evidence."* Show the empty-state copy.

## 0:55–1:15 — Rovo agent

**Voice:** "The same pipeline is available in Rovo. Select the blue ANVAYA agent and ask three questions."

**On screen:** In Rovo, select **ANVAYA** from the agent picker, then ask:
- `What caused MOBL-58?`
- `Show me the timeline for MOBL-58`
- `Any similar incidents to MOBL-58?`

Hold on the first answer so viewers can see the ranked suspects, scores, confidence, and markdown links.

## 1:15–1:28 — MCP

**Voice:** "The same three capabilities are exposed as MCP tools returning strict JSON, so an external AI client can call the engine directly."

**On screen:** Show `src/mcp/schema.md` and the tool table: `get_blast_radius`, `get_deployment_context`, `get_similar_incidents`. Show one JSON response with citations. Caption: *"External MCP exposure enabled in Atlassian Administration."*

## 1:28–1:35 — Close

**Voice:** "ANVAYA — deterministic, explainable root-cause candidates, inside the issue where you need them. Connection. Logical Relationship. Traced."

**On screen:** Hold on the ANVAYA panel, then fade to title card: **ANVAYA · Forge · Incident investigation**.

## Recording notes

- Use Chrome or Firefox; Custom UI tunneling is supported there.
- The demo site currently has no Teamwork Graph query key, so the **Jira REST Fallback** badge is expected and demonstrates the fallback path.
- If the panel is hidden, add it from the issue panel menu before recording.
- If `forge logs` shows a stale proxy token, restart `forge tunnel` and refresh.
- Keep the video under 5 minutes and add English subtitles if the audio is not in English.
