import { topics as aiInfraTopics } from "@/content/ai-infra/topics.generated";
import { topics as appliedAiTopics } from "@/content/applied-ai/topics.generated";
import type { TrackKey, TrackTopic } from "@/lib/tracks";

const TOPICS: Record<TrackKey, readonly TrackTopic[]> = {
  "ai-infra": aiInfraTopics,
  "applied-ai": appliedAiTopics,
};

export function getTrackTopics(track: TrackKey): readonly TrackTopic[] {
  return TOPICS[track];
}

export function getTrackTopic(track: TrackKey, slug: string): TrackTopic | undefined {
  return TOPICS[track].find((topic) => topic.slug === slug);
}
