// The conversation store: a record round-trips for its owner, another account forgets it, and
// corrupt or oversized records are refused rather than taken back.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clearConversation, loadConversation, saveConversation } from './conversationStore.ts';
import type { KeyValueStorage } from './conversationStore.ts';

function mapStorage(): KeyValueStorage {
  const values = new Map<string, string>();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => void values.set(key, value),
    removeItem: (key) => void values.delete(key),
  };
}

const DATA = {
  turns: [{ question: 'hi', answer: 'hello', tools: [] }],
  history: [{ role: 'user', content: 'hi' }],
  reserved: ['Piranesi'],
};

test('a conversation round-trips for the account that answered it', () => {
  Object.assign(globalThis, { sessionStorage: mapStorage() });
  saveConversation('connected:openrouter:s1', DATA as never);
  assert.deepEqual(loadConversation('connected:openrouter:s1'), DATA);
});

test('another account forgets the stored conversation instead of taking it back', () => {
  Object.assign(globalThis, { sessionStorage: mapStorage() });
  saveConversation('connected:openrouter:s1', DATA as never);
  assert.equal(loadConversation('connected:tensorpass:s2'), null);
  assert.equal(loadConversation('connected:openrouter:s1'), null);
});

test('a corrupt record loads as no conversation, and clearing removes it', () => {
  const storage = mapStorage();
  Object.assign(globalThis, { sessionStorage: storage });
  storage.setItem('aiconnect-vercel-demo:conversation', '{not json');
  assert.equal(loadConversation('connected:openrouter:s1'), null);
  saveConversation('connected:openrouter:s1', DATA as never);
  clearConversation();
  assert.equal(loadConversation('connected:openrouter:s1'), null);
});
