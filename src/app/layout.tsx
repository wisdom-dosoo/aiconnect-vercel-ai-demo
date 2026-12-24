import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import '@tensorpass/aiconnect-design/tokens.css';
import '@tensorpass/aiconnect-react/styles.css';
import './globals.css';

export const metadata: Metadata = {
  title: 'Bookshop assistant — Vercel AI SDK through AI Connect',
  description: 'The Vercel AI SDK, unchanged but for one fetch option, answered on each visitor\'s own AI account.',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
