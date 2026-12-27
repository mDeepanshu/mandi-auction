// Ids the app gives every auction and every lot BEFORE anything is sent. The
// server skips a lot it already has, so sending the same auction again -- a
// timed-out POST that is retried, a double tap, a second tab syncing the same
// queue -- can never create a duplicate or charge a vyapari twice.

const formatUuid = (bytes) => {
  const h = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
};

export const newId = () => {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  // randomUUID only exists on https/localhost; on a plain-http LAN address
  // build the same random (v4) UUID by hand
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  return formatUuid(bytes);
};

// The server stores quantity and rate with 2 decimals, and refuses a lot that
// comes back with other values than it saved. Bag weights add up with a tail in
// JS (10.1 + 20.2 = 30.299999999999997, stored as 30.30), so without this the
// repeat of a SAVED auction is refused and the phone shows it as FAILED forever.
const asStored = (value) => Math.round(Number(`${value.toFixed(6)}e2`)) / 100;

// Gives an auction, and each of its lots, an id if it has none yet (auctions
// queued before this version), and its numbers the value the server will store.
// Returns true when it changed any, so the caller saves the record BEFORE
// posting it: an id that is not stored locally would be different on the next
// retry and protect nothing.
export const ensureAuctionIds = (auction) => {
  if (!auction) return false;
  let changed = false;
  if (!auction.auctionId) {
    auction.auctionId = newId();
    changed = true;
  }
  (auction.buyItems || []).forEach((lot) => {
    if (!lot.auctionTransactionId) {
      lot.auctionTransactionId = newId();
      changed = true;
    }
    ["quantity", "rate"].forEach((key) => {
      if (Number.isFinite(lot[key]) && lot[key] !== asStored(lot[key])) {
        lot[key] = asStored(lot[key]);
        changed = true;
      }
    });
  });
  return changed;
};
