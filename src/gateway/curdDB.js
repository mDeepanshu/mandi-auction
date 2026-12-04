// indexedDBCRUD.js

let db = "mandi";

const setDB = (database) => {
  db = database;
};

const addItem = (data, collectionName) => {
  const transaction = db.transaction([collectionName], "readwrite");
  const store = transaction.objectStore(collectionName);
  store.clear();

  data.forEach((item) => {
    const request = store.add(item);

    request.onsuccess = () => {
      // resolve(item);
    };

    request.onerror = (event) => {
      // reject(event.target.errorCode);
    };
  });

  transaction.oncomplete = () => {
    console.log("All items added successfully");
  };

  transaction.onerror = (event) => {
    console.error("Transaction error:", event.target.errorCode);
  };
};

const addNewEntry = (NewEntryObj) => {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(["allentries"], "readwrite");
    const store = transaction.objectStore("allentries");
    const request = store.add(NewEntryObj);

    request.onsuccess = () => {
      resolve(NewEntryObj);
    };

    request.onerror = (event) => {
      console.log(`item added error`);
      reject(event.target.error);
    };
  });
};

// Flips one auction's sync status in place. The record is keyed on trId, so a
// second sync of the same auction overwrites the same row instead of adding one.
const setEntrySyncStatus = (trId, syncStatus) => {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(["allentries"], "readwrite");
    const store = transaction.objectStore("allentries");
    const getRequest = store.get(trId);

    getRequest.onsuccess = (event) => {
      const record = event.target.result;
      if (!record) {
        resolve(null);
        return;
      }
      record.syncStatus = syncStatus;
      // The claim is over once the record reaches a terminal status; leaving the
      // timestamp behind would confuse the staleness check on a later retry.
      delete record.claimedAt;
      const putRequest = store.put(record);
      putRequest.onsuccess = () => resolve(record);
      putRequest.onerror = (err) => reject(err.target.error);
    };

    getRequest.onerror = (event) => {
      reject(event.target.error);
    };
  });
};

// A claim older than this is treated as abandoned — the tab that made it was
// closed or crashed mid-sync. Long enough to outlast a slow POST on a bad
// connection, short enough that a stranded auction recovers on the next sync.
const CLAIM_TIMEOUT_MS = 120000;

// One auction record carries two things to send: the auction itself, and the
// crate issues entered with it. They go to different servers and can succeed or
// fail apart, so each has its own status and its own claim on the same record.
const AUCTION_CLAIM = {
  statusKey: "syncStatus",
  claimedAtKey: "claimedAt",
  hasPayload: (record) => !!record.auctionData,
};

const CRATE_CLAIM = {
  statusKey: "crateSyncStatus",
  claimedAtKey: "crateClaimedAt",
  hasPayload: (record) => Array.isArray(record.crateIssues) && record.crateIssues.length > 0,
};

const isClaimable = (kind, record, now) => {
  if (!kind.hasPayload(record) || record[kind.statusKey] === "SYNCED") return false;
  if (record[kind.statusKey] !== "SYNCING") return true;
  // Reclaim a stale SYNCING record left behind by a tab that went away.
  const claimedAt = record[kind.claimedAtKey];
  return !claimedAt || now - claimedAt > CLAIM_TIMEOUT_MS;
};

const markClaimed = (kind, record, now) => {
  record[kind.statusKey] = "SYNCING";
  record[kind.claimedAtKey] = now;
};

// Claims everything of one kind still awaiting the server and returns what it
// claimed, oldest first. Read and claim happen inside ONE readwrite transaction:
// two tabs sharing this IndexedDB are serialised by the transaction, so the
// second sees the first's SYNCING marks and claims nothing. Without this, both
// tabs read the same pending list and POST it — duplicating every entry.
const claimAll = (kind) => {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(["allentries"], "readwrite");
    const store = transaction.objectStore("allentries");
    const request = store.getAll();
    const now = Date.now();
    let claimed = [];

    request.onsuccess = (event) => {
      claimed = (event.target.result || []).filter((record) => isClaimable(kind, record, now)).sort((a, b) => a.trId - b.trId);
      claimed.forEach((record) => {
        markClaimed(kind, record, now);
        store.put(record);
      });
    };

    request.onerror = (event) => reject(event.target.error);
    transaction.oncomplete = () => resolve(claimed);
    transaction.onerror = (event) => reject(event.target.error);
    transaction.onabort = (event) => reject(event.target.error);
  });
};

// Same claim, for a single record — the all-entries row button. Resolves null
// when another tab already holds it, so the caller knows not to post.
const claimOne = (kind, trId) => {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(["allentries"], "readwrite");
    const store = transaction.objectStore("allentries");
    const getRequest = store.get(trId);
    const now = Date.now();
    let claimedRecord = null;

    getRequest.onsuccess = (event) => {
      const record = event.target.result;
      if (!record || !isClaimable(kind, record, now)) return;
      markClaimed(kind, record, now);
      store.put(record);
      claimedRecord = record;
    };

    getRequest.onerror = (event) => reject(event.target.error);
    transaction.oncomplete = () => resolve(claimedRecord);
    transaction.onerror = (event) => reject(event.target.error);
    transaction.onabort = (event) => reject(event.target.error);
  });
};

