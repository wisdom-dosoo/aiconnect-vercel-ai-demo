// The bookshop conversation on the Vercel AI SDK through AI Connect: turns to draw, the whole
// message history each run sends (so follow-ups read in context), and failures in the visitor's
// words. The stream itself is runBookChat in ai.ts; this hook only holds its state.

'use client';

import { useCallback, useRef, useState } from 'react';
import type { ModelMessage } from 'ai';
import type { AiConnect } from '@tensorpass/aiconnect';
import { builtInFailureMessages, failureText } from '@tensorpass/aiconnect-react';
import { runBookChat } from './ai.ts';
import type { Protocol } from './ai.ts';
import type { Book } from './catalog.ts';

const SYSTEM = 'You recommend books from this site\'s catalog. Always search the catalog before recommending.';

export interface ToolActivity {
  id: string;
  name: string;
  result: string | null;
  books: Book[] | null;
}

export interface Turn {
  question: string;
  answer: string;
  tools: ToolActivity[];
}

/** The books a tool result holds, when its result is a JSON list of them, otherwise null. */
function booksOf(result: unknown): Book[] | null {
  const parsed: unknown = typeof result === 'string' ? safeJson(result) : result;
  if (!Array.isArray(parsed)) {
    return null;
  }
  const books = parsed.filter((entry): entry is Book => (
    typeof entry === 'object' && entry !== null
    && typeof (entry as Book).title === 'string'
    && typeof (entry as Book).author === 'string'
  ));
  return books.length > 0 ? books : null;
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

type Update = (change: (turn: Turn) => Turn) => void;

function hooksFor(update: Update) {
  return {
    onText: (delta: string) => update((turn) => ({ ...turn, answer: turn.answer + delta })),
    onToolCall: (id: string, name: string) => update((turn) => ({
      ...turn,
      tools: [...turn.tools, { id, name, result: null, books: null }],
    })),
    onToolResult: (id: string, output: unknown) => update((turn) => ({
      ...turn,
      tools: turn.tools.map((activity) => (activity.id === id
        ? {
          ...activity,
          result: typeof output === 'string' ? output : JSON.stringify(output),
          books: booksOf(output),
        }
        : activity)),
    })),
  };
}

export function useBookChat(client: AiConnect, protocol: Protocol, failureAccount: string) {
  const abort = useRef<AbortController | null>(null);
  const history = useRef<ModelMessage[]>([]);
  const [turns, setTurns] = useState<Turn[]>([]);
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
      const responseMessages = await runBookChat({
        client,
        protocol,
        messages: [
          { role: 'system', content: SYSTEM },
          ...history.current,
          { role: 'user', content: prompt },
        ],
        signal: controller.signal,
        hooks: hooksFor(update),
      });
      // The exchange joins the conversation the next question sends, tool calls and results included.
      history.current = [...history.current, { role: 'user', content: prompt }, ...responseMessages];
    } catch (reason) {
      if (!controller.signal.aborted) {
        setError(failureText(reason, {
          account: failureAccount,
          host: null,
          messages: builtInFailureMessages.en,
        }));
      }
    } finally {
      setBusy(false);
    }
  }, [busy, client, failureAccount, protocol]);

  const stop = useCallback(() => abort.current?.abort(), []);

  const newChat = useCallback(() => {
    history.current = [];
    setTurns([]);
    setError(null);
  }, []);

  return { turns, send, stop, newChat, busy, error };
}
