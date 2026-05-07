type ViewMode = "list" | "grouped";

type ViewModeToggleProps = {
  viewMode: ViewMode;
  onChange: (mode: ViewMode) => void;
  onReset: () => void;
};

export function ViewModeToggle({ viewMode, onChange, onReset }: ViewModeToggleProps) {
  return (
    <div className="view-switch-inline">
      <div className="segmented-toggle segmented-toggle-compact" role="tablist" aria-label="View mode">
        <button
          type="button"
          className={viewMode === "list" ? "segment segment-active" : "segment"}
          onClick={() => onChange("list")}
        >
          List
        </button>
        <button
          type="button"
          className={viewMode === "grouped" ? "segment segment-active" : "segment"}
          onClick={() => onChange("grouped")}
        >
          Grouped
        </button>
      </div>

      <button type="button" className="badge badge-danger" onClick={onReset}>
        Delete progress
      </button>
    </div>
  );
}
