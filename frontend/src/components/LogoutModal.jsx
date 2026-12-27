import React, { useEffect } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { IconLogout, IconShield } from "./Icons";

export default function LogoutModal({ open, user, onCancel, onConfirm }) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e) => {
      if (e.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onCancel]);

  const dietLabel =
    user?.diet === "nonveg"
      ? "Non-Veg"
      : user?.diet
        ? user.diet.charAt(0).toUpperCase() + user.diet.slice(1)
        : "Standard";

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="logout-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          onClick={onCancel}
          role="dialog"
          aria-modal="true"
          aria-labelledby="logout-modal-title"
        >
          <motion.div
            className="logout-card"
            initial={{ opacity: 0, scale: 0.94, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ type: "spring", stiffness: 420, damping: 32 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="logout-icon-ring">
              <IconLogout size={22} />
            </div>

            <h2 id="logout-modal-title">Sign out of Twiggy Genie?</h2>
            <p className="logout-sub">
              Your cart, safety profile, and active orders will remain securely saved for when you return.
            </p>

            {user && (
              <div className="logout-user-chip">
                <div className="avatar">
                  {(user.name || "U").slice(0, 1).toUpperCase()}
                </div>
                <div className="logout-user-info">
                  <strong>{user.name}</strong>
                  <span>{user.email}</span>
                </div>
                <span className="pill emerald">
                  <IconShield size={11} /> {dietLabel}
                </span>
              </div>
            )}

            <div className="logout-actions">
              <button
                type="button"
                className="btn secondary lg full"
                onClick={onCancel}
              >
                Stay signed in
              </button>
              <button
                type="button"
                className="btn logout-confirm-btn lg full"
                onClick={onConfirm}
              >
                <IconLogout size={16} />
                Sign out
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
