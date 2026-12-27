import React, { useEffect, useState } from "react";
import { cancelOrder, subscribeOrderStream } from "../api";
import { IconClock } from "./Icons";

const STAGES = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"];

export default function ChatOrderTracker({ token, initialOrder, onNotify }) {
  const [order, setOrder] = useState(initialOrder);
  const [cancelling, setCancelling] = useState(false);

  useEffect(() => {
    if (!order?.order_id || order.status === "DELIVERED" || order.status === "CANCELLED") {
      return;
    }
    const es = subscribeOrderStream(
      token,
      order.order_id,
      (snapshot) => setOrder(snapshot),
      () => {}
    );
    return () => es.close();
  }, [token, order?.order_id, order?.status]);

  if (!order?.order_id) return null;

  const activeIdx = STAGES.indexOf(order.status);
  const statusTone =
    order.status === "DELIVERED"
      ? "emerald"
      : order.status === "CANCELLED"
        ? "rose"
        : "brand";

  const handleCancel = async () => {
    setCancelling(true);
    try {
      const updated = await cancelOrder(token, order.order_id);
      setOrder(updated);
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

  return (
    <div className="chat-tracker-card">
      <div className="chat-tracker-head">
        <div>
          <div className="chat-tracker-title">
            <strong>{order.restaurant_name}</strong>
            <span className={`pill ${statusTone}`}>
              {String(order.status || "").replaceAll("_", " ")}
            </span>
          </div>
          <div className="chat-tracker-meta">
            <span className="mono-id">{order.order_id}</span>
            <span>·</span>
            <span>₹{order.total_amount}</span>
            {order.status !== "DELIVERED" && order.status !== "CANCELLED" && (
              <>
                <span>·</span>
                <span className="meta-chip">
                  <IconClock size={11} /> ~{order.remaining_eta_minutes}m left
                </span>
              </>
            )}
          </div>
        </div>

        {order.cancellable && (
          <button
            type="button"
            className="btn secondary danger-outline chat-tracker-cancel"
            disabled={cancelling}
            onClick={handleCancel}
          >
            {cancelling ? "…" : "Cancel"}
          </button>
        )}
      </div>

      {order.status !== "CANCELLED" && (
        <div className="stepper chat-tracker-stepper">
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
    </div>
  );
}
