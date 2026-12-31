import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV !== "production";

const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""} https://www.googletagmanager.com https://accounts.google.com https://cdn.jsdelivr.net`,
  "style-src 'self' 'unsafe-inline' https://accounts.google.com https://fonts.googleapis.com https://cdn.jsdelivr.net",
  "img-src 'self' blob: data: https:",
  "font-src 'self' data: https://fonts.gstatic.com https://cdn.jsdelivr.net",
  "connect-src 'self' https://www.google-analytics.com https://region1.google-analytics.com https://analytics.google.com https://www.googletagmanager.com https://accounts.google.com https://oauth2.googleapis.com https://cdn.jsdelivr.net",
  "frame-src 'self' https://accounts.google.com",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'",
  ...(isDev ? [] : ["upgrade-insecure-requests"]),
].join("; ");

const securityHeaders = [
  {
    key: "Strict-Transport-Security",
    value: "max-age=63072000; includeSubDomains",
  },
  {
    key: "X-Frame-Options",
    value: "SAMEORIGIN",
  },
  {
    key: "X-Content-Type-Options",
    value: "nosniff",
  },
  {
    key: "Referrer-Policy",
    value: "strict-origin-when-cross-origin",
  },
  {
    key: "Cross-Origin-Opener-Policy",
    value: "same-origin-allow-popups",
  },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
  },
  {
    key: "Content-Security-Policy",
    value: csp,
  },
];

const nextConfig: NextConfig = {
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: securityHeaders,
      },
      {
        source: "/(.*\\.(?:png|jpg|jpeg|gif|svg|ico|webp))$",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=31536000, immutable",
          },
        ],
      },
    ];
  },
  async redirects() {
    return [
      {
        source: "/system-design/sheets/arch30",
        destination: "/system-design/sheets/arch25",
        permanent: true,
      },
      {
        source: "/system-design/sheets/arch70",
        destination: "/system-design/sheets/arch50",
        permanent: true,
      },
      {
        source: "/system-design/sheets/arch100",
        destination: "/system-design/sheets/arch75",
        permanent: true,
      },
      {
        source: "/sheets/:sheet",
        destination: "/system-design/sheets/:sheet",
        permanent: true,
      },
      {
        source: "/system-design",
        destination: "/system-design/sheets/arch25",
        permanent: true,
      },
      {
        source: "/machine-coding",
        destination: "/machine-coding/sheets/maco30",
        permanent: true,
      },
      {
        source: "/system-design/technologies",
        destination: "/system-design/core-concepts",
        permanent: true,
      },
      {
        source: "/system-design/playbooks",
        destination: "/system-design/core-concepts",
        permanent: true,
      },
      {
        source: "/core-concepts",
        destination: "/system-design/core-concepts",
        permanent: true,
      },
      {
        source: "/core-concepts/:slug",
        destination: "/system-design/core-concepts/:slug",
        permanent: true,
      },
      {
        source: "/problems",
        destination: "/system-design/sheets/archAll",
        permanent: true,
      },
      {
        source: "/system-design/problems",
        destination: "/system-design/sheets/archAll",
        permanent: true,
      },
      {
        source: "/problems/:slug",
        destination: "/system-design/problems/:slug",
        permanent: true,
      },
      {
        source: "/interviews/:slug*",
        destination: "/system-design/sheets/archAll",
        permanent: true,
      },
      {
        source: "/system-design-roadmap",
        destination: "/system-design/sheets/archAll",
        permanent: true,
      },
      {
        source: "/backend-engineer-roadmap",
        destination: "/system-design/sheets/archAll",
        permanent: true,
      },
      {
        source: "/database-design-roadmap",
        destination: "/system-design/sheets/archAll",
        permanent: true,
      },
      {
        source: "/distributed-systems-roadmap",
        destination: "/system-design/sheets/archAll",
        permanent: true,
      },
      {
        source: "/low-level-design-roadmap",
        destination: "/system-design/sheets/archAll",
        permanent: true,
      },
      {
        source: "/microservices-architecture-roadmap",
        destination: "/system-design/sheets/archAll",
        permanent: true,
      },
      {
        source: "/senior-engineer-roadmap",
        destination: "/system-design/sheets/archAll",
        permanent: true,
      },
      {
        source: "/software-engineering-interview-roadmap",
        destination: "/system-design/sheets/archAll",
        permanent: true,
      },
      {
        source: "/staff-engineer-roadmap",
        destination: "/system-design/sheets/archAll",
        permanent: true,
      },
    ];
  },
};

export default nextConfig;
