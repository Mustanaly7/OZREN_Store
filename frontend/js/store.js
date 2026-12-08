// The shopping cart's state, kept in a Redux store (Redux Toolkit).
//
// Why Redux? Several parts of a page care about the cart: the badge in the
// header, the cart page, checkout, the "Add to cart" button. Instead of each
// one keeping its own copy, there is ONE store. Code changes it only by
// "dispatching" an action (e.g. itemAdded), and anything that "subscribes"
// (like the header badge) is told about every change.
// Tip: install the "Redux DevTools" browser extension to watch every action live.
//
// Where the cart is saved depends on who is shopping:
//   - Guest:     in this browser (localStorage), so it survives page changes.
//                This site has many separate pages, and each page load starts
//                a fresh Redux store, so we reload the cart from localStorage.
//                The server stores nothing for guests; POST /api/cart/preview
//                only looks up names, prices and stock for the cart page.
//   - Logged in: in the database, through the /api/cart endpoints, so the cart
//                follows the user to other devices. The store mirrors it.
//   - On login or signup, the guest cart is sent to POST /api/cart/merge, added
//     to the user's saved cart, and removed from this browser.
//
// The store only holds {variantId: quantity}. Names and prices always come
// fresh from the API, so the cart never shows an old price.

import { configureStore, createSlice } from "https://cdn.jsdelivr.net/npm/@reduxjs/toolkit@2.16.0/+esm";
import { cart as cartApi } from "./api.js";

export const MAX_QTY = 10; // most pairs of one shoe in a cart (the server uses the same limit)
const MAX_LINES = 50; // most different shoes in one guest cart (the server refuses more)
const STORAGE_KEY = "ozren:guest-cart";
const GUEST_CART_DAYS = 7; // a guest cart nobody touched for 7 days is forgotten

// ---------------------------------------------------------------------
// Saving the guest cart in localStorage
// ---------------------------------------------------------------------

/** Read the saved guest cart. Anything odd (hand-edited, too old) is ignored. */
function loadGuestCart() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (!saved || Date.now() - saved.savedAt > GUEST_CART_DAYS * 24 * 60 * 60 * 1000) return {};
    const quantities = {};
    for (const [variantId, qty] of Object.entries(saved.quantities ?? {})) {
      if (/^\d+$/.test(variantId) && Number.isInteger(qty) && qty >= 1) {
        quantities[variantId] = Math.min(qty, MAX_QTY);
      }
    }
    return quantities;
  } catch {
    return {}; // not valid JSON, or localStorage is blocked
  }
}

function saveGuestCart(quantities) {
  try {
    if (Object.keys(quantities).length === 0) localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, JSON.stringify({ quantities, savedAt: Date.now() }));
  } catch {
    // localStorage can be full or blocked (some private modes). The cart still
    // works on this page; it just won't be remembered on the next one.
  }
}

function forgetGuestCart() {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // nothing to do
  }
}

// ---------------------------------------------------------------------
// The cart "slice": its state and the actions that change it
// ---------------------------------------------------------------------
// createSlice writes the action creators for us. Inside a reducer we may
// "change" state directly; Redux Toolkit (using the Immer library) turns that
// into a brand-new state object behind the scenes and leaves the old one untouched.

const cartSlice = createSlice({
  name: "cart",
  initialState: {
    owner: "guest", // "guest" (saved in this browser) or "user" (saved on the server)
    quantities: {}, // { [variantId]: quantity }
  },
  reducers: {
    itemAdded(state, action) {
      const { variantId, quantity } = action.payload;
      state.quantities[variantId] = (state.quantities[variantId] ?? 0) + quantity;
    },
    quantityChanged(state, action) {
      const { variantId, quantity } = action.payload;
      if (quantity > 0) state.quantities[variantId] = quantity;
      else delete state.quantities[variantId];
    },
    itemRemoved(state, action) {
      delete state.quantities[action.payload];
    },
    /** Replace the whole cart, e.g. with what the server sent back. */
    cartReplaced(state, action) {
      state.owner = action.payload.owner;
      state.quantities = action.payload.quantities;
    },
    cartEmptied(state) {
      state.quantities = {};
    },
  },
});

const { itemAdded, quantityChanged, itemRemoved, cartReplaced, cartEmptied } = cartSlice.actions;

export const store = configureStore({
  reducer: { cart: cartSlice.reducer },
  // Every page load starts as a guest with the cart saved in this browser.
  // initCart() switches to the server cart once we know someone is logged in.
  preloadedState: { cart: { owner: "guest", quantities: loadGuestCart() } },
});

// Whenever a guest's cart changes, save it so the next page can load it.
let lastSaved = store.getState().cart.quantities;
store.subscribe(() => {
  const { owner, quantities } = store.getState().cart;
  if (owner === "guest" && quantities !== lastSaved) {
    lastSaved = quantities;
    saveGuestCart(quantities);
  }
});

// Another tab changed the guest cart: use its version here too (keeps the badge right).
window.addEventListener("storage", (event) => {
  if (event.key === STORAGE_KEY && store.getState().cart.owner === "guest") {
    lastSaved = loadGuestCart();
    store.dispatch(cartReplaced({ owner: "guest", quantities: lastSaved }));
  }
});

