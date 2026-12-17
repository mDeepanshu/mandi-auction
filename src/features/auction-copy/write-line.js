// What one key, or one chosen name, does to a column of the copy. Touch, a
// number pad and a keyboard all come through here, so they behave the same.
// Every function takes a column and returns the changed one.
//
// A line can be written in either order:
//   vyapari, then weight: the next vyapari (or OK) closes the line
//   weight, then vyapari: the vyapari closes the line; after the weight, OK
//   lets the next digits be the vyapari's ID
import { BAG, BLANK_LINE, KG, autoBags, exactIdMatch, hasWriting, newRow, readQuantity, showsRate } from "./copy-page";

const ID_LENGTH = 4;

const change = (column, fields) => ({ ...column, note: "", line: { ...column.line, ...fields } });

const blank = (column) => ({ ...column, note: "", line: BLANK_LINE });

export const lineUnit = (column) => column.line.unit ?? column.unit;

// The line as a row of the copy, or what it still needs and where to write it.
export const readLine = (column) => {
  const { buyer, quantity, rate, bags } = column.line;
  const unit = lineUnit(column);
  const read = readQuantity(quantity);
  const atRate = rate === "" ? column.rates[unit] : Number(rate);
  if (!buyer) return { needs: "CHOOSE THE VYAPARI", field: "quantity" };
  if (!read) return { needs: unit === KG ? "WRITE THE WEIGHT" : "WRITE THE BAGS", field: "quantity" };
  if (!(atRate >= 0)) return { needs: "WRITE THE RATE, THEN OK", field: "rate" };
  const count = bags === "" ? autoBags(unit, read) : Number(bags);
  if (!Number.isInteger(count)) return { needs: "BAGS MUST BE A WHOLE NUMBER", field: "quantity" };
  return { row: { ...buyer, unit, ...read, rate: atRate, bags: count } };
};

// Puts a corrected line in place. A rate written on it also corrects the lines
// below that carry it, which are the ones showing no rate of their own.
const replaceRow = (rows, id, fields) => {
  const at = rows.findIndex((row) => row.id === id);
  let end = at;
  if (showsRate(rows, at) && rows[at].unit === fields.unit) {
    while (end + 1 < rows.length && !showsRate(rows, end + 1)) end += 1;
  }
  return rows.map((row, index) => {
    if (index === at) return { id: row.id, at: row.at, ...fields };
    return index > at && index <= end ? { ...row, rate: fields.rate } : row;
  });
};

const lastRate = (rows, unit) => [...rows].reverse().find((row) => row.unit === unit)?.rate;

// Writes the line into the copy, or says what is missing.
const finish = (column) => {
  const { editingId } = column.line;
  const { row, needs, field } = readLine(column);
  if (!row) return { ...change(column, { field, fresh: false }), note: needs };
  if (!editingId) {
    return { ...blank(column), rows: [...column.rows, newRow(row)], rates: { ...column.rates, [row.unit]: row.rate } };
  }
  const rows = replaceRow(column.rows, editingId, row);
  const rates = { ...column.rates };
  // The next line carries the corrected rate, unless a newer one is already set.
  [KG, BAG].forEach((unit) => {
    if (rates[unit] === lastRate(column.rows, unit)) rates[unit] = lastRate(rows, unit) ?? rates[unit];
  });
  return { ...blank(column), rows, rates };
};

// A rate typed with nothing else is for the lines that follow.
const takeRate = (column) => {
  const { buyer, quantity, rate } = column.line;
  if (buyer || quantity || !(rate !== "" && Number(rate) >= 0)) return column;
  return { ...blank(column), rates: { ...column.rates, [lineUnit(column)]: Number(rate) } };
};

// Before moving elsewhere: a complete line is written, a half-made correction is
// dropped, and a half-written new line waits for the rest.
export const leaveLine = (column) => {
  if (readLine(column).row) return finish(column);
  return column.line.editingId ? blank(column) : takeRate(column);
};

// buyer: { vyapari }, { cash: true }, or { text } for a name not in the list
export const chooseBuyer = (column, buyer) => {
  const { line } = column;
  // straight after opening a written line, the name corrects that line
  if (line.editingId && line.fresh) return finish(change(column, { buyer }));
  if (line.buyer && line.quantity) {
    const written = finish(column);
    return written.note ? written : change(written, { buyer });
  }
  if (line.quantity) return finish(change(column, { buyer }));
  return change(takeRate(column), { buyer, field: "quantity", fresh: false });
};

