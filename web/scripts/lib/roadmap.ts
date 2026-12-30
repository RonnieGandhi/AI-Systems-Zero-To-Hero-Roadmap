import fs from "node:fs";
import path from "node:path";

export const TRACK_SOURCES = [
  { key: "ai-infra", dir: "ai-infrastructure-and-llm-systems" },
  { key: "applied-ai", dir: "applied-ai-and-agent-engineering" },
] as const;

export type RoadmapTopic = {
  slug: string;
  title: string;
  chapter: number;
  chapterTitle: string;
  /** The optional plain line under the chapter heading. */
  chapterPurpose?: string;
  /** Module notes, relative to web/. */
  file: string;
};

/** Topics are the linked bullets under each "## Chapter N — Title" heading of tracks/<dir>.md. */
export function readRoadmap(dir: string): RoadmapTopic[] {
  const lines = fs.readFileSync(path.join("tracks", `${dir}.md`), "utf8").split("\n");
  const topics: RoadmapTopic[] = [];
  let chapter = 0;
  let chapterTitle = "";
  let chapterPurpose: string | undefined;

  for (const line of lines) {
    if (line.startsWith("## ")) {
      const heading = line.match(/^## Chapter (\d+) — (.+)$/);
      chapter = heading ? Number(heading[1]) : 0;
      chapterTitle = heading ? heading[2].trim() : "";
      chapterPurpose = undefined;
      continue;
    }
    if (chapter && line.trim() && !line.startsWith("- [")) chapterPurpose ??= line.trim();
    if (!chapter || !line.startsWith("- [")) continue;
    const item = line.match(/^- \[[ x]\] \[(.+)\]\((.+\/\d{2}-\d{2}-([a-z0-9-]+)\/README\.md)\)$/);
    if (!item) throw new Error(`tracks/${dir}.md: topic is not a module link: ${line}`);
    topics.push({ title: item[1], slug: item[3], chapter, chapterTitle, chapterPurpose, file: `tracks/${item[2]}` });
  }

  return topics;
}
