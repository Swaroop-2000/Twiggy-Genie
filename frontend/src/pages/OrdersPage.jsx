import React, { useCallback, useEffect, useState } from "react";
import { motion } from "framer-motion";
import { cancelOrder, deletePastOrder, listOrders, subscribeOrderStream } from "../api";
import GlassSelect from "../components/GlassSelect";
import { IconAlert, IconClock, IconMapPin, IconReceipt } from "../components/Icons";
import { OrdersSkeleton } from "../components/Skeleton";
import { getOrderInstructions } from "../utils/orderNotes";
import { getOrderGroupSplit } from "../utils/groupSplitCache";
import { reorderPastOrder } from "../utils/reorder";

const STAGES = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"];

const DATE_FILTER_OPTIONS = [
  { value: "all", label: "All dates" },
  { value: "today", label: "Today" },
  { value: "yesterday", label: "Yesterday" },
  { value: "week", label: "Last 7 days" },
  { value: "earlier", label: "Earlier" },
];

function getOrderDateGroup(iso) {
  if (!iso) return "Earlier";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "Earlier";
  const now = new Date();
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startYesterday = startToday - 86400000;
  const startWeek = startToday - 6 * 86400000;
  const t = dt.getTime();
  if (t >= startToday) return "Today";
  if (t >= startYesterday) return "Yesterday";
  if (t >= startWeek) return "Last 7 days";
  return "Earlier";
}

