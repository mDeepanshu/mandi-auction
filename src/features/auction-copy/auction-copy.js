import React, { useEffect, useMemo, useRef, useState } from "react";
import { useOutletContext } from "react-router-dom";
import { Alert, Button, Snackbar } from "@mui/material";
import { addNewEntry, getAllItems } from "../../gateway/curdDB";
import { fetchCrateList } from "../../gateway/crate-apis";
import CopyColumn, { money } from "./copy-column";
import CopyPad from "./copy-pad";
import {
  NEEDS_CASH_PARTY,
  activeColumn,
  boardOrder,
  columnProblem,
  countUses,
  exactIdMatch,
  hasWriting,
  idOf,
  isCashMark,
  isPageStorageEvent,
  loadPage,
  newColumn,
  rowAmount,
  savePage,
  search,
  toAuctionRecord,
  todayString,
} from "./copy-page";
import { chooseBuyer, chooseById, chooseItem, chooseKisan, clearLine, deleteOpenRow, leaveLine, openRow, pressKey } from "./write-line";
import styles from "./auction-copy.module.css";

// More buttons than this are slower to look through than typing a letter.
const MAX_TILES = 90;

// What a number pad or keyboard key means here. Letters look for a name.
const KEYS = { Enter: "OK", Backspace: "BACK", "/": "RATE", "*": "UNIT", "-": "CASH", "(": "BAGS" };

const PROMPTS = {
  kisan: "WHICH KISAN?",
  item: "WHICH ITEM?",
  cash: "WHICH PARTY IS N (CASH)?",
  lines: "VYAPARI AND QUANTITY, IN ANY ORDER",
};

const CASH = { kind: "cash", key: "cash", label: "N (CASH)" };
const LATER = { kind: "later", key: "later", label: "LATER" };

const tileOf = (option) => ({ kind: "name", key: idOf(option), label: option.name, option });

const usedOnPage = ({ columns }) => [
  ...new Set(columns.flatMap(({ kisan, item, rows }) => [kisan, item, ...rows.map((row) => row.vyapari)].filter(Boolean).map(idOf))),
];

