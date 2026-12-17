// The auction copy (the paper notebook) as data: what a column and its lines
// hold, how a name is found, and how the open page is kept on the device.
import { getLocalDateTimeFromDateOnly, getUTCDateTimeFromDateOnly, lineCrates } from "../../shared/auction-rules";

// KG: every number written is one bag's weight, so "35+36" is 71 kg in 2 bags.
// BAG: the number is a count of bags sold at a price per bag.
export const KG = "KG";
export const BAG = "BAG";

const DEFAULT_CHUNGI = 10;
const STORAGE_KEY = "auctionCopy";
// regular buyers that keep a fixed place on the board all day
const REGULARS = 24;

// The quantity of a line, or null while there is none to read.
export const readQuantity = (text) => {
  const weights = text.split("+").filter(Boolean).map(Number);
  if (!weights.length || !weights.every((weight) => weight > 0)) return null;
  return { weights, quantity: Number(weights.reduce((sum, weight) => sum + weight, 0).toFixed(3)) };
};

export const autoBags = (unit, { weights, quantity }) => (unit === BAG ? quantity : weights.length);

// "N" is how the copy writes a cash (nagad) buyer.
export const isCashMark = (text) => /^n\.?$/i.test(text.trim());

export const idOf = (option) => option.partyId ?? option.itemId;

// An ID must be complete to be accepted: "106" must not become 1060.
export const exactIdMatch = (parties, text) => parties.find((party) => String(party.idNo ?? "") === text.trim());

const byName = (a, b) => a.name.localeCompare(b.name);

// Parties or items matching what is typed: by ID when it is digits, otherwise by
// the start of any word, since the copy writes "MADHU BA" where the party list
// has "BA MADHU". `uses` puts the ones seen most often first.
export const search = (options, text, uses = {}) => {
  const query = text.trim().toUpperCase();
  if (!query) return [];
  if (/^\d+$/.test(query)) {
    return options.filter((option) => String(option.idNo ?? "").startsWith(query)).sort((a, b) => Number(a.idNo) - Number(b.idNo));
  }
  const words = query.split(/\s+/);
  const nameOf = (option) => option.name.trim().toUpperCase();
  const is = (test) => (a, b) => Number(test(nameOf(b))) - Number(test(nameOf(a)));
  return options
    .filter((option) => words.every((word) => nameOf(option).split(/\s+/).some((nameWord) => nameWord.startsWith(word))))
    .sort(
      (a, b) =>
        is((name) => name === query)(a, b) ||
        (uses[idOf(b)] || 0) - (uses[idOf(a)] || 0) ||
        is((name) => name.startsWith(query))(a, b) ||
        byName(a, b)
    );
};

// How often each kisan, item and vyapari appears in the auctions on this device.
export const countUses = (entries) => {
  const uses = {};
  const add = (id) => {
    uses[id] = (uses[id] || 0) + 1;
  };
  entries.forEach(({ auctionData }) => {
    if (!auctionData) return;
    add(auctionData.kisanId);
    add(auctionData.itemId);
    auctionData.buyItems?.forEach((line) => add(line.vyapariId));
  });
  return uses;
};

// The order of the buttons: regulars, then `pinned` (used today, in the order
// they came), then the rest. A button never moves while the copy is in use, so
// the hand learns where it is.
export const boardOrder = (options, uses, pinned, regulars = REGULARS) => {
  const byUse = [...options].sort((a, b) => (uses[idOf(b)] || 0) - (uses[idOf(a)] || 0) || byName(a, b));
  const top = byUse.slice(0, regulars).filter((option) => uses[idOf(option)]);
  const topIds = new Set(top.map(idOf));
  const today = pinned
    .filter((id) => !topIds.has(id))
    .map((id) => options.find((option) => idOf(option) === id))
    .filter(Boolean);
  const placed = new Set([...topIds, ...today.map(idOf)]);
  return [...top, ...today, ...byUse.filter((option) => !placed.has(idOf(option)))];
};

const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

export const todayString = () => new Date().toLocaleDateString("en-CA");

// The line being written. `field` is where digits go; `fresh` means the next
// digit replaces what is there instead of adding to it. `unit` is set only while
// changing a written line, which keeps its own unit.
export const BLANK_LINE = { buyer: null, quantity: "", idNo: "", rate: "", bags: "", field: "quantity", fresh: false, unit: null, editingId: null };

