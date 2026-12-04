import React, { useCallback, useEffect, useState } from "react";
import MasterTable from "../../shared/ui/master-table/master-table";
import { getAuctionEntries, setEntrySyncStatus, claimAuction } from "../../gateway/curdDB";
import { getAuctionEntriesList } from "../../gateway/all-entries-apis";
import { syncOneAuction } from "../../gateway/auction-transaction-apis";
import { AUCTION_SYNC_CHANNEL, syncEntryCrates } from "../../gateway/gateway";
import { useOutletContext } from "react-router-dom";
import { useForm, Controller } from "react-hook-form";
import {
  TextField,
  Button,
  InputAdornment,
  Switch,
  FormControlLabel,
  Select,
  MenuItem,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Paper,
  IconButton,
  Collapse,
  Chip,
  Snackbar,
  Alert,
  CircularProgress,
} from "@mui/material";
import SearchIcon from "@mui/icons-material/Search";
import KeyboardArrowDownIcon from "@mui/icons-material/KeyboardArrowDown";
import KeyboardArrowUpIcon from "@mui/icons-material/KeyboardArrowUp";
import CloudDoneIcon from "@mui/icons-material/CloudDone";
import CloudUploadIcon from "@mui/icons-material/CloudUpload";
import styles from "./all-entries.module.css";

const SYNCED = "SYNCED";

const todayString = () => {
  const date = new Date();
  return date.getFullYear() + "-" + String(date.getMonth() + 1).padStart(2, "0") + "-" + String(date.getDate()).padStart(2, "0");
};

// HMB's row amount, as on the auction-transaction table: rate per quantity
// plus chungi per bag.
const rowAmount = (row) => {
  const rate = Number(row.rate) || 0;
  const quantity = Number(row.quantity) || 0;
  const chungi = Number(row.chungi) || 0;
  const bags = Number(row.bags) || 0;
  return rate * quantity + chungi * bags;
};

const auctionAmount = (entry) => (entry.buyItems || []).reduce((sum, row) => sum + rowAmount(row), 0);

const statusChip = (syncStatus) => {
  if (syncStatus === SYNCED) return { label: "SYNCED", color: "success" };
  if (syncStatus === "FAILED") return { label: "FAILED", color: "error" };
  if (syncStatus === "SYNCING") return { label: "SYNCING", color: "info" };
  return { label: "PENDING", color: "warning" };
};

// Crate issues saved with an auction sync separately from it (another server),
// so a row is only done once both have landed.
const hasCrates = (entry) => Array.isArray(entry.crateIssues) && entry.crateIssues.length > 0;
const auctionNeedsSync = (entry) => entry.syncStatus !== SYNCED;
const cratesNeedSync = (entry) => hasCrates(entry) && entry.crateSyncStatus !== SYNCED;
const needsSync = (entry) => auctionNeedsSync(entry) || cratesNeedSync(entry);
const isWaiting = (syncStatus) => syncStatus !== SYNCED && syncStatus !== "SYNCING";