// The paper auction copy as a screen: several kisan/item columns open side by
// side, each written line by line. Every column is one auction.
function AuctionCopy() {
  const { loading } = useOutletContext();
  const [page, setPage] = useState(loadPage);
  const [lists, setLists] = useState({ kisans: [], vyaparis: [], items: [] });
  const [uses, setUses] = useState({});
  // everyone written today, in the order they came; only ever added to
  const [pinned, setPinned] = useState([]);
  const [crates, setCrates] = useState([]);
  const [find, setFind] = useState("");
  const [isChoosingCash, setIsChoosingCash] = useState(false);
  const [toast, setToast] = useState(null);
  // the latest page, so two quick changes build on each other
  const pageRef = useRef(page);
  const submitting = useRef(new Set());

  const active = activeColumn(page);
  const asking = isChoosingCash ? "cash" : active.step;

  // Saved before anything else, so a line is on the device the moment it is written.
  const changePage = (change) => {
    const next = { ...pageRef.current, ...change(pageRef.current) };
    pageRef.current = next;
    setPage(next);
    if (!savePage(next)) setToast({ severity: "error", message: "THIS DEVICE COULD NOT SAVE THE COPY. DO NOT CLOSE." });
  };

  const changeColumn = (id, change) =>
    changePage(({ columns }) => ({ columns: columns.map((column) => (column.id === id ? change(column) : column)) }));

  // A change to the column being written. The phone buzzes when a line is in.
  const write = (change) => {
    const before = activeColumn(pageRef.current);
    const after = change(before);
    changePage(({ columns, unitByItem }) => ({
      columns: columns.map((column) => (column === before ? after : column)),
      unitByItem: after.item ? { ...unitByItem, [after.item.itemId]: after.unit } : unitByItem,
    }));
    if (after.rows !== before.rows) navigator.vibrate?.(15);
  };

  // What was half typed goes with the column it was typed for.
  const stopChoosing = () => {
    setFind("");
    setIsChoosingCash(false);
  };

  const activate = (id) => {
    const leaving = activeColumn(pageRef.current);
    if (leaving.id === id || !pageRef.current.columns.some((column) => column.id === id)) return;
    stopChoosing();
    changePage(({ columns }) => ({ activeId: id, columns: columns.map((column) => (column === leaving ? leaveLine(column) : column)) }));
  };

  useEffect(() => {
    const load = (name) => getAllItems(name).catch((error) => console.error(`Could not read ${name}:`, error) || []);
    Promise.all([load("KISAN"), load("VYAPARI"), load("items"), load("allentries")]).then(([kisans, vyaparis, allItems, entries]) => {
      const items = allItems.filter((item, index) => index === allItems.findIndex((other) => other.name === item.name));
      setLists({ kisans, vyaparis, items });
      setUses(countUses(entries));
    });
    fetchCrateList().then(setCrates);
  }, [loading]);

  useEffect(() => {
    const added = usedOnPage(page).filter((id) => !pinned.includes(id));
    if (added.length) setPinned([...pinned, ...added]);
  }, [page, pinned]);

  // The same copy open in a second tab stays one page instead of overwriting this one.
  useEffect(() => {
    const onStorage = (event) => {
      if (!isPageStorageEvent(event)) return;
      pageRef.current = loadPage();
      setPage(pageRef.current);
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  // The screen stays on while the copy is open: an auction does not wait for an unlock.
  useEffect(() => {
    let lock = null;
    let isOpen = true;
    const keepOn = async () => {
      if (!navigator.wakeLock || document.visibilityState !== "visible") return;
      try {
        lock = await navigator.wakeLock.request("screen");
        if (!isOpen) lock.release();
      } catch (error) {
        console.warn("The screen may turn off by itself:", error);
      }
    };
    keepOn();
    document.addEventListener("visibilitychange", keepOn);
    return () => {
      isOpen = false;
      document.removeEventListener("visibilitychange", keepOn);
      lock?.release();
    };
  }, []);

  const addColumn = () => {
    const column = newColumn();
    stopChoosing();
    changePage(({ columns }) => {
      const leaving = activeColumn(pageRef.current);
      return { activeId: column.id, columns: [...columns.map((other) => (other === leaving ? leaveLine(other) : other)), column] };
    });
  };

  const dropColumn = (id) =>
    changePage(({ columns, activeId }) => {
      const index = columns.findIndex((column) => column.id === id);
      const left = columns.filter((column) => column.id !== id);
      if (!left.length) left.push(newColumn());
      return { columns: left, activeId: activeId === id ? left[Math.min(index, left.length - 1)].id : activeId };
    });

  const removeColumn = (id) => {
    const { kisan, rows } = pageRef.current.columns.find((column) => column.id === id);
    if (rows.length && !window.confirm(`REMOVE ${kisan?.name || "THIS COLUMN"} AND ITS ${rows.length} LINES?`)) return;
    dropColumn(id);
  };

  // Saves one column as an auction, exactly as the auction form does. Returns
  // whether it was saved; on any problem the column stays on the page.
  const submitColumn = async (id) => {
    if (submitting.current.has(id)) return false;
    changeColumn(id, leaveLine);
    const column = pageRef.current.columns.find((other) => other.id === id);
    const problem = columnProblem(column, pageRef.current.cashParty);
    if (problem) {
      changeColumn(id, (other) => ({ ...other, note: problem }));
      if (problem === NEEDS_CASH_PARTY) setIsChoosingCash(true);
      return false;
    }
    submitting.current.add(id);
    try {
      await addNewEntry(toAuctionRecord(column, pageRef.current, Date.now()));
      dropColumn(id);
      return true;
    } catch (error) {
      // The column is the only copy of this auction, so it must stay on the page.
      console.error("Failed to save auction locally:", error);
      setToast({ severity: "error", message: "COULD NOT SAVE AUCTION. DO NOT CLOSE — TRY SUBMIT AGAIN." });
      return false;
    } finally {
      submitting.current.delete(id);
    }
  };

  const submitOne = async (id) => {
    activate(id);
    const { kisan, item } = activeColumn(pageRef.current);
    if (await submitColumn(id)) setToast({ severity: "success", message: `SAVED: ${kisan.name} — ${item.name}` });
  };

  const submitAll = async () => {
    const filled = pageRef.current.columns.filter((column) => column.rows.length || hasWriting(column.line));
    let saved = 0;
    let firstLeft = null;
    // one at a time: each record is keyed on the millisecond it is saved
    for (const { id } of filled) {
      if (await submitColumn(id)) saved += 1;
      else firstLeft = firstLeft ?? id;
      await new Promise((resolve) => setTimeout(resolve, 2));
    }
    if (firstLeft) {
      changePage(() => ({ activeId: firstLeft }));
      setToast({ severity: "warning", message: `${saved} SAVED, ${filled.length - saved} NEED A FIX (SEE RED NOTES)` });
    } else if (saved) setToast({ severity: "success", message: `${saved} AUCTIONS SAVED` });
    else setToast({ severity: "warning", message: "NO LINES TO SUBMIT" });
  };

  // Three digits before any name may be the start of an ID: its owners are
  // offered first, but the number still counts as a quantity for the others.
  const { line } = active;
  const idStart = asking === "lines" && !line.buyer && line.field === "quantity" && /^\d{3}$/.test(line.quantity) ? line.quantity : "";
  // After OK the digits can only be an ID, so the board narrows from the first one.
  const idTyped = asking === "lines" && !line.buyer && line.field === "idNo" ? line.idNo : "";

  const tiles = useMemo(() => {
    const options = { kisan: lists.kisans, item: lists.items }[asking] ?? lists.vyaparis;
    if (idTyped) return search(options, idTyped).slice(0, MAX_TILES).map((option) => ({ ...tileOf(option), kind: "byId", key: `id${option.idNo}` }));
    if (find) {
      const found = search(options, find, uses).slice(0, MAX_TILES).map(tileOf);
      if (asking !== "lines") return found;
      if (isCashMark(find)) return [CASH, ...found];
      return found.length ? found : [{ kind: "text", key: "text", label: `${find.trim()} (NOT IN LIST)`, text: find.trim() }];
    }
    const board = boardOrder(options, uses, pinned, asking === "kisan" ? 0 : undefined).map(tileOf);
    if (asking === "kisan" || asking === "item") board.unshift(LATER);
    if (idStart) board.unshift(...search(options, idStart).map((option) => ({ ...tileOf(option), kind: "byId", key: `id${option.idNo}` })));
    return board.slice(0, MAX_TILES);
  }, [asking, find, idStart, idTyped, lists, pinned, uses]);

  const writeBuyer = (buyer) => write((column) => chooseBuyer({ ...column, step: "lines" }, buyer));

  const chooseOption = (option) => {
    if (asking === "cash") changePage(({ columns }) => ({ cashParty: option, columns: columns.map((column) => ({ ...column, note: "" })) }));
    else if (asking === "kisan") write((column) => chooseKisan(column, option));
    else if (asking === "item") write((column) => chooseItem(column, option, pageRef.current.unitByItem[option.itemId]));
    else writeBuyer({ vyapari: option });
  };

  const chooseTile = (tile) => {
    if (tile.kind === "cash") writeBuyer({ cash: true });
    else if (tile.kind === "text") writeBuyer({ text: tile.text });
    else if (tile.kind === "later") write((column) => ({ ...column, step: asking === "kisan" && !column.item ? "item" : "lines" }));
    else if (tile.kind === "byId") write((column) => chooseById(column, tile.option));
    else chooseOption(tile.option);
    stopChoosing();
  };

  const typeId = (digit) => {
    const text = find + digit;
    const party = exactIdMatch(asking === "kisan" ? lists.kisans : lists.vyaparis, text);
    if (!party) return setFind(text);
    chooseOption(party);
    stopChoosing();
  };

  const writeKey = (key) => write((column) => pressKey({ ...column, step: "lines" }, key, lists.vyaparis));

  const handleKey = (key) => {
    if (/^[A-Z ]$/.test(key)) setFind((text) => (text + key).trimStart());
    else if (key === "CASH") chooseTile(CASH);
    else if (find && key === "BACK") setFind(find.slice(0, -1));
    else if (asking === "lines") {
      // Going on to the quantity accepts the marked name; a name that is not in
      // the list is only accepted on purpose, with OK.
      if (find) {
        if (tiles[0].kind === "text" && key !== "OK") return;
        chooseTile(tiles[0]);
        if (key === "OK") return;
      }
      writeKey(key);
    } else if (/^\d$/.test(key)) {
      if (asking !== "item" && /^\d*$/.test(find)) typeId(key);
    } else if (key === "OK") {
      const first = find ? tiles[0] : asking !== "cash" && LATER;
      if (first) chooseTile(first);
    } else if (key === "RATE" || key === "UNIT" || key === "BAGS") {
      stopChoosing();
      writeKey(key);
    }
  };

  const moveColumn = (step) => {
    const target = page.columns[page.columns.indexOf(active) + step];
    if (target) activate(target.id);
  };

  useEffect(() => {
    const onKeyDown = (event) => {
      const inBox = event.target.closest?.("input, select, textarea, [role='menu'], [role='presentation']");
      const onButton = (event.key === "Enter" || event.key === " ") && event.target.closest?.("button, a, summary");
      if (inBox || onButton || event.altKey || event.metaKey) return;
      if (event.ctrlKey) {
        if (event.key === "Enter") submitOne(active.id);
        return;
      }
      const key = KEYS[event.key] ?? event.key.toUpperCase();
      if (event.key === "Escape") find || isChoosingCash ? stopChoosing() : write(clearLine);
      else if (event.key === "PageUp" || event.key === "PageDown") moveColumn(event.key === "PageDown" ? 1 : -1);
      else if (event.key === "F2") addColumn();
      else if (key.length === 1 ? /[\dA-Z+. ]/.test(key) : KEYS[event.key]) handleKey(key);
      else return;
      event.preventDefault();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  // One object for the life of the page, so a key press redraws only its own column.
  const on = useRef({}).current;
  Object.assign(on, {
    activate,
    remove: removeColumn,
    submit: submitOne,
    change: (id, fields) => changeColumn(id, (column) => ({ ...column, ...fields })),
    // tapping the heading that is being asked for goes back to the lines
    ask: (id, step) => {
      const wasActive = activeColumn(pageRef.current).id === id;
      activate(id);
      stopChoosing();
      write((column) => ({ ...column, step: wasActive && column.step === step ? "lines" : step }));
    },
    openRow: (id, rowId) => {
      activate(id);
      stopChoosing();
      write((column) => openRow({ ...column, step: "lines" }, rowId));
    },
  });

  // The two sums written at the foot of each page of the copy.
  const pageTotal = (isCash) =>
    page.columns.flatMap((column) => column.rows).reduce((sum, row) => (!!row.cash === isCash ? sum + rowAmount(row) : sum), 0);

  const hasCashRows = page.columns.some((column) => column.rows.some((row) => row.cash));
  const needsNoPrompt = asking === "lines" && active.rows.length > 0;
  const prompt = find
    ? "FIND:"
    : line.editingId
      ? "CHANGING A LINE"
      : line.field === "idNo"
        ? "VYAPARI: TYPE THE ID, OR LETTERS"
        : needsNoPrompt
          ? ""
          : PROMPTS[asking];

  return (
    <main className={styles.page}>
      <div className={styles.toolbar}>
        <Button size="small" variant="outlined" onClick={addColumn}>
          + COLUMN
        </Button>
        {page.columns.length > 1 && (
          <nav className={styles.tabs}>
            {page.columns.map(({ id, kisan, item }) => (
              <button key={id} type="button" className={id === active.id ? styles.tabOn : undefined} onClick={() => activate(id)}>
                {kisan?.name || "KISAN ?"}
                <small>{item?.name || "ITEM ?"}</small>
              </button>
            ))}
          </nav>
        )}
        <Button size="small" variant="contained" onClick={submitAll}>
          SUBMIT ALL
        </Button>
        <span className={styles.pageTotals}>
          SAUDA <b>₹{money(pageTotal(false))}</b> NAGDI <b>₹{money(pageTotal(true))}</b>
        </span>
        <button
          type="button"
          className={`${styles.cashParty} ${isChoosingCash ? styles.here : ""} ${hasCashRows && !page.cashParty ? styles.missing : ""}`}
          onClick={() => {
            setFind("");
            setIsChoosingCash(!isChoosingCash);
          }}
        >
          N (CASH) = {page.cashParty ? `${page.cashParty.idNo} ${page.cashParty.name}` : "CHOOSE"}
        </button>
        <input
          type="date"
          aria-label="DATE"
          className={page.date !== todayString() ? styles.missing : undefined}
          value={page.date}
          onChange={(event) => event.target.value && changePage(() => ({ date: event.target.value }))}
        />
        <span className={styles.shortcuts}>ID OR NAME · WEIGHT · ENTER &nbsp;|&nbsp; / RATE &nbsp; * KG-BAG &nbsp; - CASH &nbsp; ( BAGS &nbsp; PgUp PgDn COLUMN</span>
      </div>

      <div className={styles.columns}>
        {page.columns.map((column) => (
          <CopyColumn key={column.id} column={column} isActive={column === active} crates={crates} on={on} />
        ))}
      </div>

      <CopyPad
        column={active}
        tiles={tiles}
        title={[active.kisan?.name, active.item?.name].filter(Boolean).join(" · ")}
        prompt={prompt}
        find={find}
        asking={asking}
        onKey={handleKey}
        onChoose={chooseTile}
        onClearFind={() => setFind("")}
        onDeleteLine={() => write(deleteOpenRow)}
      />

      <Snackbar
        open={!!toast}
        autoHideDuration={toast?.severity === "error" ? 6000 : 2000}
        onClose={(event, reason) => reason !== "clickaway" && setToast(null)}
        anchorOrigin={{ vertical: "top", horizontal: "right" }}
      >
        <Alert severity={toast?.severity || "success"} variant="filled" onClose={() => setToast(null)}>
          {toast?.message}
        </Alert>
      </Snackbar>
    </main>
  );
}

export default AuctionCopy;
