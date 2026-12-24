// The standalone MCP server: spawns it, then speaks JSON-RPC over HTTP — initialize, tools/list
// (reserve_book annotated as a write), and a search call answered from the catalog.

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const serverPath = fileURLToPath(new URL('./server.mjs', import.meta.url));
let child;
let base;

before(async () => {
  child = spawn(process.execPath, [serverPath], {
    env: { ...process.env, PORT: '0' },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  base = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('the MCP server did not start')), 15_000);
    child.stdout.on('data', (chunk) => {
      const match = /listening on (http:\/\/127\.0\.0\.1:\d+\/mcp)/.exec(String(chunk));
      if (match) {
        clearTimeout(timer);
        resolve(match[1]);
      }
    });
    child.once('exit', (code) => reject(new Error(`the MCP server exited early with ${code}`)));
  });
});

after(() => {
  child?.kill();
});

async function rpc(method, params, id = 1) {
  const response = await fetch(base, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
  });
  assert.equal(response.status, 200);
  return (await response.json()).result;
}

test('initialize answers as the bookshop server', async () => {
  const result = await rpc('initialize', {
    protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'test', version: '0.1.0' },
  });
  assert.equal(result.serverInfo.name, 'bookshop');
});

test('tools/list offers the search, the lookup and the write, annotated', async () => {
  const result = await rpc('tools/list', {});
  const byName = new Map(result.tools.map((tool) => [tool.name, tool]));
  assert.deepEqual([...byName.keys()].sort(), ['get_book', 'reserve_book', 'search_books']);
  assert.equal(byName.get('search_books').annotations.readOnlyHint, true);
  assert.equal(byName.get('reserve_book').annotations.readOnlyHint, false);
});

test('tools/call search_books answers from the catalog, and reserve_book reserves once', async () => {
  const found = await rpc('tools/call', { name: 'search_books', arguments: { query: 'calm' } });
  assert.match(found.content[0].text, /Piranesi/);
  const reserved = await rpc('tools/call', { name: 'reserve_book', arguments: { title: 'Gilead' } });
  assert.match(reserved.content[0].text, /"reserved"/);
  const again = await rpc('tools/call', { name: 'reserve_book', arguments: { title: 'Gilead' } });
  assert.match(again.content[0].text, /already-reserved/);
});
