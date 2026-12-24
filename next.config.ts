// Security headers for production builds. The Content-Security-Policy's connect-src names every
// address AI Connect calls from the browser: this origin (the optional MCP server is cross-origin
// in development only), the web accounts' hosts, and the TensorPass app's loopback ports on
// Android — each port listed alone, never a wildcard, so the page cannot reach other local
// services. Development keeps only the nosniff header, so Next's dev tooling is unaffected.
import type { NextConfig } from 'next';
import { LOCAL_CONNECT_SOURCES } from '@tensorpass/aiconnect/local-connection';

const nextConfig: NextConfig = {
  async headers() {
    const base = [{ key: 'X-Content-Type-Options', value: 'nosniff' }];
    if (process.env.NODE_ENV !== 'production') {
      return [{ source: '/:path*', headers: base }];
    }
    const connectSrc = [
      "'self'",
      'https://openrouter.ai',
      'https://plan.tensorpass.app',
      ...LOCAL_CONNECT_SOURCES,
    ].join(' ');
    return [{
      source: '/:path*',
      headers: [
        ...base,
        {
          key: 'Content-Security-Policy',
          value: [
            "default-src 'self'",
            "script-src 'self' 'unsafe-inline'",
            `connect-src ${connectSrc}`,
            "img-src 'self' data: blob:",
            "style-src 'self' 'unsafe-inline'",
            "font-src 'self' data:",
            "base-uri 'self'",
            "frame-ancestors 'none'",
          ].join('; '),
        },
      ],
    }];
  },
};

export default nextConfig;
