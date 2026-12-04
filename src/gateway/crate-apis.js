import axios from "axios";
import config from "../constants/config";
import { reportApiError } from "../sentry";

const crateHttp = axios.create({
  baseURL: config.mandiLambdaApiUrl,
});

// Auctions get Sentry issues from the main API's interceptor; this gives a
// failed crate request the same report (status, URL, response) instead of only
// a console line.
crateHttp.interceptors.response.use(
  (response) => response,
  (error) => {
    reportApiError(error);
    return Promise.reject(error);
  }
);

export const fetchCrateList = async () => {
  try {
    const response = await crateHttp.get("/crate");
    const crateList = response.data.responseBody || [];
    localStorage.setItem("crateList", JSON.stringify(crateList));
    return crateList;
  } catch (error) {
    console.error("Error fetching crate list:", error);
    return JSON.parse(localStorage.getItem("crateList") || "[]");
  }
};

// Posts one vyapari's crate issue (the endpoint takes one per request) and
// reports how it went. Never throws, so one failure cannot hide the others.
export const postCrateIssue = async (issue) => {
  try {
    await crateHttp.post("/crate/issue", { vyapariId: issue.vyapariId, date: issue.date, crates: issue.crates });
    return "SYNCED";
  } catch (error) {
    console.error("Crate issue sync failed:", issue, error);
    return "FAILED";
  }
};

// Crate issues used to be queued in localStorage, apart from their auction.
// New ones are saved on the auction's IndexedDB record instead; this only
// drains what an older build left behind, and nothing adds to it any more. It
// runs inside the auction sync's lock, which is what stops two tabs posting it
// at once.
export const syncLegacyCrateQueue = async () => {
  const queued = JSON.parse(localStorage.getItem("localObj") || "{}").crateIssue || [];
  if (!queued.length) return { sent: 0, failed: 0 };

  const results = await Promise.all(queued.map(postCrateIssue));
  const failed = queued.filter((_, index) => results[index] !== "SYNCED");

  const localObj = JSON.parse(localStorage.getItem("localObj") || "{}");
  // keep failed entries plus anything queued while the posts were in flight
  localObj.crateIssue = [...failed, ...(localObj.crateIssue || []).slice(queued.length)];
  localStorage.setItem("localObj", JSON.stringify(localObj));

  return { sent: queued.length - failed.length, failed: failed.length };
};
