import { updateCartItem } from "../api";
import { getOrderInstructions, setDraftInstructions } from "./orderNotes";

/**
 * Re-adds every item from a past order into the live backend cart.
 * Passes replaceCart: true on the first item so one-tap reorder works cleanly
 * even if the cart previously held dishes from another restaurant.
 * Also restores any saved cooking/delivery instructions into the cart draft note.
 */
export async function reorderPastOrder(token, order) {
  const items = Array.isArray(order?.items) ? order.items : [];
  if (items.length === 0) {
    throw new Error("This order has no items to reorder.");
  }

  let latestCart = null;
  const skipped = [];

  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (!it?.dish_id || !it?.quantity) continue;
    try {
      latestCart = await updateCartItem(token, it.dish_id, it.quantity, {
        replaceCart: i === 0,
        setExact: true,
      });
    } catch (err) {
      if (i === 0) {
        // First item blocked (e.g. restaurant closed or profile diet/allergen changed)
        throw err;
      }
      skipped.push(it.dish_name || it.dish_id);
    }
  }

  if (!latestCart) {
    throw new Error("Could not reorder any items from this order.");
  }

  const savedNote = order.instructions || getOrderInstructions(order.order_id) || "";
  if (savedNote) {
    setDraftInstructions(savedNote);
    window.dispatchEvent(new CustomEvent("twiggy:draft-note-updated", { detail: savedNote }));
  }

  return { cart: latestCart, skipped, restoredNote: Boolean(savedNote) };
}
