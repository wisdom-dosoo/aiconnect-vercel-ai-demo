// The bookshop's catalog and the one tool the assistant may run: search_books over it, in the page.
// A real site serves its own data the same way, either in the page or from an MCP server (see the
// McpToolSource guide at https://tensorpass.app/docs/guides/mcp-tools).

export interface Book {
  title: string;
  author: string;
  pages: number;
  mood: string;
}

export const BOOKS: Book[] = [
  { title: 'Piranesi', author: 'Susanna Clarke', pages: 272, mood: 'calm, dreamlike' },
  { title: 'Gilead', author: 'Marilynne Robinson', pages: 247, mood: 'quiet, reflective' },
  { title: 'The Left Hand of Darkness', author: 'Ursula K. Le Guin', pages: 286, mood: 'thoughtful, cold' },
  { title: 'A Psalm for the Wild-Built', author: 'Becky Chambers', pages: 151, mood: 'gentle, hopeful' },
  { title: 'The Hitchhiker\'s Guide to the Galaxy', author: 'Douglas Adams', pages: 216, mood: 'funny, absurd' },
  { title: 'Good Omens', author: 'Neil Gaiman and Terry Pratchett', pages: 412, mood: 'funny, warm' },
  { title: 'The Name of the Wind', author: 'Patrick Rothfuss', pages: 662, mood: 'epic, lyrical' },
  { title: 'Klara and the Sun', author: 'Kazuo Ishiguro', pages: 303, mood: 'tender, melancholy' },
];

/** The books whose title, author or mood holds the words, as the model reads them. */
export function searchBooks(query: string): Book[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return BOOKS.filter((book) => {
    const haystack = `${book.title} ${book.author} ${book.mood}`.toLowerCase();
    return words.every((word) => haystack.includes(word));
  });
}

export interface Reservation {
  status: 'reserved' | 'already-reserved' | 'unknown-title';
  title: string;
  pickup?: string;
}

/** Reserves a book by its exact title on the caller's shelf, as a write the visitor approves first. */
export function reserveBook(title: string, shelf: Set<string>): Reservation {
  const book = BOOKS.find((candidate) => candidate.title.toLowerCase() === title.trim().toLowerCase());
  if (!book) {
    return { status: 'unknown-title', title };
  }
  if (shelf.has(book.title)) {
    return { status: 'already-reserved', title: book.title, pickup: 'front desk' };
  }
  shelf.add(book.title);
  return { status: 'reserved', title: book.title, pickup: 'front desk' };
}
