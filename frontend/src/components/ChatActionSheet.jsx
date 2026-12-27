import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { IconCheck, IconClose, IconTrash } from "./Icons";
import { exportChatThread } from "../utils/chatPinExport";

export default function ChatActionSheet({
  session,
  isPinned = false,
  onClose,
  onTogglePin,
  onRename,
  onDelete,
}) {
  const [renaming, setRenaming] = useState(false);
  const [draft, setDraft] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (!session) {
      setRenaming(false);
      setDraft("");
      setConfirmDelete(false);
      return;
    }
    setDraft(session.title || "");
    setRenaming(false);
    setConfirmDelete(false);
    const onEsc = (e) => {
      if (e.key === "Escape") onClose?.();
    };
    window.addEventListener("keydown", onEsc);
    return () => window.removeEventListener("keydown", onEsc);
  }, [session, onClose]);

  const handleSaveRename = (e) => {
    e.preventDefault();
    const clean = draft.trim();
    if (clean && session) {
      onRename?.(session.id, clean);
    }
    onClose?.();
  };

  const handleExport = async () => {
    if (!session) return;
    await exportChatThread(session);
    onClose?.();
  };

  const handleDeleteClick = () => {
    if (!session) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    onDelete?.(session.id);
    onClose?.();
  };

  return createPortal(
    <AnimatePresence>
      {session && (
        <motion.div
          className="cas-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={onClose}
        >
          <motion.div
            className="cas-sheet"
            role="dialog"
            aria-modal="true"
            aria-label="Chat options"
            initial={{ y: "100%", opacity: 0.9 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: "100%", opacity: 0.9 }}
            transition={{ type: "spring", stiffness: 420, damping: 36 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="cas-handle" aria-hidden="true" />
            <div className="cas-head">
              <div className="cas-title-wrap">
                <span className="cas-eyebrow">Chat options</span>
                <strong className="cas-title">{session.title || "Untitled chat"}</strong>
              </div>
              <button
                type="button"
                className="cas-close"
                onClick={onClose}
                aria-label="Close chat options"
              >
                <IconClose size={15} />
              </button>
            </div>

            {renaming ? (
              <form className="cas-rename-form" onSubmit={handleSaveRename}>
                <input
                  type="text"
                  value={draft}
                  maxLength={60}
                  autoFocus
                  onChange={(e) => setDraft(e.target.value)}
                  placeholder="Enter chat title..."
                  aria-label="New chat title"
                />
                <div className="cas-rename-actions">
                  <button
                    type="button"
                    className="cas-btn ghost"
                    onClick={() => setRenaming(false)}
                  >
                    Cancel
                  </button>
                  <button type="submit" className="cas-btn primary" disabled={!draft.trim()}>
                    <IconCheck size={14} /> Save
                  </button>
                </div>
              </form>
            ) : (
              <div className="cas-list">
                <button
                  type="button"
                  className="cas-item"
                  onClick={() => {
                    onTogglePin?.(session.id);
                    onClose?.();
                  }}
                >
                  <span className="cas-item-icon pin">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill={isPinned ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M12 17v5" />
                      <path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 1 1 0 0 0 1-1V4a1 1 0 0 0-1-1H8a1 1 0 0 0-1 1v1a1 1 0 0 0 1 1 1 1 0 0 1 1 1z" />
                    </svg>
                  </span>
                  <span>{isPinned ? "Unpin chat" : "Pin chat"}</span>
                </button>

                <button
                  type="button"
                  className="cas-item"
                  onClick={() => setRenaming(true)}
                >
                  <span className="cas-item-icon rename">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M17 3a2.83 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
                      <path d="m15 5 4 4" />
                    </svg>
                  </span>
                  <span>Rename chat</span>
                </button>

                <button type="button" className="cas-item" onClick={handleExport}>
                  <span className="cas-item-icon export">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                      <polyline points="7 10 12 15 17 10" />
                      <line x1="12" y1="15" x2="12" y2="3" />
                    </svg>
                  </span>
                  <span>Export chat</span>
                </button>

                <button
                  type="button"
                  className={`cas-item danger ${confirmDelete ? "confirm" : ""}`}
                  onClick={handleDeleteClick}
                >
                  <span className="cas-item-icon delete">
                    <IconTrash size={15} />
                  </span>
                  <span>{confirmDelete ? "Tap again to delete" : "Delete chat"}</span>
                </button>
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
}
