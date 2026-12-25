import {
  VERSION, COLORS, toKey, addDays, doneCount, isFinished, streak,
  setEntry, startOver, finishedHouse, keepHouses, nextStatus, monthCells, parseData,
} from "./logic.js";
import { planHouse, towerBrick, TOWER } from "./build.js";

// Every GitHub Pages project under one account shares localStorage, so the key is prefixed.
const KEY = "daybrick:data";
const $ = (id) => document.getElementById(id);

let trackers = [];
let street = []; // finished houses whose trackers have moved on
let today = toKey(new Date());
let editingId = null;
let previous = null; // state to return to on Undo
let laidId = null; // tracker whose newest brick should drop in
let toastTimer;
const openMonths = new Map(); // tracker id -> [year, month] while its calendar is open

/* ---------- storage ---------- */

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    ({ trackers, street } = raw ? parseData(raw) : { trackers: [], street: [] });
  } catch {
    trackers = [];
    street = [];
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) localStorage.setItem(`${KEY}:unreadable`, raw); // never overwrite the only copy
    } catch { /* storage blocked */ }
    notice("Saved trackers couldn't be read. Import a backup to restore them.");
  }
}

function save(next, nextStreet = street) {
  trackers = next;
  street = nextStreet;
  try {
    localStorage.setItem(KEY, JSON.stringify({ version: VERSION, trackers, street }));
    notice("");
  } catch {
    notice("This browser is blocking storage, so changes will be lost when you close the page. Export a backup to keep them.");
  }
  render();
}

function notice(text) {
  $("notice").textContent = text;
  $("notice").hidden = !text;
}

/* ---------- rendering ---------- */

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
    else if (k === "class") node.className = v;
    else if (v === true) node.setAttribute(k, "");
    else if (v !== false && v != null) node.setAttribute(k, v);
  }
  node.append(...children.filter((c) => c != null));
  return node;
}

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const asDate = (key) => new Date(`${key}T12:00:00`);
const longDate = (key) =>
  asDate(key).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });

function update(id, fn) {
  save(trackers.map((t) => (t.id === id ? fn(t) : t)));
}

function mark(t, day, status) {
  if (status === "done") laidId = t.id;
  update(t.id, (x) => setEntry(x, day, status));
  if (!isFinished(t) && isFinished(trackers.find((x) => x.id === t.id))) {
    setTimeout(() => askWhatsNext(t.id), 1200); // let the last brick land first
  }
}

function svg(tag, props = {}, ...children) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [k, v] of Object.entries(props)) if (v != null) node.setAttribute(k, v);
  node.append(...children.filter(Boolean));
  return node;
}

const shape = (points) => `M${points.map((p) => p.map((v) => +v.toFixed(2)).join(" ")).join("L")}Z`;
const box = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
const path = (cls, shapes) =>
  shapes.length ? svg("path", { class: cls, d: shapes.map(shape).join("") }) : null;

// Goals build a house of exactly that many bricks.
function house(t, done) {
  const plan = planHouse(t.targetDays);
  const laid = Math.min(done, t.targetDays);
  const finished = laid === t.targetDays;
  const dropping = t.id === laidId && done === laid ? laid - 1 : -1;
  const pick = (test) => plan.bricks.filter((b, i) => test(b, i)).map((b) => b.points);
  const { x, y, w, h } = plan.box;

  return svg("svg", {
    viewBox: `${x} ${y} ${w} ${h}`, role: "img",
    class: `build${t.targetDays > 300 ? " fine" : ""}`,
    "aria-label": finished ? `Finished house, ${plural(laid, "brick")}`
      : `House in progress, ${laid} of ${t.targetDays} bricks laid`,
  },
  path("ghost", pick((_, i) => i >= laid)),
  plan.chimney && svg("path", { // left open where it meets the roof
    class: finished ? "roof" : "plan", d: shape(plan.chimney).slice(0, -1),
  }),
  path("wall", pick((b, i) => i < laid && i !== dropping && !b.roof)),
  path("roof", pick((b, i) => i < laid && i !== dropping && b.roof)),
  finished ? null : path("plan", [plan.outline]),
  ...plan.openings.map((o) => {
    const built = laid >= o.at;
    const cx = (o.l + o.r) / 2;
    const cy = (o.top + o.bottom) / 2;
    return svg("g", { class: `opening ${o.kind}${built ? " built" : ""}${finished ? " lit" : ""}` },
      svg("path", { d: shape(box(o.l, o.top, o.r - o.l, o.bottom - o.top)) }),
      !built ? null : o.kind === "window"
        ? svg("path", { d: `M${cx} ${o.top}V${o.bottom}M${o.l} ${cy}H${o.r}` })
        : svg("circle", { cx: o.r - 7, cy, r: 2.5 }));
  }),
  dropping >= 0 ? path(`${plan.bricks[dropping].roof ? "roof" : "wall"} drop`, [plan.bricks[dropping].points]) : null);
}

