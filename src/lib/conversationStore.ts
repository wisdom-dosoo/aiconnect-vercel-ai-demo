// Where a conversation lives between page loads: the tab's sessionStorage, under the account
// that answered it. A stored conversation is taken back only by that same account (and sign-in):
// another account, or any page where none is connected, forgets it rather than sending one
// visitor's exchange to the next visitor's model. Storage that refuses writes, or a record too
// large to keep, simply ends the persistence for the page's life.

import type { ModelMessage } from 'ai';
import type { Turn } from './useBookChat.ts';

export interface KeyValueStorage {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
}

export interface StoredConversation {
  owner: string;
  turns: Turn[];
  history: ModelMessage[];
  reserved: string[];
}

const KEY = 'aiconnect-vercel-demo:conversation';
const MAX_CHARS = 512_000;

function storageOf(): KeyValueStorage | null {
  try {
    return globalThis.sessionStorage ?? null;
  } catch {
    return null;
  }
}

export function saveConversation(owner: string, data: Omit<StoredConversation, 'owner'>): void {
  const storage = storageOf();
  if (!storage) {
    return;
  }
  try {
    const text = JSON.stringify({ owner, ...data });
    if (text.length <= MAX_CHARS) {
      storage.setItem(KEY, text);
    }
  } catch {
    // A blocked or full storage keeps the conversation for this page only.
  }
}

export function loadConversation(owner: string): Omit<StoredConversation, 'owner'> | null {
  const storage = storageOf();
  if (!storage) {
    return null;
  }
  let parsed: unknown;
  try {
    const raw = storage.getItem(KEY);
    parsed = raw ? JSON.parse(raw) as unknown : null;
  } catch {
    return null;
  }
  const stored = parsed as Partial<StoredConversation> | null;
  if (!stored || typeof stored.owner !== 'string') {
    return null;
  }
  if (stored.owner !== owner) {
    clearConversation();
    return null;
  }
  if (!Array.isArray(stored.turns) || !Array.isArray(stored.history)) {
    return null;
  }
  return {
    turns: stored.turns,
    history: stored.history as ModelMessage[],
    reserved: Array.isArray(stored.reserved) ? stored.reserved.filter((title) => typeof title === 'string') : [],
  };
}

export function clearConversation(): void {
  try {
    storageOf()?.removeItem(KEY);
  } catch {
    // Nothing was stored.
  }
}
