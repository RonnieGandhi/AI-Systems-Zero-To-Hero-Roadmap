import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async headers() {
    return [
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
    ];
  },
};

export default nextConfig;
