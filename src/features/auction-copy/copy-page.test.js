import {
  BAG,
  BLANK_LINE,
  KG,
  autoBags,
  boardOrder,
  columnProblem,
  columnTotals,
  countUses,
  exactIdMatch,
  isCashMark,
  loadPage,
  newColumn,
  newRow,
  readQuantity,
  savePage,
  search,
  toAuctionRecord,
  todayString,
} from "./copy-page";

const party = (idNo, name) => ({ idNo, name, partyId: `p${idNo}` });
const madhu = party("1195", "BA MADHU");
const vyaparis = [party("1060", "RADHA BAI"), madhu, party("106", "MADHURI"), party("2234", "MIS SHELENDRA")];

describe("the quantity of a line", () => {
  test.each([
    ["48", { weights: [48], quantity: 48 }],
    ["35+36", { weights: [35, 36], quantity: 71 }],
    ["0.1+0.2", { weights: [0.1, 0.2], quantity: 0.3 }],
    ["15+", { weights: [15], quantity: 15 }],
  ])("%s", (text, expected) => {
    expect(readQuantity(text)).toEqual(expected);
  });

  test.each(["", ".", "0", "5+0"])("nothing to read in '%s'", (text) => {
    expect(readQuantity(text)).toBeNull();
  });

  test("bags: one per weight in KG, the count itself in BAG", () => {
    expect(autoBags(KG, readQuantity("35+36"))).toBe(2);
    expect(autoBags(BAG, readQuantity("4"))).toBe(4);
  });
});

describe("finding a name", () => {
  const ids = (text, uses) => search(vyaparis, text, uses).map((found) => found.idNo);

  test("by name in any word order", () => {
    expect(ids("madhu")).toEqual(["106", "1195"]);
    expect(ids("madhu ba")).toEqual(["1195"]);
    expect(ids("xyz")).toEqual([]);
  });

  test("the ones used most come first, but a name typed in full wins", () => {
    expect(ids("madhu", { p1195: 3 })).toEqual(["1195", "106"]);
    expect(ids("madhuri", { p1195: 3 })).toEqual(["106"]);
    expect(ids("radha bai", { p1195: 3 })).toEqual(["1060"]);
  });

  test("by ID prefix, but only a full ID is exact", () => {
    expect(ids("106")).toEqual(["106", "1060"]);
    expect(exactIdMatch(vyaparis, "106").name).toBe("MADHURI");
    expect(exactIdMatch(vyaparis, "119")).toBeUndefined();
  });

  test("N alone is cash, a name starting with N is not", () => {
    expect(isCashMark("n")).toBe(true);
    expect(isCashMark("NA")).toBe(false);
  });
});

describe("the order of the buttons", () => {
  const names = (uses, pinned, regulars) => boardOrder(vyaparis, uses, pinned, regulars).map((found) => found.name);

  test("regulars, then today's in the order they came, then the rest by name", () => {
    expect(names({}, [])).toEqual(["BA MADHU", "MADHURI", "MIS SHELENDRA", "RADHA BAI"]);
    expect(names({ p2234: 5, p1060: 2 }, ["p106", "p1060"], 1)).toEqual(["MIS SHELENDRA", "MADHURI", "RADHA BAI", "BA MADHU"]);
  });

  test("a new name never moves the buttons before it", () => {
    const before = names({ p2234: 5 }, ["p1060"]);
    expect(names({ p2234: 5 }, ["p1060", "p106"]).slice(0, 2)).toEqual(before.slice(0, 2));
  });

  test("counts are taken from the auctions on the device", () => {
    const entry = { auctionData: { kisanId: "k", itemId: "i", buyItems: [{ vyapariId: "a" }, { vyapariId: "a" }, { vyapariId: "b" }] } };
    expect(countUses([entry, entry, { crateIssues: [] }])).toEqual({ k: 2, i: 2, a: 4, b: 2 });
  });
});

describe("a column as an auction", () => {
  const line = (fields) => newRow({ cash: false, vyapari: madhu, unit: KG, weights: [48], quantity: 48, rate: 20, bags: 1, ...fields });
  const column = (fields) => ({
    ...newColumn(),
    kisan: party("12", "RAKESH"),
    item: { itemId: "gajar", name: "GAJAR" },
    rows: [line(), line({ vyapari: null, cash: true, unit: BAG, weights: [4], quantity: 4, rate: 100, bags: 4 })],
    ...fields,
  });
  const cashParty = party("1", "CASH");

  test("totals are rate x quantity plus chungi per bag", () => {
    expect(columnTotals(column())).toEqual({ bags: 5, quantity: 52, amount: 1360, chungi: 50, total: 1410 });
  });

  test("says what is missing before it can be submitted", () => {
    expect(columnProblem(column(), cashParty)).toBeNull();
    expect(columnProblem(column({ kisan: null }), cashParty)).toMatch(/KISAN/);
    expect(columnProblem(column({ item: null }), cashParty)).toMatch(/ITEM/);
    expect(columnProblem(column({ rows: [] }), cashParty)).toMatch(/LINES/);
    expect(columnProblem(column({ line: { ...BLANK_LINE, quantity: "5" } }), cashParty)).toMatch(/LAST LINE/);
    expect(columnProblem(column({ chungi: "" }), cashParty)).toMatch(/CHUNGI/);
    expect(columnProblem(column(), null)).toMatch(/CASH/);
    expect(columnProblem(column({ rows: [line({ vyapari: null, text: "NEW MAN" })] }), cashParty)).toMatch(/VYAPARI/);
  });

  test("builds the same record the auction form saves", () => {
    const record = toAuctionRecord(column(), { date: "2026-12-15", cashParty }, 123);
    expect(record).toMatchObject({ trId: 123, kisanName: "RAKESH", itemName: "GAJAR", syncStatus: "PENDING" });
    expect(record.auctionDate).toMatch(/^2026-12-15T\d\d:\d\d:\d\d$/);
    expect(record.auctionData).toMatchObject({ kisanId: "p12", itemId: "gajar" });
    expect(record.auctionData.buyItems).toEqual([
      { vyapariId: "p1195", rate: 20, bagWiseQuantity: [], auctionDate: expect.any(String), quantity: 48, bags: 1, chungi: 10, crates: [{ count: 1 }] },
      { vyapariId: "p1", rate: 100, bagWiseQuantity: [], auctionDate: expect.any(String), quantity: 4, bags: 4, chungi: 10, crates: [{ count: 4 }] },
    ]);
    expect(record.buyItems.map((row) => row.vyapariName)).toEqual(["BA MADHU", "CASH"]);
  });

  test("sends the chosen crate, and no crates for a line without bags", () => {
    const record = toAuctionRecord(column({ crateId: 3, rows: [line(), line({ bags: 0 })] }), { date: "2026-12-15" }, 1);
    expect(record.auctionData.buyItems.map((row) => row.crates)).toEqual([[{ crate_id: 3, count: 1 }], undefined]);
  });

  test("an unfinished page keeps its date, a blank one moves to today", () => {
    savePage({ date: "2026-12-01", cashParty, unitByItem: {}, columns: [column()] });
    expect(loadPage()).toMatchObject({ date: "2026-12-01", cashParty });
    savePage({ date: "2026-12-01", cashParty, unitByItem: {}, columns: [newColumn()] });
    expect(loadPage()).toMatchObject({ date: todayString(), cashParty });
  });
});
