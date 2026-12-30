import fs from "node:fs";
import path from "node:path";
import { getTrackTopics } from "@/lib/track-content";
import { TRACKS, type TrackTopic } from "@/lib/tracks";

/** Site route for every module, keyed by its file, so relative links in the notes resolve on the web. */
function routesByFile(): Map<string, string> {
  return new Map(
    TRACKS.flatMap((track) =>
      getTrackTopics(track.key).map((topic): [string, string] => [topic.file, `${track.href}/${topic.slug}`]),
    ),
  );
}

export function getTrackNotes(topic: TrackTopic): string {
  const routes = routesByFile();
  // The literal "tracks" segment keeps the build's file tracing scoped to that folder.
  const file = path.join(process.cwd(), "tracks", topic.file.replace(/^tracks\//, ""));
  const markdown = fs.readFileSync(file, "utf8");
  return markdown.replace(/\]\((\.[^)\s#]+\.md)(#[^)\s]*)?\)/g, (match, target: string, hash = "") => {
    const route = routes.get(path.posix.join(path.posix.dirname(topic.file), target));
    return route ? `](${route}${hash})` : match;
  });
}
