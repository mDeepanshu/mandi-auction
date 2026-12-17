import { BAG, KG, newColumn, rowAmount } from "./copy-page";
import { chooseBuyer, chooseById, chooseItem, chooseKisan, clearLine, deleteOpenRow, leaveLine, openRow, pressKey } from "./write-line";

const party = (idNo, name) => ({ idNo, name, partyId: `p${idNo}` });
const vyaparis = [party("2231", "MUNNI"), party("1012", "BHARAT"), party("1060", "RADHA BAI")];
const MUNNI = { vyapari: vyaparis[0] };
const BHARAT = { vyapari: vyaparis[1] };
const N = { cash: true };

// Plays a list of touches: a name object is tapped, "10+12" is typed digit by digit, anything else is one key.
const play = (column, ...touches) =>
  touches.reduce((current, touch) => {
    if (typeof touch === "object") return chooseBuyer(current, touch);
    if (/^[\d.+]+$/.test(touch)) return [...touch].reduce((next, key) => pressKey(next, key, vyaparis), current);
    return pressKey(current, touch, vyaparis);
  }, column);

const start = (fields) => ({ ...newColumn(), step: "lines", ...fields });
const written = ({ rows }) => rows.map((row) => `${row.cash ? "N" : row.vyapari?.name || row.text} ${row.weights.join("+")} @${row.rate} =${rowAmount(row)}`);

describe("writing a line", () => {
  test("name first: the next name, or OK, closes the line", () => {
    const column = play(start(), MUNNI, "10", "RATE", "25", BHARAT, "12", N, "8", "OK");
    expect(written(column)).toEqual(["MUNNI 10 @25 =250", "BHARAT 12 @25 =300", "N 8 @25 =200"]);
  });

  test("weight first: the name closes the line", () => {
    const column = play(start({ rates: { KG: 25 } }), "10", MUNNI, "12", BHARAT);
    expect(written(column)).toEqual(["MUNNI 10 @25 =250", "BHARAT 12 @25 =300"]);
    expect(column.line.buyer).toBeNull();
  });

  test("tapping another name before any number only changes the name", () => {
    expect(written(play(start({ rates: { KG: 5 } }), MUNNI, BHARAT, "3", "OK"))).toEqual(["BHARAT 3 @5 =15"]);
  });

  test("four digits before a name are an ID, after it they are a number", () => {
    const column = play(start({ rates: { KG: 2 } }), "2231");
    expect(column.line).toMatchObject({ buyer: MUNNI, quantity: "" });
    expect(written(play(column, "1060", "OK"))).toEqual(["MUNNI 1060 @2 =2120"]);
    expect(play(start(), "9999").line).toMatchObject({ buyer: null, quantity: "9999" });
  });

  test("weight first, then OK: the next digits are the vyapari's ID", () => {
    const column = play(start({ rates: { KG: 25 } }), "10", "OK", "1012", "1+1", "OK", "2231");
    expect(written(column)).toEqual(["BHARAT 10 @25 =250", "MUNNI 1+1 @25 =50"]);
    expect(column.line).toMatchObject({ buyer: null, quantity: "", idNo: "", field: "quantity" });
  });

  test("an ID nobody has says so, and BACK corrects it", () => {
    const wrong = play(start({ rates: { KG: 25 } }), "10", "OK", "9999");
    expect(wrong.note).toBe("NO VYAPARI HAS ID 9999");
    expect(written(play(wrong, "BACK", "BACK", "BACK", "BACK", "1012"))).toEqual(["BHARAT 10 @25 =250"]);
  });

  test("after OK, three digits can be finished from the board", () => {
    const column = chooseById(play(start({ rates: { KG: 25 } }), "10", "OK", "223"), vyaparis[0]);
    expect(written(column)).toEqual(["MUNNI 10 @25 =250"]);
  });

  test("three digits can be the start of an ID chosen from the board", () => {
    const column = chooseById(play(start({ rates: { KG: 2 } }), "223"), vyaparis[0]);
    expect(column.line).toMatchObject({ buyer: MUNNI, quantity: "" });
  });

  test("several bags on a line, and a bag count of its own", () => {
    const column = play(start({ rates: { KG: 10 } }), N, "14+15", MUNNI, "30", "BAGS", "3", "OK");
    expect(column.rows.map((row) => [row.quantity, row.bags])).toEqual([[29, 2], [30, 3]]);
    expect(play(start({ unit: BAG, rates: { BAG: 50 } }), N, "2+1", "OK").rows[0]).toMatchObject({ quantity: 3, bags: 3 });
  });

  test("decimals are for weights, one point each, never for bags", () => {
    expect(play(start(), "12.5.5+3.5").line.quantity).toBe("12.55+3.5");
    expect(play(start({ unit: BAG }), "1.5").line.quantity).toBe("15");
  });

  test("a line that is not finished says what it needs", () => {
    expect(play(start(), MUNNI, "OK").note).toMatch(/WEIGHT/);
    expect(play(start({ unit: BAG }), MUNNI, "OK").note).toMatch(/BAGS/);
    expect(play(start(), "10", "OK").line.field).toBe("idNo");
    expect(play(start(), "10", "OK", "OK").note).toMatch(/VYAPARI/);
    expect(play(start(), "OK").note).toBe("");
  });
});

