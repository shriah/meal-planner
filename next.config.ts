import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV === "development";

// Inline scripts and styles are allowed because the pages are static: a nonce would make each one render per request.
// The policy still limits where scripts load from and where the page can send data. Gemini is called from the browser.
const contentSecurityPolicy = Object.entries({
  "default-src": "'self'",
  "script-src": `'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src": "'self' 'unsafe-inline'",
  "img-src": "'self' blob: data:",
  "connect-src": "'self' https://generativelanguage.googleapis.com",
  "worker-src": "'self'",
  "object-src": "'none'",
  "base-uri": "'self'",
  "form-action": "'self'",
  "frame-ancestors": "'none'",
}).map(([directive, sources]) => `${directive} ${sources}`).join("; ");

const nextConfig: NextConfig = {
  // PGlite is only used in development, as the accounts' database.
  serverExternalPackages: ["@resvg/resvg-js", "@electric-sql/pglite"],
  poweredByHeader: false,
  experimental: {
    agentUpgrade: "security",
  },
  headers: async () => [
    {
      source: "/:path*",
      headers: [
        { key: "Content-Security-Policy", value: contentSecurityPolicy },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        // Browsers ignore it over plain http, so it does not affect local use.
        { key: "Strict-Transport-Security", value: "max-age=31536000" },
      ],
    },
    // Whoever has the address of a shared plan can read it, so it is kept out of search engines and other sites' logs.
    {
      source: "/share/:path*",
      headers: [
        { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" },
        { key: "Referrer-Policy", value: "no-referrer" },
      ],
    },
    // Reached only from a link in an email.
    {
      source: "/set-password",
      headers: [
        { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" },
        { key: "Referrer-Policy", value: "no-referrer" },
      ],
    },
  ],
};

export default nextConfig;
