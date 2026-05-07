"use client";

export type DonutSegment = {
  level: "easy" | "medium" | "hard" | "default";
  dasharray: string;
  dashoffset: number;
};

export type LegendItem = {
  level: "easy" | "medium" | "hard" | "default";
  /** Display label — falls back to `level` if omitted. */
  label?: string;
  solved: number;
  total: number;
};

type ProgressPanelProps = {
  solvedCount: number;
  total: number;
  completionPercent: number;
  donutRadius: number;
  donutSegments: DonutSegment[];
  /** Pass difficulty breakdown to show the legend alongside the donut. */
  legend?: LegendItem[];
  /** Label shown inside the donut centre. Defaults to "Solved". */
  centerLabel?: string;
};

export function ProgressPanel({
  solvedCount,
  total,
  completionPercent,
  donutRadius,
  donutSegments,
  legend,
  centerLabel = "Solved",
}: ProgressPanelProps) {
  return (
    <div className="progress-panel">
      <div className="progress-layout">
        <div className="progress-main stack-sm">
          <div className="progress-kpi-row">
            <div>
              <p className="progress-label">Overall progress</p>
              <p className="progress-value">
                {solvedCount}/{total} solved
              </p>
            </div>
            <p className="progress-percent">{completionPercent}%</p>
          </div>
          <div className="progress-head">
            <p className="muted">Saved locally in this browser.</p>
          </div>
          <div className="progress-track">
            <span className="progress-fill" style={{ width: `${completionPercent}%` }} />
          </div>
        </div>

        <div className="donut-panel">
          {legend && legend.length > 0 ? (
            <div className="progress-legend" aria-label="Difficulty progress">
              {legend.map((item) => (
                <p key={item.level} className={`legend-row legend-${item.level}`}>
                  <span>{item.label ?? item.level}</span>
                  <span>
                    {item.solved}/{item.total}
                  </span>
                </p>
              ))}
            </div>
          ) : null}

          <div
            className="donut-wrap"
            role="img"
            aria-label={`${centerLabel} ${solvedCount} out of ${total}`}
          >
            <svg viewBox="0 0 120 120" className="progress-donut" aria-hidden="true">
              <circle className="donut-track" cx="60" cy="60" r={donutRadius} />
              {donutSegments.map((segment) => (
                <circle
                  key={segment.level}
                  className={`donut-segment donut-segment-${segment.level}`}
                  cx="60"
                  cy="60"
                  r={donutRadius}
                  strokeDasharray={segment.dasharray}
                  strokeDashoffset={segment.dashoffset}
                />
              ))}
            </svg>
            <div className="donut-center">
              <p className="donut-value">
                {solvedCount}/{total}
              </p>
              <p className="donut-label">{centerLabel}</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
