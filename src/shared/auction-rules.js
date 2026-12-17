// Rules every auction entry screen must apply the same way.

const pad = (num, size = 2) => num.toString().padStart(size, "0");

const timeOf = (date) => `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;

// The picked date at the given moment's time of day, as a UTC ISO string.
export const getUTCDateTimeFromDateOnly = (dateString, now = new Date()) =>
  new Date(`${dateString}T${timeOf(now)}.${pad(now.getMilliseconds(), 3)}`).toISOString();

// Local wall-clock datetime for the IndexedDB copy — no UTC conversion,
// so the all-entries table (which parses it as local time) shows the real
// entry time instead of one shifted back by the timezone offset.
export const getLocalDateTimeFromDateOnly = (dateString, now = new Date()) => `${dateString}T${timeOf(now)}`;

// A line's crates: its BAGS of the chosen crate, or of the default crate when
// crateId is undefined. The server writes one crate row per line, linked to
// the line. Lines with no bags carry none.
export const lineCrates = (row, crateId) => {
  const count = Number(row.bags) || 0;
  if (count <= 0) return {};
  return { crates: [crateId ? { crate_id: crateId, count } : { count }] };
};

// True when a vyapari has gone longer without paying than their loan allows.
export const isVasuliOverdue = (maxLoanDays, lastVasuliDateString) => {
  const diffInMs = Math.abs(new Date() - new Date(lastVasuliDateString));
  return Math.ceil(diffInMs / (1000 * 60 * 60 * 24)) > maxLoanDays;
};
