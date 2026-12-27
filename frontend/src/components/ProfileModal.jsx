import React, { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import { updateProfile } from "../api";
import GlassSelect from "./GlassSelect";
import { IconAlert, IconCheck, IconClose, IconLock, IconShield, IconTrash } from "./Icons";

const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"];
const DIET_OPTIONS = [
  { value: "jain", label: "Jain (no onion/garlic)" },
  { value: "veg", label: "Veg (includes Jain)" },
  { value: "eggetarian", label: "Eggetarian (Veg + Egg)" },
  { value: "nonveg", label: "Non-Veg (all dishes)" },
];
const ALLERGENS = ["peanut", "dairy", "gluten", "soy", "egg", "tree_nut", "shellfish"];
const ALLOWED_MIME = new Set(["image/png", "image/jpeg", "image/jpg", "image/webp", "image/gif"]);
const MAX_RAW_FILE_BYTES = 5 * 1024 * 1024; // 5 MB before client-side compression

function isValidEmail(val) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(val || "").trim());
}

function compressImageToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read the selected image file."));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Selected file is not a valid image."));
      img.onload = () => {
        const size = 256;
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("Canvas is unavailable in this browser."));
          return;
        }
        const minDim = Math.min(img.width, img.height);
        const sx = (img.width - minDim) / 2;
        const sy = (img.height - minDim) / 2;
        ctx.drawImage(img, sx, sy, minDim, minDim, 0, 0, size, size);
        try {
          resolve(canvas.toDataURL("image/jpeg", 0.86));
        } catch {
          reject(new Error("Could not process image. Try another photo."));
        }
      };
      img.src = String(reader.result || "");
    };
    reader.readAsDataURL(file);
  });
}