const claimUnsyncedAuctions = () => claimAll(AUCTION_CLAIM);
const claimAuction = (trId) => claimOne(AUCTION_CLAIM, trId);
const claimUnsyncedCrates = () => claimAll(CRATE_CLAIM);
const claimCrates = (trId) => claimOne(CRATE_CLAIM, trId);

// Records how each of a record's crate issues fared (by position) and ends the
// crate claim. An issue that landed stays SYNCED, so a retry posts only the
// rest: the crate API appends a row per request, so posting one twice counts
// those crates twice. Called with no statuses, it just releases the claim.
const finishCrateSync = (trId, issueStatuses) => {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(["allentries"], "readwrite");
    const store = transaction.objectStore("allentries");
    const getRequest = store.get(trId);
    let updated = null;

    getRequest.onsuccess = (event) => {
      const record = event.target.result;
      if (!record || !CRATE_CLAIM.hasPayload(record)) return;
      record.crateIssues = record.crateIssues.map((issue, index) =>
        issueStatuses?.[index] ? { ...issue, syncStatus: issueStatuses[index] } : issue
      );
      record.crateSyncStatus = record.crateIssues.every((issue) => issue.syncStatus === "SYNCED") ? "SYNCED" : "FAILED";
      delete record.crateClaimedAt;
      store.put(record);
      updated = record;
    };

    getRequest.onerror = (event) => reject(event.target.error);
    transaction.oncomplete = () => resolve(updated);
    transaction.onerror = (event) => reject(event.target.error);
    transaction.onabort = (event) => reject(event.target.error);
  });
};

// Releases claims that were never posted, so a failed sync retries next time
// instead of sitting SYNCING until the claim goes stale.
const releaseAuctionClaims = async (trIds) => {
  await Promise.all(
    (trIds || []).map((trId) =>
      setEntrySyncStatus(trId, "FAILED").catch((error) => console.error("Failed to release claim:", trId, error))
    )
  );
};

const getAuctionEntries = (start, end) => {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(["allentries"], "readonly");
    const store = transaction.objectStore("allentries");

    let keyRange = IDBKeyRange.bound(start, end, false, false);

    let results = [];
    let cursorRequest = store.openCursor(keyRange);

    cursorRequest.onsuccess = function (event) {
      let cursor = event.target.result;
      if (cursor) {
        results.push(cursor.value); // Add the entry to results
        cursor.continue(); // Move to the next entry
      } else {
        resolve(results);
      }
    };

    cursorRequest.onerror = function (event) {
      console.error("Error fetching data:", event.target.error);
    };
  });
};

const deleteOldAuctionEntries = (maxValue) => {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(["allentries"], "readwrite");
    const store = transaction.objectStore("allentries");

    const range = IDBKeyRange.upperBound(maxValue, true);

    const cursorRequest = store.openCursor(range);

    cursorRequest.onsuccess = function(event) {
        const cursor = event.target.result;
        if (cursor) {
            cursor.delete();  // Delete the current entry
            cursor.continue(); // Move to the next matching entry
        }
    };

    cursorRequest.onerror = function(event) {
        console.error("Error opening cursor:", event.target.error);
        reject(event.target.error);
    };

    transaction.oncomplete = function() {
        resolve(`Deleted`);
    };
  });
};

const getItem = (id, collectionName) => {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction([collectionName], "readonly");
    const store = transaction.objectStore(collectionName);
    const request = store.get(id);

    request.onsuccess = (event) => {
      resolve(event.target.result);
    };

    request.onerror = (event) => {
      reject(event.target.errorCode);
    };
  });
};

const getAllItems = (collectionName) => {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction([collectionName], "readonly");
    const store = transaction.objectStore(collectionName);
    const request = store.getAll();

    request.onsuccess = (event) => {
      resolve(event.target.result);
    };

    request.onerror = (event) => {
      reject(event.target.errorCode);
    };
  });
};

const updateItem = (item, collectionName) => {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction([collectionName], "readwrite");
    const store = transaction.objectStore(collectionName);
    const request = store.put(item);

    request.onsuccess = () => {
      resolve(item);
    };

    request.onerror = (event) => {
      reject(event.target.errorCode);
    };
  });
};

const deleteItem = (id, collectionName) => {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction([collectionName], "readwrite");
    const store = transaction.objectStore(collectionName);
    const request = store.delete(id);

    request.onsuccess = () => {
      resolve(id);
    };

    request.onerror = (event) => {
      reject(event.target.errorCode);
    };
  });
};

export {
  setDB,
  addItem,
  getItem,
  getAllItems,
  updateItem,
  deleteItem,
  addNewEntry,
  getAuctionEntries,
  deleteOldAuctionEntries,
  setEntrySyncStatus,
  claimUnsyncedAuctions,
  claimAuction,
  releaseAuctionClaims,
  claimUnsyncedCrates,
  claimCrates,
  finishCrateSync,
};
