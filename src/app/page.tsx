'use client';

// A bookshop chat on the Vercel AI SDK, answered through AI Connect. The SDK session runs in this
// page (streamText, not useChat: useChat's default transport posts to a server route, and a server
// cannot reach the visitor's wallet). The only change from a plain Vercel AI SDK program is the
// provider's options: apiKey is the placeholder the wallet ignores, and fetch is AiConnect.fetch,
// which sends each request to the wallet and returns the answer in the SDK's format. The model
// name is never read either — the visitor's account and the model they picked for this site in
// AI Wallet answer, whatever the program asks for.

import { useCallback, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { createOpenAI } from '@ai-sdk/openai';
import { jsonSchema, stepCountIs, streamText, tool } from 'ai';
import { AiConnect } from '@tensorpass/aiconnect';
import { AiConnectProvider, ConnectButton, useAiConnect } from '@tensorpass/aiconnect-react';
import { searchBooks } from '../lib/catalog.ts';

const SYSTEM = 'You recommend books from this site\'s catalog. Always search the catalog before recommending.';

interface ToolActivity {
  id: string;
  name: string;
  result: string | null;
}

interface Turn {
  question: string;
  answer: string;
  tools: ToolActivity[];
}

function Chat() {
  const { client, state } = useAiConnect();
  const abort = useRef<AbortController | null>(null);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [question, setQuestion] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const send = useCallback(async (text: string) => {
    const prompt = text.trim();
    if (!prompt || busy) {
      return;
    }
    const controller = new AbortController();
    abort.current = controller;
    setBusy(true);
    setError(null);
    setTurns((turns) => [...turns, { question: prompt, answer: '', tools: [] }]);
    const update = (change: (turn: Turn) => Turn) => {
      setTurns((turns) => [...turns.slice(0, -1), change(turns.at(-1)!)]);
    };
    try {
      const openai = createOpenAI({ apiKey: client.sdkOptions.apiKey, fetch: client.fetch });
      const result = streamText({
        model: openai('gpt-4o-mini'),
        system: SYSTEM,
        prompt,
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
        abortSignal: controller.signal,
      });
      for await (const part of result.fullStream) {
        if (part.type === 'text-delta') {
          update((turn) => ({ ...turn, answer: turn.answer + part.text }));
        } else if (part.type === 'tool-call') {
          update((turn) => ({
            ...turn,
            tools: [...turn.tools, { id: part.toolCallId, name: part.toolName, result: null }],
          }));
        } else if (part.type === 'tool-result') {
          update((turn) => ({
            ...turn,
            tools: turn.tools.map((activity) => (activity.id === part.toolCallId
              ? { ...activity, result: typeof part.output === 'string' ? part.output : JSON.stringify(part.output) }
              : activity)),
          }));
        } else if (part.type === 'error') {
          throw part.error;
        }
      }
    } catch (reason) {
      if (!controller.signal.aborted) {
        setError(reason instanceof Error ? reason.message : String(reason));
      }
    } finally {
      setBusy(false);
    }
  }, [busy, client]);

  const ask = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void send(question);
    setQuestion('');
  };

  return (
    <main>
      <h1>Bookshop assistant</h1>
      <p>
        This chat is the Vercel AI SDK running in your browser. Each answer runs on your own AI
        account through AI Wallet — this site holds no provider key and pays nothing for it.
      </p>
      {state.status !== 'connected' ? <ConnectButton /> : null}
      {turns.map((turn, index) => (
        <article className="turn" key={index}>
          <p><strong>{turn.question}</strong></p>
          {turn.tools.map((activity) => (
            <p className="tool" key={activity.id}>
              {activity.name}
              {activity.result === null ? '…' : `: ${activity.result}`}
            </p>
          ))}
          <p>{turn.answer}</p>
        </article>
      ))}
      {error ? <p role="alert">{error}</p> : null}
      <form onSubmit={ask}>
        <input
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
          placeholder="A calm book for tonight?"
          aria-label="Ask a question"
        />
        {busy
          ? <button type="button" onClick={() => abort.current?.abort()}>Stop</button>
          : <button type="submit">Send</button>}
      </form>
    </main>
  );
}

export default function Page() {
  // One client for the page. A site key (https://tensorpass.app/docs/quickstart/site-key) turns on
  // the free answers and the TensorPass sign-in for visitors without AI Wallet.
  const [client] = useState(() => new AiConnect({
    siteKey: process.env.NEXT_PUBLIC_TENSORPASS_SITE_KEY,
  }));
  return (
    <AiConnectProvider client={client} locale="en">
      <Chat />
    </AiConnectProvider>
  );
}
