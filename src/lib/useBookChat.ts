// The bookshop conversation on the Vercel AI SDK through AI Connect: turns to draw, the whole
// message history each run sends (so follow-ups read in context), the approval card a write tool
// waits on, the wire inspector's lines, failures in the visitor's words in their language, and
// the conversation kept in the tab under the account that answered it. The stream itself is
// runBookChat in ai.ts; this hook only holds its state.

'use client';

import { useEffect, useRef, useState } from 'react';
import type { ModelMessage } from 'ai';
import type { AiConnect } from '@tensorpass/aiconnect';
import { builtInFailureMessages, failureText } from '@tensorpass/aiconnect-react';
import type { Locale } from '@tensorpass/aiconnect-react';
import { runBookChat } from './ai.ts';
import type { Protocol, ToolMode } from './ai.ts';
import type { Book } from './catalog.ts';
import type { PreparedAttachment } from './attachments.ts';
import { clearConversation, loadConversation, saveConversation } from './conversationStore.ts';
import { recommendBook } from './recommend.ts';
import type { Recommendation } from './recommend.ts';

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
  attachments: string[];
  recommendation: Recommendation | null;
  recommending: boolean;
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
  /** Who answered, as one key per account and sign-in; null while nobody is connected. */
  ownerKey: string | null;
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
  const confirm = (call: { id: string; name: string; args: unknown }) => {
    return new Promise<boolean>((resolve) => {
      settle.current = resolve;
      setPending({ id: call.id, name: call.name, args: JSON.stringify(call.args) });
    });
  };
  const answer = (approved: boolean) => {
    settle.current?.(approved);
    settle.current = null;
    setPending(null);
  };
  return { pending, confirm, answer };
}

export function useBookChat(options: UseBookChatOptions) {
  const { client, protocol, mode, locale, failureAccount, ownerKey } = options;
  const abort = useRef<AbortController | null>(null);
  const { pending, confirm, answer } = useApprovalGate();
  const [turns, setTurns] = useState<Turn[]>([]);
  const [history, setHistory] = useState<ModelMessage[]>([]);
  const [reserved, setReserved] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [wire, setWire] = useState<string[]>([]);
  const [savedTick, setSavedTick] = useState(0);
  const [restoredFor, setRestoredFor] = useState<string | null>(null);

  // Take back the conversation this account kept in the tab, once, when it connects: state
  // adjusted during render, as React prescribes for a new key. Another account forgets it inside
  // loadConversation rather than reading one visitor's exchange.
  if (ownerKey && restoredFor !== ownerKey) {
    setRestoredFor(ownerKey);
    const stored = loadConversation(ownerKey);
    if (stored) {
      setTurns(stored.turns.map((turn) => ({ ...turn, recommending: false })));
      setHistory(stored.history);
      setReserved(stored.reserved);
    }
  }

  // Keep the finished conversation in the tab, under its account; never mid-answer.
  useEffect(() => {
    if (!ownerKey || busy || turns.length === 0) {
      return;
    }
    saveConversation(ownerKey, {
      turns: turns.map((turn) => ({ ...turn, recommending: false })),
      history,
      reserved,
    });
  }, [busy, history, ownerKey, reserved, savedTick, turns]);

  const addWire = (line: string) => {
    setWire((lines) => [...lines.slice(-99), `${new Date().toLocaleTimeString()} ${line}`]);
  };

  const fail = (reason: unknown) => {
    setError(failureText(reason, {
      account: failureAccount,
      host: null,
      messages: builtInFailureMessages[locale],
    }));
  };

  const send = async (text: string, attachments: PreparedAttachment[] = []) => {
    const prompt = text.trim();
    if ((!prompt && attachments.length === 0) || busy) {
      return;
    }
    const controller = new AbortController();
    abort.current = controller;
    setBusy(true);
    setError(null);
    setTurns((turns) => [...turns, {
      question: prompt,
      answer: '',
      tools: [],
      attachments: attachments.map((attachment) => attachment.name),
      recommendation: null,
      recommending: false,
    }]);
    const update: Update = (change) => {
      setTurns((turns) => [...turns.slice(0, -1), change(turns.at(-1)!)]);
    };
    const userContent = attachments.length > 0
      ? [{ type: 'text', text: prompt } as const, ...attachments.map((attachment) => attachment.part)]
      : prompt;
    try {
      const shelf = new Set(reserved);
      const responseMessages = await runBookChat({
        client,
        protocol,
        mode,
        messages: [
          { role: 'system', content: SYSTEM },
          ...history,
          { role: 'user', content: userContent },
        ],
        reserved: shelf,
        confirm,
        signal: controller.signal,
        hooks: hooksFor(update, addWire),
      });
      setReserved([...shelf]);
      // The exchange joins the conversation the next question sends, tool calls and results included.
      setHistory((current) => [...current, { role: 'user', content: userContent }, ...responseMessages]);
      setSavedTick((tick) => tick + 1);
    } catch (reason) {
      if (!controller.signal.aborted) {
        fail(reason);
      }
    } finally {
      answer(false);
      setBusy(false);
    }
  };

  const stop = () => {
    answer(false);
    abort.current?.abort();
  };

  const recommend = async (index: number) => {
    const turn = turns[index];
    const books = [...(turn?.tools ?? [])].reverse().find((activity) => activity.books)?.books;
    if (!turn || !books || turn.recommending) {
      return;
    }
    setTurns((turns) => turns.map((entry, at) => (at === index ? { ...entry, recommending: true } : entry)));
    try {
      const recommendation = await recommendBook({
        client, protocol, books, question: turn.question, onWire: addWire,
      });
      setTurns((turns) => turns.map((entry, at) => (
        at === index ? { ...entry, recommendation, recommending: false } : entry
      )));
    } catch (reason) {
      setTurns((turns) => turns.map((entry, at) => (at === index ? { ...entry, recommending: false } : entry)));
      fail(reason);
    }
  };

  const newChat = () => {
    setHistory([]);
    setReserved([]);
    clearConversation();
    setTurns([]);
    setError(null);
    setWire([]);
  };

  return {
    turns, send, stop, newChat, busy, error, recommend,
    pending, approve: () => answer(true), decline: () => answer(false),
    wire, clearWire: () => setWire([]),
  };
}
