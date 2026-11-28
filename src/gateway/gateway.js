import * as Sentry from "@sentry/react";
import { syncTransactions, syncItems, syncParties } from "./common-apis";
import { syncCrateIssues } from "./crate-apis";
import { claimUnsyncedAuctions, releaseAuctionClaims, setEntrySyncStatus } from "./curdDB";

// Drops only the records that were actually sent. Clearing the whole array
// instead would re-send anything queued while the request was in flight, or
// silently discard it.
const dropSyncedRecords = (field, syncedCount) => {
  const localObj = JSON.parse(localStorage.getItem("localObj") || "{}");
  localObj[field] = (localObj[field] || []).slice(syncedCount);
  localStorage.setItem("localObj", JSON.stringify(localObj));
};

const runSync = async (label, promiseFn) => {
  const result = await promiseFn();
  if (result === "error") {
    throw new Error(`${label} Sync Failed`);
  }
};

// Posts a batch only when there is something to post, and reports back how many
// records it sent so only those get dropped from the queue.
const runTransactionSync = async (label, api, records) => {
  const batch = records || [];
  if (batch.length === 0) return 0;
  await runSync(label, () => syncTransactions(api, batch));
  return batch.length;
};

// Auctions live in IndexedDB, keyed on trId. Records are CLAIMED (marked
// SYNCING in one atomic transaction) before the POST, not after it: operators
// work with several tabs open, and a tab-local guard cannot stop a second tab
// from reading the same pending list mid-request and posting it again.
const syncPendingAuctions = async () => {
  const claimed = await claimUnsyncedAuctions();
  if (claimed.length === 0) return 0;

  try {
    await runSync("Auction", () => syncTransactions("auction", claimed.map((record) => record.auctionData)));
  } catch (error) {
    // Nothing reached the server — hand the claims back so the next sync retries.
    await releaseAuctionClaims(claimed.map((record) => record.trId));
    announceAuctionChange();
    error.auctionCount = claimed.length;
    throw error;
  }

  await Promise.all(
    claimed.map((record) =>
      setEntrySyncStatus(record.trId, "SYNCED").catch((error) =>
        console.error("Failed to mark auction synced:", record.trId, error)
      )
    )
  );
  announceAuctionChange();
  return claimed.length;
};

// Tells every open tab that auction rows changed, so a page showing them can
// re-read IndexedDB. Without this the all-entries table keeps rendering the
// state it loaded on mount and rows sit at PENDING long after they synced.
export const AUCTION_SYNC_CHANNEL = "mandi-auction-sync";

const announceAuctionChange = () => {
  try {
    const channel = new BroadcastChannel(AUCTION_SYNC_CHANNEL);
    channel.postMessage({ type: "auctions-updated", at: Date.now() });
    channel.close();
  } catch (error) {
    // BroadcastChannel is unavailable — same-tab refresh still works.
    console.warn("Could not broadcast auction sync:", error);
  }
};

// Web Locks serialise a sync across tabs, so a second tab waits rather than
// racing; skipped where the API is unavailable. For auctions the claim above is
// what actually guarantees correctness and the lock only avoids the wasted
// round-trip. The vasuli queue has no claims, so for it the lock is the guard.
const withSyncLock = async (name, fn) => {
  if (!navigator.locks?.request) return fn();
  return navigator.locks.request(name, fn);
};

// Tapping Sync twice used to POST the same queue twice, because the queue was
// only cleared after both requests came back. One run at a time per sync now; a
// second tap while one is running joins the run in progress instead of starting
// a new one.
const singleFlight = (lockName, run) => {
  let inFlight = null;
  return () => {
    if (inFlight) return inFlight;
    inFlight = withSyncLock(lockName, run).finally(() => {
      inFlight = null;
    });
    return inFlight;
  };
};

// One Sentry log line per sync, so its speed can be read per device in Sentry
// (Explore → Logs, search for the message).
const logSyncTiming = (message, startedAt, attributes) => {
  try {
    Sentry.logger.info(message, { durationMs: Math.round(performance.now() - startedAt), ...attributes });
  } catch (error) {
    // timing is best effort; it must never affect the sync result
  }
};

const runAuctionSync = async () => {
  const startedAt = performance.now();
  // fire and forget — crate sync must not affect the sync status. It goes with
  // auctions because saving an auction is what queues the crate issues.
  syncCrateIssues();

  try {
    const sent = await syncPendingAuctions();
    logSyncTiming("Sync Auctions finished", startedAt, { outcome: sent ? "success" : "nothing to sync", auctions: sent });
    return "done";
  } catch (error) {
    console.error(error);
    logSyncTiming("Sync Auctions finished", startedAt, { outcome: "failed", auctions: error.auctionCount ?? 0, error: error.message });
    return error.message || "Auction sync failed";
  }
};

const runVasuliAndListSync = async () => {
  const startedAt = performance.now();
  const dataToSync = JSON.parse(localStorage.getItem("localObj") || "{}");

  try {
    const vasuliCount = await runTransactionSync(
      "Vasuli Transaction",
      "party/vasuliTrasaction?confirmDuplicate=true",
      dataToSync.vasuli
    );

    dropSyncedRecords("vasuli", vasuliCount);

    await Promise.all([
      runSync("Item", syncItems),
      runSync("Vyapari", () => syncParties("VYAPARI")),
      runSync("Kisan", () => syncParties("KISAN")),
    ]);

    logSyncTiming("Sync finished", startedAt, { outcome: "success", vasuli: vasuliCount });
    return "done";
  } catch (error) {
    console.error(error);
    logSyncTiming("Sync finished", startedAt, { outcome: "failed", vasuli: (dataToSync.vasuli || []).length, error: error.message });
    return error.message || "Sync failed";
  }
};

// Separate locks, so an auction sync never queues behind a slow list download in
// another tab. The vasuli/list sync keeps the old "mandi-sync-all" name: a tab
// still on the previous build takes that lock for its full sync, vasuli included,
// and sharing it stops the two from posting the same vasuli queue at once.
export const syncAuctions = singleFlight("mandi-sync-auctions", runAuctionSync);
export const syncVasuliAndLists = singleFlight("mandi-sync-all", runVasuliAndListSync);