export const hasWriting = ({ buyer, quantity, rate, bags }) => !!(buyer || quantity || rate || bags);

export const newColumn = () => ({
  id: newId(),
  kisan: null,
  item: null,
  // what the board asks for next: "kisan", "item" or "lines"
  step: "kisan",
  unit: KG,
  // the last rate of each unit, so switching KG/BAG never reuses the other's
  rates: {},
  chungi: String(DEFAULT_CHUNGI),
  crateId: "",
  rows: [],
  line: BLANK_LINE,
  note: "",
});

export const newRow = (fields) => ({ id: newId(), at: Date.now(), ...fields });

const emptyPage = () => ({ date: todayString(), cashParty: null, unitByItem: {}, activeId: null, columns: [] });

export const activeColumn = ({ columns, activeId }) => columns.find((column) => column.id === activeId) ?? columns[0];

export const loadPage = () => {
  let saved = null;
  try {
    saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
  } catch (error) {
    console.error("Could not read the saved auction copy:", error);
  }
  const page = { ...emptyPage(), ...saved };
  if (!page.columns.length) page.columns = [newColumn()];
  // An unfinished page keeps its own date; a blank one starts on today.
  if (!page.columns.some((column) => column.rows.length)) page.date = todayString();
  return page;
};

// False when the device refused the write (storage full or blocked).
export const savePage = (page) => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(page));
    return true;
  } catch (error) {
    console.error("Could not save the auction copy:", error);
    return false;
  }
};

export const isPageStorageEvent = (event) => event.key === STORAGE_KEY;

export const rowAmount = (row) => row.rate * row.quantity;

// As in the copy, a rate is written only where it changes.
export const showsRate = (rows, index) => {
  const above = rows[index - 1];
  return !above || above.rate !== rows[index].rate || above.unit !== rows[index].unit;
};

export const columnTotals = (column) => {
  const sum = (pick) => column.rows.reduce((total, row) => total + pick(row), 0);
  const bags = sum((row) => row.bags);
  const amount = sum(rowAmount);
  const chungi = bags * (Number(column.chungi) || 0);
  return { bags, quantity: Number(sum((row) => row.quantity).toFixed(3)), amount, chungi, total: amount + chungi };
};

export const NEEDS_CASH_PARTY = "CHOOSE WHICH PARTY IS N (CASH)";

const buyerOf = (row, cashParty) => (row.cash ? cashParty : row.vyapari);

// Why a column cannot be submitted yet, or null when it can.
export const columnProblem = (column, cashParty) => {
  if (hasWriting(column.line)) return "FINISH OR CLEAR THE LAST LINE";
  if (!column.rows.length) return "NO LINES YET";
  if (!column.kisan) return "CHOOSE THE KISAN";
  if (!column.item) return "CHOOSE THE ITEM";
  if (!/^\d+$/.test(column.chungi)) return "CHECK CHUNGI";
  if (column.rows.some((row) => row.cash) && !cashParty) return NEEDS_CASH_PARTY;
  if (column.rows.some((row) => !buyerOf(row, cashParty))) return "CHOOSE A VYAPARI ON THE RED LINES";
  return null;
};

// The record the auction form saves for one auction, so the sync and the
// all-entries screen treat a copy column exactly like a form entry.
export const toAuctionRecord = (column, { date, cashParty }, trId) => {
  const now = new Date();
  const rows = column.rows.map((row) => {
    const buyer = buyerOf(row, cashParty);
    return {
      vyapariName: buyer.name,
      vyapariId: buyer.partyId,
      rate: row.rate,
      bagWiseQuantity: [],
      auctionDate: getUTCDateTimeFromDateOnly(date, new Date(row.at)).slice(0, -1),
      quantity: row.quantity,
      bags: row.bags,
      chungi: Number(column.chungi),
    };
  });
  return {
    trId,
    kisanName: column.kisan.name,
    itemName: column.item.name,
    auctionDate: getLocalDateTimeFromDateOnly(date, now),
    syncStatus: "PENDING",
    auctionData: {
      kisanId: column.kisan.partyId,
      itemId: column.item.itemId,
      buyItems: rows.map(({ vyapariName, ...row }) => ({ ...row, ...lineCrates(row, column.crateId || undefined) })),
      auctionDate: getUTCDateTimeFromDateOnly(date, now),
    },
    buyItems: rows,
  };
};
