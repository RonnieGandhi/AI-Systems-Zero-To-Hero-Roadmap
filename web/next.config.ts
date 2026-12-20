import type { NextConfig } from "next";

const securityHeaders = [
  {
    key: "Strict-Transport-Security",
    value: "max-age=31536000",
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
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=()",
  },
  {
    key: "Content-Security-Policy",
    value: "default-src 'self'; script-src 'self' 'unsafe-eval' 'unsafe-inline' https: http:; style-src 'self' 'unsafe-inline' https: http:; img-src 'self' blob: data: https: http:; font-src 'self' data: https: http:; connect-src 'self' wss: https: http:; worker-src 'self' blob:; frame-ancestors 'self';",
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
