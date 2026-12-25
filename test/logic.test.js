import test from "node:test";
import assert from "node:assert/strict";
import { addDays, toKey, streak, isFinished, setEntry, startOver, finishedHouse, keepHouses, monthCells, parseData, isDateKey } from "../logic.js";

const make = (entries = {}, targetDays = null) =>
  ({ id: "a", name: "Read", color: "red", startDate: "2026-01-01", targetDays, entries });

test("dates use the local day and cross months, years and DST", () => {
  assert.equal(toKey(new Date(2026, 11, 24, 23, 30)), "2026-12-24");
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(addDays("2026-03-08", 1), "2026-03-09");
  assert.equal(addDays("2028-03-01", -1), "2028-02-29");
  assert.equal(isDateKey("2026-02-30"), false);
});

test("an unmarked today keeps the streak, a missed today ends it", () => {
  const t = make({ "2026-01-02": "done", "2026-01-03": "done" });
  assert.equal(streak(t, "2026-01-04"), 2);
  assert.equal(streak(setEntry(t, "2026-01-04", "missed"), "2026-01-04"), 0);
  assert.equal(streak(setEntry(t, "2026-01-04", "done"), "2026-01-04"), 3);
  assert.equal(streak(t, "2026-01-05"), 0);
});

test("a goal counts total completed days, not consecutive ones", () => {
  const t = make({ "2026-01-01": "done", "2026-01-02": "missed" }, 2);
  assert.equal(isFinished(t), false);
  assert.equal(isFinished(setEntry(t, "2026-01-03", "done")), true);
});

test("starting over clears days but never counts today twice", () => {
  const t = make({ "2026-01-01": "done", "2026-01-02": "done" }, 2);
  assert.deepEqual(startOver(t, "2026-01-02"), { ...t, startDate: "2026-01-03", entries: {} });
  assert.equal(startOver(t, "2026-01-05").startDate, "2026-01-05");
  assert.equal(startOver({ ...t, targetDays: 9 }, "2026-01-02").startDate, "2026-01-02");
});

test("finished houses join the street once", () => {
  const t = make({ "2026-01-05": "done", "2026-01-01": "done", "2026-01-02": "missed", "2026-01-03": "done" }, 2);
  assert.equal(finishedHouse(t).finishedOn, "2026-01-03");
  assert.equal(finishedHouse({ ...t, targetDays: 9 }), null);
  assert.equal(finishedHouse({ ...t, targetDays: null }), null);
  const street = keepHouses([], [t]);
  assert.equal(street.length, 1);
  assert.equal(keepHouses(street, [t]).length, 1);
});

test("month grid starts on the right weekday", () => {
  const cells = monthCells(2026, 11); // Dec 1, 2026 is a Tuesday
  assert.equal(cells.indexOf("2026-12-01"), 2);
  assert.equal(cells.at(-1), "2026-12-31");
});

test("backups round-trip and bad files are rejected", () => {
  const data = { version: 1, trackers: [make({ "2026-01-01": "done" }, 30)],
    street: [{ id: "x", name: "Run", color: "blue", days: 7, finishedOn: "2026-01-07" }] };
  assert.deepEqual(parseData(JSON.stringify(data)), data);
  assert.deepEqual(parseData('{"version":1,"trackers":[]}').street, []);
  assert.throws(() => parseData('{"version":1,"trackers":[],"street":[{"name":"x"}]}'));
  assert.throws(() => parseData("{}"));
  assert.throws(() => parseData('{"version":1,"trackers":[{"name":"x"}]}'));
  assert.throws(() => parseData('{"version":1,"trackers":[null]}'));
});
