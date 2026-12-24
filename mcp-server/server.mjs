// The bookshop's MCP server, served standalone over Streamable HTTP, statelessly (one server and
// transport per request, the pattern the SDK demo uses). Three tools: search_books and get_book
// only read; reserve_book writes, and says so with readOnlyHint false, so a client can gate it
// behind the visitor's approval.
//
// Production: set DATA_SOURCE_URL to an endpoint that returns { books: Book[] } and reserves via
// POST /reserve with { title }. Otherwise the built-in in-memory catalog is used (demo only).
//
// Run it: PORT=8787 ALLOWED_ORIGIN=https://your-site.com DATA_SOURCE_URL=https://api.your-site.com npm run mcp

import { createServer } from 'node:http';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';

const DEFAULT_BOOKS = [
  { title: 'Piranesi', author: 'Susanna Clarke', pages: 272, mood: 'calm, dreamlike' },
  { title: 'Gilead', author: 'Marilynne Robinson', pages: 247, mood: 'quiet, reflective' },
  { title: 'The Left Hand of Darkness', author: 'Ursula K. Le Guin', pages: 286, mood: 'thoughtful, cold' },
  { title: 'A Psalm for the Wild-Built', author: 'Becky Chambers', pages: 151, mood: 'gentle, hopeful' },
  { title: "The Hitchhiker's Guide to the Galaxy", author: 'Douglas Adams', pages: 216, mood: 'funny, absurd' },
  { title: 'Good Omens', author: 'Neil Gaiman and Terry Pratchett', pages: 412, mood: 'funny, warm' },
  { title: 'The Name of the Wind', author: 'Patrick Rothfuss', pages: 662, mood: 'epic, lyrical' },
  { title: 'Klara and the Sun', author: 'Kazuo Ishiguro', pages: 303, mood: 'tender, melancholy' },
];

const dataSourceUrl = process.env.DATA_SOURCE_URL || null;
const shelf = new Set();

let books = [...DEFAULT_BOOKS];

async function refreshBooks() {
  if (!dataSourceUrl) {
    return;
  }
  try {
    const response = await fetch(`${dataSourceUrl}/books`, {
      headers: { accept: 'application/json' },
    });
    if (!response.ok) {
      console.warn(`MCP data source returned ${response.status}; keeping cached catalog`);
      return;
    }
    const payload = await response.json();
    if (Array.isArray(payload.books)) {
      books = payload.books;
      console.log(`MCP catalog refreshed with ${books.length} books from ${dataSourceUrl}`);
    }
  } catch (reason) {
    console.warn(`MCP data source unavailable (${reason.message}); keeping cached catalog`);
  }
}

function searchBooks(query) {
  const words = String(query ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  return books.filter((book) => {
    const haystack = `${book.title} ${book.author} ${book.mood}`.toLowerCase();
    return words.every((word) => haystack.includes(word));
  });
}

async function reserveBook(title) {
  const wanted = String(title).trim().toLowerCase();
  const book = books.find((candidate) => candidate.title.toLowerCase() === wanted);
  if (!book) {
    return { status: 'unknown-title', title };
  }
  if (shelf.has(book.title)) {
    return { status: 'already-reserved', title: book.title, pickup: 'front desk' };
  }

  if (dataSourceUrl) {
    try {
      const response = await fetch(`${dataSourceUrl}/reserve`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ title: book.title }),
      });
      if (!response.ok) {
        return { status: 'unknown-title', title: book.title };
      }
      const result = await response.json();
      if (result.status === 'already-reserved') {
        return { status: 'already-reserved', title: book.title, pickup: 'front desk' };
      }
    } catch (reason) {
      console.warn(`MCP reserve failed (${reason.message}); falling back to in-memory shelf`);
    }
  }

  shelf.add(book.title);
  return { status: 'reserved', title: book.title, pickup: 'front desk' };
}

const TOOLS = [
  {
    name: 'search_books',
    description: 'Find the books of the catalog whose title, author or mood holds the words.',
    inputSchema: {
      type: 'object',
      properties: { query: { type: 'string', description: 'Words of a title, an author or a mood' } },
      required: ['query'],
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'get_book',
    description: 'Read one book of the catalog by its exact title.',
    inputSchema: {
      type: 'object',
      properties: { title: { type: 'string', description: 'The book\'s exact title' } },
      required: ['title'],
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'reserve_book',
    description: 'Reserve a book for pickup at the front desk. A write: ask the visitor first.',
    inputSchema: {
      type: 'object',
      properties: { title: { type: 'string', description: 'The book\'s exact title' } },
      required: ['title'],
    },
    annotations: { readOnlyHint: false, destructiveHint: false },
  },
];

function textResult(value) {
  return { content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value) }] };
}

function bookServer() {
  const server = new Server({ name: 'bookshop', version: '0.1.0' }, { capabilities: { tools: {} } });
  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: TOOLS }));
  server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
    const args = params.arguments ?? {};
    if (params.name === 'search_books') {
      return textResult(searchBooks(args.query));
    }
    if (params.name === 'get_book') {
      const wanted = String(args.title).trim().toLowerCase();
      const book = books.find((candidate) => candidate.title.toLowerCase() === wanted);
      return book
        ? textResult(book)
        : { isError: true, content: [{ type: 'text', text: `Unknown title ${args.title}` }] };
    }
    if (params.name === 'reserve_book') {
      const result = await reserveBook(args.title);
      return textResult(result);
    }
    return { isError: true, content: [{ type: 'text', text: `Unknown tool ${params.name}` }] };
  });
  return server;
}

const allowedOrigin = process.env.ALLOWED_ORIGIN ?? '*';

function corsHeaders(request) {
  return {
    'Access-Control-Allow-Origin': request.headers.origin && allowedOrigin === '*'
      ? request.headers.origin
      : allowedOrigin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'content-type, mcp-session-id, mcp-protocol-version, mcp-method, mcp-name',
    'Access-Control-Expose-Headers': 'mcp-session-id',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

const httpServer = createServer(async (request, response) => {
  const cors = corsHeaders(request);
  if (request.method === 'OPTIONS') {
    response.writeHead(204, cors).end();
    return;
  }
  const url = new URL(request.url ?? '/', 'http://127.0.0.1');
  if (url.pathname !== '/mcp' || request.method !== 'POST') {
    response.writeHead(404, cors).end('This address answers the bookshop MCP server at POST /mcp.\n');
    return;
  }
  const chunks = [];
  for await (const chunk of request) {
    chunks.push(chunk);
  }
  let body;
  try {
    body = chunks.length > 0 ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : undefined;
  } catch {
    response.writeHead(400, { ...cors, 'content-type': 'application/json' }).end(JSON.stringify({
      jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' },
    }));
    return;
  }
  const server = bookServer();
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  response.on('close', () => {
    void transport.close();
    void server.close();
  });
  try {
    await server.connect(transport);
    await transport.handleRequest(request, response, body);
  } catch {
    if (!response.headersSent) {
      response.writeHead(500, cors).end('Internal server error');
    }
  }
});

const port = Number(process.env.PORT ?? 8787);

async function start() {
  await refreshBooks();
  httpServer.listen(port, '127.0.0.1', () => {
    const address = httpServer.address();
    console.log(`bookshop MCP server listening on http://127.0.0.1:${address.port}/mcp`);
  });
}

const signals = ['SIGINT', 'SIGTERM'];
for (const signal of signals) {
  process.on(signal, () => {
    console.log(`received ${signal}, shutting down MCP server`);
    httpServer.close(() => process.exit(0));
  });
}

start();