function formatOrderTimestamp(iso) {
  if (!iso) return "";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "";
  return dt.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function OrderCard({ token, order, orderKind = "single", onUpdated, onRemoved, onCartUpdate, onNotify }) {
  const [cancelling, setCancelling] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [reordering, setReordering] = useState(false);

  useEffect(() => {
    if (!order?.order_id || order.status === "DELIVERED" || order.status === "CANCELLED") return;
    const es = subscribeOrderStream(
      token,
      order.order_id,
      (snapshot) => onUpdated(snapshot),
      () => {}
    );
    return () => es.close();
  }, [token, order.order_id, order.status, onUpdated]);

  const activeIdx = STAGES.indexOf(order.status);

  const handleCancel = async () => {
    setCancelling(true);
    try {
      const updated = await cancelOrder(token, order.order_id);
      onUpdated(updated);
      onNotify?.({
        type: "info",
        title: "Order cancelled",
        message: `${order.order_id} has been cancelled.`,
      });
    } catch (err) {
      onNotify?.({ type: "error", title: "Cannot cancel", message: err.message });
    } finally {
      setCancelling(false);
    }
  };

  const handleRemoveHistory = async () => {
    setRemoving(true);
    try {
      await deletePastOrder(token, order.order_id);
      onRemoved?.(order.order_id);
      onNotify?.({
        type: "info",
        message: `Removed ${order.order_id} from history.`,
      });
    } catch (err) {
      onNotify?.({ type: "error", title: "Cannot remove", message: err.message });
    } finally {
      setRemoving(false);
    }
  };

  const handleReorder = async () => {
    setReordering(true);
    try {
      const { cart, skipped, restoredNote } = await reorderPastOrder(token, order);
      onCartUpdate?.(cart);
      onNotify?.({
        type: "success",
        title: "Meal reordered!",
        message: skipped.length
          ? `${order.restaurant_name} added (${skipped.length} unavailable item skipped).`
          : `${order.restaurant_name} added to your cart${restoredNote ? " with saved note" : ""}.`,
      });
    } catch (err) {
      onNotify?.({ type: "error", title: "Reorder blocked", message: err.message });
    } finally {
      setReordering(false);
    }
  };

  const statusTone =
    order.status === "DELIVERED"
      ? "emerald"
      : order.status === "CANCELLED"
        ? "rose"
        : "brand";

  return (
    <motion.div
      className="order-card"
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
    >
      <div className="row-between">
        <div>
          <div className="row-gap-sm">
            <h3>{order.restaurant_name}</h3>
            <span className={`pill ${statusTone}`}>
              {order.status.replaceAll("_", " ")}
            </span>
            <span className={`order-kind-pill ${orderKind}`}>
              {orderKind === "multi" ? "Multi-Kitchen" : "Single"}
            </span>
          </div>
          <div className="order-meta">
            <span className="mono-id">{order.order_id}</span>
            <span>·</span>
            <span>₹{order.total_amount}</span>
            {order.created_at && (
              <>
                <span>·</span>
                <span className="order-timestamp">
                  {formatOrderTimestamp(order.created_at)}
                </span>
              </>
            )}
            {order.status !== "DELIVERED" && order.status !== "CANCELLED" && (
              <>
                <span>·</span>
                <span className="meta-chip">
                  <IconClock size={12} /> {order.remaining_eta_minutes} min left
                </span>
              </>
            )}
          </div>
        </div>

        <div className="order-card-actions">
          <button
            type="button"
            className="btn secondary reorder-order-btn"
            disabled={reordering || !(order.items || []).length}
            onClick={handleReorder}
          >
            {reordering ? "Adding..." : "↻ Reorder"}
          </button>

          {order.cancellable && (
            <button
              type="button"
              className="btn secondary danger-outline"
              disabled={cancelling}
              onClick={handleCancel}
            >
              {cancelling ? "Cancelling..." : "Cancel"}
            </button>
          )}

          {["DELIVERED", "CANCELLED"].includes(order.status) && (
            <button
              type="button"
              className="gs-hist-icon-btn delete order-del-btn"
              disabled={removing}
              onClick={handleRemoveHistory}
              title="Remove from order history"
              aria-label={`Remove order ${order.order_id}`}
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                <path d="M3 6h18" />
                <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
                <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
              </svg>
            </button>
          )}
        </div>
      </div>

      <div className="order-items-line">
        {(order.items || [])
          .map((it) => `${it.quantity}× ${it.dish_name}`)
          .join(", ")}
      </div>

      <div className="order-address">
        <IconMapPin size={13} />
        <span>{order.delivery_address}</span>
      </div>

      {(order.instructions || getOrderInstructions(order.order_id)) && (
        <div className="order-note-box">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 20h9" />
            <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4Z" />
          </svg>
          <span>
            <strong>Note:</strong> {order.instructions || getOrderInstructions(order.order_id)}
          </span>
        </div>
      )}

      {(() => {
        const split = getOrderGroupSplit(order.order_id);
        if (!split?.ordered_by?.length) return null;
        const memberSummary = (split.members || [])
          .filter((m) => split.ordered_by.includes(m.member_name))
          .map((m) => `${m.member_name} (₹${m.estimated_share})`)
          .join(" · ");
        return (
          <div className="order-group-split-box">
            <span className="order-split-code">{split.code}</span>
            <span>
              <strong>Ordered by:</strong> {memberSummary || split.ordered_by.join(", ")}
            </span>
          </div>
        );
      })()}

      {order.status !== "CANCELLED" && (
        <div className="stepper">
          {STAGES.map((stage, idx) => (
            <div
              key={stage}
              className={`step ${idx <= activeIdx ? "done" : ""} ${
                stage === order.status ? "current" : ""
              }`}
            >
              <span className="step-node" />
              <span className="step-label">{stage.replaceAll("_", " ")}</span>
            </div>
          ))}
        </div>
      )}
    </motion.div>
  );
}

export default function OrdersPage({ token, latestOrder, onCartUpdate, onNotify, onNavigateChat }) {
  const [orders, setOrders] = useState([]);
  const [orderTab, setOrderTab] = useState("all"); // "all" | "single" | "multi"
  const [dateFilter, setDateFilter] = useState("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const fetchAll = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await listOrders(token);
      setOrders(res.orders || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    fetchAll();
  }, [fetchAll, latestOrder?.order_id]);

  const handleUpdated = useCallback((snapshot) => {
    setOrders((prev) => prev.map((o) => (o.order_id === snapshot.order_id ? snapshot : o)));
  }, []);

  const handleRemoved = useCallback((orderId) => {
    setOrders((prev) => prev.filter((o) => o.order_id !== orderId));
  }, []);

  // Detect orders placed together (multi-restaurant or group checkout) via shared created_at timestamp
  const createdAtCounts = orders.reduce((acc, o) => {
    const key = String(o.created_at || "").slice(0, 19);
    if (key) acc[key] = (acc[key] || 0) + 1;
    return acc;
  }, {});
  const isMultiOrder = (o) => {
    if (getOrderGroupSplit(o.order_id)) return true;
    const key = String(o.created_at || "").slice(0, 19);
    return key && createdAtCounts[key] > 1;
  };
  const multiOrders = orders.filter(isMultiOrder);
  const singleOrders = orders.filter((o) => !isMultiOrder(o));
  const tabFiltered =
    orderTab === "single"
      ? singleOrders
      : orderTab === "multi"
        ? multiOrders
        : orders;

  const visibleOrders = tabFiltered.filter((o) => {
    if (dateFilter === "all") return true;
    const grp = getOrderDateGroup(o.created_at);
    if (dateFilter === "today") return grp === "Today";
    if (dateFilter === "yesterday") return grp === "Yesterday";
    if (dateFilter === "week") return grp === "Today" || grp === "Yesterday" || grp === "Last 7 days";
    if (dateFilter === "earlier") return grp === "Earlier";
    return true;
  });

  // Group visible orders by date label while preserving newest-first order
  const GROUP_ORDER = ["Today", "Yesterday", "Last 7 days", "Earlier"];
  const groupedOrders = GROUP_ORDER.map((label) => ({
    label,
    items: visibleOrders.filter((o) => getOrderDateGroup(o.created_at) === label),
  })).filter((g) => g.items.length > 0);

  return (
    <div className="page-scroll">
      <div className="explore-head">
        <div>
          <h1>Orders &amp; Live Tracking</h1>
          <p className="page-sub">
            Real-time status simulator pushed straight to your browser via SSE
          </p>
        </div>

        {orders.length > 0 && (
          <div className="orders-controls-row">
            <div className="orders-filter-tabs" role="tablist" aria-label="Filter orders">
              {[
                { id: "all", label: "All", count: orders.length },
                { id: "single", label: "Single Orders", count: singleOrders.length },
                { id: "multi", label: "Multi / Group", count: multiOrders.length },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={orderTab === tab.id}
                  className={`orders-tab-btn ${orderTab === tab.id ? "active" : ""}`}
                  onClick={() => setOrderTab(tab.id)}
                >
                  <span>{tab.label}</span>
                  <span className="orders-tab-count">{tab.count}</span>
                </button>
              ))}
            </div>

            <GlassSelect
              value={dateFilter}
              onChange={setDateFilter}
              options={DATE_FILTER_OPTIONS}
              ariaLabel="Filter orders by date"
              className="orders-date-select"
            />
          </div>
        )}
      </div>

      {error && (
        <div className="inline-alert error">
          <IconAlert size={15} />
          <span>{error}</span>
          <button type="button" className="btn-text" onClick={fetchAll}>
            Retry
          </button>
        </div>
      )}

      {loading ? (
        <OrdersSkeleton count={3} />
      ) : orders.length === 0 ? (
        <div className="empty-state">
          <div className="empty-icon">
            <IconReceipt size={26} />
          </div>
          <h3>No orders yet</h3>
          <p>Place your first order through Genie Chat or Explore Menus to track it live here.</p>
          <button type="button" className="btn primary" onClick={onNavigateChat}>
            Start ordering with Genie
          </button>
        </div>
      ) : visibleOrders.length === 0 ? (
        <div className="empty-state">
          <div className="empty-icon">
            <IconReceipt size={26} />
          </div>
          <h3>No matching orders</h3>
          <p>Try widening your date filter or switching back to All orders.</p>
          <button
            type="button"
            className="btn secondary"
            onClick={() => {
              setOrderTab("all");
              setDateFilter("all");
            }}
          >
            Reset filters
          </button>
        </div>
      ) : (
        <div className="orders-grouped-wrap">
          {groupedOrders.map((group) => (
            <section key={group.label} className="orders-date-section">
              <div className="orders-date-divider">
                <span>{group.label}</span>
                <small>{group.items.length}</small>
              </div>
              <div className="stack-md">
                {group.items.map((order) => (
                  <OrderCard
                    key={order.order_id}
                    token={token}
                    order={order}
                    orderKind={isMultiOrder(order) ? "multi" : "single"}
                    onUpdated={handleUpdated}
                    onRemoved={handleRemoved}
                    onCartUpdate={onCartUpdate}
                    onNotify={onNotify}
                  />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