function AuctionRow({ entry, index, onSync, syncing }) {
  const [open, setOpen] = useState(false);
  const chip = statusChip(entry.syncStatus);
  const crateChip = hasCrates(entry) ? statusChip(entry.crateSyncStatus) : null;
  const isSynced = !needsSync(entry);

  return (
    <>
      <TableRow className={styles.auctionRow}>
        <TableCell className={styles.cell}>
          <IconButton size="small" onClick={() => setOpen((prev) => !prev)} aria-label="show details">
            {open ? <KeyboardArrowUpIcon /> : <KeyboardArrowDownIcon />}
          </IconButton>
          {index + 1}
        </TableCell>
        <TableCell className={styles.cell}>{entry.kisanName}</TableCell>
        <TableCell className={styles.cell}>{entry.itemName}</TableCell>
        <TableCell className={styles.cell}>
          <Button size="small" onClick={() => setOpen((prev) => !prev)}>
            DETAILS ({entry.buyItems?.length || 0})
          </Button>
        </TableCell>
        <TableCell className={styles.cell}>
          <div className={styles.syncCell}>
            <Chip
              size="small"
              label={chip.label}
              color={chip.color}
              variant={entry.syncStatus === SYNCED ? "filled" : "outlined"}
            />
            {crateChip && (
              <Chip
                size="small"
                label={`CRATE ${crateChip.label}`}
                color={crateChip.color}
                variant={entry.crateSyncStatus === SYNCED ? "filled" : "outlined"}
              />
            )}
            <Button
              size="small"
              variant="contained"
              color={isSynced ? "success" : "primary"}
              disabled={isSynced || syncing}
              onClick={() => onSync(entry)}
              startIcon={
                syncing ? <CircularProgress size={14} color="inherit" /> : isSynced ? <CloudDoneIcon /> : <CloudUploadIcon />
              }
            >
              {isSynced ? "SYNCED" : syncing ? "SYNCING" : "SYNC"}
            </Button>
          </div>
        </TableCell>
      </TableRow>
      <TableRow>
        <TableCell className={styles.detailCell} colSpan={5}>
          <Collapse in={open} timeout="auto" unmountOnExit>
            <div className={styles.detailWrap}>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell className={styles.cell}>
                      <b>VYAPARI</b>
                    </TableCell>
                    <TableCell className={styles.cell}>
                      <b>QTY</b>
                    </TableCell>
                    <TableCell className={styles.cell}>
                      <b>RATE</b>
                    </TableCell>
                    <TableCell className={styles.cell}>
                      <b>BAG</b>
                    </TableCell>
                    <TableCell className={styles.cell}>
                      <b>CHUNGI</b>
                    </TableCell>
                    <TableCell className={styles.cell}>
                      <b>AMOUNT</b>
                    </TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {entry.buyItems?.map((row, i) => (
                    <TableRow key={i}>
                      <TableCell className={styles.cell}>{row.vyapariName}</TableCell>
                      <TableCell className={styles.cell}>{row.quantity}</TableCell>
                      <TableCell className={styles.cell}>{row.rate}</TableCell>
                      <TableCell className={styles.cell}>{row.bags ?? "-"}</TableCell>
                      <TableCell className={styles.cell}>{row.chungi ?? "-"}</TableCell>
                      <TableCell className={styles.cell}>{rowAmount(row).toFixed(0)}</TableCell>
                    </TableRow>
                  ))}
                  <TableRow>
                    <TableCell className={styles.cell} colSpan={5} align="right">
                      <b>TOTAL</b>
                    </TableCell>
                    <TableCell className={styles.cell}>
                      <b>{auctionAmount(entry).toFixed(0)}</b>
                    </TableCell>
                  </TableRow>
                </TableBody>
              </Table>
            </div>
          </Collapse>
        </TableCell>
      </TableRow>
    </>
  );
}