// ---------------------------------------------------------------------
// Selectors: small functions that read something from the state
// ---------------------------------------------------------------------

/** Total pairs in the cart (the number on the header badge). */
export const selectItemCount = (state) => Object.values(state.cart.quantities).reduce((sum, qty) => sum + qty, 0);

/** The guest cart in the shape the API expects: [{variant_id, quantity}]. */
function guestLines() {
  return Object.entries(store.getState().cart.quantities).map(([variantId, quantity]) => ({
    variant_id: Number(variantId),
    quantity,
  }));
}

/** {variantId: quantity} from a cart the API sent back. */
function quantitiesFrom(apiCart) {
  return Object.fromEntries(apiCart.items.map((item) => [item.variant_id, item.quantity]));
}

function isUser() {
  return store.getState().cart.owner === "user";
}

// initCart() runs in the background so pages don't wait for the cart before
// drawing. Every operation below first waits for it to finish, so it never acts
// on the guest cart while a logged-in user's cart is still loading.
let cartReady = Promise.resolve();

// ---------------------------------------------------------------------
// Cart operations used by the pages
// ---------------------------------------------------------------------
// Logged in: call the API, then put the server's answer in the store.
// Guest: change the store directly (it's saved to localStorage automatically).
// Functions that return a cart return the full API cart (names, prices,
// messages) so the page can draw it.

/**
 * Called once per page by initLayout(), and right after login/signup.
 * A logged-in user gets their saved cart from the server; if this browser still
 * has a guest cart, it's merged in first and then forgotten here.
 */
export function initCart(user) {
  if (!user) return cartReady; // guest: the cart was already loaded from localStorage
  cartReady = cartReady.then(() => loadUserCart());
  return cartReady;
}

async function loadUserCart() {
  // Only a guest cart gets merged. (If the store already holds the user's
  // server cart, merging it would add every quantity a second time.)
  const guest = isUser() ? [] : guestLines();
  try {
    const apiCart = guest.length > 0 ? await cartApi.merge(guest) : await cartApi.get();
    if (guest.length > 0) forgetGuestCart();
    store.dispatch(cartReplaced({ owner: "user", quantities: quantitiesFrom(apiCart) }));
  } catch {
    // The server didn't answer. Switch to the user's cart anyway (shown empty for
    // now) and keep the guest cart in localStorage, so the merge is tried again
    // on the next page.
    store.dispatch(cartReplaced({ owner: "user", quantities: {} }));
  }
}

/** The full cart for the cart and checkout pages. A guest's sold-out items are dropped here too. */
export async function loadCart() {
  await cartReady;
  const owner = store.getState().cart.owner;
  const apiCart = owner === "user" ? await cartApi.get() : await cartApi.preview(guestLines());
  store.dispatch(cartReplaced({ owner, quantities: quantitiesFrom(apiCart) }));
  return apiCart;
}

/**
 * "Add to cart" on the product page. `variant` is a variant from the product API
 * (it has `id` and `stock`). Throws an Error with a readable message if it can't be added.
 */
export async function addToCart(variant, quantity) {
  await cartReady;
  if (isUser()) {
    const apiCart = await cartApi.add(variant.id, quantity);
    store.dispatch(cartReplaced({ owner: "user", quantities: quantitiesFrom(apiCart) }));
    return;
  }

  // Guest: the same checks the server makes for logged-in users. (The server
  // checks everything again at checkout, so this is for quick, friendly feedback.)
  const quantities = store.getState().cart.quantities;
  const current = quantities[variant.id] ?? 0;
  const allowed = Math.min(variant.stock, MAX_QTY);
  if (variant.stock === 0) throw new Error("This size is sold out");
  if (current + quantity > allowed) {
    if (variant.stock <= MAX_QTY) {
      throw new Error(`Only ${variant.stock} left in stock` + (current ? ` (you already have ${current} in your cart)` : ""));
    }
    throw new Error(`You can add at most ${MAX_QTY} of one item`);
  }
  if (current === 0 && Object.keys(quantities).length >= MAX_LINES) {
    throw new Error("Your cart is full. Please check out or remove something first.");
  }
  store.dispatch(itemAdded({ variantId: variant.id, quantity }));
}

/** Set the exact quantity (0 removes the item). Returns the updated full cart. */
export async function changeQuantity(variantId, quantity) {
  await cartReady;
  if (isUser()) {
    const apiCart = await cartApi.update(variantId, quantity);
    store.dispatch(cartReplaced({ owner: "user", quantities: quantitiesFrom(apiCart) }));
    return apiCart;
  }
  store.dispatch(quantityChanged({ variantId, quantity: Math.min(quantity, MAX_QTY) }));
  return loadCart(); // ask the server for fresh prices and stock
}

/** Remove one shoe from the cart. Returns the updated full cart. */
export async function removeFromCart(variantId) {
  await cartReady;
  if (isUser()) {
    const apiCart = await cartApi.remove(variantId);
    store.dispatch(cartReplaced({ owner: "user", quantities: quantitiesFrom(apiCart) }));
    return apiCart;
  }
  store.dispatch(itemRemoved(variantId));
  return loadCart();
}

/** After an order is placed: the server already emptied the saved cart. */
export function cartPlacedAsOrder() {
  store.dispatch(cartEmptied());
}