// Open-ended trackers build a tower. Once it outgrows the card, its base sits below the clouds.
function tower(t, done) {
  const { width, course: h, visible } = TOWER;
  const next = towerBrick(done);
  const base = Math.max(0, next.course + 1 - visible);
  const rows = next.course + 1 - base;
  const at = (i) => {
    const b = towerBrick(i);
    return b.course < base ? null : box(b.x, -(b.course - base + 1) * h, b.w, h);
  };
  const dropping = t.id === laidId ? done - 1 : -1;
  const laid = [];
  for (let i = done - 1; i >= 0; i--) {
    const b = at(i);
    if (!b) break;
    if (i !== dropping) laid.push(b);
  }
  const last = done ? at(done - 1) : null;
  const pole = last && (last[0][0] + last[1][0]) / 2;
  const top = last && last[0][1];
  const height = rows * h + 38;

  return svg("svg", {
    viewBox: `-60 ${-height} ${width + 120} ${height}`, role: "img", class: "build tower",
    style: `height:${height + 5}px`, preserveAspectRatio: "xMidYMax",
    "aria-label": done ? `Tower, ${plural(done, "brick")} and ${plural(towerBrick(done - 1).course + 1, "row")} high`
      : "Tower, no bricks yet",
  },
  path("ghost", [at(done)]),
  path("wall", laid),
  last && svg("g", { class: "flag" },
    svg("path", { d: `M${pole} ${top}v-32` }),
    svg("path", { d: `M${pole} ${top - 32}h24l-7 8l7 8h-24Z` })),
  dropping >= 0 ? path("wall drop", [last]) : null,
  base ? svg("path", {
    class: "cloud",
    d: "M-40 0a14 14 0 0 1 4 -27a22 22 0 0 1 40 -8a26 26 0 0 1 48 -4a24 24 0 0 1 44 2a27 27 0 0 1 50 2a20 20 0 0 1 36 8a14 14 0 0 1 10 27Z",
  }) : null);
}

function build(t) {
  const done = doneCount(t);
  return t.targetDays === null ? tower(t, done) : house(t, done);
}

const drawFinished = (h) => house({ id: "street", targetDays: h.days }, h.days);

// Includes houses still on their tracker's card, newest first.
const allHouses = () =>
  keepHouses(street, trackers).sort((a, b) => b.finishedOn.localeCompare(a.finishedOn));

let drawnStreet = "";
function renderStreet() {
  const houses = allHouses();
  const now = JSON.stringify(houses);
  if (now === drawnStreet) return; // leave its scroll position alone
  drawnStreet = now;
  $("street").hidden = !houses.length;
  $("street-count").textContent = `${plural(houses.length, "house")} finished`;
  $("houses").replaceChildren(...houses.map((h) => el("li", { "data-color": h.color },
    el("button", {
      type: "button", "data-focus": `house:${h.id}`, onclick: () => openHouse(h),
      "aria-label": `${h.name}, ${plural(h.days, "day")}`,
    },
    el("span", { class: "plot" }, drawFinished(h)),
    el("span", { class: "plate" }, el("b", {}, h.name), plural(h.days, "day"))))));
}

