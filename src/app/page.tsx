'use client';

// A bookshop chat on the Vercel AI SDK, answered through AI Connect. The SDK session runs in this
// page (streamText, not useChat: useChat's default transport posts to a server route, and a server
// cannot reach the visitor's wallet). The only change from a plain Vercel AI SDK program is the
// provider's options: apiKey is the placeholder the wallet ignores, and fetch is AiConnect.fetch,
// which sends each request to the wallet and returns the answer in the SDK's format. The model
// name is never read either — the visitor's account and the model they picked for this site in
// AI Wallet answer, whatever the program asks for, on any of the three protocols below.
//
// Tools run from the catalog in the page or from the bookshop's MCP server (npm run mcp), behind
// the same loop; reserve_book, the write, waits on the visitor's approval card either way. The
// conversation is kept whole (useBookChat), failures are the visitor's localized words
// (failureText), and the wire inspector shows each request the SDK sends through the wallet.

import { useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import { AiConnect, McpToolSource } from '@tensorpass/aiconnect';
import type { ConnectionState } from '@tensorpass/aiconnect';
import { AiConnectProvider, ConnectButton, useAiConnect } from '@tensorpass/aiconnect-react';
import type { Locale } from '@tensorpass/aiconnect-react';
import { PROTOCOLS } from '../lib/ai.ts';
import type { Protocol, ToolMode } from '../lib/ai.ts';
import type { Book } from '../lib/catalog.ts';
import { prepareAttachment } from '../lib/attachments.ts';
import type { PreparedAttachment } from '../lib/attachments.ts';
import { useBookChat } from '../lib/useBookChat.ts';
import type { PendingApproval, Turn } from '../lib/useBookChat.ts';

const LOCALES: { id: Locale; label: string }[] = [
  { id: 'en', label: 'English' },
  { id: 'fr', label: 'Français' },
  { id: 'he', label: 'עברית' },
  { id: 'ar', label: 'العربية' },
  { id: 'zh', label: '中文' },
];

const DEFAULT_MCP_URL = 'http://127.0.0.1:8787/mcp';

function BookCards({ books }: { books: Book[] }) {
  return (
    <div className="cards">
      {books.map((book) => (
        <div className="card" key={book.title}>
          <strong>{book.title}</strong>
          <span>{book.author} · {book.pages} pages</span>
          <span>{book.mood}</span>
        </div>
      ))}
    </div>
  );
}

function TurnArticle({ turn, index, onRecommend }: {
  turn: Turn;
  index: number;
  onRecommend: (index: number) => void;
}) {
  const searched = turn.tools.some((activity) => activity.books);
  return (
    <article className="turn">
      <p><strong>{turn.question}</strong></p>
      {turn.attachments.length > 0 ? <p className="tool">Attached: {turn.attachments.join(', ')}</p> : null}
      {turn.tools.map((activity) => (
        <div key={activity.id}>
          <p className="tool">
            {activity.name}
            {activity.result === null ? '…' : activity.books ? '' : `: ${activity.result}`}
          </p>
          {activity.books ? <BookCards books={activity.books} /> : null}
        </div>
      ))}
      <p>{turn.answer}</p>
      {turn.recommendation ? (
        <div className="card recommendation">
          <strong>Top pick: {turn.recommendation.title}</strong>
          <span>{turn.recommendation.author}</span>
          <span>{turn.recommendation.reason}</span>
        </div>
      ) : searched ? (
        <button
          type="button"
          className="choice"
          disabled={turn.recommending}
          onClick={() => onRecommend(index)}
        >
          {turn.recommending ? 'Choosing…' : 'Recommend one from these results'}
        </button>
      ) : null}
    </article>
  );
}

function ConnectionStatus({ state }: { state: ConnectionState }) {
  const freeLeft = state.status === 'noWallet' ? (state.free?.left ?? null) : null;
  const text = state.status === 'connected'
    ? `Answering with your ${state.providerName} account${state.model ? ` (${state.model})` : ''}.`
    : freeLeft === null
      ? null
      : freeLeft > 0
        ? `${freeLeft} free answer${freeLeft === 1 ? '' : 's'} left on this site.`
        : 'The free answers on this site are used up.';
  return <p className="status" role="status">{text}</p>;
}

function ProtocolPicker({ protocol, busy, onPick }: {
  protocol: Protocol;
  busy: boolean;
  onPick: (protocol: Protocol) => void;
}) {
  return (
    <p className="status">
      Protocol:{' '}
      {PROTOCOLS.map((entry) => (
        <button
          key={entry.id}
          type="button"
          className="choice"
          aria-pressed={protocol === entry.id}
          disabled={busy}
          onClick={() => onPick(entry.id)}
        >
          {entry.label}
        </button>
      ))}
    </p>
  );
}

function LocalePicker({ locale, onPick }: { locale: Locale; onPick: (locale: Locale) => void }) {
  return (
    <p className="status">
      Language:{' '}
      {LOCALES.map((entry) => (
        <button
          key={entry.id}
          type="button"
          className="choice"
          aria-pressed={locale === entry.id}
          onClick={() => onPick(entry.id)}
        >
          {entry.label}
        </button>
      ))}
    </p>
  );
}

function ToolModePicker({ kind, url, busy, onKind, onUrl }: {
  kind: 'page' | 'mcp';
  url: string;
  busy: boolean;
  onKind: (kind: 'page' | 'mcp') => void;
  onUrl: (url: string) => void;
}) {
  return (
    <p className="status">
      Tools:{' '}
      <button
        type="button"
        className="choice"
        aria-pressed={kind === 'page'}
        disabled={busy}
        onClick={() => onKind('page')}
      >
        In this page
      </button>
      <button
        type="button"
        className="choice"
        aria-pressed={kind === 'mcp'}
        disabled={busy}
        onClick={() => onKind('mcp')}
      >
        MCP server
      </button>
      {kind === 'mcp' ? (
        <input
          value={url}
          onChange={(event) => onUrl(event.target.value)}
          aria-label="MCP server address"
          size={28}
        />
      ) : null}
    </p>
  );
}

function AttachmentBar({ attachments, onAttach, onRemove }: {
  attachments: PreparedAttachment[];
  onAttach: (event: ChangeEvent<HTMLInputElement>) => void;
  onRemove: (at: number) => void;
}) {
  return (
    <>
      {attachments.length > 0 ? (
        <p className="status">
          Attachments:{' '}
          {attachments.map((attachment, at) => (
            <span key={`${attachment.name}-${at}`}>
              <button
                type="button"
                className="choice"
                aria-label={`Remove ${attachment.name}`}
                onClick={() => onRemove(at)}
              >
                {attachment.name} ×
              </button>{' '}
            </span>
          ))}
        </p>
      ) : null}
      <label className="choice">
        Attach{' '}
        <input
          type="file"
          multiple
          accept="image/*,application/pdf,.txt,.md,text/plain"
          aria-label="Attach image, PDF or text files"
          onChange={onAttach}
        />
      </label>
    </>
  );
}

function ApprovalCard({ pending, onApprove, onDecline }: {
  pending: PendingApproval;
  onApprove: () => void;
  onDecline: () => void;
}) {
  return (
    <div className="approval" role="alertdialog" aria-label={`Approve ${pending.name}`}>
      <p>
        <strong>{pending.name}</strong> — {pending.args}
      </p>
      <button type="button" className="primary" autoFocus onClick={onApprove}>Approve</button>{' '}
      <button type="button" onClick={onDecline}>Decline</button>
    </div>
  );
}

function WireInspector({ lines, onClear }: { lines: string[]; onClear: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <p className="status">
        <button
          type="button"
          className="choice"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          Wire inspector ({lines.length})
        </button>{' '}
        {open && lines.length > 0
          ? <button type="button" className="choice" onClick={onClear}>Clear</button>
          : null}
      </p>
      {open ? <pre className="wire">{lines.length > 0 ? lines.join('\n') : 'No requests yet.'}</pre> : null}
    </div>
  );
}

function Chat({ locale, onLocale }: { locale: Locale; onLocale: (locale: Locale) => void }) {
  const { client, state } = useAiConnect();
  const [protocol, setProtocol] = useState<Protocol>('openai');
  const [question, setQuestion] = useState('');
  const [mcpKind, setMcpKind] = useState<'page' | 'mcp'>('page');
  const [mcpUrl, setMcpUrl] = useState(DEFAULT_MCP_URL);
  const mode: ToolMode = useMemo(
    () => (mcpKind === 'mcp'
      ? { kind: 'mcp', source: new McpToolSource(mcpUrl, 'Bookshop') }
      : { kind: 'page' }),
    [mcpKind, mcpUrl],
  );
  const failureAccount = state.status === 'connected' ? state.providerName : 'AI Wallet';
  const ownerKey = state.status === 'connected'
    ? `connected:${state.account ?? state.providerName}:${state.signInId ?? ''}`
    : null;
  const chat = useBookChat({ client, protocol, mode, locale, failureAccount, ownerKey });
  const {
    turns, send, stop, newChat, busy, error, recommend,
    pending, approve, decline, wire, clearWire,
  } = chat;
  const [attachments, setAttachments] = useState<PreparedAttachment[]>([]);
  const [attachError, setAttachError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const wasBusy = useRef(false);

  // Return focus to the question box when an answer ends, so the next question needs no hunt.
  useEffect(() => {
    if (wasBusy.current && !busy) {
      inputRef.current?.focus();
    }
    wasBusy.current = busy;
  }, [busy]);

  const attach = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = [...(event.target.files ?? [])];
    event.target.value = '';
    setAttachError(null);
    try {
      const prepared = await Promise.all(files.map((file) => prepareAttachment(file)));
      setAttachments((current) => [...current, ...prepared]);
    } catch (reason) {
      setAttachError(reason instanceof Error ? reason.message : String(reason));
    }
  };

  const ask = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void send(question, attachments);
    setQuestion('');
    setAttachments([]);
  };

  return (
    <main dir={locale === 'he' || locale === 'ar' ? 'rtl' : 'ltr'} lang={locale}>
      <h1>Bookshop assistant</h1>
      <p>
        This chat is the Vercel AI SDK running in your browser. Each answer runs on your own AI
        account through AI Wallet — this site holds no provider key and pays nothing for it.
      </p>
      <ConnectionStatus state={state} />
      <ProtocolPicker protocol={protocol} busy={busy} onPick={setProtocol} />
      <LocalePicker locale={locale} onPick={onLocale} />
      <ToolModePicker kind={mcpKind} url={mcpUrl} busy={busy} onKind={setMcpKind} onUrl={setMcpUrl} />
      {state.status !== 'connected' ? <ConnectButton /> : null}
      <div aria-live="polite" aria-label="Conversation">
        {turns.map((turn, index) => (
          <TurnArticle key={index} turn={turn} index={index} onRecommend={recommend} />
        ))}
      </div>
      {pending ? <ApprovalCard pending={pending} onApprove={approve} onDecline={decline} /> : null}
      {error ? <p role="alert">{error}</p> : null}
      {attachError ? <p role="alert">{attachError}</p> : null}
      <AttachmentBar
        attachments={attachments}
        onAttach={attach}
        onRemove={(at) => setAttachments((current) => current.filter((_, i) => i !== at))}
      />
      <form onSubmit={ask}>
        <input
          ref={inputRef}
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
          placeholder="A calm book for tonight?"
          aria-label="Ask a question"
        />
        {busy
          ? <button type="button" onClick={stop}>Stop</button>
          : <button type="submit" className="primary">Send</button>}
        <button type="button" disabled={busy || turns.length === 0} onClick={newChat}>New chat</button>
      </form>
      <WireInspector lines={wire} onClear={clearWire} />
    </main>
  );
}

export default function Page() {
  // One client for the page. A site key (https://tensorpass.app/docs/quickstart/site-key) turns on
  // the free answers and the TensorPass sign-in for visitors without AI Wallet.
  const [client] = useState(() => new AiConnect({
    siteKey: process.env.NEXT_PUBLIC_TENSORPASS_SITE_KEY,
  }));
  const [locale, setLocale] = useState<Locale>('en');
  return (
    <AiConnectProvider client={client} locale={locale}>
      <Chat locale={locale} onLocale={setLocale} />
    </AiConnectProvider>
  );
}
