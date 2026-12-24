'use client';

// A bookshop chat on the Vercel AI SDK, answered through AI Connect. The SDK session runs in this
// page (streamText, not useChat: useChat's default transport posts to a server route, and a server
// cannot reach the visitor's wallet). The only change from a plain Vercel AI SDK program is the
// provider's options: apiKey is the placeholder the wallet ignores, and fetch is AiConnect.fetch,
// which sends each request to the wallet and returns the answer in the SDK's format. The model
// name is never read either — the visitor's account and the model they picked for this site in
// AI Wallet answer, whatever the program asks for, on any of the three protocols below.
//
// The conversation is kept whole (useBookChat): each run sends the system instructions, every
// earlier exchange and the new question, so follow-ups read in context. Failures are shown with
// failureText, the visitor's localized words, never the developer's error message.

import { useState } from 'react';
import type { FormEvent } from 'react';
import { AiConnect } from '@tensorpass/aiconnect';
import type { ConnectionState } from '@tensorpass/aiconnect';
import { AiConnectProvider, ConnectButton, useAiConnect } from '@tensorpass/aiconnect-react';
import { PROTOCOLS } from '../lib/ai.ts';
import type { Protocol } from '../lib/ai.ts';
import type { Book } from '../lib/catalog.ts';
import { useBookChat } from '../lib/useBookChat.ts';
import type { Turn } from '../lib/useBookChat.ts';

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

function TurnArticle({ turn }: { turn: Turn }) {
  return (
    <article className="turn">
      <p><strong>{turn.question}</strong></p>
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

function Chat() {
  const { client, state } = useAiConnect();
  const [protocol, setProtocol] = useState<Protocol>('openai');
  const [question, setQuestion] = useState('');
  const failureAccount = state.status === 'connected' ? state.providerName : 'AI Wallet';
  const { turns, send, stop, newChat, busy, error } = useBookChat(client, protocol, failureAccount);

  const ask = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void send(question);
    setQuestion('');
  };

  return (
    <main>
      <h1>Bookshop assistant</h1>
      <p>
        This chat is the Vercel AI SDK running in your browser. Each answer runs on your own AI
        account through AI Wallet — this site holds no provider key and pays nothing for it.
      </p>
      <ConnectionStatus state={state} />
      <ProtocolPicker protocol={protocol} busy={busy} onPick={setProtocol} />
      {state.status !== 'connected' ? <ConnectButton /> : null}
      {turns.map((turn, index) => <TurnArticle key={index} turn={turn} />)}
      {error ? <p role="alert">{error}</p> : null}
      <form onSubmit={ask}>
        <input
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
          placeholder="A calm book for tonight?"
          aria-label="Ask a question"
        />
        {busy
          ? <button type="button" onClick={stop}>Stop</button>
          : <button type="submit">Send</button>}
        <button type="button" disabled={busy || turns.length === 0} onClick={newChat}>New chat</button>
      </form>
    </main>
  );
}

export default function Page() {
  // One client for the page. A site key (https://tensorpass.app/docs/quickstart/site-key) turns on
  // the free answers and the TensorPass sign-in for visitors without AI Wallet.
  const [client] = useState(() => new AiConnect({
    siteKey: process.env.NEXT_PUBLIC_TENSORPASS_SITE_KEY,
  }));
  return (
    <AiConnectProvider client={client} locale="en">
      <Chat />
    </AiConnectProvider>
  );
}
