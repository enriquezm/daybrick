import {
  VERSION, COLORS, toKey, addDays, doneCount, isFinished, streak,
  setEntry, nextStatus, monthCells, parseData,
} from "./logic.js";

// Every GitHub Pages project under one account shares localStorage, so the key is prefixed.
const KEY = "daybrick:data";
const $ = (id) => document.getElementById(id);

let trackers = [];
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
    trackers = raw ? parseData(raw).trackers : [];
  } catch {
    trackers = [];
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) localStorage.setItem(`${KEY}:unreadable`, raw); // never overwrite the only copy
    } catch { /* storage blocked */ }
    notice("Saved trackers couldn't be read. Import a backup to restore them.");
  }
}

function save(next) {
  trackers = next;
  try {
    localStorage.setItem(KEY, JSON.stringify({ version: VERSION, trackers }));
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
}

// Bricks are laid bottom-up in a running bond.
function wall(t) {
  const done = doneCount(t);
  const total = Math.min(t.targetDays === null ? done + 1 : Math.max(t.targetDays, done), 1020);
  const [cols, height] =
    total <= 40 ? [8, 24] : total <= 120 ? [12, 17] : total <= 400 ? [20, 11] : [30, 7];
  const label = t.targetDays === null
    ? `${plural(done, "brick")} laid`
    : `${done} of ${t.targetDays} bricks laid`;
  const node = el("div", { class: "wall", role: "img", "aria-label": label });
  node.style.setProperty("--cols", cols);
  node.style.setProperty("--h", `${height}px`);
  for (let i = 0; i < total; i += cols) {
    const course = el("div", { class: "course" });
    for (let j = i; j < Math.min(i + cols, total); j++) {
      const dropped = t.id === laidId && j === done - 1;
      course.append(el("i", { class: `${j < done ? "laid" : ""}${dropped ? " drop" : ""}` }));
    }
    node.append(course);
  }
  return node;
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
      wall(t),
      el("p", { class: "stats" },
        el("strong", {}, t.targetDays === null ? plural(done, "day") : `${done} of ${t.targetDays} days`),
        el("span", {}, run > 1 ? `${run} in a row` : "")),
      finished ? el("div", { class: "message" },
        el("p", {}, "Wall finished. You reached your goal."),
        el("button", {
          type: "button", class: "btn", "data-focus": `${t.id}:keep`,
          onclick: () => update(t.id, (x) => ({ ...x, targetDays: null })),
        }, "Keep going, open ended")) : null,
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
      el("p", {}, "Pick something to do daily. Each day you complete it adds a brick to its wall."),
      el("button", { type: "button", class: "btn btn-ink", onclick: () => openForm() }, "New tracker")),
  ]));
  $("export").disabled = !trackers.length;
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
}

function openForm(t) {
  editingId = t?.id ?? null;
  const f = form.elements;
  $("dialog-title").textContent = t ? "Edit tracker" : "New tracker";
  $("save").textContent = t ? "Save changes" : "Create tracker";
  $("delete").hidden = !t;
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
    update(editingId, (t) => ({ ...t, ...fields }));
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
  $("dialog").close();
  if (!t) return;
  withUndo(trackers.filter((x) => x.id !== t.id), `Deleted ${t.name}`);
});

/* ---------- undo, backup ---------- */

function withUndo(next, message) {
  previous = trackers;
  save(next);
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
  if (previous) save(previous);
  previous = null;
});

$("export").addEventListener("click", () => {
  const blob = new Blob([JSON.stringify({ version: VERSION, trackers }, null, 2)], { type: "application/json" });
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
    withUndo(data.trackers, `Imported ${plural(data.trackers.length, "tracker")}, replacing what was here`);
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