// The number typed so far was this vyapari's ID: after OK it was asked for,
// before any name it had been taken for a quantity.
export const chooseById = (column, vyapari) =>
  chooseBuyer(change(column, column.line.field === "idNo" ? { idNo: "", field: "quantity" } : { quantity: "" }), { vyapari });

const typeDigit = (column, key, vyaparis) => {
  const { field, fresh, buyer, editingId } = column.line;
  const before = fresh ? "" : column.line[field];
  const wholeOnly = field === "bags" || field === "idNo" || (field === "quantity" && lineUnit(column) === BAG);
  if (key === "." && (wholeOnly || before.split("+").pop().includes("."))) return column;
  const text = before + key;
  if (field === "idNo") {
    const vyapari = text.length === ID_LENGTH && exactIdMatch(vyaparis, text);
    if (vyapari) return chooseById(column, vyapari);
    if (text.length > ID_LENGTH) return column;
    return { ...change(column, { idNo: text }), note: text.length === ID_LENGTH ? `NO VYAPARI HAS ID ${text}` : "" };
  }
  // No bag weighs thousands, so four digits before any name are a vyapari's ID.
  if (field === "quantity" && !buyer && !editingId && text.length === ID_LENGTH) {
    const vyapari = exactIdMatch(vyaparis, text);
    if (vyapari) return chooseById(column, vyapari);
  }
  return change(column, { [field]: text, fresh: false });
};

const goTo = (column, field) => {
  if (column.line.field === field) return change(takeRate(column), { field: "quantity", fresh: false });
  return change(column, { field, fresh: true });
};

const goBack = (column) => {
  const { field, buyer, editingId } = column.line;
  const text = column.line[field];
  if (text) return change(column, { [field]: text.slice(0, -1), fresh: false });
  if (field !== "quantity") return change(column, { field: "quantity", fresh: false });
  if (buyer && !editingId) return change(column, { buyer: null });
  const last = column.rows[column.rows.length - 1];
  return editingId || hasWriting(column.line) || !last ? column : openRow(column, last.id);
};

const switchUnit = (column) => {
  const unit = lineUnit(column) === KG ? BAG : KG;
  return column.line.editingId ? change(column, { unit, bags: "" }) : { ...change(column, { bags: "" }), unit };
};

// key: a digit or ".", "+" (one more bag), RATE, BAGS, UNIT, BACK or OK
export const pressKey = (column, key, vyaparis) => {
  const { line } = column;
  switch (key) {
    case "+":
      return line.field === "quantity" && /\d$/.test(line.quantity) ? change(column, { quantity: `${line.quantity}+`, fresh: false }) : column;
    case "RATE":
      return goTo(column, "rate");
    case "BAGS":
      return goTo(column, "bags");
    case "UNIT":
      return switchUnit(column);
    case "BACK":
      return goBack(column);
    case "OK":
      // a weight with no name yet: the digits that follow are the vyapari's ID
      if (line.quantity && !line.buyer && line.field === "quantity" && !line.editingId) return change(column, { field: "idNo", fresh: false });
      return line.buyer || line.quantity ? finish(column) : blank(takeRate(column));
    default:
      return typeDigit(column, key, vyaparis);
  }
};

// Opens a written line to be corrected; on the open one, closes it.
export const openRow = (column, id) => {
  if (column.line.editingId === id) return leaveLine(column);
  const settled = leaveLine(column);
  if (hasWriting(settled.line)) return { ...settled, note: "FINISH OR CLEAR THIS LINE FIRST" };
  const row = settled.rows.find((other) => other.id === id);
  const buyer = row.cash ? { cash: true } : row.vyapari ? { vyapari: row.vyapari } : { text: row.text };
  return change(settled, {
    ...BLANK_LINE,
    buyer,
    quantity: row.weights.join("+"),
    rate: String(row.rate),
    bags: row.bags === autoBags(row.unit, row) ? "" : String(row.bags),
    unit: row.unit,
    fresh: true,
    editingId: id,
  });
};

export const deleteOpenRow = (column) => ({ ...blank(column), rows: column.rows.filter((row) => row.id !== column.line.editingId) });

export const clearLine = blank;

export const chooseKisan = (column, kisan) => ({ ...column, note: "", kisan, step: column.item ? "lines" : "item" });

// A freshly headed column starts in the unit its item was last written in.
export const chooseItem = (column, item, usualUnit) => ({
  ...column,
  note: "",
  item,
  step: "lines",
  unit: column.rows.length || !usualUnit ? column.unit : usualUnit,
});