describe("the rate", () => {
  test("is asked for once, and the line before it is not lost", () => {
    const column = play(start(), MUNNI, "10", BHARAT);
    expect(column.note).toMatch(/RATE/);
    expect(written(play(column, "25", BHARAT, "4", "OK"))).toEqual(["MUNNI 10 @25 =250", "BHARAT 4 @25 =100"]);
  });

  test("can be written on its own, before the lines it is for", () => {
    expect(written(play(start(), "RATE", "25", MUNNI, "10", "OK"))).toEqual(["MUNNI 10 @25 =250"]);
    expect(written(play(start(), "RATE", "25", "RATE", "10", MUNNI))).toEqual(["MUNNI 10 @25 =250"]);
    expect(written(play(start(), "RATE", "25", "OK", "10", MUNNI))).toEqual(["MUNNI 10 @25 =250"]);
  });

  test("KG and BAG each carry their own", () => {
    const column = play(start(), "RATE", "10", N, "20", "OK", "UNIT", "RATE", "80", N, "2", "OK", "UNIT", N, "5", "OK");
    expect(written(column)).toEqual(["N 20 @10 =200", "N 2 @80 =160", "N 5 @10 =50"]);
    expect(column.rows.map((row) => row.unit)).toEqual([KG, BAG, KG]);
  });
});

describe("correcting", () => {
  const four = () => play(start(), "RATE", "10", MUNNI, "1", BHARAT, "2", N, "3", "RATE", "20", N, "4", "OK");
  const open = (column, index, ...touches) => play(openRow(column, column.rows[index].id), ...touches);

  test("a number replaces the old one", () => {
    expect(written(open(four(), 0, "15", "OK"))[0]).toBe("MUNNI 15 @10 =150");
    expect(written(open(four(), 0, "+", "6", "OK"))[0]).toBe("MUNNI 1+6 @10 =70");
  });

  test("a name right after opening the line corrects the name", () => {
    const column = open(four(), 1, MUNNI);
    expect(written(column)[1]).toBe("MUNNI 2 @10 =20");
    expect(column.line.editingId).toBeNull();
  });

  test("a name after changing the number starts the next line", () => {
    const column = open(four(), 1, "9", N, "5", "OK");
    expect(written(column)).toEqual(["MUNNI 1 @10 =10", "BHARAT 9 @10 =90", "N 3 @20 =60", "N 4 @20 =80", "N 5 @20 =100"]);
  });

  test("a written rate also corrects the lines that carry it, and only those", () => {
    const column = open(four(), 0, "RATE", "12", "OK");
    expect(column.rows.map((row) => row.rate)).toEqual([12, 12, 20, 20]);
    expect(column.rates.KG).toBe(20);
    const carried = open(four(), 1, "RATE", "12", "OK");
    expect(carried.rows.map((row) => row.rate)).toEqual([10, 12, 20, 20]);
  });

  test("the next line carries a corrected last rate, but not over a newer one", () => {
    expect(open(four(), 2, "RATE", "25", "OK").rates.KG).toBe(25);
    expect(open(play(four(), "RATE", "30", "OK"), 2, "RATE", "25", "OK").rates.KG).toBe(30);
  });

  test("back takes away digits, then the name, then opens the last line", () => {
    let column = play(four(), MUNNI, "12", "BACK");
    expect(column.line.quantity).toBe("1");
    column = play(column, "BACK", "BACK");
    expect(column.line.buyer).toBeNull();
    column = play(column, "BACK");
    expect(column.line).toMatchObject({ editingId: column.rows[3].id, quantity: "4", rate: "20" });
  });

  test("a line can be deleted", () => {
    const column = four();
    expect(written(deleteOpenRow(openRow(column, column.rows[1].id)))).toEqual(["MUNNI 1 @10 =10", "N 3 @20 =60", "N 4 @20 =80"]);
  });

  test("a half-written line is not thrown away by opening another", () => {
    const column = openRow(play(four(), MUNNI), four().rows[0].id);
    expect(column.note).toMatch(/FINISH/);
    expect(column.line.buyer).toEqual(MUNNI);
  });
});

describe("moving on", () => {
  const one = play(start(), "RATE", "10", MUNNI, "1", "OK");

  test("writes a complete line, keeps a half-written one, drops a half-made correction", () => {
    expect(written(leaveLine(play(one, N, "5")))).toEqual(["MUNNI 1 @10 =10", "N 5 @10 =50"]);
    expect(leaveLine(play(one, N)).line.buyer).toEqual(N);
    const opened = play(openRow(one, one.rows[0].id), "BACK");
    expect(leaveLine(opened)).toMatchObject({ rows: one.rows, line: { editingId: null, buyer: null } });
  });

  test("clearing forgets only the line being written", () => {
    expect(clearLine(play(one, N, "5")).rows).toEqual(one.rows);
  });

  test("headings lead to the lines, and an item brings its usual unit", () => {
    const column = chooseKisan(newColumn(), party("1001", "RAKESH"));
    expect(column.step).toBe("item");
    expect(chooseItem(column, { itemId: "b", name: "BHATA" }, BAG)).toMatchObject({ step: "lines", unit: BAG });
    expect(chooseItem(one, { itemId: "b", name: "BHATA" }, BAG).unit).toBe(KG);
  });
});
