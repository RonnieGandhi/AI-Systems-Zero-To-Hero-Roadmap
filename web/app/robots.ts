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
        // Block Meta AI training / legacy crawlers; allow meta-webindexer (Meta AI search citations) and facebookexternalhit (link previews)
        userAgent: [
          "meta-externalagent",
          "FacebookBot",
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
          "meta-webindexer",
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
