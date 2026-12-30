import { STUDY_LOOP, type TrackMeta } from "@/lib/tracks";

/** How to work through any topic in a track, shared by the study guide and the prep plan. */
export function TrackStudyLoop({ track }: { track: TrackMeta }) {
  return (
    <section className="group-card stack-sm">
      <h2 className="text-lg font-bold text-[var(--fg)]">How to study a topic</h2>
      <ol className="list-decimal pl-5 space-y-2 text-sm mt-2 text-[var(--muted)]">
        {STUDY_LOOP.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
      <p className="text-sm text-[var(--muted)]">{track.completionStandard}</p>
    </section>
  );
}
