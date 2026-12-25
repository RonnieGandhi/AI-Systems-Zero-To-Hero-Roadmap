import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: [
          "Googlebot",
          "Googlebot-Image",
          "Bingbot",
          "Slurp",
          "DuckDuckBot",
        ],
        allow: "/",
        disallow: "/api/",
      },
      {
        // Block aggressive/low-ROI crawlers; leave facebookexternalhit allowed so WhatsApp/IG/FB link previews keep working
        userAgent: [
          "meta-webindexer",
          "meta-externalagent",
          "FacebookBot",
          "Amazonbot",
          "AhrefsBot",
          "PetalBot",
        ],
        disallow: "/",
      },
      {
        userAgent: [
          "GPTBot",
          "ChatGPT-User",
          "ClaudeBot",
          "Claude-Web",
          "cohere-ai",
          "PerplexityBot",
          "OMGilibot",
          "YouBot",
          "Applebot-Extended",
        ],
        allow: "/",
        disallow: "/api/",
      },
      {
        userAgent: "*",
        allow: "/",
        disallow: "/api/",
        crawlDelay: 10,
      },
    ],
    sitemap: "https://thedesignround.com/sitemap.xml",
  };
}
