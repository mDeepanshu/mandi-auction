import React, { memo, useCallback, useRef } from "react";
import { isVasuliOverdue } from "../../shared/auction-rules";
import { BAG, KG, idOf } from "./copy-page";
import { lineUnit } from "./write-line";
import styles from "./auction-copy.module.css";

const LETTERS = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"];

const keepFocus = (event) => event.preventDefault();

// A key acts as the finger lands, so quick typing with two thumbs loses nothing.
// The click is for a keyboard or screen reader, which send no pointer.
const onPress = (action) => ({
  onPointerDown: (event) => event.button === 0 && action(),
  onMouseDown: keepFocus,
  onClick: (event) => event.detail === 0 && action(),
});

// The buttons to choose from. Redrawn only when they change, not at every key.
const Board = memo(function Board({ tiles, chosenId, markFirst, onChoose }) {
  return (
    <div className={styles.board}>
      {tiles.map((tile, index) => {
        const { option } = tile;
        const overdue = option?.maxLoanDays !== undefined && isVasuliOverdue(option.maxLoanDays, option.lastVasuliDate);
        const classes = [styles.tile, styles[tile.kind]];
        if (option && idOf(option) === chosenId) classes.push(styles.tileChosen);
        if (markFirst && index === 0) classes.push(styles.tileFirst);
        return (
          <button key={tile.key} type="button" className={classes.join(" ")} onMouseDown={keepFocus} onClick={() => onChoose(tile)}>
            <span>{tile.label}</span>
            {option?.idNo && <small>{option.idNo}</small>}
            {overdue && <i className={styles.overdue} title="VASULI OVERDUE" />}
          </button>
        );
      })}
    </div>
  );
});

// Everything needed to write: a few names, the letters to find any other, and the numbers.
//   onKey(key)      a digit, a letter, or one of the keys of write-line.js, or CASH
//   onChoose(tile)  a name was tapped
function CopyPad({ column, tiles, title, prompt, find, asking, onKey, onChoose, onClearFind, onDeleteLine }) {
  const { line, note, rates } = column;
  const unit = lineUnit(column);

  const key = (name, content = name, className = "") => (
    <button key={name} type="button" className={`${styles.key} ${className}`} {...onPress(() => onKey(name))}>
      {content}
    </button>
  );

  // the same function at every redraw, so the board stays as it is
  const latestChoose = useRef(onChoose);
  latestChoose.current = onChoose;
  const choose = useCallback((tile) => latestChoose.current(tile), []);

  return (
    <div className={styles.pad}>
      <div className={`${styles.bar} ${note || prompt ? "" : styles.barIdle}`}>
        <span role="status" className={note ? styles.error : undefined}>
          {note || prompt || title}
        </span>
        {find && (
          <button type="button" className={styles.find} aria-label="CLEAR" {...onPress(onClearFind)}>
            {find} ×
          </button>
        )}
        {line.editingId && (
          <button type="button" className={styles.deleteLine} {...onPress(onDeleteLine)}>
            DELETE LINE
          </button>
        )}
      </div>

      <Board tiles={tiles} chosenId={line.buyer?.vyapari && idOf(line.buyer.vyapari)} markFirst={!!find} onChoose={choose} />

      <div className={styles.letters}>
        {LETTERS.map((letter) => key(letter))}
        {key(" ", "␣", styles.keyTool)}
        {key("BACK", "⌫", styles.keyTool)}
      </div>

      <div className={styles.keys}>
          {["1", "2", "3"].map((digit) => key(digit))}
          {key("BACK", "⌫", styles.keyTool)}
          {key(
            "CASH",
            <>
              N<small>CASH</small>
            </>,
            styles.keyCash
          )}
          {["4", "5", "6"].map((digit) => key(digit))}
          {key("+", "+", styles.keyTool)}
          {["7", "8", "9"].map((digit) => key(digit))}
          {key("BAGS", "BAGS", `${styles.keyTool} ${line.field === "bags" ? styles.keyOn : ""}`)}
          {key(
            "RATE",
            <>
              <small>RATE</small>
              {line.rate || rates[unit] || "?"}
            </>,
            `${styles.keyTool} ${line.field === "rate" ? styles.keyOn : ""}`
          )}
          {key(".")}
          {key("0", "0", styles.keyWide)}
          {key(
            "UNIT",
            <span className={styles.unit}>
              <span className={unit === KG ? styles.unitOn : undefined}>KG</span>
              <span className={unit === BAG ? styles.unitOn : undefined}>BAG</span>
            </span>,
            styles.keyTool
          )}
          {key("OK", "OK", styles.keyOk)}
      </div>
    </div>
  );
}

export default CopyPad;