function calendar(t) {
  const [y, m] = openMonths.get(t.id);
  const shift = (n) => () => {
    const d = new Date(y, m + n, 1);
    openMonths.set(t.id, [d.getFullYear(), d.getMonth()]);
    render();
  };
  const month = `${y}-${String(m + 1).padStart(2, "0")}`;
  const name = new Date(y, m, 1).toLocaleDateString("en-US", { month: "long", year: "numeric" });

  const grid = el("div", { class: "days" });
  for (const d of ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"]) {
    grid.append(el("span", { class: "dow", "aria-hidden": "true" }, d));
  }
  for (const day of monthCells(y, m)) {
    if (!day) { grid.append(el("span")); continue; }
    const s = t.entries[day];
    grid.append(el("button", {
      type: "button",
      class: `day ${s ?? ""}${day === today ? " is-today" : ""}`,
      disabled: day > today || day < t.startDate,
      "data-focus": `${t.id}:${day}`,
      "aria-label": `${longDate(day)}, ${s ?? "not marked"}`,
      onclick: () => mark(t, day, nextStatus(s)),
    }, String(Number(day.slice(8)))));
  }

  return el("div", { class: "calendar" },
    el("div", { class: "month" },
      el("button", {
        type: "button", class: "btn btn-square", "aria-label": "Previous month",
        "data-focus": `${t.id}:prev`, disabled: month <= t.startDate.slice(0, 7), onclick: shift(-1),
      }, "‹"),
      el("h3", { "aria-live": "polite" }, name),
      el("button", {
        type: "button", class: "btn btn-square", "aria-label": "Next month",
        "data-focus": `${t.id}:next`, disabled: month >= today.slice(0, 7), onclick: shift(1),
      }, "›")),
    grid,
    el("p", { class: "hint" }, "Tap a day to switch between done, missed and blank."));
}

function card(t) {
  const done = doneCount(t);
  const run = streak(t, today);
  const status = t.entries[today];
  const finished = isFinished(t);
  const isOpen = openMonths.has(t.id);

  const choice = (value, text) => el("button", {
    type: "button", class: `mark mark-${value}`, "aria-pressed": String(status === value),
    "data-focus": `${t.id}:${value}`,
    onclick: () => mark(t, today, status === value ? undefined : value),
  }, text);

  let action;
  if (today < t.startDate) {
    action = el("p", { class: "message" }, `Starts ${longDate(t.startDate)}.`);
  } else if (finished && !status) {
    action = null;
  } else {
    action = el("div", { class: "marks", role: "group", "aria-label": `Today, ${t.name}` },
      choice("done", "Done"), choice("missed", "Missed"));
  }

  return el("article", { class: "card", "data-color": t.color },
    el("div", { class: "card-head" },
      el("h2", {}, t.name),
      el("button", {
        type: "button", class: "btn btn-small", "data-focus": `${t.id}:edit`,
        "aria-label": `Edit ${t.name}`, onclick: () => openForm(t),
      }, "Edit")),
    el("div", { class: "card-body" },
      build(t),
      el("p", { class: "stats" },
        el("strong", {}, t.targetDays === null ? plural(done, "day") : `${done} of ${t.targetDays} days`),
        el("span", {}, run > 1 ? `${run} in a row` : "")),
      finished ? el("div", { class: "message" },
        el("p", {}, "House finished. You reached your goal."),
        el("button", {
          type: "button", class: "btn", "data-focus": `${t.id}:restart`,
          onclick: () => confirmRestart(t),
        }, "Start over"),
        el("button", {
          type: "button", class: "btn", "data-focus": `${t.id}:keep`,
          onclick: () => keepGoing(t.id),
        }, "Keep going with a tower")) : null,
      action,
      el("button", {
        type: "button", class: "link", "aria-expanded": String(isOpen), "data-focus": `${t.id}:cal`,
        onclick: () => {
          if (isOpen) openMonths.delete(t.id);
          else openMonths.set(t.id, [Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1]);
          render();
        },
      }, isOpen ? "Hide calendar" : "Show calendar"),
      isOpen ? calendar(t) : null));
}

