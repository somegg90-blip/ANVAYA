/**
 * Code-level mirror of the actions exposed by the manifest's `rovo:mcp` module.
 * The manifest `tools` list references the same action keys; this file keeps the
 * input schemas in one readable, typed place for documentation and tests.
 */

export interface McpInputProperty {
  type: 'string' | 'integer' | 'number' | 'boolean';
  description: string;
}

export interface McpInputSchema {
  type: 'object';
  properties: Record<string, McpInputProperty>;
  required: string[];
}

export interface McpToolDefinition {
  /** Must match the action key in manifest.yml. */
  key: string;
  name: string;
  description: string;
  inputSchema: McpInputSchema;
}

export const MCP_TOOLS: McpToolDefinition[] = [
  {
    key: 'analyze-incident',
    name: 'analyze-incident',
    description: 'Rank likely root causes for a Jira incident and return citations.',
    inputSchema: {
      type: 'object',
      properties: {
        issueKey: { type: 'string', description: 'Jira issue key, for example OPS-42.' },
      },
      required: ['issueKey'],
    },
  },
  {
    key: 'confirm-root-cause',
    name: 'confirm-root-cause',
    description: 'Record a human-reviewed root cause against a Jira incident.',
    inputSchema: {
      type: 'object',
      properties: {
        issueKey: { type: 'string', description: 'Jira issue key to update.' },
        candidateId: { type: 'string', description: 'Stable ID of the chosen candidate.' },
        title: { type: 'string', description: 'Title of the chosen candidate.' },
        url: { type: 'string', description: 'Evidence link for the chosen candidate.' },
        source: { type: 'string', description: 'One of jira, confluence or teamwork-graph.' },
      },
      required: ['issueKey', 'candidateId', 'title', 'url'],
    },
  },
  {
    key: 'query-teamwork-graph',
    name: 'query-teamwork-graph',
    description: 'Run a read-only GraphQL query against the Teamwork Graph.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'A read-only GraphQL query string.' },
        variables: { type: 'string', description: 'JSON-encoded variables object.' },
      },
      required: ['query'],
    },
  },
];

export function getToolDefinitions(): McpToolDefinition[] {
  return MCP_TOOLS;
}
