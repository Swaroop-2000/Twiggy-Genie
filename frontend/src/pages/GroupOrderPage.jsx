import React, { useCallback, useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { addGroupOrderItem, deleteGroupOrderItem, fetchGroupOrder } from "../api";
import GenieLogo from "../components/GenieLogo";

function formatCountdown(expiresAtIso) {
  if (!expiresAtIso) return { label: "", urgent: false, expired: false };
  const diffSec = Math.floor((new Date(expiresAtIso).getTime() - Date.now()) / 1000);
  if (diffSec <= 0) return { label: "EXPIRED", urgent: true, expired: true };
  const mins = Math.floor(diffSec / 60);
  const secs = diffSec % 60;
  return {
    label: `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")} left`,
    urgent: mins < 10,
    expired: false,
  };
}
import {
  IconArrowLeft,
  IconCheck,
  IconClock,
  IconFlame,
  IconMapPin,
  IconSearch,
  IconShield,
  IconSparkles,
  IconStar,
} from "../components/Icons";

const GUEST_NAME_KEY = "twiggy_group_member_name";

const CUISINES = [
  "All",
  "South Indian",
  "North Indian",
  "Biryani",
  "Chinese",
  "Healthy",
  "Street Food",
  "Seafood",
  "Desserts",
];

export default function GroupOrderPage({ code, user, onExit, onNotify }) {
  const cleanCode = String(code || "").trim().toUpperCase();
  const roomGuestKey = `${GUEST_NAME_KEY}_${cleanCode}`;
  const isHostLink =
    typeof window !== "undefined" &&
    new URLSearchParams(window.location.search).get("as") === "host";

  const [group, setGroup] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selectedRest, setSelectedRest] = useState(null);
  const [cuisine, setCuisine] = useState("All");
  const [searchQuery, setSearchQuery] = useState("");
  const [memberName, setMemberName] = useState(() => {
    if (isHostLink) return user?.name || "";
    const saved = localStorage.getItem(roomGuestKey) || "";
    return saved || "";
  });
  const [nameConfirmed, setNameConfirmed] = useState(() => {
    if (isHostLink) return Boolean(user?.name);
    return Boolean((localStorage.getItem(roomGuestKey) || "").trim());
  });
  const [busyDishId, setBusyDishId] = useState("");
  const [editingNoteDishId, setEditingNoteDishId] = useState("");
  const [dishNoteDraft, setDishNoteDraft] = useState("");
  const [savingNoteDishId, setSavingNoteDishId] = useState("");
  const [deletingItemId, setDeletingItemId] = useState("");
  const [, setTick] = useState(0);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!group?.expires_at) return;
    const t = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [group?.expires_at]);

  const loadRoom = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const data = await fetchGroupOrder(code);
        setGroup(data);
        setError("");
      } catch (err) {
        if (!silent) setError(err.message);
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [code]
  );

  useEffect(() => {
    loadRoom(false);
    const timer = setInterval(() => loadRoom(true), 4000);
    return () => clearInterval(timer);
  }, [loadRoom]);

  const handleSaveName = (e) => {
    e.preventDefault();
    const clean = memberName.trim();
    if (!clean) return;
    if (
      !isHost &&
      group?.host_name &&
      clean.toLowerCase() === String(group.host_name).trim().toLowerCase()
    ) {
      onNotify?.({
        type: "info",
        title: "Use your own name",
        message: `"${group.host_name}" is the host. Add your nickname or last initial so your items stay separate.`,
      });
      return;
    }
    localStorage.setItem(roomGuestKey, clean);
    setMemberName(clean);
    setNameConfirmed(true);
  };

  // Strict identity rule: only treat as host when explicitly opened via ?as=host
  // so a friend opening a shared /?group=CODE link (even on the same browser) is NEVER
  // silently added under the host's name!
  const isHost = Boolean(
    isHostLink &&
      (group?.host_user_id ? !user?.id || user.id === group.host_user_id : true)
  );
  const activeMemberName = isHost
    ? String(group?.host_name || user?.name || "").trim()
    : memberName.trim();
  const matchesHostName =
    !isHost &&
    Boolean(group?.host_name) &&
    activeMemberName.toLowerCase() === String(group.host_name).trim().toLowerCase();
  const isIdentityReady = Boolean(
    group && (isHost ? activeMemberName : nameConfirmed && activeMemberName && !matchesHostName)
  );

  // If a guest previously saved the host's exact name, force them to pick their own name
  useEffect(() => {
    if (!isHost && group?.host_name && nameConfirmed) {
      if (memberName.trim().toLowerCase() === String(group.host_name).trim().toLowerCase()) {
        localStorage.removeItem(roomGuestKey);
        setNameConfirmed(false);
        setMemberName("");
      }
    }
  }, [isHost, group?.host_name, nameConfirmed, memberName, roomGuestKey]);

  const getMyDishQty = (dishId) => {
    if (!group?.items || !activeMemberName || !isIdentityReady) return 0;
    const target = activeMemberName.toLowerCase();
    const found = group.items.find(
      (it) => it.dish_id === dishId && String(it.member_name || "").trim().toLowerCase() === target
    );
    return found ? found.quantity : 0;
  };

  const handleQty = async (dish, nextQty) => {
    if (!group) return;
    if (!isIdentityReady) {
      onNotify?.({
        type: "info",
        message: matchesHostName
          ? `Please enter your own name (different from host "${group.host_name}").`
          : "Enter your name and tap Join Order first to add dishes.",
      });
      return;
    }
    const submittedMember = String(activeMemberName).trim();
    if (!submittedMember) return;
    const safeQty = Math.max(0, nextQty);
    const prevGroup = group;

    // Optimistic UI: update screen immediately and roll back if server fails
    setGroup((curr) => {
      if (!curr || !Array.isArray(curr.items)) return curr;
      const memberLower = submittedMember.toLowerCase();
      const exists = curr.items.some(
        (it) => it.dish_id === dish.id && String(it.member_name || "").toLowerCase() === memberLower
      );
      let nextItems;
      if (safeQty <= 0) {
        nextItems = curr.items.filter(
          (it) => !(it.dish_id === dish.id && String(it.member_name || "").toLowerCase() === memberLower)
        );
      } else if (exists) {
        nextItems = curr.items.map((it) =>
          it.dish_id === dish.id && String(it.member_name || "").toLowerCase() === memberLower
            ? {
                ...it,
                quantity: safeQty,
                line_total: (Number(it.unit_price ?? dish.price) || 0) * safeQty,
              }
            : it
        );
      } else {
        nextItems = [
          ...curr.items,
          {
            id: `temp-${dish.id}-${Date.now()}`,
            dish_id: dish.id,
            dish_name: dish.name,
            restaurant_id: dish.restaurant_id,
            restaurant_name: dish.restaurant_name,
            member_name: submittedMember,
            unit_price: Number(dish.price) || 0,
            quantity: safeQty,
            line_total: (Number(dish.price) || 0) * safeQty,
            note: null,
          },
        ];
      }
      const nextSubtotal = nextItems.reduce((s, it) => s + (Number(it.line_total) || 0), 0);
      return { ...curr, items: nextItems, subtotal: nextSubtotal };
    });

    setBusyDishId(dish.id);
    try {
      const existingItem = (prevGroup?.items || []).find(
        (it) =>
          it.dish_id === dish.id &&
          String(it.member_name || "").toLowerCase() === submittedMember.toLowerCase()
      );
      const updated = await addGroupOrderItem(code, {
        member_name: submittedMember,
        dish_id: dish.id,
        quantity: safeQty,
        note: existingItem?.note || undefined,
      });
      setGroup(updated);
    } catch (err) {
      setGroup(prevGroup);
      onNotify?.({ type: "error", title: "Could not update item", message: err.message });
    } finally {
      setBusyDishId("");
    }
  };

  const handleRemoveMyItem = async (item) => {
    if (!item?.id || !activeMemberName) return;
    setDeletingItemId(item.id);
    try {
      const updated = await deleteGroupOrderItem(code, item.id, {
        memberName: activeMemberName,
      });
      setGroup(updated);
      onNotify?.({ type: "info", message: `Removed ${item.dish_name}.` });
    } catch (err) {
      onNotify?.({ type: "error", title: "Could not remove item", message: err.message });
    } finally {
      setDeletingItemId("");
    }
  };

  const handleOpenDishNote = (item) => {
    if (editingNoteDishId === item.dish_id) {
      setEditingNoteDishId("");
      setDishNoteDraft("");
      return;
    }
    setEditingNoteDishId(item.dish_id);
    setDishNoteDraft(item.note || "");
  };

  const handleSaveDishNote = async (item) => {
    if (!isIdentityReady || !item?.dish_id) return;
    const cleanNote = dishNoteDraft.trim();
    const prevGroup = group;
    setSavingNoteDishId(item.dish_id);

    // Optimistic update for this specific dish only
    setGroup((curr) => {
      if (!curr || !Array.isArray(curr.items)) return curr;
      return {
        ...curr,
        items: curr.items.map((it) =>
          it.id === item.id ? { ...it, note: cleanNote || null } : it
        ),
      };
    });

    try {
      const updated = await addGroupOrderItem(code, {
        member_name: activeMemberName,
        dish_id: item.dish_id,
        quantity: item.quantity,
        note: cleanNote,
      });
      setGroup(updated);
      setEditingNoteDishId("");
      setDishNoteDraft("");
      onNotify?.({
        type: "success",
        message: cleanNote ? `Saved note for ${item.dish_name}.` : `Cleared note for ${item.dish_name}.`,
      });
    } catch (err) {
      setGroup(prevGroup);
      onNotify?.({ type: "error", title: "Could not save note", message: err.message });
    } finally {
      setSavingNoteDishId("");
    }
  };

  const handleCopyLink = async () => {
    const url = `${window.location.origin}/?group=${code}`;
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      // ignore
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  // Enrich restaurants with starting price & min ETA derived from safe dishes
  const enrichedRestaurants = useMemo(() => {
    const allDishes = group?.menu || [];
    const byRest = new Map();
    for (const d of allDishes) {
      if (!byRest.has(d.restaurant_id)) byRest.set(d.restaurant_id, []);
      byRest.get(d.restaurant_id).push(d);
    }
    return (group?.restaurants || []).map((r) => {
      const dishes = byRest.get(r.id) || [];
      const startingPrice = dishes.length ? Math.min(...dishes.map((d) => d.price)) : 0;
      const minPrep = dishes.length ? Math.min(...dishes.map((d) => d.prep_minutes || 15)) : 15;
      return {
        ...r,
        matching_safe_dish_count: dishes.length || r.safe_dish_count || 0,
        starting_price: startingPrice,
        estimated_eta_minutes: minPrep + 12,
        dishes,
      };
    });
  }, [group]);

  const filteredRestaurants = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return enrichedRestaurants.filter((r) => {
      if (cuisine !== "All" && !String(r.cuisine || "").toLowerCase().includes(cuisine.toLowerCase())) {
        return false;
      }
      if (!q) return true;
      if (String(r.name || "").toLowerCase().includes(q)) return true;
      if (String(r.cuisine || "").toLowerCase().includes(q)) return true;
      return r.dishes.some((d) => String(d.name || "").toLowerCase().includes(q));
    });
  }, [enrichedRestaurants, cuisine, searchQuery]);

  const activeRestDishes = useMemo(() => {
    if (!selectedRest) return [];
    const match = enrichedRestaurants.find((r) => r.id === selectedRest.id);
    return match?.dishes || [];
  }, [selectedRest, enrichedRestaurants]);

  return (
    <div className="grp-page">
      <header className="grp-page-top">
        {isHost ? (
          <>
            <button type="button" className="btn-inline back-link" onClick={onExit}>
              <IconArrowLeft size={16} />
              <span>
                Back<span className="grp-desktop-label"> to Twiggy Genie</span>
              </span>
            </button>

            <div className="grp-brand-row">
              <div className="brand-mark is-genie-logo">
                <GenieLogo size={30} mode="idle" glow={false} />
              </div>
              <strong>
                <span className="grp-desktop-label">Group Order · </span>
                {code.toUpperCase()}
              </strong>
            </div>
          </>
        ) : (
          <div className="grp-brand-row grp-friend-brand">
            <div className="brand-mark is-genie-logo">
              <GenieLogo size={32} mode="idle" glow={false} />
            </div>
            <strong>
              Twiggy Genie · {code.toUpperCase()}
            </strong>
          </div>
        )}

        <button type="button" className="grp-copy-btn" onClick={handleCopyLink}>
          {copied ? (
            <>
              <IconCheck size={13} /> Copied!
            </>
          ) : (
            "Share Link"
          )}
        </button>
      </header>

      <div className="grp-page-shell">
        {loading ? (
          <div className="grp-page-center">Loading group order room…</div>
        ) : error ? (
          <div className="grp-page-center error">
            <h2>Room unavailable</h2>
            <p>{error}</p>
            <button type="button" className="btn primary" onClick={onExit}>
              Return home
            </button>
          </div>
        ) : (
          <>
            <main className="grp-page-main">
              {/* Identity banner: locked HOST badge for host, name form for friends */}
              {isHost ? (
                <div className="grp-host-badge-bar">
                  <span className="grp-avatar">
                    {activeMemberName.slice(0, 1).toUpperCase()}
                  </span>
                  <div className="grp-host-badge-text">
                    <span className="grp-host-badge-eyebrow">Ordering as</span>
                    <strong>{activeMemberName}</strong>
                  </div>
                  <span className="grp-host-pill">Host</span>
                </div>
              ) : (
                <form className="grp-name-card" onSubmit={handleSaveName}>
                  <div className="grp-name-label">
                    {nameConfirmed ? "Ordering as" : "Enter your name to join"}
                  </div>
                  <div className="grp-name-row">
                    <input
                      type="text"
                      value={memberName}
                      onChange={(e) => {
                        setMemberName(e.target.value);
                        if (nameConfirmed) setNameConfirmed(false);
                      }}
                      placeholder="e.g. Priya, Rahul..."
                      maxLength={40}
                      required
                    />
                    <button type="submit" className="grp-primary-btn btn primary">
                      {nameConfirmed ? "Saved" : "Join Order"}
                    </button>
                  </div>
                </form>
              )}

              {selectedRest ? (
                /* ================= MENU DRILL-DOWN (matches ExplorePage) ================= */
                <div className="grp-menu-view">
                  <button
                    type="button"
                    className="btn-inline back-link"
                    onClick={() => setSelectedRest(null)}
                  >
                    <IconArrowLeft size={16} /> Back to {group.city} restaurants
                  </button>

                  <div className="menu-hero">
                    <div>
                      <h1>{selectedRest.name}</h1>
                      <p className="page-sub">
                        {selectedRest.cuisine} · {selectedRest.open_hours || "Open now"}
                      </p>
                      <p className="menu-desc">
                        Hosted by <strong>{group.host_name}</strong> · Add items to the shared group cart.
                      </p>
                    </div>
                    <div className="menu-hero-badges">
                      <span className="pill rating">
                        <IconStar size={12} /> {Number(selectedRest.rating || 4.5).toFixed(1)}
                      </span>
                      <span className="pill neutral">
                        <IconClock size={12} /> ~{selectedRest.estimated_eta_minutes || 25} min
                      </span>
                    </div>
                  </div>

                  <div className="safety-strip">
                    <IconShield size={15} />
                    <span>
                      Filtered automatically for{" "}
                      <strong>{group.host_name}&apos;s {group.host_diet || "veg"}</strong> diet
                      {group.host_allergens?.length ? (
                        <>
                          {" "}and blocking <strong>{group.host_allergens.join(", ")}</strong>
                        </>
                      ) : null}
                      {group.hidden_unsafe_dish_count > 0 ? (
                        <> · {group.hidden_unsafe_dish_count} unsafe dish(es) hidden across city</>
                      ) : null}
                      .
                    </span>
                  </div>

                  {activeRestDishes.length ? (
                    <div className="dish-list">
                      {activeRestDishes.map((dish, idx) => {
                        const myQty = getMyDishQty(dish.id);
                        const isBusy = busyDishId === dish.id;
                        return (
                          <motion.div
                            key={dish.id}
                            className="dish-row"
                            initial={{ opacity: 0, y: 10 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{
                              duration: 0.22,
                              delay: Math.min(idx * 0.03, 0.28),
                              ease: [0.22, 1, 0.36, 1],
                            }}
                          >
                            <span className="editorial-index">
                              {String(idx + 1).padStart(2, "0")}
                            </span>
                            <div className="dish-info">
                              <div className="dish-title-row">
                                <span className={`diet-dot ${dish.veg_type}`} />
                                <strong>{dish.name}</strong>
                                {dish.jain_friendly && (
                                  <span className="pill emerald">Jain</span>
                                )}
                              </div>
                              <div className="dish-meta">
                                <span className="dish-price">₹{dish.price}</span>
                                <span className="meta-chip">
                                  <IconStar size={11} /> {dish.rating.toFixed(1)}
                                </span>
                                <span className="meta-chip">
                                  <IconClock size={12} /> ~{(dish.prep_minutes || 15) + 12} min
                                </span>
                                {dish.spice_level >= 3 && (
                                  <span className="meta-chip spice">
                                    <IconFlame size={12} /> Spice {dish.spice_level}/5
                                  </span>
                                )}
                              </div>
                            </div>

                            {group.status !== "OPEN" ? (
                              <span className="grp-locked-tag">Locked</span>
                            ) : (
                              <div className="dish-action-slot">
                                <AnimatePresence mode="wait" initial={false}>
                                  {myQty > 0 ? (
                                    <motion.div
                                      key={`grp-qty-${dish.id}`}
                                      className="qty-stepper explore-qty-stepper"
                                      initial={{ opacity: 0, scale: 0.86 }}
                                      animate={{ opacity: 1, scale: 1 }}
                                      exit={{ opacity: 0, scale: 0.86 }}
                                      transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                                    >
                                      <button
                                        type="button"
                                        onClick={() => handleQty(dish, myQty - 1)}
                                        aria-label={`Decrease ${dish.name}`}
                                      >
                                        −
                                      </button>
                                      <motion.span
                                        key={myQty}
                                        initial={{ scale: 0.72, opacity: 0.45 }}
                                        animate={{ scale: 1, opacity: 1 }}
                                        transition={{ duration: 0.14 }}
                                      >
                                        {myQty}
                                      </motion.span>
                                      <button
                                        type="button"
                                        onClick={() => handleQty(dish, myQty + 1)}
                                        aria-label={`Increase ${dish.name}`}
                                      >
                                        +
                                      </button>
                                    </motion.div>
                                  ) : (
                                    <motion.button
                                      key={`grp-add-${dish.id}`}
                                      type="button"
                                      className="btn secondary add-btn"
                                      disabled={isBusy || !isIdentityReady}
                                      onClick={() => handleQty(dish, 1)}
                                      initial={{ opacity: 0, scale: 0.88 }}
                                      animate={{ opacity: 1, scale: 1 }}
                                      exit={{ opacity: 0, scale: 0.88 }}
                                      transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                                    >
                                      + Add
                                    </motion.button>
                                  )}
                                </AnimatePresence>
                              </div>
                            )}
                          </motion.div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="empty-state">
                      <div className="empty-icon">
                        <IconShield size={24} />
                      </div>
                      <h3>No safe dishes match</h3>
                      <p>All items here conflict with {group.host_name}&apos;s safety rules.</p>
                    </div>
                  )}
                </div>
              ) : (
                /* ================= RESTAURANT CARDS GRID (matches ExplorePage) ================= */
                <div className="grp-explore-view">
                  <div className="explore-head">
                    <div>
                      <div className="editorial-eyebrow">
                        Hosted by {group.host_name} · {group.city}
                      </div>
                      <h1>Explore Safe Menus</h1>
                      <p className="page-sub">
                        Automatically filtered for{" "}
                        <strong>{group.host_diet || "veg"}</strong>
                        {group.host_allergens?.length
                          ? ` · excluding ${group.host_allergens.join(", ")}`
                          : ""}
                      </p>
                    </div>
                    <span className="pill emerald editorial-guard-pill">
                      <IconShield size={12} /> {filteredRestaurants.length} Safe Kitchens
                    </span>
                  </div>

                  <div className="filter-bar">
                    <div className="search-input">
                      <IconSearch size={16} />
                      <input
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Search restaurants or dishes..."
                      />
                    </div>
                  </div>

                  <div className="cuisine-strip">
                    {CUISINES.map((c) => (
                      <button
                        key={c}
                        type="button"
                        className={`chip ${cuisine === c ? "active-dark" : ""}`}
                        onClick={() => setCuisine(c)}
                      >
                        {c}
                      </button>
                    ))}
                  </div>

                  {filteredRestaurants.length === 0 ? (
                    <div className="empty-state">
                      <h3>No matching open restaurants</h3>
                      <p>Try clearing your search or switching cuisine.</p>
                      <button
                        type="button"
                        className="btn secondary"
                        onClick={() => {
                          setSearchQuery("");
                          setCuisine("All");
                        }}
                      >
                        Reset filters
                      </button>
                    </div>
                  ) : (
                    <div className="explore-grid">
                      {filteredRestaurants.map((r, idx) => (
                        <motion.button
                          key={r.id}
                          type="button"
                          className="rest-card"
                          onClick={() => setSelectedRest(r)}
                          initial={{ opacity: 0, y: 14 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{
                            duration: 0.28,
                            delay: Math.min(idx * 0.035, 0.32),
                            ease: [0.22, 1, 0.36, 1],
                          }}
                          whileHover={{ y: -3 }}
                          whileTap={{ scale: 0.99 }}
                        >
                          <div className="rest-card-top">
                            <span className="rest-index">
                              {String(idx + 1).padStart(2, "0")}
                            </span>
                            <span className="pill rating">
                              <IconStar size={11} /> {Number(r.rating || 4.5).toFixed(1)}
                            </span>
                          </div>
                          <h3>{r.name}</h3>
                          <div className="rest-cuisine">
                            {r.cuisine} · {r.open_hours || "Open now"}
                          </div>
                          <p className="rest-desc">
                            Tap to browse {r.matching_safe_dish_count} safe dishes and add to the shared cart.
                          </p>
                          <div className="rest-card-foot">
                            <span className="meta-chip">
                              <IconClock size={12} /> ~{r.estimated_eta_minutes} min
                            </span>
                            <span className="pill emerald">
                              {r.matching_safe_dish_count} safe · from ₹{r.starting_price}
                            </span>
                          </div>
                        </motion.button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </main>

            <aside className="grp-page-rail">
              <div className="grp-rail-card">
                <div className="grp-section-head">
                  <h2>Group Cart ({group.item_count})</h2>
                  {group.expires_at && group.status !== "LOCKED" ? (() => {
                    const cd = formatCountdown(group.expires_at);
                    return (
                      <span className={`grp-countdown ${cd.expired ? "expired" : cd.urgent ? "urgent" : ""}`}>
                        ⏱ {cd.label}
                      </span>
                    );
                  })() : (
                    <span className="grp-live-tag">● Live</span>
                  )}
                </div>

                {/* Read-only host delivery location badge (matches Swiggy/Zomato) */}
                <div className="grp-delivery-readonly">
                  <IconMapPin size={13} />
                  <span>
                    Delivering to <strong>{group.host_name}&apos;s address</strong> · {group.city}
                  </span>
                </div>

                {group.members?.length > 0 ? (
                  <div className="grp-members">
                    {group.members.map((m) => (
                      <div key={m.member_name} className={`grp-member-row ${m.is_paid ? "is-paid" : ""}`}>
                        <span className="grp-avatar">
                          {m.member_name.slice(0, 1).toUpperCase()}
                        </span>
                        <div className="grp-member-info">
                          <strong>{m.member_name}</strong>
                          <span>
                            {m.item_count} item{m.item_count === 1 ? "" : "s"}
                          </span>
                        </div>
                        {m.is_paid && (
                          <span className="grp-paid-pill paid static" title="Marked paid by host">
                            ✓ Paid
                          </span>
                        )}
                        <span className="grp-member-share">₹{m.estimated_share}</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="grp-empty-mini">No items added yet.</div>
                )}

                {group.items?.length > 0 && (
                  <div className="grp-items-list">
                    {group.items.map((it) => {
                      const isMine =
                        isIdentityReady &&
                        it.member_name?.toLowerCase() === activeMemberName.toLowerCase();
                      const isEditingThisNote = isMine && editingNoteDishId === it.dish_id;
                      return (
                        <div key={it.id} className="grp-item-card">
                          <div className="grp-item-row">
                            <span className={`diet-dot ${it.veg_type}`} />
                            <span className="grp-item-name">
                              {it.quantity}× {it.dish_name}
                              <small>
                                {" "}
                                · {it.member_name}
                                {it.restaurant_name ? ` (${it.restaurant_name})` : ""}
                              </small>
                              {it.note && !isEditingThisNote && (
                                <em className="grp-item-note">“{it.note}”</em>
                              )}
                            </span>
                            <span className="grp-item-price">₹{it.line_total}</span>
                            {isMine && group.status === "OPEN" && (
                              <div className="qty-stepper grp-rail-qty">
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleQty({ id: it.dish_id }, it.quantity - 1)
                                  }
                                  aria-label={`Decrease quantity of ${it.dish_name}`}
                                >
                                  −
                                </button>
                                <motion.span
                                  key={it.quantity}
                                  initial={{ scale: 0.72, opacity: 0.45 }}
                                  animate={{ scale: 1, opacity: 1 }}
                                  transition={{ duration: 0.14 }}
                                >
                                  {it.quantity}
                                </motion.span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleQty({ id: it.dish_id }, it.quantity + 1)
                                  }
                                  aria-label={`Increase quantity of ${it.dish_name}`}
                                >
                                  +
                                </button>
                              </div>
                            )}
                          </div>
                          {isMine && group.status === "OPEN" && (
                            <div className="grp-item-note-row">
                              {isEditingThisNote ? (
                                <div className="grp-friend-note-box grp-dish-note-box">
                                  <input
                                    type="text"
                                    maxLength={160}
                                    value={dishNoteDraft}
                                    onChange={(e) => setDishNoteDraft(e.target.value)}
                                    onKeyDown={(e) => {
                                      if (e.key === "Enter") {
                                        e.preventDefault();
                                        handleSaveDishNote(it);
                                      } else if (e.key === "Escape") {
                                        setEditingNoteDishId("");
                                      }
                                    }}
                                    placeholder={`Note for ${it.dish_name}…`}
                                    aria-label={`Cooking note for ${it.dish_name}`}
                                    autoFocus
                                  />
                                  <button
                                    type="button"
                                    className="grp-note-save-btn"
                                    disabled={savingNoteDishId === it.dish_id}
                                    onClick={() => handleSaveDishNote(it)}
                                  >
                                    {savingNoteDishId === it.dish_id ? "…" : "Save"}
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  className="grp-note-toggle-btn"
                                  onClick={() => handleOpenDishNote(it)}
                                >
                                  {it.note ? "Edit note" : "+ Add note"}
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {isIdentityReady &&
                  group.status === "OPEN" &&
                  !(group.items || []).some(
                    (it) =>
                      it.member_name?.toLowerCase() === activeMemberName.toLowerCase()
                  ) && (
                    <div className="grp-empty-mini">
                      Add a dish of your own to leave a cooking note per dish.
                    </div>
                  )}

                <div className="bill-card">
                  <div className="bill-row">
                    <span>Subtotal</span>
                    <span>₹{group.subtotal}</span>
                  </div>
                  <div className="bill-row">
                    <span>Delivery fee</span>
                    <span className={group.delivery_fee === 0 ? "text-emerald" : ""}>
                      {group.delivery_fee === 0 ? "FREE" : `₹${group.delivery_fee}`}
                    </span>
                  </div>
                  <div className="bill-row">
                    <span>GST (5%)</span>
                    <span>₹{group.tax}</span>
                  </div>
                  <div className="divider tight" />
                  <div className="bill-row total">
                    <span>Group total</span>
                    <span>₹{group.total_amount}</span>
                  </div>
                </div>
              </div>
            </aside>
          </>
        )}
      </div>
    </div>
  );
}
