import * as Sentry from "@sentry/react";
import { syncTransactions, syncItems, syncParties } from "./common-apis";

// Drops only the records that were actually sent. Clearing the whole array
// instead would also wipe anything queued while the request was in flight.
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

// Web Locks serialise a sync across tabs, so a second tab waits rather than
// posting the same localStorage queue at the same time; skipped where the API
// is unavailable.
const withSyncLock = async (name, fn) => {
  if (!navigator.locks?.request) return fn();
  return navigator.locks.request(name, fn);
};

// One run at a time per sync: a second tap while one is running joins the run
// in progress instead of posting the same queue again.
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
  const queued = JSON.parse(localStorage.getItem("localObj") || "{}").auction || [];

  try {
    const sent = await runTransactionSync("Auction", "auction", queued);
    dropSyncedRecords("auction", sent);
    logSyncTiming("Sync Auctions finished", startedAt, { outcome: sent ? "success" : "nothing to sync", auctions: sent });
    return "done";
  } catch (error) {
    console.error(error);
    logSyncTiming("Sync Auctions finished", startedAt, { outcome: "failed", auctions: queued.length, error: error.message });
    return error.message || "Auction sync failed";
  }
};

const runVasuliAndListSync = async () => {
  const startedAt = performance.now();
  const queued = JSON.parse(localStorage.getItem("localObj") || "{}").vasuli || [];

  try {
    const sent = await runTransactionSync("Vasuli Transaction", "party/vasuliTrasaction?confirmDuplicate=true", queued);
    dropSyncedRecords("vasuli", sent);

    await Promise.all([
      runSync("Item", syncItems),
      runSync("Vyapari", () => syncParties("VYAPARI")),
      runSync("Kisan", () => syncParties("KISAN")),
    ]);

    logSyncTiming("Sync finished", startedAt, { outcome: "success", vasuli: sent });
    return "done";
  } catch (error) {
    console.error(error);
    logSyncTiming("Sync finished", startedAt, { outcome: "failed", vasuli: queued.length, error: error.message });
    return error.message || "Sync failed";
  }
};

// Separate locks, so an auction sync never queues behind a slow list download in
// another tab. Lock names match the HIS (prod) branch.
export const syncAuctions = singleFlight("mandi-sync-auctions", runAuctionSync);
export const syncVasuliAndLists = singleFlight("mandi-sync-all", runVasuliAndListSync);
