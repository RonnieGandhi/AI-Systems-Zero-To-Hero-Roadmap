import type { NextConfig } from "next";

const nextConfig: NextConfig = {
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
        source: "/sheets/arch30",
        destination: "/sheets/arch25",
        permanent: true,
      },
      {
        source: "/sheets/arch70",
        destination: "/sheets/arch50",
        permanent: true,
      },
      {
        source: "/sheets/arch100",
        destination: "/sheets/arch75",
        permanent: true,
      },
    ];
  },
};

export default nextConfig;
