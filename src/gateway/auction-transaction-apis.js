import axiosHttp from "../interceptors/error-handling-interceptor";

// Posts exactly one auction. Both the navbar Sync and the all-entries row
// button use this; the caller flips the record's syncStatus to SYNCED, which is
// what keeps it out of the next sync and disables its button.
//
// Safe to call again for the same record: it carries auctionId and one
// auctionTransactionId per lot, and the server skips lots it already has. A
// 409 means the server holds different data under these ids (or they were
// edited/deleted meanwhile) -- retrying will not help; check the auction.
export const syncOneAuction = async (auction) => {
    try {
        await axiosHttp.post("auction", [auction]);
        return "SYNCED";
    } catch (error) {
        console.error("Auction sync failed:", error);
        return "FAILED";
    }
};