function render() {
  const focused = document.activeElement?.dataset?.focus;
  $("date").textContent = longDate(today);

  const active = trackers.filter((t) => t.startDate <= today && (!isFinished(t) || t.entries[today]));
  const left = active.filter((t) => !t.entries[today]).length;
  $("summary").textContent = !trackers.length ? ""
    : left ? `${left} left to mark today`
    : active.length ? "Everything is marked for today" : "Nothing to mark today";

  $("list").replaceChildren(...(trackers.length ? trackers.map(card) : [
    el("div", { class: "empty" },
      el("h2", {}, "Lay your first brick"),
      el("p", {}, "Pick something to do daily. Each day you complete it lays a brick. Set a goal to build a house, or leave it open ended and build a tower."),
      el("button", { type: "button", class: "btn btn-ink", onclick: () => openForm() }, "New tracker")),
  ]));
  renderStreet();
  $("export").disabled = !trackers.length && !street.length;
  $("delete-all").disabled = !trackers.length;
  laidId = null;
  if (focused) document.querySelector(`[data-focus="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
}

/* ---------- create and edit ---------- */

const form = $("form");

$("swatches").append(...COLORS.map((c) =>
  el("label", { "data-color": c },
    el("input", { type: "radio", name: "color", value: c, "aria-label": c }), el("span"))));

function syncGoal() {
  const goal = form.elements.mode.value === "goal";
  $("goal-field").hidden = !goal;
  form.elements.target.disabled = !goal; // disabled inputs skip validation
  $("mode-hint").textContent = goal
    ? "Builds a house, one brick for each completed day."
    : "Builds a tower that keeps getting taller.";
}

function openForm(t) {
  editingId = t?.id ?? null;
  const f = form.elements;
  $("dialog-title").textContent = t ? "Edit tracker" : "New tracker";
  $("save").textContent = t ? "Save changes" : "Create tracker";
  $("delete").hidden = !t;
  $("restart").hidden = !t || !Object.keys(t.entries).length;
  f.name.value = t?.name ?? "";
  f.mode.value = t?.targetDays ? "goal" : "open";
  f.target.value = t?.targetDays ?? 30;
  f.startDate.value = t?.startDate ?? today;
  f.color.value = t?.color ?? COLORS[trackers.length % COLORS.length];
  // A later start date would hide days that are already marked.
  f.startDate.max = t ? Object.keys(t.entries).sort()[0] ?? "" : "";
  syncGoal();
  $("dialog").showModal();
}

form.addEventListener("change", syncGoal);
form.elements.name.addEventListener("input", (e) => e.target.setCustomValidity(""));
form.addEventListener("submit", (e) => {
  const f = form.elements;
  const name = f.name.value.trim();
  if (!name) {
    e.preventDefault();
    f.name.setCustomValidity("Give the tracker a name.");
    f.name.reportValidity();
    return;
  }
  const fields = {
    name,
    color: f.color.value,
    startDate: f.startDate.value,
    targetDays: f.mode.value === "goal" ? Number(f.target.value) : null,
  };
  if (editingId) {
    // Switching a finished goal to open ended leaves its house on the street.
    const kept = fields.targetDays === null
      ? keepHouses(street, trackers.filter((t) => t.id === editingId)) : street;
    save(trackers.map((t) => (t.id === editingId ? { ...t, ...fields } : t)), kept);
  } else {
    const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    save([...trackers, { id, ...fields, entries: {} }]);
    navigator.storage?.persist?.().catch(() => {}); // ask the browser not to evict the data
  }
});
$("new").addEventListener("click", () => openForm());
$("cancel").addEventListener("click", () => $("dialog").close());
$("delete").addEventListener("click", () => {
  const t = trackers.find((x) => x.id === editingId);
  if (!t) { $("dialog").close(); return; }
  const done = doneCount(t);
  confirmAction({
    title: `Delete ${t.name}?`,
    text: finishedHouse(t) ? "This removes the tracker. Its finished house stays on your street."
      : done ? `This removes the tracker and its ${plural(done, "completed day")}.`
      : "This removes the tracker.",
    button: "Delete tracker",
    onYes: () => {
      $("dialog").close();
      withUndo(trackers.filter((x) => x.id !== t.id), `Deleted ${t.name}`, keepHouses(street, [t]));
    },
  });
});

/* ---------- confirming ---------- */

let onConfirm = null;

// Opens on top of the edit form, so Cancel returns to it with nothing lost.
function confirmAction({ title, text, button, onYes }) {
  $("confirm-title").textContent = title;
  $("confirm-text").textContent = text;
  $("confirm-yes").textContent = button;
  onConfirm = onYes;
  $("confirm").showModal();
}

$("confirm").addEventListener("close", () => { onConfirm = null; });
$("confirm-yes").addEventListener("click", () => {
  const run = onConfirm;
  $("confirm").close();
  run?.();
});

/* ---------- starting over ---------- */

function restart(id) {
  openMonths.delete(id);
  const t = trackers.find((x) => x.id === id);
  if (!t) return;
  const fresh = startOver(t, today);
  withUndo(trackers.map((x) => (x.id === id ? fresh : x)),
    fresh.startDate === today ? `Started over: ${t.name}` : `${t.name} starts over tomorrow`,
    keepHouses(street, [t]));
}

function keepGoing(id) {
  save(trackers.map((t) => (t.id === id ? { ...t, targetDays: null } : t)),
    keepHouses(street, trackers.filter((t) => t.id === id)));
}

function confirmRestart(t, after = () => {}) {
  const when = startOver(t, today).startDate > today ? "tomorrow" : "today";
  confirmAction({
    title: `Start ${t.name} over?`,
    text: finishedHouse(t)
      ? `The finished house stays on your street. Your marked days are cleared and a new house starts ${when}.`
      : `This clears every day you've marked and starts again ${when} from the first brick.`,
    button: "Start over",
    onYes: () => { after(); restart(t.id); },
  });
}