// Auctions on this device (IndexedDB), one row per auction with its sync
// status, for the day picked.
function LocalAuctions({ modeSwitch }) {
  const [entries, setEntries] = useState([]);
  const [filteredEntries, setFilteredEntries] = useState([]);
  const [search, setSearch] = useState("");
  const [syncingId, setSyncingId] = useState(null);
  const [toast, setToast] = useState({ open: false, message: "", severity: "success" });
  // Flips while the navbar Sync runs; used below to re-read the rows it changed.
  const { loading } = useOutletContext();
  const [dateOptions, setDateOptions] = useState([]);

  const {
    control,
    getValues,
    watch,
    formState: { errors },
  } = useForm({
    defaultValues: {
      fromDate: todayString(),
    },
  });
  const selectedDate = watch("fromDate");

  const loadEntries = useCallback(async () => {
    const day = getValues("fromDate");
    // trId is the submit timestamp, so an auction entered today for an earlier
    // date would fall outside that day's key range. Scan the retained window and
    // match on auctionDate, which is the date the user actually picked.
    const all = await getAuctionEntries(0, Date.now());
    // Auction-level records only — older per-vyapari-line rows have no buyItems.
    const auctions = (all || []).filter(
      (entry) => Array.isArray(entry.buyItems) && entry.auctionDate?.slice(0, 10) === day
    );
    auctions.sort((a, b) => b.trId - a.trId);
    setEntries(auctions);
    return auctions;
  }, [getValues]);

  useEffect(() => {
    loadEntries();
  }, [loadEntries, selectedDate]);

  // The navbar's Sync Auctions writes straight to IndexedDB, so without this the table
  // keeps showing the rows it read on mount — auctions stay at PENDING on
  // screen long after they synced, and their button then reports the record as
  // busy elsewhere. Re-read whenever a sync finishes in this tab.
  useEffect(() => {
    if (!loading?.isLoading) loadEntries();
  }, [loading, loadEntries]);

  // Same refresh when a different tab is the one that synced.
  useEffect(() => {
    let channel;
    try {
      channel = new BroadcastChannel(AUCTION_SYNC_CHANNEL);
      channel.onmessage = () => loadEntries();
    } catch (error) {
      console.warn("Cross-tab auction refresh unavailable:", error);
    }
    return () => channel?.close();
  }, [loadEntries]);

  useEffect(() => {
    const term = search.trim().toLowerCase();
    if (!term) {
      setFilteredEntries(entries);
      return;
    }
    setFilteredEntries(
      entries.filter(
        (entry) =>
          entry.kisanName?.toLowerCase().includes(term) ||
          entry.itemName?.toLowerCase().includes(term) ||
          entry.buyItems?.some((row) => row.vyapariName?.toLowerCase().includes(term))
      )
    );
  }, [entries, search]);

  const pendingCount = entries.filter(
    (entry) => isWaiting(entry.syncStatus) || (hasCrates(entry) && isWaiting(entry.crateSyncStatus))
  ).length;
  // Whole-day figure, not the filtered view — searching should not change the total.
  const dayTotal = entries.reduce((sum, entry) => sum + auctionAmount(entry), 0);

  // Posts the auction if it has not landed. Resolves null when nothing was
  // posted: it is already synced, or another tab holds its claim.
  const syncEntryAuction = async (entry) => {
    if (!auctionNeedsSync(entry)) return null;

    // Claim before posting. Operators keep several tabs open, and the disabled
    // button only guards this one — the claim is what stops another tab (or the
    // navbar's Sync Auctions) from posting the same auction at the same time.
    let claim;
    try {
      claim = await claimAuction(entry.trId);
    } catch (error) {
      console.error("Failed to claim auction:", error);
    }
    if (!claim) return null;

    const status = await syncOneAuction(entry.auctionData);
    try {
      await setEntrySyncStatus(entry.trId, status);
    } catch (error) {
      console.error("Failed to record sync status:", error);
    }
    return status;
  };

  // Same for the auction's crate issues, which claim and post on their own.
  const syncCratesOf = async (entry) => {
    if (!cratesNeedSync(entry)) return null;
    try {
      return await syncEntryCrates(entry.trId);
    } catch (error) {
      console.error("Failed to sync crates:", error);
      return "FAILED";
    }
  };

  const handleSync = async (entry) => {
    if (!needsSync(entry) || syncingId) return;
    setSyncingId(entry.trId);

    const [auctionStatus, crateStatus] = await Promise.all([syncEntryAuction(entry), syncCratesOf(entry)]);

    setSyncingId(null);
    const refreshed = await loadEntries();

    if (!auctionStatus && !crateStatus) {
      // Either it synced elsewhere while this page held stale rows, or another
      // tab holds the claim right now. The re-read shows what actually
      // happened; say which case it was rather than one message for both.
      const current = refreshed?.find((item) => item.trId === entry.trId);
      setToast(
        current && !needsSync(current)
          ? { open: true, message: "ALREADY SYNCED.", severity: "success" }
          : { open: true, message: "SYNCING IN ANOTHER TAB. TRY AGAIN SHORTLY.", severity: "warning" }
      );
      return;
    }

    const failed = [auctionStatus === "FAILED" && "AUCTION", crateStatus === "FAILED" && "CRATE"].filter(Boolean);
    const synced = [auctionStatus === SYNCED && "AUCTION", crateStatus === SYNCED && "CRATES"].filter(Boolean);
    setToast(
      failed.length
        ? { open: true, message: `${failed.join(" AND ")} SYNC FAILED. TRY AGAIN.`, severity: "error" }
        : { open: true, message: `${synced.join(" AND ")} SYNCED.`, severity: "success" }
    );
  };

  useEffect(() => {
    const tempDateOptions = [];
    for (let i = 0; i < 7; i++) {
      const day = new Date();
      day.setDate(day.getDate() - i);
      tempDateOptions.push(day.toLocaleDateString("en-CA"));
    }
    setDateOptions(tempDateOptions);
  }, []);

  return (
    <>
      <div className={styles.container}>
        <div className={styles.search_btns}>
          <div className={styles.date}>
            <Controller
              name="fromDate"
              control={control}
              rules={{ required: "Enter From Date" }}
              render={({ field }) => (
                <Select {...field} size="small">
                  {dateOptions?.map((key) => (
                    <MenuItem value={key} key={key}>
                      {key}
                    </MenuItem>
                  ))}
                </Select>
              )}
            />
            <p className="error">{errors.fromDate?.message}</p>
          </div>
          <div className={styles.date}>
            <Button variant="contained" color="primary" onClick={loadEntries}>
              REFRESH
            </Button>
          </div>
          <div className={styles.search}>
            <TextField
              fullWidth
              type="text"
              size="small"
              label="SEARCH"
              variant="outlined"
              inputProps={{ style: { textTransform: "uppercase" } }}
              InputProps={{
                startAdornment: (
                  <InputAdornment position="start">
                    <SearchIcon />
                  </InputAdornment>
                ),
              }}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>
        </div>
        <div className={styles.localTotals}>
          <b className={styles.dayTotal}>TOTAL: {dayTotal.toFixed(0)}</b>
          <span className={styles.counts}>
            AUCTIONS: {entries.length} | PENDING: {pendingCount}
          </span>
        </div>
        <div>{modeSwitch}</div>
      </div>

      <TableContainer component={Paper} className={styles.tableContainer}>
        <Table stickyHeader size="small">
          <TableHead>
            <TableRow>
              <TableCell className={styles.cell}>
                <b>IDX</b>
              </TableCell>
              <TableCell className={styles.cell}>
                <b>KISAN NAME</b>
              </TableCell>
              <TableCell className={styles.cell}>
                <b>ITEM NAME</b>
              </TableCell>
              <TableCell className={styles.cell}>
                <b>DETAILS</b>
              </TableCell>
              <TableCell className={styles.cell}>
                <b>SYNC</b>
              </TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {filteredEntries.map((entry, index) => (
              <AuctionRow
                key={entry.trId}
                entry={entry}
                index={index}
                onSync={handleSync}
                syncing={syncingId === entry.trId}
              />
            ))}
            {filteredEntries.length === 0 && (
              <TableRow>
                <TableCell className={styles.cell} colSpan={5} align="center">
                  NO AUCTIONS FOR THIS DATE.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </TableContainer>

      <Snackbar
        open={toast.open}
        autoHideDuration={2000}
        onClose={() => setToast((prev) => ({ ...prev, open: false }))}
        anchorOrigin={{ vertical: "top", horizontal: "right" }}
      >
        <Alert severity={toast.severity} variant="filled" sx={{ width: "100%" }}>
          {toast.message}
        </Alert>
      </Snackbar>
    </>
  );
}

const serverColumns = ["IDX", "KISANNAME", "ITEMNAME", "VYAPARINAME", "RATE", "QTY", "BAGS W.", "CNG", "AMOUNT", "BAG", "DATE"];
const serverKeys = [
  "entryIdx",
  "kisanName",
  "itemName",
  "vyapariName",
  "rate",
  "quantity",
  "bagWiseQuantity",
  "chungi",
  "amount",
  "bag",
  "auctionDate",
];

// Today's entries as the server has them, with the day and per-item totals.
function SyncedEntries({ modeSwitch }) {
  const [tabletList, setTabletList] = useState([]);
  const [tableDataFiltered, setTableDataFiltered] = useState([]);
  const [total, setTotal] = useState(0);
  const [itemTotals, setItemTotals] = useState([]);

  useEffect(() => {
    const fetchData = async () => {
      const data = await getAuctionEntriesList(todayString(), todayString());
      const entries = data?.responseBody?.auctionTransactions ?? [];
      let sum = 0;
      entries.forEach((element, index) => {
        element.entryIdx = index + 1;
        sum += element.amount;
      });
      setTotal(sum);
      setItemTotals(data?.responseBody?.itemTotals ?? []);
      setTabletList(entries);
      setTableDataFiltered(entries);
    };
    fetchData();
  }, []);

  const find = (event) => {
    const search = event.target.value;
    setTableDataFiltered(
      tabletList.filter(
        (elem) =>
          elem?.vyapariName?.toLowerCase().includes(search.toLowerCase()) ||
          elem?.kisanName?.toLowerCase().includes(search.toLowerCase()) ||
          elem?.itemName?.toLowerCase().includes(search.toLowerCase())
      )
    );
  };

  const findById = (event) => {
    const search = event.target.value;
    if (search === "") setTableDataFiltered(tabletList);
    else {
      const match = tabletList.find((elem) => Number(elem?.txnNo) === Number(search));
      setTableDataFiltered(match ? [match] : []);
    }
  };

  return (
    <>
      <div className={styles.container}>
        <div className={styles.search_btns}>
          <div className={styles.search}>
            <TextField
              fullWidth
              type="number"
              size="small"
              label="SEARCH BY IDX"
              variant="outlined"
              InputProps={{
                startAdornment: (
                  <InputAdornment position="start">
                    <SearchIcon />
                  </InputAdornment>
                ),
              }}
              onChange={findById}
            />
          </div>
          <div className={styles.search}>
            <TextField
              fullWidth
              type="text"
              size="small"
              label="SEARCH"
              variant="outlined"
              inputProps={{
                style: {
                  textTransform: "uppercase", // Ensure the input content is transformed
                },
              }}
              InputProps={{
                startAdornment: (
                  <InputAdornment position="start">
                    <SearchIcon />
                  </InputAdornment>
                ),
              }}
              onChange={find}
            />
          </div>
          <div className={styles.auctionTotal}>
            <b>TOTAL:{Number(total).toFixed(0)}</b>
            {itemTotals?.length > 0 && (
              <span className={styles.itemTotals}>
                {itemTotals.map((item) => (
                  <span key={item.name} className={styles.itemTotal}>
                    {item.name}: {Number(item.bags).toFixed(0)}B / {Number(item.quantity).toFixed(0)}Q / {Number(item.amount).toFixed(0)}
                  </span>
                ))}
              </span>
            )}
          </div>
        </div>
        <div>{modeSwitch}</div>
      </div>
      <MasterTable columns={serverColumns} tableData={tableDataFiltered} keyArray={serverKeys} height={"78vh"} />
    </>
  );
}

// SYNCED DATA on: the server's entries for today. Off: this device's auctions,
// with their sync status and a per-auction SYNC button.
function AllEntries() {
  const [showSyncedData, setShowSyncedData] = useState(true);
  const modeSwitch = (
    <FormControlLabel
      control={<Switch checked={showSyncedData} onChange={(event) => setShowSyncedData(event.target.checked)} />}
      label="SYNCED DATA"
    />
  );

  return showSyncedData ? <SyncedEntries modeSwitch={modeSwitch} /> : <LocalAuctions modeSwitch={modeSwitch} />;
}

export default AllEntries;
