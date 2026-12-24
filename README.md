# AI Connect with the Vercel AI SDK — a Next.js demo

A small Next.js (App Router) bookshop chat built on the [Vercel AI SDK](https://ai-sdk.dev), answered through [AI Connect](https://github.com/tensorpass/aiconnect) on **each visitor's own AI account**. The site holds no provider key, has no server route for chat, and pays nothing per answer.

The whole integration is the provider's options — the SDK code around it is unchanged:

```ts
import { createOpenAI } from '@ai-sdk/openai';

const aiconnect = new AiConnect({ siteKey: process.env.NEXT_PUBLIC_TENSORPASS_SITE_KEY });
const openai = createOpenAI({ apiKey: aiconnect.sdkOptions.apiKey, fetch: aiconnect.fetch });
const result = streamText({ model: openai('gpt-4o-mini'), /* …your usual options… */ });
```

`aiconnect.fetch` sends each SDK request to AI Wallet in the visitor's browser and returns the answer in the SDK's format. The placeholder API key and the model name are never read: the account the visitor picked for this site in the wallet answers, with its own model. Any of the visitor's accounts (ChatGPT, Claude, Gemini, Grok, OpenRouter, API keys…) can answer a request written for any other provider's protocol. The other SDKs — OpenAI, Anthropic, Google Gen AI, LangChain — take the same two options; see the [guide](https://tensorpass.app/docs/guides/existing-sdks).

Two details worth knowing:

- **The session runs in the page**, via `streamText` in a client component — not `useChat`, whose default transport posts to a server route, and a server cannot reach the visitor's wallet. `src/app/page.tsx` streams `result.fullStream` into React state: text deltas append to the answer, tool calls and results show as they happen, Stop aborts the SDK (and with it the wallet's answer).
- **Tools are ordinary Vercel AI SDK tools.** This demo's one tool, `search_books`, runs in the page over a small in-page catalog (`src/lib/catalog.ts`), and its results render as book cards under the turn. A real site serves its tools from an MCP server and reads them with `McpToolSource`, or defines client tools over its own data — the SDK loop is the same. See [Expose your site's tools over MCP](https://tensorpass.app/docs/guides/mcp-tools).
- **The conversation is kept whole.** Each run sends the system instructions, every earlier exchange (questions, answers, tool calls and results, from the SDK's `responseMessages`) and the new question, so follow-ups like *"the second one, cheaper?"* read in context. **New chat** starts over.
- **Any protocol, the same account.** The switcher above the chat re-runs the same conversation through the OpenAI, Anthropic or Google provider shape (`@ai-sdk/openai`, `@ai-sdk/anthropic`, `@ai-sdk/google`, all with the same two options in `src/lib/ai.ts`). The visitor's wallet account answers every protocol; only the wire format changes.
- **Failures are the visitor's words.** Errors render through `failureText` from `@tensorpass/aiconnect-react` with the answering account's name, never the developer's error message — and the status line names the account (and model) answering, or how many free answers a site-keyed site has left.
- **Tools from an MCP server, behind the same loop.** Switch **Tools** to *MCP server* and the same chat reads `search_books`, `get_book` and `reserve_book` from the standalone server in `mcp-server/` (`npm run mcp`, stateless Streamable HTTP) through `McpToolSource`. Try it: start the MCP server in a second terminal, pick *MCP server*, and ask the same questions.
- **Writes wait for the visitor.** `reserve_book` never runs silently: its card shows the call and waits for Approve or Decline, in both tool modes (in MCP mode, any tool the server does not annotate `readOnlyHint: true` is gated the same way). A decline goes back to the model as the tool result, so it can say so and carry on.
- **The wire inspector** (below the chat) logs each request the SDK sends through the wallet, each response status, and each tool call — the protocol translation, made visible.
- **Five languages, right to left included.** The language switcher drives the connect window, the failure texts and this page's direction through the provider's locale; the `--aic-*` design tokens carry the theme (light and dark) for the page's own parts.
- **The conversation survives a reload — for its own account only.** Finished exchanges are kept in the tab's `sessionStorage` under the account and sign-in that answered them; another account (or a signed-out page) forgets the record instead of sending one visitor's conversation to the next visitor's model. **New chat** forgets it at once.
- **Attachments** — images, PDFs and text files ride with the question as model content parts (5 MB per file, prepared in `src/lib/attachments.ts`); a model that reads images sees them, others read the file's name and text stand-ins.
- **A structured recommendation card** — under any turn whose search gave books, *Recommend one* runs a schema-constrained `generateObject` on the same wallet session and renders the pick as a card; the pick is checked against the search results before it renders, so it can only name a book the catalog search actually gave.
- **Production security headers** — `next.config.ts` sends a Content-Security-Policy whose `connect-src` names every browser-called address (this origin, `openrouter.ai`, `plan.tensorpass.app`, and the TensorPass app's loopback ports from `LOCAL_CONNECT_SOURCES`, each port listed alone) plus `nosniff`; development keeps only `nosniff` so Next's tooling is unaffected.
- **Accessible by default** — the conversation is a polite live region, the approval card takes focus when it appears, focus returns to the question box when an answer ends, and `prefers-reduced-motion` disables animation. Playwright smoke tests (`e2e/`) cover the pickers, RTL switch, MCP mode and inspector in CI.

## Run it

Needs Node.js 26 or later.

```bash
npm install
cp .env.example .env.local   # optional: your site key, see below
npm run dev        # http://localhost:3000
npm run mcp        # optional: the bookshop MCP server on http://127.0.0.1:8787/mcp (second terminal)
npm run lint       # ESLint, the SDK repository's style rules
npm run typecheck
npm test           # catalog, store, attachment and recommendation unit tests + the MCP server over HTTP
npm run build      # production build
npm run test:e2e   # Playwright smoke tests of the built page (install Chromium once: npx playwright install chromium)
```

Fixes in either this repository or upstream are reported in the letter format described in [CONTRIBUTING.md](CONTRIBUTING.md).

CI (`.github/workflows/ci.yml`) runs lint, typecheck, tests and the production build on every push and pull request.

To answer questions, connect an AI account: install [AI Wallet](https://tensorpass.app/wallet) (Chrome/Edge/Brave/Opera/Firefox extension, or the TensorPass app on iOS/Android) and press **Connect** in the chat, or sign in with OpenRouter / the TensorPass plan from the same window. With a site key (`NEXT_PUBLIC_TENSORPASS_SITE_KEY`, from `npx @tensorpass/aiconnect site-key <your-domain>`), visitors without an account also get 3 free answers in 24 hours.

Then ask it to *"find me a calm book"* — watch it search the catalog before answering.

## Adapt it

- **Your data:** replace `BOOKS` in `src/lib/catalog.ts`, or point the tool's `execute` at your API/MCP server.
- **Your SDK:** swap `createOpenAI` for `createAnthropic`/`createGoogleGenerativeAI` from `@ai-sdk/*` with the same two options, or pass `aiconnect.sdkOptions` to the OpenAI/Anthropic/GoogleGenAI/LangChain clients directly.
- **A ready-made interface instead of your own:** `@tensorpass/aiconnect-react` also ships `useAiChat` and the `AiChatPanel`/`AiChatPopup`/`AiChatInline`/`AiChatPage`/`AiSearch` modules, which run the same wallet connection and guards with no SDK of your own.

Built by Wisdom Dosoo (@wisdom-dosoo) as an application piece for TensorPass. AI Connect itself is Apache-2.0 software by TensorPass: https://github.com/tensorpass/aiconnect