$("restart").addEventListener("click", () => {
  const t = trackers.find((x) => x.id === editingId);
  if (t) confirmRestart(t, () => $("dialog").close());
});

/* ---------- the street ---------- */

let viewing = null;

function openHouse(h) {
  viewing = h;
  $("house-title").textContent = h.name;
  $("house-view").dataset.color = h.color;
  $("house-view").replaceChildren(drawFinished(h));
  const date = asDate(h.finishedOn).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
  const saved = street.some((x) => x.id === h.id);
  $("house-text").textContent = `${plural(h.days, "day")}, finished ${date}.`;
  // Until its tracker moves on, the house belongs to the card.
  $("house-remove").hidden = !saved;
  $("house").showModal();
}

$("house-remove").addEventListener("click", () => {
  const h = viewing;
  confirmAction({
    title: `Remove ${h.name}?`,
    text: "This takes the house off your street. Your trackers aren't affected.",
    button: "Remove house",
    onYes: () => {
      $("house").close();
      withUndo(trackers, `Removed ${h.name} from your street`, street.filter((x) => x.id !== h.id));
    },
  });
});

/* ---------- finishing a goal ---------- */

let finishedId = null;

function askWhatsNext(id) {
  const t = trackers.find((x) => x.id === id);
  if (!t || !isFinished(t) || document.querySelector("dialog[open]")) return;
  finishedId = id;
  const tomorrow = startOver(t, today).startDate > today;
  $("finished-text").textContent =
    `${t.name}: ${plural(t.targetDays, "day")} done. The house is on your street now. Want to start over and build a new one ${tomorrow ? "tomorrow" : "today"}?`;
  $("finished").showModal();
}

$("finished-restart").addEventListener("click", () => { $("finished").close(); restart(finishedId); });
$("finished-tower").addEventListener("click", () => { $("finished").close(); keepGoing(finishedId); });

$("delete-all").addEventListener("click", () => {
  const n = trackers.length;
  confirmAction({
    title: n === 1 ? "Delete your only tracker?" : `Delete all ${n} trackers?`,
    text: `This removes every tracker and all the days you've marked. ${allHouses().length ? "Finished houses stay on your street. " : ""}Export a backup first if you might want them later.`,
    button: n === 1 ? "Delete tracker" : "Delete all trackers",
    onYes: () => withUndo([], `Deleted ${plural(n, "tracker")}`, keepHouses(street, trackers)),
  });
});

/* ---------- undo, backup ---------- */

function withUndo(next, message, nextStreet = street) {
  previous = { trackers, street };
  save(next, nextStreet);
  toast(message, true);
}

function toast(message, undoable = false) {
  $("toast-text").textContent = message;
  $("undo").hidden = !undoable;
  $("toast").hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $("toast").hidden = true; }, 8000);
}

$("undo").addEventListener("click", () => {
  $("toast").hidden = true;
  if (previous) save(previous.trackers, previous.street);
  previous = null;
});

$("export").addEventListener("click", () => {
  const blob = new Blob([JSON.stringify({ version: VERSION, trackers, street }, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  el("a", { href: url, download: `daybrick-${today}.json` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

$("import").addEventListener("click", () => $("file").click());
$("file").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  e.target.value = "";
  if (!file) return;
  try {
    const data = parseData(await file.text());
    withUndo(data.trackers, `Imported ${plural(data.trackers.length, "tracker")}, replacing what was here`, data.street);
  } catch {
    toast("That file isn't a Daybrick backup. Nothing was changed.");
  }
});

/* ---------- staying current ---------- */

function checkDate() {
  const now = toKey(new Date());
  if (now !== today) { today = now; render(); }
}
document.addEventListener("visibilitychange", checkDate);
setInterval(checkDate, 30_000);
window.addEventListener("storage", (e) => {
  if (e.key === KEY || e.key === null) { load(); render(); }
});

load();
render();
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
