import type { NextConfig } from "next";

const isDevelopment = process.env.NODE_ENV === 'development';
const isVercelPreview = process.env.VERCEL_ENV === 'preview';

// Next.js emits inline bootstrap scripts on statically rendered pages, which
// need 'unsafe-inline' unless every page is rendered per request with a nonce.
// 'unsafe-eval' is only needed by the development server, and the Vercel
// toolbar only exists on preview deployments.
const scriptSources = [
  "'self'",
  "'unsafe-inline'",
  ...(isDevelopment ? ["'unsafe-eval'"] : []),
  'https://www.gstatic.com',
  'https://challenges.cloudflare.com', // Turnstile
  ...(isVercelPreview ? ['https://vercel.live'] : []),
];

// The API is same-origin. CORS headers are only sent for the configured site,
// never as a wildcard.
const apiCorsHeaders = process.env.NEXT_PUBLIC_BASE_URL
  ? [
      { key: 'Access-Control-Allow-Origin', value: process.env.NEXT_PUBLIC_BASE_URL },
      { key: 'Access-Control-Allow-Methods', value: 'POST, OPTIONS' },
      { key: 'Access-Control-Allow-Headers', value: 'Content-Type, Authorization' },
      { key: 'Access-Control-Max-Age', value: '86400' },
    ]
  : [];

const nextConfig: NextConfig = {
  /* config options here */
  webpack: (config, { isServer }) => {
    // Exclude service worker from being processed by webpack
    if (!isServer) {
      config.resolve.fallback = {
        ...config.resolve.fallback,
        fs: false,
        net: false,
        tls: false,
      };
    }
    return config;
  },

  async headers() {
    return [
      {
        // Apply security headers to all routes
        source: '/:path*',
        headers: [
          {
            key: 'X-DNS-Prefetch-Control',
            value: 'on',
          },
          {
            key: 'Strict-Transport-Security',
            value: 'max-age=63072000; includeSubDomains; preload',
          },
          {
            key: 'X-Frame-Options',
            value: 'DENY',
          },
          {
            key: 'X-Content-Type-Options',
            value: 'nosniff',
          },
          {
            key: 'Referrer-Policy',
            value: 'strict-origin-when-cross-origin',
          },
          {
            key: 'Permissions-Policy',
            value: 'camera=(), microphone=(), geolocation=(self), payment=()',
          },
          {
            key: 'Content-Security-Policy',
            value: [
              "default-src 'self'",
              `script-src ${scriptSources.join(' ')}`,
              "style-src 'self' 'unsafe-inline'",
              "img-src 'self' data: https: blob:",
              "font-src 'self' data:",
              "connect-src 'self' https://*.firebaseio.com https://*.googleapis.com https://fcm.googleapis.com wss://*.firebaseio.com https://basemaps.cartocdn.com https://*.basemaps.cartocdn.com",
              "worker-src 'self' blob:",
              "frame-src https://challenges.cloudflare.com",
              "frame-ancestors 'none'",
              "base-uri 'self'",
              "form-action 'self'",
              "object-src 'none'",
            ].join('; '),
          },
        ],
      },
      ...(apiCorsHeaders.length > 0
        ? [{ source: '/api/:path*', headers: apiCorsHeaders }]
        : []),
    ];
  },
};

export default nextConfig;