export default function ProfileModal({
  token,
  user,
  onClose,
  onSaved,
  onNotify,
  required = false,
}) {
  const [name, setName] = useState(user.name || "");
  const [email, setEmail] = useState(user.email || "");
  const [avatarUrl, setAvatarUrl] = useState(user.avatar_url || "");
  const [avatarLoadError, setAvatarLoadError] = useState(false);
  const [processingPhoto, setProcessingPhoto] = useState(false);
  const [city, setCity] = useState(required ? "" : user.city);
  const [address, setAddress] = useState(required ? "" : user.address);
  const [diet, setDiet] = useState(required ? "" : user.diet);
  const [allergens, setAllergens] = useState(required ? [] : user.allergens || []);
  const [budget, setBudget] = useState(required ? "" : user.default_budget);
  const [saving, setSaving] = useState(false);
  const [isEditing, setIsEditing] = useState(required);
  const [justSaved, setJustSaved] = useState(false);
  const [error, setError] = useState("");
  const fileInputRef = useRef(null);

  const locked = !isEditing && !required;

  const resetDraftFromUser = () => {
    setName(user.name || "");
    setEmail(user.email || "");
    setAvatarUrl(user.avatar_url || "");
    setAvatarLoadError(false);
    setCity(user.city);
    setAddress(user.address);
    setDiet(user.diet);
    setAllergens(user.allergens || []);
    setBudget(user.default_budget);
    setError("");
  };

  const handleCancelEdit = () => {
    resetDraftFromUser();
    setIsEditing(false);
  };

  useEffect(() => {
    if (required) return;
    const onEsc = (e) => {
      if (e.key === "Escape") onClose?.();
    };
    window.addEventListener("keydown", onEsc);
    return () => window.removeEventListener("keydown", onEsc);
  }, [onClose, required]);

  const toggleAllergen = (item) => {
    setAllergens((prev) =>
      prev.includes(item) ? prev.filter((a) => a !== item) : [...prev, item]
    );
  };

  const handlePhotoSelect = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setError("");
    if (!ALLOWED_MIME.has((file.type || "").toLowerCase())) {
      setError("Please select a PNG, JPEG, WEBP, or GIF image.");
      return;
    }
    if (file.size > MAX_RAW_FILE_BYTES) {
      setError("Photo is too large (max 5 MB). Please choose a smaller image.");
      return;
    }
    setProcessingPhoto(true);
    try {
      const dataUrl = await compressImageToDataUrl(file);
      setAvatarLoadError(false);
      setAvatarUrl(dataUrl);
    } catch (err) {
      setError(err.message);
    } finally {
      setProcessingPhoto(false);
    }
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setError("");

    const cleanName = String(name || "").trim();
    const cleanEmail = String(email || "").trim().toLowerCase();

    if (!required) {
      if (!cleanName) {
        setError("Name cannot be empty.");
        return;
      }
      if (cleanName.length > 60) {
        setError("Name must be 60 characters or fewer.");
        return;
      }
      if (!isValidEmail(cleanEmail)) {
        setError("Please enter a valid email address (e.g. name@example.com).");
        return;
      }
    }

    if (!city) {
      setError("Please select your city to continue.");
      return;
    }
    if (!diet) {
      setError("Please select your diet preference so Genie keeps every order safe.");
      return;
    }
    if (!String(address || "").trim()) {
      setError("Please enter your delivery address.");
      return;
    }
    const cleanBudget = Number(budget);
    if (!budget || !Number.isFinite(cleanBudget) || cleanBudget < 50 || cleanBudget > 50000) {
      setError("Please enter a valid default budget between ₹50 and ₹50,000.");
      return;
    }

    setSaving(true);
    try {
      const payload = {
        city,
        address: String(address).trim(),
        diet,
        allergens,
        default_budget: Math.round(cleanBudget),
      };
      if (!required) {
        payload.name = cleanName;
        payload.email = cleanEmail;
        payload.avatar_url = avatarUrl || "";
      }
      const updated = await updateProfile(token, payload);
      onSaved(updated);
      onNotify?.({
        type: "success",
        title: required ? "Safety profile saved!" : "Profile saved",
        message: `Guardrails now enforce ${updated.diet} diet in ${updated.city}.`,
      });
      if (required) {
        onClose?.();
      } else {
        setIsEditing(false);
        setJustSaved(true);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const displayInitial = (name || user.name || "U").trim().slice(0, 1).toUpperCase();
  const hasPhoto = Boolean(avatarUrl && !avatarLoadError);

  return (
    <motion.div
      className="modal-backdrop"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.16 }}
      onClick={required ? undefined : onClose}
    >
      <motion.div
        className={`modal-card pm-wide-modal ${required ? "pm-required" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="profile-title"
        initial={{ opacity: 0, scale: 0.95, y: 14 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96, y: 8 }}
        transition={{ type: "spring", stiffness: 420, damping: 32 }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="pm-head">
          <div className="row-gap-sm">
            <span className="modal-icon-badge">
              <IconShield size={17} />
            </span>
            <div>
              <h2 id="profile-title" className="pm-title-row">
                <span>{required ? "Complete Your Safety Profile" : "Profile Settings"}</span>
                {!required && (
                  justSaved && locked ? (
                    <span className="pm-status-pill saved">
                      <IconCheck size={11} /> Saved
                    </span>
                  ) : locked ? (
                    <span className="pm-status-pill view">
                      <IconLock size={10} /> Locked
                    </span>
                  ) : (
                    <span className="pm-status-pill editing">Editing</span>
                  )
                )}
              </h2>
              <p className="modal-sub">
                {required
                  ? "Required once before ordering so Genie never breaks your diet or allergens"
                  : "Manage your account, profile photo, and food safety guardrails"}
              </p>
            </div>
          </div>
          {!required && (
            <button type="button" className="chd-close-btn" onClick={onClose} aria-label="Close profile">
              <IconClose size={17} />
            </button>
          )}
        </div>

        <form onSubmit={handleSave} className="pm-form">
          <div className={`${required ? "pm-single-col" : "pm-two-col"} ${locked ? "pm-is-locked" : ""}`}>
            {/* Left Column: Account & Photo */}
            {!required && (
              <section className="pm-card">
                <div className="pm-card-head">
                  <span className="pm-section-label">Account</span>
                </div>

                <div className="pm-avatar-hero">
                  <div className="pm-avatar-shell">
                    <button
                      type="button"
                      className="pm-avatar-circle"
                      disabled={locked || processingPhoto || saving}
                      onClick={() => fileInputRef.current?.click()}
                      title={
                        locked
                          ? "Click Edit profile to change photo"
                          : hasPhoto
                            ? "Click to replace photo"
                            : "Click to upload photo"
                      }
                      aria-label={hasPhoto ? "Replace profile photo" : "Upload profile photo"}
                    >
                      {hasPhoto ? (
                        <img
                          src={avatarUrl}
                          alt={name || "Profile photo"}
                          onError={() => setAvatarLoadError(true)}
                        />
                      ) : (
                        <span>{displayInitial}</span>
                      )}
                      {processingPhoto && (
                        <span className="pm-avatar-busy" aria-hidden="true" />
                      )}
                    </button>

                    {/* Bottom-right Pencil badge (Upload / Replace — shown in Edit mode) */}
                    {!locked && (
                      <button
                        type="button"
                        className="pm-avatar-badge edit"
                        disabled={processingPhoto || saving}
                        onClick={() => fileInputRef.current?.click()}
                        title={hasPhoto ? "Replace photo" : "Upload photo"}
                        aria-label={hasPhoto ? "Replace photo" : "Upload photo"}
                      >
                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M17 3a2.83 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
                          <path d="m15 5 4 4" />
                        </svg>
                      </button>
                    )}

                    {/* Top-right Dustbin badge (Delete — shown only in Edit mode when photo exists) */}
                    {!locked && hasPhoto && (
                      <button
                        type="button"
                        className="pm-avatar-badge delete"
                        disabled={processingPhoto || saving}
                        onClick={() => {
                          setAvatarUrl("");
                          setAvatarLoadError(false);
                        }}
                        title="Delete photo"
                        aria-label="Delete photo"
                      >
                        <IconTrash size={12} />
                      </button>
                    )}

                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      className="pm-hidden-file"
                      onChange={handlePhotoSelect}
                      disabled={locked}
                    />
                  </div>

                  <span className="pm-avatar-hint centered">
                    {locked
                      ? "Click Edit profile to update photo"
                      : processingPhoto
                        ? "Optimizing photo..."
                        : "PNG, JPEG, WEBP or GIF · Max 5 MB"}
                  </span>
                </div>

                <label className="pm-field">
                  <span>Full name</span>
                  <input
                    value={name}
                    maxLength={60}
                    disabled={locked}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Your full name"
                    required
                  />
                </label>

                <label className="pm-field">
                  <span>Email address</span>
                  <input
                    type="email"
                    value={email}
                    disabled={locked}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@example.com"
                    required
                  />
                </label>
              </section>
            )}

            {/* Right Column: Food Safety & Delivery */}
            <section className="pm-card">
              <div className="pm-card-head">
                <span className="pm-section-label">Food Safety &amp; Delivery</span>
                <span className="pm-lock-badge" title="These guardrails are enforced server-side during ordering and checkout">
                  <IconLock size={11} /> Locked at checkout
                </span>
              </div>

              <div className="pm-grid-2">
                <div className={`pm-field ${locked ? "pm-control-locked" : ""}`}>
                  <span>City</span>
                  <GlassSelect
                    value={city}
                    onChange={(v) => !locked && setCity(v)}
                    options={required ? [{ value: "", label: "Select city..." }, ...CITIES] : CITIES}
                    ariaLabel="City"
                  />
                </div>
                <div className={`pm-field ${locked ? "pm-control-locked" : ""}`}>
                  <span>Diet preference</span>
                  <GlassSelect
                    value={diet}
                    onChange={(v) => !locked && setDiet(v)}
                    options={
                      required
                        ? [{ value: "", label: "Select diet..." }, ...DIET_OPTIONS]
                        : DIET_OPTIONS
                    }
                    ariaLabel="Diet preference"
                  />
                </div>
              </div>

              <label className="pm-field">
                <div className="pm-label-row">
                  <span>Delivery address</span>
                  <span className="pm-inline-lock">
                    <IconLock size={10} /> Server-locked during checkout
                  </span>
                </div>
                <input
                  value={address}
                  disabled={locked}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="House / Street, Area"
                  required
                />
              </label>

              <label className="pm-field">
                <span>Default budget cap (₹)</span>
                <div className="lg-budget-stepper pm-budget-box">
                  <span className="lg-budget-prefix">₹</span>
                  <input
                    type="number"
                    className="lg-budget-input"
                    min={50}
                    max={50000}
                    step={50}
                    disabled={locked}
                    value={budget}
                    onChange={(e) => setBudget(e.target.value)}
                  />
                  <div className="lg-budget-btns">
                    <button
                      type="button"
                      disabled={locked}
                      aria-label="Decrease budget"
                      onClick={() => setBudget((b) => Math.max(50, (Number(b) || 500) - 50))}
                    >
                      −
                    </button>
                    <button
                      type="button"
                      disabled={locked}
                      aria-label="Increase budget"
                      onClick={() => setBudget((b) => Math.min(50000, (Number(b) || 500) + 50))}
                    >
                      +
                    </button>
                  </div>
                </div>
              </label>

              <div className="pm-field">
                <span>Blocked allergens</span>
                <div className="pm-allergen-grid">
                  {ALLERGENS.map((item) => (
                    <button
                      type="button"
                      key={item}
                      disabled={locked}
                      className={`chip ${allergens.includes(item) ? "active-rose" : ""}`}
                      onClick={() => toggleAllergen(item)}
                    >
                      {item.replace("_", " ")}
                    </button>
                  ))}
                </div>
              </div>
            </section>
          </div>

          {error && (
            <div className="inline-alert error pm-error">
              <IconAlert size={15} />
              <span>{error}</span>
            </div>
          )}

          <div className="pm-footer">
            {!required && (
              <span className="pm-footer-note">
                {locked
                  ? "Profile is locked — click Edit profile to make changes"
                  : "Changes sync immediately to your account & MCP guardrails"}
              </span>
            )}
            <div className="pm-footer-actions">
              {required ? (
                <button
                  key="pm-required-save"
                  type="submit"
                  className="btn primary"
                  disabled={saving || processingPhoto}
                >
                  {saving ? "Saving..." : "Save & Continue"}
                </button>
              ) : locked ? (
                <>
                  <button
                    key="pm-close-btn"
                    type="button"
                    className="btn secondary"
                    onClick={onClose}
                  >
                    Close
                  </button>
                  <button
                    key="pm-edit-btn"
                    type="button"
                    className="btn primary"
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setJustSaved(false);
                      setIsEditing(true);
                    }}
                  >
                    Edit profile
                  </button>
                </>
              ) : (
                <>
                  <button
                    key="pm-cancel-btn"
                    type="button"
                    className="btn secondary"
                    onClick={handleCancelEdit}
                  >
                    Cancel
                  </button>
                  <button
                    key="pm-save-btn"
                    type="submit"
                    className="btn primary"
                    disabled={saving || processingPhoto}
                  >
                    {saving ? "Saving..." : "Save changes"}
                  </button>
                </>
              )}
            </div>
          </div>
        </form>
      </motion.div>
    </motion.div>
  );
}
