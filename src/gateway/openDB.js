// indexedDBSetup.js

const dbName = "mandi";
const dbVersion = 3;
let db;

// Identifies one auction from the old localStorage queue. auctionDate carries
// the submit time to the millisecond, so it is unique per auction on a device.
const queueFingerprint = (auction) => `${auction.kisanId}|${auction.itemId}|${auction.auctionDate}`;

// "2026-12-05T04:30:00.000Z" -> "2026-12-05T10:00:00" (device local time), the
// format allentries records use for auctionDate.
const toLocalDateTime = (isoString) => {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return String(isoString || "");
  const pad = (num) => String(num).padStart(2, "0");
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
  );
};

// Auctions used to be queued in localObj.auction; they now live in the
// `allentries` store, which carries their sync status. On HMB that old queue
// only ever held auctions not yet sent (the sync dropped each one as soon as
// its POST succeeded), so whatever is left in it is moved into allentries as
// PENDING and sent by the next sync, rather than set aside.
//
// Safe to run more than once, from any number of tabs: each moved record keeps
// its queue fingerprint in `migratedFrom`, and the read and the writes share
// one readwrite transaction, so a second run sees the first one's records and
// adds nothing. Only fingerprints known to be in allentries leave the queue.
// The `auction` key itself stays (as an empty array): a tab still running the
// previous build pushes onto it, and the next load moves those over too.
const migrateAuctionQueue = (database) => {
  return new Promise((resolve, reject) => {
    const queue = JSON.parse(localStorage.getItem("localObj") || "{}").auction || [];
    if (!queue.length) {
      resolve(0);
      return;
    }

    const transaction = database.transaction(["allentries", "KISAN", "VYAPARI", "items"], "readwrite");
    const stores = {
      allentries: transaction.objectStore("allentries"),
      KISAN: transaction.objectStore("KISAN"),
      VYAPARI: transaction.objectStore("VYAPARI"),
      items: transaction.objectStore("items"),
    };
    const results = {};
    const inAllEntries = new Set();
    let moved = 0;

    const onAllRead = () => {
      const existing = results.allentries || [];
      const usedKeys = new Set(existing.map((record) => record.trId));
      existing.forEach((record) => record.migratedFrom && inAllEntries.add(record.migratedFrom));
      const nameOf = (list, idKey, id) => (list || []).find((entry) => entry[idKey] === id)?.name;

      let trId = Date.now();
      queue.forEach((auction) => {
        const fingerprint = queueFingerprint(auction);
        if (inAllEntries.has(fingerprint)) return;
        while (usedKeys.has(trId)) trId += 1;
        usedKeys.add(trId);
        stores.allentries.add({
          trId,
          kisanName: nameOf(results.KISAN, "partyId", auction.kisanId) || "",
          itemName: nameOf(results.items, "itemId", auction.itemId) || "",
          auctionDate: toLocalDateTime(auction.auctionDate),
          syncStatus: "PENDING",
          auctionData: auction,
          buyItems: (auction.buyItems || []).map((row) => ({
            ...row,
            vyapariName: nameOf(results.VYAPARI, "partyId", row.vyapariId) || "",
          })),
          migratedFrom: fingerprint,
        });
        inAllEntries.add(fingerprint);
        moved += 1;
      });
    };

    let pending = Object.keys(stores).length;
    Object.entries(stores).forEach(([name, store]) => {
      const request = store.getAll();
      request.onsuccess = (event) => {
        results[name] = event.target.result;
        pending -= 1;
        if (pending === 0) onAllRead();
      };
    });

    transaction.oncomplete = () => {
      // A copy of what was moved, in case a record ever needs checking by hand.
      localStorage.setItem("localObjAuctionMigrated", JSON.stringify(queue));
      const localObj = JSON.parse(localStorage.getItem("localObj") || "{}");
      localObj.auction = (localObj.auction || []).filter((auction) => !inAllEntries.has(queueFingerprint(auction)));
      localStorage.setItem("localObj", JSON.stringify(localObj));
      if (moved) console.warn(`Moved ${moved} queued auction(s) from localStorage to allentries as PENDING.`);
      resolve(moved);
    };
    transaction.onerror = (event) => reject(event.target.error);
    transaction.onabort = (event) => reject(event.target.error);
  });
};

const openDB = () => {
  return new Promise((resolve, reject) => {

    const localObj = {
      auction:[],
      vasuli:[]
    }

    if (!localStorage.getItem("localObj")) {
      localStorage.setItem("localObj",JSON.stringify(localObj));
    }

    const request = indexedDB.open(dbName, dbVersion);

    request.onupgradeneeded = (event) => {
      db = event.target.result;
      if (!db.objectStoreNames.contains("VYAPARI")) {
        db.createObjectStore("VYAPARI", { keyPath: "id", autoIncrement: true });
      }
      if (!db.objectStoreNames.contains("KISAN")) {
        db.createObjectStore("KISAN", { keyPath: "id", autoIncrement: true });
      }
      if (!db.objectStoreNames.contains("items")) {
        db.createObjectStore("items", { keyPath: "id", autoIncrement: true });
      }
      if (!db.objectStoreNames.contains("allentries")) {
        db.createObjectStore("allentries", { keyPath: "trId"});
      }
    };

    request.onsuccess = (event) => {
      db = event.target.result;
      // Finish moving the old queue before anything can sync. A failure leaves
      // the queue where it was, to be moved on the next load.
      migrateAuctionQueue(db)
        .catch((error) => console.error("Could not move queued auctions to allentries:", error))
        .finally(() => resolve(db));
    };

    request.onerror = (event) => {
      reject(event.target.errorCode);
    };
  });
};

export default openDB ;
