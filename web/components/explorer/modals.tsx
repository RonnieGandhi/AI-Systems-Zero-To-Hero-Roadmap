type NoteModalProps = {
  title: string;
  value: string;
  placeholder: string;
  onChange: (value: string) => void;
  onClose: () => void;
};

type ConfirmDeleteModalProps = {
  message: string;
  onCancel: () => void;
  onConfirm: () => void;
};

export function NoteModal({ title, value, placeholder, onChange, onClose }: NoteModalProps) {
  return (
    <div className="note-modal-overlay" role="presentation" onClick={onClose}>
      <div className="note-modal" role="dialog" aria-modal="true" aria-label="Edit notes" onClick={(event) => event.stopPropagation()}>
        <h3>{title}</h3>
        <textarea
          className="note-input"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder}
          rows={8}
        />
        <div className="problem-head">
          <span className="muted">Stored locally in this browser.</span>
          <button type="button" className="badge" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

export function ConfirmDeleteModal({ message, onCancel, onConfirm }: ConfirmDeleteModalProps) {
  return (
    <div className="note-modal-overlay" role="presentation" onClick={onCancel}>
      <div
        className="note-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Confirm reset progress"
        onClick={(event) => event.stopPropagation()}
      >
        <h3>Delete saved progress?</h3>
        <p className="muted">{message}</p>
        <div className="confirm-modal-actions">
          <button type="button" className="badge" onClick={onCancel}>
            Cancel
          </button>
          <button type="button" className="badge badge-danger" onClick={onConfirm}>
            Yes, delete
          </button>
        </div>
      </div>
    </div>
  );
}
