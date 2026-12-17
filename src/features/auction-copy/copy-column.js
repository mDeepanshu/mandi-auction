import React, { memo, useEffect, useRef } from "react";
import { autoBags, columnTotals, hasWriting, rowAmount, showsRate } from "./copy-page";
import { lineUnit, readLine } from "./write-line";
import styles from "./auction-copy.module.css";

export const money = (amount) => amount.toLocaleString("en-IN", { maximumFractionDigits: 2 });

// One line as the copy writes it: amount, name, and the quantity over its rate.
// The bags are circled only where they do not follow from the quantity.
const WrittenLine = ({ row, withRate }) => (
  <>
    <span className={styles.amount}>{money(rowAmount(row))}</span>
    <span className={styles.buyer}>
      {row.cash ? "N" : row.vyapari?.name || row.text}
      {row.vyapari && <small>({row.vyapari.idNo})</small>}
    </span>
    <span className={styles.written}>
      <span>
        {row.bags !== autoBags(row.unit, row) && (
          <span className={styles.bagCount} title="BAGS">
            {row.bags}
          </span>
        )}
        {row.weights.join("+")}
      </span>
      {withRate && <span className={styles.rate}>{row.rate}</span>}
    </span>
  </>
);

// The line being written, with the place where the next digit goes marked.
const OpenLine = ({ column }) => {
  const { line } = column;
  const { row } = readLine(column);
  const unit = lineUnit(column);
  const mark = (field, content, empty) => (
    <span className={`${content ? "" : styles.blank} ${column.step === "lines" && line.field === field ? styles.here : ""}`}>{content || empty}</span>
  );
  return (
    <>
      <span className={styles.amount}>{row && money(rowAmount(row))}</span>
      <span className={`${styles.buyer} ${line.buyer ? "" : styles.blank}`}>
        {line.buyer ? line.buyer.vyapari?.name || line.buyer.text || "N" : line.field === "idNo" ? mark("idNo", line.idNo && `ID ${line.idNo}`, "ID ?") : "VYAPARI"}
        {line.buyer?.vyapari && <small>({line.buyer.vyapari.idNo})</small>}
      </span>
      <span className={styles.written}>
        <span>
          {(line.bags || line.field === "bags") && <span className={styles.bagCount}>{mark("bags", line.bags, "BAGS")}</span>}
          {mark("quantity", line.quantity, unit)}
        </span>
        <span className={styles.rate}>{mark("rate", line.rate || column.rates[unit], "RATE")}</span>
      </span>
    </>
  );
};

// One column of the copy: a kisan and item at the top, lines written downward.
// on: what can be done to it, each taking the column's id first.
const CopyColumn = memo(function CopyColumn({ column, isActive, crates, on }) {
  const { id, kisan, item, step, rows, line, note } = column;
  const sectionRef = useRef(null);
  const rowsRef = useRef(null);
  const totals = columnTotals(column);
  const isNewLine = !line.editingId && (isActive || hasWriting(line));

  // What is being written is always in sight.
  useEffect(() => {
    if (!isActive) return;
    sectionRef.current.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "smooth" });
    if (!line.editingId) rowsRef.current.scrollTop = rowsRef.current.scrollHeight;
  }, [isActive, rows.length, line]);

  const heading = (part, text, className) => (
    <button type="button" className={`${className} ${isActive && step === part ? styles.here : ""}`} onClick={() => on.ask(id, part)}>
      {text || <span className={styles.blank}>{part.toUpperCase()} ?</span>}
    </button>
  );

  return (
    <section ref={sectionRef} className={`${styles.column} ${isActive ? styles.columnActive : ""}`} onClick={() => on.activate(id)}>
      <header className={styles.heading}>
        {heading("kisan", kisan && `${kisan.idNo} ${kisan.name}`, styles.kisan)}
        {heading("item", item?.name, styles.item)}
        <button type="button" className={styles.remove} onClick={() => on.remove(id)} aria-label="REMOVE COLUMN" title="REMOVE COLUMN">
          ×
        </button>
      </header>

      <ol className={styles.rows} ref={rowsRef}>
        {rows.map((row, index) => {
          const isOpen = row.id === line.editingId;
          const unresolved = !row.cash && !row.vyapari;
          return (
            <li key={row.id}>
              <button
                type="button"
                className={`${styles.row} ${unresolved ? styles.rowUnresolved : ""} ${isOpen ? styles.rowOpen : ""}`}
                onClick={() => on.openRow(id, row.id)}
              >
                {isOpen ? <OpenLine column={column} /> : <WrittenLine row={row} withRate={showsRate(rows, index)} />}
              </button>
            </li>
          );
        })}
        {isNewLine && (
          <li className={`${styles.row} ${styles.newLine}`}>
            <OpenLine column={column} />
          </li>
        )}
      </ol>

      {note && !isActive && <p className={`${styles.columnNote} ${styles.error}`}>{note}</p>}

      <footer className={styles.footer}>
        <details className={styles.settings}>
          <summary>
            {rows.length} LINES · {totals.bags} BAGS · QTY {money(totals.quantity)}
            <span className={styles.total}>
              ₹{money(totals.total)}
              <small>
                {money(totals.amount)} + {money(totals.chungi)} CHUNGI
              </small>
            </span>
          </summary>
          <label>
            CHUNGI/BAG
            <input type="text" inputMode="numeric" value={column.chungi} onChange={(event) => on.change(id, { chungi: event.target.value.trim() })} />
          </label>
          <select
            aria-label="CRATE"
            value={column.crateId}
            onChange={(event) => on.change(id, { crateId: event.target.value ? Number(event.target.value) : "" })}
          >
            <option value="">DEFAULT CRATE</option>
            {crates.map((crate) => (
              <option key={crate.id} value={crate.id}>
                {crate.crate_name}
              </option>
            ))}
          </select>
        </details>
        <button type="button" className={styles.submit} onClick={() => on.submit(id)} disabled={!rows.length}>
          SUBMIT
        </button>
      </footer>
    </section>
  );
});

export default CopyColumn;
