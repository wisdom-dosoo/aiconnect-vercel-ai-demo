// The provider factory: one fetch option turns any of the three SDK protocols into an AI Connect
// session. The model name each protocol is asked for is never read by the wallet — the visitor's
// account answers with the model they picked for this site — so the switcher in the page changes
// only the wire format, never who answers or what it costs the site.

import { createAnthropic } from '@ai-sdk/anthropic';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { createOpenAI } from '@ai-sdk/openai';
import { jsonSchema, stepCountIs, streamText, tool } from 'ai';
import type { AiConnect } from '@tensorpass/aiconnect';
import type { AssistantModelMessage, LanguageModel, ModelMessage, ToolModelMessage } from 'ai';
import { searchBooks } from './catalog.ts';

export const PROTOCOLS = [
  { id: 'openai', label: 'OpenAI protocol', model: 'gpt-4o-mini' },
  { id: 'anthropic', label: 'Anthropic protocol', model: 'claude-sonnet-4-5' },
  { id: 'google', label: 'Google protocol', model: 'gemini-2.5-flash' },
] as const;

export type Protocol = (typeof PROTOCOLS)[number]['id'];

export interface RunHooks {
  onText: (text: string) => void;
  onToolCall: (id: string, name: string) => void;
  onToolResult: (id: string, output: unknown) => void;
}

export interface RunBookChat {
  client: AiConnect;
  protocol: Protocol;
  messages: ModelMessage[];
  signal: AbortSignal;
  hooks: RunHooks;
}

// One run of the SDK's own tool loop, in the page: streamText over the wallet's fetch, the catalog
// search as a client tool, and the run's response messages back for the next question's history.
export async function runBookChat(
  run: RunBookChat,
): Promise<Array<AssistantModelMessage | ToolModelMessage>> {
  const result = streamText({
    model: modelFor(run.protocol, run.client),
    messages: run.messages,
    tools: {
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
    },
    stopWhen: stepCountIs(5),
    abortSignal: run.signal,
  });
  for await (const part of result.fullStream) {
    if (part.type === 'text-delta') {
      run.hooks.onText(part.text);
    } else if (part.type === 'tool-call') {
      run.hooks.onToolCall(part.toolCallId, part.toolName);
    } else if (part.type === 'tool-result') {
      run.hooks.onToolResult(part.toolCallId, part.output);
    } else if (part.type === 'error') {
      throw part.error;
    }
  }
  return await result.responseMessages;
}

export function modelFor(protocol: Protocol, client: AiConnect): LanguageModel {
  const options = { apiKey: client.sdkOptions.apiKey, fetch: client.fetch };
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
