import React, { useEffect } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { IconClose } from "./Icons";

export default function ChatAttachModal({ open, onClose }) {
  useEffect(() => {
    if (!open) return;
    const onEsc = (e) => {
      if (e.key === "Escape") onClose?.();
    };
    window.addEventListener("keydown", onEsc);
    return () => window.removeEventListener("keydown", onEsc);
  }, [open, onClose]);

  if (!open) return null;

  return createPortal(
    <AnimatePresence>
      <motion.div
        className="modal-backdrop chat-att-backdrop"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.16 }}
        onClick={onClose}
      >
        <motion.div
          className="chat-att-sheet"
          role="dialog"
          aria-modal="true"
          aria-label="Attach photo or document"
          initial={{ opacity: 0, y: 32, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 24, scale: 0.97 }}
          transition={{ type: "spring", stiffness: 420, damping: 32 }}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="chat-att-handle" aria-hidden="true" />
          <div className="chat-att-head">
            <h3>Attach to Genie</h3>
            <button
              type="button"
              className="chd-close-btn"
              onClick={onClose}
              aria-label="Close attachment menu"
            >
              <IconClose size={15} />
            </button>
          </div>

          {/* Native <label htmlFor="..."> guarantees 100% trusted user gesture on iOS Safari & Android */}
          <label
            htmlFor="chat-camera-input"
            className="chat-att-option"
            onClick={() => setTimeout(() => onClose?.(), 150)}
          >
            <span className="chat-att-opt-icon camera">
              <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                <path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z" />
                <circle cx="12" cy="13" r="3" />
              </svg>
            </span>
            <div className="chat-att-opt-text">
              <strong>Take Photo</strong>
              <span>Open your camera to snap a menu or dish</span>
            </div>
          </label>

          <label
            htmlFor="chat-gallery-input"
            className="chat-att-option"
            onClick={() => setTimeout(() => onClose?.(), 150)}
          >
            <span className="chat-att-opt-icon gallery">
              <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                <rect x="3" y="3" width="18" height="18" rx="3" />
                <circle cx="9" cy="9" r="2" />
                <path d="m21 15-3.09-3.09a2 2 0 0 0-2.82 0L6 21" />
              </svg>
            </span>
            <div className="chat-att-opt-text">
              <strong>Choose from Library</strong>
              <span>Select one or more photos from your gallery</span>
            </div>
          </label>

          <label
            htmlFor="chat-doc-input"
            className="chat-att-option"
            onClick={() => setTimeout(() => onClose?.(), 150)}
          >
            <span className="chat-att-opt-icon doc">
              <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                <polyline points="14 2 14 8 20 8" />
                <line x1="8" y1="13" x2="16" y2="13" />
                <line x1="8" y1="17" x2="13" y2="17" />
              </svg>
            </span>
            <div className="chat-att-opt-text">
              <strong>Upload Document</strong>
              <span>PDF, Word, Excel, CSV, TXT, JSON or MD</span>
            </div>
          </label>

          <button type="button" className="chat-att-cancel" onClick={onClose}>
            Cancel
          </button>
        </motion.div>
      </motion.div>
    </AnimatePresence>,
    document.body
  );
}
