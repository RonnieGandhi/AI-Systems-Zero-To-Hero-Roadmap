type ViewMode = "list" | "grouped";

type ViewModeToggleProps = {
  viewMode: ViewMode;
  onChange: (mode: ViewMode) => void;
  onReset: () => void;
  onToggleCollapseAll?: () => void;
  allCollapsed?: boolean;
};

export function ViewModeToggle({ viewMode, onChange, onReset, onToggleCollapseAll, allCollapsed }: ViewModeToggleProps) {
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

      {viewMode === "grouped" && onToggleCollapseAll && (
        <button 
          type="button" 
          className="badge" 
          style={{ background: 'var(--bg-panel)', border: '1px solid var(--line)', color: 'var(--text-secondary)', cursor: 'pointer', transition: 'color 0.2s ease' }}
          onClick={onToggleCollapseAll}
          onMouseOver={(e) => e.currentTarget.style.color = 'var(--text-primary)'}
          onMouseOut={(e) => e.currentTarget.style.color = 'var(--text-secondary)'}
        >
          {allCollapsed ? "Expand All" : "Collapse All"}
        </button>
      )}

      <button type="button" className="badge badge-danger" onClick={onReset}>
        Delete progress
      </button>
    </div>
  );
}
