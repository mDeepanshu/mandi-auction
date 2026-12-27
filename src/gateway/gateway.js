import * as Sentry from "@sentry/react";
import { syncTransactions, syncItems, syncParties } from "./common-apis";
import { postCrateIssue, syncLegacyCrateQueue } from "./crate-apis";
import { syncOneAuction } from "./auction-transaction-apis";
import { claimUnsyncedAuctions, setEntrySyncStatus, claimUnsyncedCrates, claimCrates, finishCrateSync } from "./curdDB";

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
//
// Each auction is posted on its own. One request for the whole queue was
// all-or-nothing on the server, so a single rejected auction (say, a party
// deleted meanwhile) failed every other one with it, on every sync. Posting
// one by one is safe to repeat: every auction carries its own ids, and the
// server skips lots it already has -- so a POST that timed out after the
// server saved it is simply sent again, and nothing is duplicated.
const syncPendingAuctions = async () => {
  const claimed = await claimUnsyncedAuctions();
  if (claimed.length === 0) return 0;

  let failed = 0;
  for (const record of claimed) {
    const status = await syncOneAuction(record.auctionData);
    if (status !== "SYNCED") failed += 1;
    await setEntrySyncStatus(record.trId, status).catch((error) =>
      console.error("Failed to record auction sync status:", record.trId, error)
    );
  }
  announceAuctionChange();
  if (failed) {
    const error = new Error(`Auction Sync Failed (${failed} of ${claimed.length})`);
    error.auctionCount = claimed.length - failed;
    error.auctionsFailed = failed;
    throw error;
  }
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
// round-trip (crate issues use the same claims). The vasuli queue and the old
// localStorage crate queue have no claims, so for them the lock is the guard.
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

// Posts the crate issues of one claimed record that have not landed yet, one
// request each, then records every outcome and ends the claim.
const postClaimedCrates = async (record) => {
  const statuses = await Promise.all(
    record.crateIssues.map((issue) => (issue.syncStatus === "SYNCED" ? "SYNCED" : postCrateIssue(issue)))
  );
  try {
    await finishCrateSync(record.trId, statuses);
  } catch (error) {
    console.error("Failed to record crate sync:", record.trId, error);
  }
  const wasPending = (index) => record.crateIssues[index].syncStatus !== "SYNCED";
  return {
    sent: statuses.filter((status, index) => wasPending(index) && status === "SYNCED").length,
    failed: statuses.filter((status) => status !== "SYNCED").length,
  };
};

// Crates use the same claim as auctions (see claimUnsyncedAuctions): the crate
// API appends a row per request, so posting one twice would double the crates.
const syncPendingCrates = async () => {
  const claimed = await claimUnsyncedCrates();
  const [results, legacy] = await Promise.all([Promise.all(claimed.map(postClaimedCrates)), syncLegacyCrateQueue()]);
  if (claimed.length) announceAuctionChange();
  return [...results, legacy].reduce(
    (total, result) => ({ sent: total.sent + result.sent, failed: total.failed + result.failed }),
    { sent: 0, failed: 0 }
  );
};

// The all-entries row button, for one auction's crates. Resolves null when
// there is nothing left to post or another tab holds the claim.
export const syncEntryCrates = async (trId) => {
  const record = await claimCrates(trId);
  if (!record) return null;
  const { failed } = await postClaimedCrates(record);
  return failed ? "FAILED" : "SYNCED";
};

// Auctions and crates go to different servers, so they are posted side by side.
// Both are awaited, which keeps the crate posts inside this sync's lock and
// single flight, and a crate failure fails the sync just as an auction one does.
const runAuctionSync = async () => {
  const startedAt = performance.now();
  const [auctionResult, crateResult] = await Promise.allSettled([syncPendingAuctions(), syncPendingCrates()]);

  const errors = [];
  let auctions = 0;
  let auctionsFailed = 0;
  if (auctionResult.status === "fulfilled") {
    auctions = auctionResult.value;
  } else {
    console.error(auctionResult.reason);
    auctions = auctionResult.reason?.auctionCount ?? 0;
    auctionsFailed = auctionResult.reason?.auctionsFailed ?? 0;
    errors.push(auctionResult.reason?.message || "Auction Sync Failed");
  }

  let crates = { sent: 0, failed: 0 };
  if (crateResult.status === "fulfilled") {
    crates = crateResult.value;
    if (crates.failed) errors.push("Crate Sync Failed");
  } else {
    console.error(crateResult.reason);
    errors.push("Crate Sync Failed");
  }

  const outcome = errors.length ? "failed" : auctions || crates.sent ? "success" : "nothing to sync";
  logSyncTiming("Sync Auctions finished", startedAt, {
    outcome,
    auctions,
    auctionsFailed,
    crates: crates.sent,
    cratesFailed: crates.failed,
    ...(errors.length ? { error: errors.join(", ") } : {}),
  });
  return errors.length ? errors.join(", ") : "done";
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
