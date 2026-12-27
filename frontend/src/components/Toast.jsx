import React from "react";
import { IconAlert, IconCheck, IconClose } from "./Icons";

export default function ToastContainer({ toasts, onDismiss }) {
  if (!toasts || toasts.length === 0) return null;
  return (
    <div className="toast-stack" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast toast-${t.type || "info"}`}>
          <span className="toast-icon">
            {t.type === "error" ? <IconAlert size={16} /> : <IconCheck size={15} />}
          </span>
          <div className="toast-body">
            {t.title && <strong>{t.title}</strong>}
            <span>{t.message}</span>
          </div>
          <button
            type="button"
            className="toast-close"
            onClick={() => onDismiss(t.id)}
            aria-label="Dismiss notification"
          >
            <IconClose size={14} />
          </button>
        </div>
      ))}
    </div>
  );
}
