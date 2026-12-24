// The recommendation guard: a card may only name a book the search gave, whatever the model
// returns outside the schema's reach.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BOOKS } from './catalog.ts';
import { pickFrom } from './recommend.ts';

test('a recommendation inside the search results is kept, with the catalog author', () => {
  const picked = pickFrom(BOOKS, { title: 'Piranesi', author: 'Wrong Author', reason: 'calm' });
  assert.deepEqual(picked, { title: 'Piranesi', author: 'Susanna Clarke', reason: 'calm' });
});

test('a recommendation outside the search results is refused', () => {
  assert.throws(
    () => pickFrom(BOOKS.slice(0, 1), { title: 'Gilead', author: 'Marilynne Robinson', reason: 'quiet' }),
    /outside the search results/,
  );
});
