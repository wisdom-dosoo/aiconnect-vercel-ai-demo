// The provider factory: one fetch option turns any of the three SDK protocols into an AI Connect
// session. The model name each protocol is asked for is never read by the wallet — the visitor's
// account answers with the model they picked for this site — so the switcher in the page changes
// only the wire format, never who answers or what it costs the site.
//
// Tools come from one of two sources behind the same SDK loop: the catalog in the page, or the
// site's MCP server read through McpToolSource. The write tool — reserve_book in the page, any
// tool the MCP server does not annotate read-only — runs only after confirm resolves true; a
// declined call returns its decline as the tool result, so the model explains it and goes on.

import { createAnthropic } from '@ai-sdk/anthropic';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { createOpenAI } from '@ai-sdk/openai';
import { jsonSchema, stepCountIs, streamText, tool } from 'ai';
import type {
  AiConnect, McpToolSource, ToolDefinition,
} from '@tensorpass/aiconnect';
import { textOf } from '@tensorpass/aiconnect';
import type {
  AssistantModelMessage, LanguageModel, ModelMessage, ToolModelMessage, ToolSet,
} from 'ai';
import { reserveBook, searchBooks } from './catalog.ts';

export const PROTOCOLS = [
  { id: 'openai', label: 'OpenAI protocol', model: 'gpt-4o-mini' },
  { id: 'anthropic', label: 'Anthropic protocol', model: 'claude-sonnet-4-5' },
  { id: 'google', label: 'Google protocol', model: 'gemini-2.5-flash' },
] as const;

export type Protocol = (typeof PROTOCOLS)[number]['id'];

export type ToolMode = { kind: 'page' } | { kind: 'mcp'; source: McpToolSource };

export interface ConfirmCall {
  id: string;
  name: string;
  args: unknown;
}

export interface RunHooks {
  onText: (text: string) => void;
  onToolCall: (id: string, name: string) => void;
  onToolResult: (id: string, output: unknown) => void;
  onWire?: (line: string) => void;
}

export interface RunBookChat {
  client: AiConnect;
  protocol: Protocol;
  mode: ToolMode;
  messages: ModelMessage[];
  reserved: Set<string>;
  confirm: (call: ConfirmCall) => Promise<boolean>;
  signal: AbortSignal;
  hooks: RunHooks;
}

/** A write the visitor confirms first: reserve_book by name, or any MCP tool not marked read-only. */
function needsApproval(definition: ToolDefinition): boolean {
  return definition.name === 'reserve_book' || definition.annotations?.readOnlyHint === false;
}

async function declined(run: RunBookChat, call: ConfirmCall): Promise<string | null> {
  const approved = await run.confirm(call);
  return approved ? null : JSON.stringify({ status: 'declined', tool: call.name, args: call.args });
}

async function toolsFor(run: RunBookChat): Promise<ToolSet> {
  const mode = run.mode;
  if (mode.kind === 'page') {
    return {
      search_books: tool({
        description: 'Find the books of the catalog whose title, author or mood holds the words.',
        inputSchema: jsonSchema<{ query: string }>({
          type: 'object',
          properties: { query: { type: 'string', description: 'Words of a title, an author or a mood' } },
          required: ['query'],
          additionalProperties: false,
        }),
        execute: ({ query }) => JSON.stringify(searchBooks(query)),
      }),
      reserve_book: tool({
        description: 'Reserve a book for pickup at the front desk. A write: the visitor confirms it first.',
        inputSchema: jsonSchema<{ title: string }>({
          type: 'object',
          properties: { title: { type: 'string', description: 'The book\'s exact title' } },
          required: ['title'],
          additionalProperties: false,
        }),
        execute: async ({ title }, { toolCallId }) => {
          const refusal = await declined(run, { id: toolCallId, name: 'reserve_book', args: { title } });
          return refusal ?? JSON.stringify(reserveBook(title, run.reserved));
        },
      }),
    };
  }
  const definitions = await mode.source.listTools({ signal: run.signal });
  run.hooks.onWire?.(`mcp tools/list → ${definitions.map((definition) => definition.name).join(', ')}`);
  return Object.fromEntries(definitions.map((definition) => [definition.name, tool({
    description: definition.description,
    inputSchema: jsonSchema<Record<string, unknown>>(definition.inputSchema),
    execute: async (args, { toolCallId }) => {
      if (needsApproval(definition)) {
        const refusal = await declined(run, { id: toolCallId, name: definition.name, args });
        if (refusal !== null) {
          return refusal;
        }
      }
      const out = await mode.source.callTool(definition.name, args, { signal: run.signal });
      return textOf(out);
    },
  })]));
}

// One run of the SDK's own tool loop, in the page: streamText over the wallet's fetch, tools from
// the chosen source behind the approval gate, and the run's response messages back for history.
export async function runBookChat(
  run: RunBookChat,
): Promise<Array<AssistantModelMessage | ToolModelMessage>> {
  const result = streamText({
    model: modelFor(run.protocol, run.client, run.hooks.onWire),
    messages: run.messages,
    tools: await toolsFor(run),
    stopWhen: stepCountIs(5),
    abortSignal: run.signal,
  });
  for await (const part of result.fullStream) {
    if (part.type === 'text-delta') {
      run.hooks.onText(part.text);
    } else if (part.type === 'tool-call') {
      run.hooks.onWire?.(`tool-call ${part.toolName}`);
      run.hooks.onToolCall(part.toolCallId, part.toolName);
    } else if (part.type === 'tool-result') {
      run.hooks.onWire?.(`tool-result ${part.toolName}`);
      run.hooks.onToolResult(part.toolCallId, part.output);
    } else if (part.type === 'error') {
      throw part.error;
    }
  }
  return await result.responseMessages;
}

export function modelFor(
  protocol: Protocol,
  client: AiConnect,
  onWire?: (line: string) => void,
): LanguageModel {
  const options = { apiKey: client.sdkOptions.apiKey, fetch: loggingFetch(client, onWire) };
  const entry = PROTOCOLS.find((candidate) => candidate.id === protocol) ?? PROTOCOLS[0];
  switch (protocol) {
    case 'anthropic':
      return createAnthropic(options)(entry.model);
    case 'google':
      return createGoogleGenerativeAI(options)(entry.model);
    default:
      return createOpenAI(options)(entry.model);
  }
}

function loggingFetch(client: AiConnect, onWire?: (line: string) => void): typeof fetch {
  const walletFetch = client.fetch;
  return async (input, init) => {
    const url = typeof input === 'string'
      ? input
      : input instanceof URL
        ? input.href
        : input.url;
    onWire?.(`→ ${init?.method ?? 'GET'} ${url}`);
    const response = await walletFetch(input, init);
    onWire?.(`← ${response.status} ${url}`);
    return response;
  };
}
