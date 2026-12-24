// The catalog tool: a search finds by title, author and mood, and an unknown word finds nothing.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { reserveBook, searchBooks } from './catalog.ts';

test('search_books finds a book by its mood and by its author', () => {
  assert.deepEqual(searchBooks('calm').map((book) => book.title), ['Piranesi']);
  assert.deepEqual(searchBooks('adams').map((book) => book.title), ['The Hitchhiker\'s Guide to the Galaxy']);
  assert.deepEqual(searchBooks('funny').map((book) => book.title), [
    'The Hitchhiker\'s Guide to the Galaxy',
    'Good Omens',
  ]);
});

test('search_books with no matching words returns no book, and every word must match', () => {
  assert.deepEqual(searchBooks('zzz'), []);
  assert.deepEqual(searchBooks('funny zzz'), []);
});

test('reserve_book reserves a known title once, says so twice, and refuses an unknown title', () => {
  const shelf = new Set<string>();
  assert.deepEqual(reserveBook('Piranesi', shelf), { status: 'reserved', title: 'Piranesi', pickup: 'front desk' });
  assert.deepEqual(reserveBook('piranesi', shelf), {
    status: 'already-reserved', title: 'Piranesi', pickup: 'front desk',
  });
  assert.deepEqual(reserveBook('No Such Book', shelf), { status: 'unknown-title', title: 'No Such Book' });
});
