// A structured recommendation from a turn's search results: one generateObject run on the same
// wallet session and protocol as the chat, constrained to the books the search actually gave, so
// the card it fills can only name a book the catalog holds.

import { generateObject, jsonSchema } from 'ai';
import type { AiConnect } from '@tensorpass/aiconnect';
import { modelFor } from './ai.ts';
import type { Protocol } from './ai.ts';
import type { Book } from './catalog.ts';

export interface Recommendation {
  title: string;
  author: string;
  reason: string;
}

export function pickFrom(books: Book[], picked: Recommendation): Recommendation {
  const book = books.find((candidate) => candidate.title === picked.title);
  if (!book) {
    throw new Error('The recommendation named a book outside the search results.');
  }
  return { title: book.title, author: book.author, reason: picked.reason };
}

export async function recommendBook(args: {
  client: AiConnect;
  protocol: Protocol;
  books: Book[];
  question: string;
  signal?: AbortSignal;
  onWire?: (line: string) => void;
}): Promise<Recommendation> {
  const { object } = await generateObject({
    model: modelFor(args.protocol, args.client, args.onWire),
    schema: jsonSchema<Recommendation>({
      type: 'object',
      properties: {
        title: { type: 'string', description: 'The exact title of the one picked book' },
        author: { type: 'string', description: 'That book\'s author' },
        reason: { type: 'string', description: 'One or two sentences on why it fits the question' },
      },
      required: ['title', 'author', 'reason'],
      additionalProperties: false,
    }),
    prompt: `A visitor asked: ${args.question}\n`
      + `Searching the catalog gave these books:\n${JSON.stringify(args.books)}\n`
      + 'Pick the one that best answers the visitor, and say why in a sentence or two.',
    abortSignal: args.signal,
  });
  return pickFrom(args.books, object);
}
