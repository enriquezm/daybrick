// Pure functions only: no DOM, no storage. Dates are local "YYYY-MM-DD" strings.
export const VERSION = 1;
export const COLORS = ["red", "yellow", "green", "blue", "pink"];
export const MAX_TARGET = 1000;

const pad = (n) => String(n).padStart(2, "0");

export const toKey = (d) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

// Day arithmetic runs in UTC so daylight saving changes can't skip or repeat a day.
export function addDays(key, n) {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

export function isDateKey(v) {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const t = Date.parse(`${v}T00:00:00Z`);
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === v;
}

export const doneCount = (t) =>
  Object.values(t.entries).filter((s) => s === "done").length;

export const isFinished = (t) =>
  t.targetDays !== null && doneCount(t) >= t.targetDays;

// Today only counts against the streak once it is marked missed.
export function streak(t, today) {
  let day = t.entries[today] ? today : addDays(today, -1);
  let n = 0;
  while (t.entries[day] === "done") {
    n++;
    day = addDays(day, -1);
  }
  return n;
}

export function setEntry(t, day, status) {
  const entries = { ...t.entries };
  if (status) entries[day] = status;
  else delete entries[day];
  return { ...t, entries };
}

// The house a tracker has finished, or null. The id comes from what was built and
// when, so the same house can't be added to the street twice.
export function finishedHouse(t) {
  if (!isFinished(t)) return null;
  const days = Object.keys(t.entries).filter((d) => t.entries[d] === "done").sort();
  const finishedOn = days[t.targetDays - 1];
  return {
    id: `${t.id}:${t.targetDays}:${finishedOn}`,
    name: t.name, color: t.color, days: t.targetDays, finishedOn,
  };
}

// Moves finished houses into the saved street, so they outlive their trackers.
export function keepHouses(street, trackers) {
  const known = new Set(street.map((h) => h.id));
  return [...street, ...trackers.map(finishedHouse).filter((h) => h && !known.has(h.id))];
}

// Clears every marked day and begins again. If today already finished the goal,
// the new round starts tomorrow so one day can't count twice.
export function startOver(t, today) {
  const startDate = isFinished(t) && t.entries[today] ? addDays(today, 1) : today;
  return { ...t, startDate, entries: {} };
}

export const nextStatus = (s) =>
  s === undefined ? "done" : s === "done" ? "missed" : undefined;

// Weeks start on Sunday; null fills the days before the 1st.
export function monthCells(year, month) {
  const lead = new Date(Date.UTC(year, month, 1)).getUTCDay();
  const days = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return [
    ...Array(lead).fill(null),
    ...Array.from({ length: days }, (_, i) => `${year}-${pad(month + 1)}-${pad(i + 1)}`),
  ];
}

// Validates saved or imported data. Throws if it isn't a Daybrick file.
export function parseData(json) {
  const data = JSON.parse(json);
  if (!data || data.version !== VERSION || !Array.isArray(data.trackers)) {
    throw new Error("Not a Daybrick backup");
  }
  const seen = new Set();
  const trackers = data.trackers.map((t) => {
    const target = t?.targetDays ?? null;
    const ok =
      t && typeof t.id === "string" && !seen.has(t.id) &&
      typeof t.name === "string" && t.name.trim() &&
      isDateKey(t.startDate) &&
      (target === null || (Number.isInteger(target) && target >= 1 && target <= MAX_TARGET)) &&
      t.entries && typeof t.entries === "object";
    if (!ok) throw new Error("Damaged tracker in backup");
    seen.add(t.id);
    return {
      id: t.id,
      name: t.name.trim().slice(0, 60),
      color: COLORS.includes(t.color) ? t.color : COLORS[0],
      startDate: t.startDate,
      targetDays: target,
      entries: Object.fromEntries(
        Object.entries(t.entries).filter(
          ([d, s]) => isDateKey(d) && (s === "done" || s === "missed"),
        ),
      ),
    };
  });
  // Backups made before the street existed don't have one.
  if (data.street !== undefined && !Array.isArray(data.street)) throw new Error("Damaged street");
  const ids = new Set();
  const street = (data.street ?? []).map((h) => {
    const ok =
      h && typeof h.id === "string" && !ids.has(h.id) &&
      typeof h.name === "string" && h.name.trim() && isDateKey(h.finishedOn) &&
      Number.isInteger(h.days) && h.days >= 1 && h.days <= MAX_TARGET;
    if (!ok) throw new Error("Damaged house in backup");
    ids.add(h.id);
    return {
      id: h.id,
      name: h.name.trim().slice(0, 60),
      color: COLORS.includes(h.color) ? h.color : COLORS[0],
      days: h.days,
      finishedOn: h.finishedOn,
    };
  });
  return { version: VERSION, trackers, street };
}
