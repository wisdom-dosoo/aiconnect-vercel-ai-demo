// The bookshop conversation on the Vercel AI SDK through AI Connect: turns to draw, the whole
// message history each run sends (so follow-ups read in context), the approval card a write tool
// waits on, the wire inspector's lines, and failures in the visitor's words in their language.
// The stream itself is runBookChat in ai.ts; this hook only holds its state.

'use client';

import { useCallback, useRef, useState } from 'react';
import type { ModelMessage } from 'ai';
import type { AiConnect } from '@tensorpass/aiconnect';
import { builtInFailureMessages, failureText } from '@tensorpass/aiconnect-react';
import type { Locale } from '@tensorpass/aiconnect-react';
import { runBookChat } from './ai.ts';
import type { Protocol, ToolMode } from './ai.ts';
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

export interface PendingApproval {
  id: string;
  name: string;
  args: string;
}

export interface UseBookChatOptions {
  client: AiConnect;
  protocol: Protocol;
  mode: ToolMode;
  locale: Locale;
  failureAccount: string;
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

function hooksFor(update: Update, addWire: (line: string) => void) {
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
    onWire: addWire,
  };
}

function useApprovalGate() {
  const settle = useRef<((approved: boolean) => void) | null>(null);
  const [pending, setPending] = useState<PendingApproval | null>(null);
  const confirm = useCallback((call: { id: string; name: string; args: unknown }) => {
    return new Promise<boolean>((resolve) => {
      settle.current = resolve;
      setPending({ id: call.id, name: call.name, args: JSON.stringify(call.args) });
    });
  }, []);
  const answer = useCallback((approved: boolean) => {
    settle.current?.(approved);
    settle.current = null;
    setPending(null);
  }, []);
  return { pending, confirm, answer };
}

export function useBookChat(options: UseBookChatOptions) {
  const { client, protocol, mode, locale, failureAccount } = options;
  const abort = useRef<AbortController | null>(null);
  const history = useRef<ModelMessage[]>([]);
  const reserved = useRef<Set<string>>(new Set());
  const { pending, confirm, answer } = useApprovalGate();
  const [turns, setTurns] = useState<Turn[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [wire, setWire] = useState<string[]>([]);

  const addWire = useCallback((line: string) => {
    setWire((lines) => [...lines.slice(-99), `${new Date().toLocaleTimeString()} ${line}`]);
  }, []);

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
    const update: Update = (change) => {
      setTurns((turns) => [...turns.slice(0, -1), change(turns.at(-1)!)]);
    };
    try {
      const responseMessages = await runBookChat({
        client,
        protocol,
        mode,
        messages: [
          { role: 'system', content: SYSTEM },
          ...history.current,
          { role: 'user', content: prompt },
        ],
        reserved: reserved.current,
        confirm,
        signal: controller.signal,
        hooks: hooksFor(update, addWire),
      });
      // The exchange joins the conversation the next question sends, tool calls and results included.
      history.current = [...history.current, { role: 'user', content: prompt }, ...responseMessages];
    } catch (reason) {
      if (!controller.signal.aborted) {
        setError(failureText(reason, {
          account: failureAccount,
          host: null,
          messages: builtInFailureMessages[locale],
        }));
      }
    } finally {
      answer(false);
      setBusy(false);
    }
  }, [addWire, answer, busy, client, confirm, failureAccount, locale, mode, protocol]);

  const stop = useCallback(() => {
    answer(false);
    abort.current?.abort();
  }, [answer]);

  const newChat = useCallback(() => {
    history.current = [];
    reserved.current = new Set();
    setTurns([]);
    setError(null);
    setWire([]);
  }, []);

  return {
    turns, send, stop, newChat, busy, error,
    pending, approve: () => answer(true), decline: () => answer(false),
    wire, clearWire: () => setWire([]),
  };
}
