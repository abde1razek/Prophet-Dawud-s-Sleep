"use strict";

/*
 * Prophet Dawud Sleep — browser UI.
 *
 * All calculation happens on the server (see ../engine.js); this file only
 * collects settings, calls the JSON API and renders the result with canvas.
 * Bilingual (Arabic/English) helpers live in i18n.js.
 */

const $ = (id) => document.getElementById(id);

const KIND_COLOR = {
  sleep: "#7BC4A4",
  prayer: "#D6B762",
  awake: "#8391A2",
  travel: "#78A8D8",
  wait: "#E39B76",
  cycle: "#B99BEA",
  custom: "#80C7D7",
};

const PAD = { left: 14, right: 14, top: 30, bottom: 22 };
const HOUR_MS = 60 * 60 * 1000;

// Horizontal timeline zoom levels (1 = fit the card).
const ZOOM_LEVELS = [1, 1.25, 1.5, 2];
const IQAMA_DEFAULTS = { maghrib: 10, isha: 15 };
const SETTINGS_KEY = "dawud.settingsOpen";

const GLANCE_ICONS = [
  // Night length — moon
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14.5A8.5 8.5 0 1 1 9.5 4a6.8 6.8 0 0 0 10.5 10.5Z"/></svg>',
  // Half-night — clock
  '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>',
  // Last third begins — star
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5l2 5.6 5.6 2-5.6 2-2 5.6-2-5.6-5.6-2 5.6-2Z"/></svg>',
  // Qiyam window — hourglass
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4h10M7 20h10"/><path d="M8 4c0 4 2.2 5.5 4 8 1.8-2.5 4-4 4-8M8 20c0-4 2.2-5.5 4-8 1.8 2.5 4 4 4 8"/></svg>',
  // Ready after Isha — check circle
  '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="m8.5 12.2 2.4 2.4 4.6-5"/></svg>',
  // Estimated asleep — bed
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 18V8"/><path d="M3.5 14h17V18"/><path d="M20.5 14v-2.5a2.5 2.5 0 0 0-2.5-2.5H10v5"/><circle cx="6.5" cy="10.5" r="1.3"/></svg>',
];

let META = null;
let PLAN = null;
let requestSeq = 0;
let citiesSeq = 0;
let settingsOpen = true;
let retryAction = null;
let cityCombo = null;

/** country -> Promise<string[]>; failed requests are evicted so Retry can work. */
const CITY_CACHE = new Map();

/** model index -> zoom level */
const ZOOMS = new Map();

/** canvas element -> { canvas, plan, model, opts } */
const renderMap = new Map();

/** canvas element -> { frac, anchor } waiting for the post-zoom layout pass */
const pendingWheelAnchors = new Map();

/**
 * Redraw timelines after the browser applies a new layout width (zoom click,
 * Ctrl+wheel, print restore, viewport resize). ResizeObserver runs after
 * layout has settled, unlike requestAnimationFrame which can fire before a
 * pending width change is reflected in geometry.
 */
let timelineResizeObserver = null;
if (typeof ResizeObserver === "function") {
  timelineResizeObserver = new ResizeObserver((entries) => {
    if (printCanvasWidths.size) return;
    for (const entry of entries) {
      const canvas = entry.target;
      const pending = pendingWheelAnchors.get(canvas);
      if (!pending) continue;
      pendingWheelAnchors.delete(canvas);
      const scroll = canvas.parentElement;
      if (!scroll || !scroll.classList.contains("timeline-scroll")) continue;
      const width = canvas.getBoundingClientRect().width;
      if (!(width > 0)) continue;
      const maxScroll = Math.max(0, scroll.scrollWidth - scroll.clientWidth);
      scroll.scrollLeft = clamp(pending.frac * width - pending.anchor, 0, maxScroll);
    }
    drawRegistered();
  });
}

// English text captured from the page before the first translation pass.
const EN_TEXT = new Map();
const EN_HTML = new Map();
const EN_ARIA = new Map();
const EN_ATTR_TITLE = new Map();
const EN_PLACEHOLDER = new Map();
const EN_TITLE = document.title;
let eventsWired = false;

let statusState = { type: "key", key: "statusLoading" };

// ---------------------------------------------------------------------------
// Formatting helpers
// ---------------------------------------------------------------------------

function fmtTime(ms) {
  if (ms === null || ms === undefined || !Number.isFinite(Number(ms))) return "—";
  const d = new Date(Number(ms));

  if (isRTL()) {
    try {
      return new Intl.DateTimeFormat("ar-EG-u-nu-latn", {
        hour: "numeric",
        minute: "2-digit",
        hour12: true,
      }).format(d);
    } catch {
      /* fall through to the English-style fallback */
    }
  }

  let h = d.getHours();
  const m = d.getMinutes();
  const ap = h >= 12 ? "PM" : "AM";
  h = h % 12 || 12;
  return `${h}:${String(m).padStart(2, "0")} ${ap}`;
}

function fmtDur(ms) {
  const total = Math.max(Math.round(Number(ms) / 60000) || 0, 0);
  const h = Math.floor(total / 60);
  const m = total % 60;

  if (isRTL()) {
    if (h && m) return `${h} س ${m} د`;
    if (h) return `${h} س`;
    return `${m} د`;
  }

  if (h && m) return `${h}h ${m}m`;
  if (h) return `${h}h`;
  return `${m}m`;
}

function hourLabel(ms) {
  const d = new Date(ms);

  if (isRTL()) {
    try {
      return new Intl.DateTimeFormat("ar-EG-u-nu-latn", {
        hour: "numeric",
        hour12: true,
      }).format(d);
    } catch {
      /* fall through */
    }
  }

  let h = d.getHours();
  const ap = h >= 12 ? "pm" : "am";
  h = h % 12 || 12;
  return `${h} ${ap}`;
}

function formatPlanDate(plan) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec((plan && plan.date) || "");
  if (!match) return (plan && plan.dateLabel) || "";

  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  try {
    return new Intl.DateTimeFormat(isRTL() ? "ar-EG-u-nu-latn" : "en-US", {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
    }).format(date);
  } catch {
    return plan.dateLabel || "";
  }
}

let arRegionNames = null;

function regionName(code) {
  if (!code) return "";
  try {
    if (!arRegionNames) arRegionNames = new Intl.DisplayNames(["ar"], { type: "region" });
    return arRegionNames.of(code) || "";
  } catch {
    return "";
  }
}

function countryDisplay(name, code) {
  if (!isRTL()) return name;
  const resolved = code || (META && META.countryCodes && META.countryCodes[name]);
  return regionName(resolved) || name;
}

function localizedMethod(method) {
  if (!method || !isRTL()) return method;
  const ar = AR_METHODS[method.id] || {};
  return {
    ...method,
    short: ar.short || method.short,
    name: ar.name || method.name,
    info: ar.info || method.info,
    region: ar.region || method.region,
  };
}

function methodName(methodId, fallback) {
  if (!META) return fallback || "";
  const raw = META.methods.find((m) => m.id === Number(methodId));
  if (!raw) return fallback || "";
  return localizedMethod(raw).name;
}

function localizedModel(model, index, plan) {
  if (!isRTL()) {
    return {
      name: model.name.replace(/^\d+\.\s*/, ""),
      description: model.description,
      note: model.note,
    };
  }

  const name = AR_MODEL_NAMES[index] || model.name;

  let description = AR_MODEL_DESCRIPTIONS[index];
  if (typeof description === "function") description = description(model, plan);
  description = description || model.description;

  let note = model.note;
  const noteBuilder = AR_MODEL_NOTES[index];
  if (noteBuilder) {
    try {
      note = noteBuilder(model, plan, { time: fmtTime, dur: fmtDur });
    } catch {
      note = model.note;
    }
  }

  return { name, description, note };
}

function esc(value) {
  return String(value).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[c]));
}

function todayISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

function debounce(fn, wait) {
  let timer = null;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), wait);
  };
}

/**
 * Small fetch wrapper with a hard timeout and predictable, user-friendly
 * errors. Server-provided validation messages pass through (they are the
 * stable English keys translated by translateError in i18n.js).
 */
async function apiJson(url, options = {}, timeoutMs = 20000, externalSignal = null) {
  const controller = new AbortController();
  let timedOut = false;
  let cancelled = false;
  const cancelError = () => {
    const err = new Error("Request cancelled.");
    err.name = "AbortError";
    err.cancelled = true;
    return err;
  };
  const onExternalAbort = () => {
    if (timedOut) return;
    cancelled = true;
    controller.abort();
  };
  if (externalSignal) {
    if (externalSignal.aborted) {
      cancelled = true;
      controller.abort();
    } else {
      externalSignal.addEventListener("abort", onExternalAbort, { once: true });
    }
  }
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  const timeoutMessage = "The request timed out. Please try again.";
  const unreachableMessage =
    "Could not reach the local server. Make sure it is running and try again.";
  const unexpectedMessage = "Unexpected response from the local server. Please try again.";

  try {
    let resp;
    try {
      resp = await fetch(url, { ...options, signal: controller.signal });
    } catch (err) {
      if (cancelled) throw cancelError();
      if (timedOut || (err && err.name === "AbortError")) {
        throw new Error(timeoutMessage);
      }
      throw new Error(unreachableMessage);
    }

    let text = "";
    try {
      text = await resp.text();
    } catch (err) {
      if (cancelled) throw cancelError();
      if (timedOut || (err && err.name === "AbortError")) {
        throw new Error(timeoutMessage);
      }
      throw new Error(unexpectedMessage);
    }

    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }

    if (!data || typeof data !== "object" || Array.isArray(data)) {
      if (!resp.ok) throw new Error(`Request failed (${resp.status}).`);
      throw new Error(unexpectedMessage);
    }

    if (!resp.ok || !data.ok) {
      const message =
        typeof data.error === "string" && data.error
          ? data.error
          : `Request failed (${resp.status}).`;
      throw new Error(message);
    }
    return data;
  } finally {
    clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener("abort", onExternalAbort);
    }
  }
}

// ---------------------------------------------------------------------------
// Status / form helpers
// ---------------------------------------------------------------------------

function renderStatus() {
  const el = $("status");
  if (!el) return;

  let text = "";
  if (statusState.type === "error") {
    text = translateError(statusState.text || "");
  } else if (statusState.key === "statusUpdated") {
    const template = tr("Updated for {city}, {country}.", "تم التحديث لـ {city}، {country}.");
    const vars = statusState.vars || {};
    const values = {
      city: vars.city ?? "",
      country: countryDisplay(vars.country ?? "", vars.countryCode),
    };
    text = template.replace(/\{(\w+)\}/g, (_, key) => values[key] ?? "");
  } else if (statusState.key === "statusLoading") {
    text = tr("Loading prayer times…", "جارٍ جلب مواقيت الصلاة…");
  } else {
    text = tr("Loading…", "جارٍ التحميل…");
  }

  el.textContent = text;
  el.className = "status" + (statusState.kind ? ` ${statusState.kind}` : "");
}

function setStatusKey(key, kind, vars) {
  statusState = { type: "key", key, kind, vars };
  renderStatus();
}

function setStatusError(text) {
  statusState = { type: "error", text, kind: "error" };
  renderStatus();
}

function setBusy(busy) {
  $("fetchBtn").disabled = busy;
  document.body.classList.toggle("busy", busy);
}

function showRetry(action) {
  retryAction = typeof action === "function" ? action : null;
  const button = $("retryBtn");
  if (button) button.hidden = !retryAction;
}

function clearRetry() {
  retryAction = null;
  const button = $("retryBtn");
  if (button) button.hidden = true;
}

function applyDefaults(defaults) {
  $("countrySelect").value = defaults.country;
  $("methodSelect").value = String(defaults.method);
  $("dateInput").value = todayISO();
  $("travelMinutes").value = defaults.travelMinutes;
  $("sleepLatency").value = defaults.sleepLatency;
  $("sleepCycle").value = defaults.sleepCycle;

  $("maghribPlace").value = defaults.maghrib.place;
  $("maghribMinutes").value = defaults.maghrib.minutes;
  $("maghribIqama").value = defaults.maghrib.iqama;
  $("ishaPlace").value = defaults.isha.place;
  $("ishaMinutes").value = defaults.isha.minutes;
  $("ishaIqama").value = defaults.isha.iqama;

  syncPrayerPlace("maghrib");
  syncPrayerPlace("isha");
  updateMethodInfo();
  if (META) renderMethodTable();
  renderSettingsSummary();
}

/**
 * When a prayer is done at home there is no iqama wait. Show 0 and lock the
 * input; remember the mosque value so switching back restores it.
 */
function syncPrayerPlace(prefix) {
  const place = $(`${prefix}Place`).value;
  const iqama = $(`${prefix}Iqama`);

  if (place === "Home") {
    const current = Number(iqama.value);
    if (Number.isFinite(current) && current > 0) {
      iqama.dataset.mosqueValue = String(current);
    }
    iqama.value = "0";
    iqama.disabled = true;
    iqama.title = tr(
      "Iqama wait only applies when praying at the mosque.",
      "انتظار الإقامة يكون فقط عند الصلاة في المسجد."
    );
  } else {
    const stored = Number(iqama.dataset.mosqueValue);
    iqama.disabled = false;
    iqama.value = String(
      Number.isFinite(stored) && stored > 0 ? stored : IQAMA_DEFAULTS[prefix]
    );
    iqama.title = tr(
      "Minutes between adhan and iqama.",
      "الدقائق بين الأذان والإقامة."
    );
  }
}

function updateIqamaTitles() {
  for (const prefix of ["maghrib", "isha"]) {
    const place = $(`${prefix}Place`);
    const iqama = $(`${prefix}Iqama`);
    if (!place || !iqama) continue;
    iqama.title = place.value === "Home"
      ? tr(
          "Iqama wait only applies when praying at the mosque.",
          "انتظار الإقامة يكون فقط عند الصلاة في المسجد."
        )
      : tr(
          "Minutes between adhan and iqama.",
          "الدقائق بين الأذان والإقامة."
        );
  }
}

function updateMethodInfo() {
  if (!META) return;
  const method = META.methods.find((m) => String(m.id) === $("methodSelect").value);
  $("methodInfo").textContent = method ? localizedMethod(method).info : "";
}

// ---------------------------------------------------------------------------
// Collapsible settings panel
// ---------------------------------------------------------------------------

function readSettingsOpen() {
  try {
    const value = localStorage.getItem(SETTINGS_KEY);
    if (value === "0") return false;
    if (value === "1") return true;
  } catch {
    /* storage may be unavailable */
  }
  return true;
}

function placeName(value) {
  return value === "Mosque" ? tr("Mosque", "المسجد") : tr("Home", "المنزل");
}

function formatShortDate(iso) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || "");
  if (!match) return iso || "—";
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  try {
    return new Intl.DateTimeFormat(isRTL() ? "ar-EG-u-nu-latn" : "en-US", {
      day: "numeric",
      month: "short",
      year: "numeric",
    }).format(date);
  } catch {
    return iso || "—";
  }
}

function renderSettingsSummary() {
  const summary = $("settingsSummary");
  if (!summary) return;

  const countryEl = $("countrySelect");
  const cityEl = $("citySelect");
  const methodEl = $("methodSelect");
  const dateEl = $("dateInput");
  const maghribPlace = $("maghribPlace");
  const ishaPlace = $("ishaPlace");

  const country = countryEl && countryEl.value
    ? countryDisplay(countryEl.value, META && META.countryCodes && META.countryCodes[countryEl.value])
    : "—";
  const city = cityEl && cityEl.value ? cityEl.value : "—";
  const method = methodEl && methodEl.value ? methodName(methodEl.value, "—") : "—";
  const date = formatShortDate(dateEl && dateEl.value);
  const mPlace = placeName(maghribPlace && maghribPlace.value);
  const iPlace = placeName(ishaPlace && ishaPlace.value);
  const sep = isRTL() ? "، " : ", ";

  let places;
  if (mPlace === iPlace) {
    places = isRTL()
      ? `المغرب والعشاء في ${mPlace}`
      : `Maghrib & Isha at ${mPlace.toLowerCase()}`;
  } else {
    places = `${tr("Maghrib", "المغرب")}: ${mPlace} · ${tr("Isha", "العشاء")}: ${iPlace}`;
  }

  const sepSpan = '<span class="sum-sep" aria-hidden="true">·</span>';
  summary.innerHTML = `
    <span class="sum-main">${esc(`${city}${sep}${country}`)}</span>
    ${sepSpan}<span>${esc(method)}</span>
    ${sepSpan}<span>${esc(date)}</span>
    ${sepSpan}<span>${esc(places)}</span>
    <span class="sum-edit">${esc(tr("Edit", "تعديل"))}</span>`;
}

function syncSettingsUi() {
  const body = $("settingsBody");
  const toggle = $("settingsToggle");
  const summary = $("settingsSummary");
  const panel = $("settingsPanel");

  if (body) body.hidden = !settingsOpen;
  if (summary) summary.hidden = settingsOpen;
  if (panel) panel.classList.toggle("collapsed", !settingsOpen);
  if (toggle) {
    toggle.setAttribute("aria-expanded", settingsOpen ? "true" : "false");
    const label = settingsOpen
      ? tr("Collapse settings", "طي الإعدادات")
      : tr("Expand settings", "فتح الإعدادات");
    toggle.setAttribute("aria-label", label);
    toggle.title = label;
  }
  if (!settingsOpen) renderSettingsSummary();
}

function setSettingsOpen(open, persist) {
  settingsOpen = !!open;
  syncSettingsUi();
  if (persist) {
    try {
      localStorage.setItem(SETTINGS_KEY, settingsOpen ? "1" : "0");
    } catch {
      /* storage may be unavailable */
    }
  }
}

function numValue(id, fallback) {
  const el = $(id);
  let value = Number(el.value);
  if (!Number.isFinite(value)) value = fallback;
  if (el.min !== "") value = Math.max(value, Number(el.min));
  if (el.max !== "") value = Math.min(value, Number(el.max));
  return Math.round(value);
}

function readForm() {
  return {
    country: $("countrySelect").value,
    city: $("citySelect").value,
    method: Number($("methodSelect").value),
    date: $("dateInput").value || todayISO(),
    travelMinutes: numValue("travelMinutes", 10),
    sleepLatency: numValue("sleepLatency", 10),
    sleepCycle: numValue("sleepCycle", 90),
    maghrib: {
      place: $("maghribPlace").value,
      minutes: numValue("maghribMinutes", 10),
      iqama: numValue("maghribIqama", 10),
    },
    isha: {
      place: $("ishaPlace").value,
      minutes: numValue("ishaMinutes", 10),
      iqama: numValue("ishaIqama", 15),
    },
  };
}

// ---------------------------------------------------------------------------
// Data loading
// ---------------------------------------------------------------------------

function populateCountries(countries) {
  const select = $("countrySelect");
  const current = select.value;

  select.innerHTML = countries
    .map((country) => {
      const label = countryDisplay(country);
      return `<option value="${esc(country)}">${esc(label)}</option>`;
    })
    .join("");

  if (current && countries.includes(current)) select.value = current;
}

function populateMethods(methods) {
  const select = $("methodSelect");
  const current = select.value;

  select.innerHTML = methods
    .map((raw) => {
      const method = localizedMethod(raw);
      const label = isRTL() ? method.name : `${method.short} — ${method.name}`;
      return `<option value="${method.id}">${esc(label)}</option>`;
    })
    .join("");

  if (current && methods.some((m) => String(m.id) === current)) {
    select.value = current;
  }
}

function foldText(value) {
  return String(value || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED]/g, "")
    .trim();
}

// Large countries can contain tens of thousands of cities (the United States
// has over 16,000), so the dropdown only renders a capped window of matches.
const COMBO_RENDER_LIMIT = 120;

function cityMoreMessage(shown, total) {
  const fmt = (n) => Number(n).toLocaleString("en-US");
  return tr(
    `Showing the first ${fmt(shown)} of ${fmt(total)} cities — keep typing to narrow the list.`,
    String(AR.cityMoreHint || "").replace("{shown}", fmt(shown)).replace("{total}", fmt(total))
  );
}

/**
 * Reusable searchable city combobox. A hidden native <select> stays in sync
 * (holding only the selected value) and emits a bubbling "change" event, so
 * existing form wiring keeps working.
 */
function createCombobox({
  root,
  input,
  toggle,
  list,
  select,
  getEmptyText,
  getMoreText,
}) {
  let options = [];
  let optionSet = new Set();
  let searchIndex = [];
  let selected = "";
  let filtered = [];
  let activeIndex = -1;
  let isOpen = false;
  let disabled = false;

  function syncAria() {
    input.setAttribute("aria-expanded", isOpen ? "true" : "false");
    if (toggle) toggle.setAttribute("aria-expanded", isOpen ? "true" : "false");
    if (isOpen && activeIndex >= 0 && filtered[activeIndex] !== undefined) {
      input.setAttribute("aria-activedescendant", `${list.id}-opt-${activeIndex}`);
    } else {
      input.removeAttribute("aria-activedescendant");
    }
  }

  function syncBackingSelect(value) {
    if (!value) {
      select.replaceChildren();
      select.value = "";
      return;
    }
    const option = document.createElement("option");
    option.value = value;
    option.textContent = value;
    select.replaceChildren(option);
    select.value = value;
  }

  function renderList(query) {
    const needle = foldText(query);
    let totalMatches = 0;
    if (needle) {
      filtered = [];
      for (const entry of searchIndex) {
        if (!entry.folded.includes(needle)) continue;
        totalMatches++;
        if (filtered.length < COMBO_RENDER_LIMIT) filtered.push(entry.value);
      }
    } else {
      totalMatches = options.length;
      filtered = options.slice(0, COMBO_RENDER_LIMIT);
    }

    if (!filtered.length) {
      list.innerHTML = `<li class="combo-empty" role="presentation">${esc(getEmptyText())}</li>`;
      activeIndex = -1;
      return;
    }

    const more =
      getMoreText && totalMatches > filtered.length
        ? `<li class="combo-hint" role="presentation">${esc(
            getMoreText(filtered.length, totalMatches)
          )}</li>`
        : "";
    list.innerHTML =
      filtered
        .map(
          (city, i) =>
            `<li id="${esc(list.id)}-opt-${i}" class="combo-option${i === activeIndex ? " active" : ""}" role="option" aria-selected="${city === selected ? "true" : "false"}" data-index="${i}" data-value="${esc(city)}">${esc(city)}</li>`
        )
        .join("") + more;
  }

  function updateActive(scroll) {
    list.querySelectorAll(".combo-option").forEach((el, i) => {
      const active = i === activeIndex;
      el.classList.toggle("active", active);
      el.setAttribute("aria-selected", filtered[i] === selected ? "true" : "false");
    });
    syncAria();
    if (scroll && activeIndex >= 0) {
      const el = document.getElementById(`${list.id}-opt-${activeIndex}`);
      if (el && el.scrollIntoView) el.scrollIntoView({ block: "nearest" });
    }
  }

  function openList(query, startActive) {
    if (disabled) return;
    renderList(query);
    activeIndex =
      typeof startActive === "number" && startActive >= 0 && startActive < filtered.length
        ? startActive
        : -1;
    updateActive(false);
    list.hidden = false;
    isOpen = true;
    syncAria();
  }

  function closeList(restore) {
    isOpen = false;
    list.hidden = true;
    input.removeAttribute("aria-activedescendant");
    if (restore) input.value = selected;
    syncAria();
  }

  function selectValue(value, fire) {
    if (!optionSet.has(value)) return;
    selected = value;
    input.value = value;
    syncBackingSelect(value);
    closeList(false);
    if (fire) select.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function moveActive(direction) {
    if (!filtered.length) return;
    if (activeIndex < 0) activeIndex = direction > 0 ? 0 : filtered.length - 1;
    else activeIndex = (activeIndex + direction + filtered.length) % filtered.length;
    updateActive(true);
  }

  function selectInputText() {
    try {
      input.select();
    } catch {
      /* some input types do not support selection ranges */
    }
  }

  input.addEventListener("focus", () => {
    if (disabled) return;
    openList("", options.indexOf(selected));
    // Select the current city so typing immediately replaces it and filters.
    selectInputText();
  });

  input.addEventListener("click", () => {
    if (disabled) return;
    if (!isOpen) openList("", options.indexOf(selected));
    if (input.value === selected) selectInputText();
  });

  input.addEventListener("input", () => {
    if (disabled) return;
    openList(input.value, 0);
  });

  input.addEventListener("keydown", (ev) => {
    if (disabled) return;
    if (ev.key === "ArrowDown" || ev.key === "ArrowUp") {
      ev.preventDefault();
      const direction = ev.key === "ArrowDown" ? 1 : -1;
      if (!isOpen) openList("", -1);
      moveActive(direction);
      return;
    }
    if (ev.key === "Enter") {
      if (!isOpen) return;
      ev.preventDefault();
      if (activeIndex >= 0 && filtered[activeIndex] !== undefined) {
        selectValue(filtered[activeIndex], true);
      }
      return;
    }
    if (ev.key === "Escape") {
      if (!isOpen) return;
      ev.preventDefault();
      closeList(true);
      return;
    }
    if (ev.key === "Tab") {
      if (isOpen) closeList(true);
    }
  });

  input.addEventListener("blur", () => {
    if (isOpen) closeList(true);
  });

  list.addEventListener("mousedown", (ev) => {
    ev.preventDefault();
  });

  list.addEventListener("click", (ev) => {
    const option = ev.target.closest ? ev.target.closest(".combo-option") : null;
    if (!option) return;
    selectValue(option.dataset.value, true);
  });

  list.addEventListener("mousemove", (ev) => {
    const option = ev.target.closest ? ev.target.closest(".combo-option") : null;
    if (!option) return;
    const index = Number(option.dataset.index);
    if (!Number.isInteger(index) || index < 0 || index >= filtered.length) return;
    if (index !== activeIndex) {
      activeIndex = index;
      updateActive(false);
    }
  });

  if (toggle) {
    toggle.addEventListener("mousedown", (ev) => ev.preventDefault());
    toggle.addEventListener("click", () => {
      if (disabled) return;
      if (isOpen) closeList(true);
      else {
        input.focus();
        openList("", options.indexOf(selected));
      }
    });
  }

  document.addEventListener("click", (ev) => {
    if (!isOpen) return;
    if (root.contains(ev.target)) return;
    closeList(true);
  });

  return {
    setOptions(values, value, { allowEmpty = false } = {}) {
      options = Array.from(new Set(Array.from(values || [], String)));
      optionSet = new Set(options);
      searchIndex = options.map((city) => ({ value: city, folded: foldText(city) }));
      const next = value && optionSet.has(value) ? value : allowEmpty ? "" : options[0] || "";
      selected = next;
      input.value = next;
      syncBackingSelect(next);
      closeList(false);
    },
    setDisabled(flag) {
      disabled = !!flag;
      input.disabled = disabled;
      select.disabled = disabled;
      if (toggle) toggle.disabled = disabled;
      if (disabled) closeList(false);
    },
    getValue() {
      return selected;
    },
    setValue(value) {
      if (!optionSet.has(value)) return;
      selected = value;
      input.value = value;
      syncBackingSelect(value);
    },
    close() {
      if (isOpen) closeList(true);
    },
  };
}

function fetchCities(country) {
  if (CITY_CACHE.has(country)) return CITY_CACHE.get(country);
  const promise = apiJson(`/api/cities?country=${encodeURIComponent(country)}`, {}, 15000)
    .then((data) => (Array.isArray(data.cities) ? data.cities : []))
    .catch((err) => {
      CITY_CACHE.delete(country);
      throw err;
    });
  CITY_CACHE.set(country, promise);
  return promise;
}

async function loadCities(country, preselect, seq) {
  if (!cityCombo) return [];
  if (!country) {
    cityCombo.setOptions([], "");
    cityCombo.setDisabled(true);
    updateCompareButton();
    return [];
  }
  cityCombo.setDisabled(true);
  updateCompareButton();
  const cities = await fetchCities(country);
  if (seq !== undefined && seq !== citiesSeq) return [];
  if (!cities.length) {
    cityCombo.setOptions([], "");
    cityCombo.setDisabled(true);
    updateCompareButton();
    return cities;
  }
  cityCombo.setOptions(cities, preselect && cities.includes(preselect) ? preselect : null);
  cityCombo.setDisabled(false);
  updateCompareButton();
  return cities;
}

async function loadCitiesAndPlan(country, preselect) {
  const seq = ++citiesSeq;
  // Invalidate any plan request that is still in flight for the previous city.
  requestSeq++;
  clearRetry();
  setStatusKey("statusLoading");
  setBusy(true);

  let cities;
  try {
    cities = await loadCities(country, preselect, seq);
  } catch (err) {
    if (seq !== citiesSeq) return false;
    if (cityCombo) {
      cityCombo.setOptions([], "");
      cityCombo.setDisabled(true);
    }
    updateCompareButton();
    setBusy(false);
    setStatusError((err && err.message) || String(err));
    showRetry(() => loadCitiesAndPlan(country, preselect));
    return false;
  }

  if (seq !== citiesSeq) return false;
  if (!cities.length) {
    setBusy(false);
    clearRetry();
    setStatusError("No cities are available for this territory. Choose another country.");
    renderSettingsSummary();
    return false;
  }
  renderSettingsSummary();
  await fetchPlan();
  return true;
}

async function fetchPlan() {
  if (!META) return;
  const form = readForm();
  if (!form.country || !form.city) {
    requestSeq++;
    clearRetry();
    setBusy(false);
    setStatusError("Choose both a country and a city.");
    return;
  }
  const seq = ++requestSeq;
  clearRetry();
  setBusy(true);
  setStatusKey("statusLoading");
  hideTooltip();

  try {
    const data = await apiJson(
      "/api/plan",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      },
      45000
    );
    if (seq !== requestSeq) return;

    PLAN = data.plan;
    renderAll();
    updateExportButtons();
    setStatusKey("statusUpdated", "ok", {
      city: PLAN.location.city,
      country: PLAN.location.country,
      countryCode: PLAN.location.countryCode,
    });
  } catch (err) {
    if (seq === requestSeq) {
      setStatusError((err && err.message) || String(err));
      showRetry(() => fetchPlan());
    }
  } finally {
    if (seq === requestSeq) setBusy(false);
  }
}

// ---------------------------------------------------------------------------
// Rendering: page sections
// ---------------------------------------------------------------------------

function renderAll() {
  if (!PLAN) return;
  const plan = PLAN;
  const sep = isRTL() ? "، " : ", ";

  $("metaLocation").textContent =
    `${plan.location.city}${sep}${countryDisplay(plan.location.country, plan.location.countryCode)}`;
  $("metaDate").textContent = formatPlanDate(plan);
  $("metaMethod").textContent = methodName(plan.location.method, plan.location.methodName);

  renderGlance(plan);
  renderPrayerStrip(plan);

  if (timelineResizeObserver) {
    for (const { canvas } of renderMap.values()) timelineResizeObserver.unobserve(canvas);
  }
  pendingWheelAnchors.clear();
  renderMap.clear();
  const models = $("models");
  models.innerHTML = "";
  plan.models.forEach((model, index) => {
    models.append(modelCard(plan, model, index, { labels: true }));
  });

  renderSettingsSummary();
  drawRegistered();
  refreshMonthlyModelOptions();
  if (monthlyReport) renderMonthlyResults();
}

function glanceCards(plan) {
  const core = plan.core;
  const meta = plan.meta;
  return [
    {
      label: tr("Night length", "طول الليلة"),
      value: fmtDur(core.night),
      sub: tr("Maghrib → Fajr", "من المغرب إلى الفجر"),
    },
    {
      label: tr("Half-night", "منتصف الليلة"),
      value: fmtTime(core.wake),
      sub: tr("Hadith 1/2 point", "نقطة النصف في الحديث"),
    },
    {
      label: tr("Last third begins", "بداية الثلث الأخير"),
      value: fmtTime(core.lastThird),
      sub: tr("Qiyam window opens", "يبدأ وقت القيام"),
      highlight: true,
    },
    {
      label: tr("Qiyam window", "نافذة القيام"),
      value: fmtDur(core.fajr - core.lastThird),
      sub: tr("Last third → Fajr", "من الثلث الأخير إلى الفجر"),
    },
    {
      label: tr("Ready after Isha", "الجاهزية بعد العشاء"),
      value: fmtTime(meta.readyAfterIsha),
      sub: tr("Isha routine complete", "اكتمال ترتيب العشاء"),
    },
    {
      label: tr("Estimated asleep", "وقت النوم المتوقع"),
      value: fmtTime(meta.estimatedAsleep),
      sub: isRTL()
        ? `مهلة ${plan.settings.sleepLatency} دقيقة للدخول في النوم`
        : `${plan.settings.sleepLatency} min fall-asleep buffer`,
    },
  ];
}

function renderGlance(plan) {
  const cards = glanceCards(plan);

  $("glance").innerHTML = cards
    .map(
      (c, index) => `
      <div class="card${c.highlight ? " highlight" : ""}">
        <div class="icon" aria-hidden="true">${GLANCE_ICONS[index] || ""}</div>
        <div class="body">
          <div class="lbl">${esc(c.label)}</div>
          <div class="val">${esc(c.value)}</div>
          <div class="sub">${esc(c.sub)}</div>
        </div>
      </div>`
    )
    .join("");
}

function renderPrayerStrip(plan) {
  const today = todayISO();
  const now = Date.now();
  let nextKey = null;
  if (plan.date === today) {
    const upcoming = plan.prayers.find((p) => p.at !== null && p.at > now);
    nextKey = upcoming ? upcoming.key : null;
  }

  $("stripDate").textContent = formatPlanDate(plan);
  $("prayerCells").innerHTML = plan.prayers
    .map((p) => {
      const isNext = p.key === nextKey;
      return `
      <div class="prayer-cell${isNext ? " next" : ""}">
        ${isNext ? `<span class="next-badge">${esc(tr("Next", "التالية"))}</span>` : ""}
        <div class="lbl">${esc(prayerLabel(p.key, p.label))}</div>
        <div class="val">${p.at !== null ? esc(fmtTime(p.at)) : "—"}</div>
      </div>`;
    })
    .join("");
}

function renderMethodTable() {
  if (!META) return;
  const selected = $("methodSelect") ? $("methodSelect").value : "";
  $("methodRows").innerHTML = META.methods
    .map((raw) => {
      const m = localizedMethod(raw);
      const fajr = Number.isFinite(m.fajrAngle) ? `${m.fajrAngle}°` : "—";
      const isha = m.ishaInterval
        ? `${m.ishaInterval} ${tr("min after Maghrib", "دقيقة بعد المغرب")}`
        : Number.isFinite(m.ishaAngle)
          ? `${m.ishaAngle}°`
          : "—";
      const isCurrent = String(raw.id) === selected;
      const attrs = isCurrent ? ' class="current" aria-current="true"' : "";
      return `<tr${attrs} title="${esc(m.name)}"><td>${esc(m.short)}</td><td>${esc(fajr)}</td><td>${esc(isha)}</td><td>${esc(m.region || "")}</td></tr>`;
    })
    .join("");
}

function metricHtml(model) {
  const items = [
    [tr("Sleep", "نوم"), fmtDur(model.total_sleep)],
    [tr("Qiyam", "قيام"), fmtDur(model.qiyam)],
    [tr("Wake", "الاستيقاظ"), fmtTime(model.wake)],
    [tr("Sleep again", "النوم مجددًا"), fmtTime(model.sleep_again)],
  ];
  return items
    .map(([label, value]) => `<div class="metric"><span class="k">${esc(label)}</span><b>${esc(value)}</b></div>`)
    .join("");
}

function getZoom(index) {
  return ZOOMS.get(index) || 1;
}

function changeZoom(index, direction) {
  const current = getZoom(index);
  let pos = ZOOM_LEVELS.findIndex((level) => Math.abs(level - current) < 0.001);
  if (pos === -1) pos = 0;
  pos = clamp(pos + direction, 0, ZOOM_LEVELS.length - 1);
  const next = ZOOM_LEVELS[pos];
  if (Math.abs(next - current) < 0.001) return false;
  ZOOMS.set(index, next);
  return true;
}

function applyZoom(canvas, label, index) {
  const zoom = getZoom(index);
  const pct = Math.round(zoom * 100);
  canvas.style.width = `${pct}%`;
  label.textContent = `${pct}%`;
  label.title = tr("Reset zoom", "إعادة ضبط التكبير");
  label.setAttribute(
    "aria-label",
    tr(
      `Zoom ${pct} percent. Click to reset.`,
      `التكبير ${pct} بالمئة. اضغط لإعادة الضبط.`
    )
  );
}

function modelCard(plan, model, index, opts) {
  const card = document.createElement("article");
  card.className = "model-card";

  const text = localizedModel(model, index, plan);

  const head = document.createElement("div");
  head.className = "model-head";

  const title = document.createElement("h3");
  title.id = `modelTitle${index + 1}`;
  const number = document.createElement("span");
  number.className = "model-index";
  number.textContent = String(index + 1);
  number.setAttribute("aria-hidden", "true");
  const titleText = document.createElement("span");
  titleText.className = "model-title-text";
  titleText.textContent = text.name;
  title.append(number, titleText);
  card.setAttribute("aria-labelledby", title.id);

  const zoomBox = document.createElement("div");
  zoomBox.className = "zoom-controls";
  zoomBox.setAttribute("role", "group");
  zoomBox.setAttribute(
    "aria-label",
    tr(`Zoom ${text.name} timeline`, `تكبير المخطط الزمني لـ ${text.name}`)
  );

  const outBtn = document.createElement("button");
  outBtn.type = "button";
  outBtn.textContent = "−";
  outBtn.setAttribute("aria-label", tr("Zoom out", "تصغير"));

  const zoomLabel = document.createElement("button");
  zoomLabel.type = "button";
  zoomLabel.className = "zoom-label";
  zoomLabel.textContent = "100%";

  const inBtn = document.createElement("button");
  inBtn.type = "button";
  inBtn.textContent = "+";
  inBtn.setAttribute("aria-label", tr("Zoom in", "تكبير"));

  zoomBox.append(outBtn, zoomLabel, inBtn);
  head.append(title, zoomBox);

  const desc = document.createElement("p");
  desc.className = "desc";
  desc.textContent = text.description;

  const canvas = document.createElement("canvas");
  canvas.className = "timeline-canvas";
  canvas.setAttribute("role", "img");
  canvas.setAttribute("aria-label", tr(`${text.name} timeline`, `المخطط الزمني: ${text.name}`));

  const scroll = document.createElement("div");
  scroll.className = "timeline-scroll";
  scroll.tabIndex = 0;
  scroll.setAttribute(
    "aria-label",
    tr(
      "Scrollable timeline. Hold Ctrl and scroll to zoom.",
      "مخطط زمني قابل للتمرير. اضغط Ctrl مع التمرير للتكبير."
    )
  );
  scroll.append(canvas);

  const metrics = document.createElement("div");
  metrics.className = "metrics";
  metrics.innerHTML = metricHtml(model);

  applyZoom(canvas, zoomLabel, index);

  const refresh = () => {
    applyZoom(canvas, zoomLabel, index);
    hideTooltip();
    drawRegistered();
    scheduleTimelineRedraw();
  };

  outBtn.addEventListener("click", () => {
    changeZoom(index, -1);
    refresh();
  });
  inBtn.addEventListener("click", () => {
    changeZoom(index, 1);
    refresh();
  });
  zoomLabel.addEventListener("click", () => {
    ZOOMS.set(index, 1);
    refresh();
  });
  canvas.addEventListener("dblclick", () => {
    ZOOMS.set(index, getZoom(index) > 1 ? 1 : 2);
    refresh();
  });

  // Ctrl/Cmd + wheel (and trackpad pinch) zooms the timeline around the pointer.
  let wheelAccum = 0;
  let wheelResetTimer = null;
  let wheelAnchorTimer = null;
  scroll.addEventListener(
    "wheel",
    (ev) => {
      if (!ev.ctrlKey && !ev.metaKey) return;
      ev.preventDefault();
      const unit = ev.deltaMode === 1 ? 16 : ev.deltaMode === 2 ? 100 : 1;
      const delta = ev.deltaY * unit;
      if (!delta) return;
      wheelAccum += delta;
      if (wheelResetTimer) clearTimeout(wheelResetTimer);
      wheelResetTimer = setTimeout(() => {
        wheelAccum = 0;
        wheelResetTimer = null;
      }, 180);
      if (Math.abs(wheelAccum) < 40) return;
      const direction = wheelAccum < 0 ? 1 : -1;
      wheelAccum = 0;

      const rect = scroll.getBoundingClientRect();
      const oldZoom = getZoom(index);
      // The viewport width is set by the card, not the canvas, so this is a
      // stable base for computing the next width even before layout updates.
      const viewportWidth = scroll.clientWidth || canvas.getBoundingClientRect().width;
      const oldWidth = viewportWidth * oldZoom;
      const anchor = clamp(ev.clientX - rect.left, 0, viewportWidth);
      const frac = oldWidth > 0 ? (scroll.scrollLeft + anchor) / oldWidth : 0.5;
      if (!changeZoom(index, direction)) return;
      const newZoom = getZoom(index);
      const newWidth = viewportWidth * newZoom;
      const targetLeft = clamp(frac * newWidth - anchor, 0, Math.max(0, newWidth - viewportWidth));

      applyZoom(canvas, zoomLabel, index);
      hideTooltip();
      drawRegistered();
      scheduleTimelineRedraw();

      // Keep the timeline position under the pointer after the new width is laid out.
      pendingWheelAnchors.set(canvas, { frac, anchor });
      scroll.scrollLeft = targetLeft;
      if (!timelineResizeObserver) {
        const restoreAnchor = () => {
          pendingWheelAnchors.delete(canvas);
          const measured = canvas.getBoundingClientRect().width;
          if (!(measured > 0)) return;
          const maxScroll = Math.max(0, scroll.scrollWidth - scroll.clientWidth);
          scroll.scrollLeft = clamp(frac * measured - anchor, 0, maxScroll);
        };
        if (wheelAnchorTimer) clearTimeout(wheelAnchorTimer);
        wheelAnchorTimer = setTimeout(() => {
          wheelAnchorTimer = null;
          restoreAnchor();
        }, 50);
      }
    },
    { passive: false }
  );
  scroll.addEventListener("scroll", hideTooltip, { passive: true });

  card.append(head, desc, scroll, metrics);

  if (text.note) {
    const note = document.createElement("div");
    note.className = "model-note";
    const noteLabel = document.createElement("span");
    noteLabel.className = "note-label";
    noteLabel.textContent = tr("Note", "ملاحظة");
    note.append(noteLabel, document.createTextNode(text.note));
    card.append(note);
  }

  registerCanvas(canvas, plan, model, opts);
  return card;
}

// ---------------------------------------------------------------------------
// Canvas timeline
// ---------------------------------------------------------------------------

function registerCanvas(canvas, plan, model, opts) {
  attachHover(canvas);
  renderMap.set(canvas, { canvas, plan, model, opts });
  if (timelineResizeObserver) timelineResizeObserver.observe(canvas);
}

function drawRegistered(dprOverride, fixedSize) {
  for (const entry of renderMap.values()) {
    if (!entry.canvas.isConnected || entry.canvas.offsetParent === null) continue;
    drawTimeline(entry.canvas, entry.plan, entry.model, entry.opts, dprOverride, fixedSize);
  }
}

// ResizeObserver already redraws whenever the canvas layout width changes.
// Keep a delayed fallback for environments without ResizeObserver.
function scheduleTimelineRedraw() {
  if (timelineResizeObserver) return;
  setTimeout(() => {
    if (printCanvasWidths.size) return;
    drawRegistered();
  }, 50);
}

function prepCanvas(canvas, dprOverride, fixedSize) {
  const dpr = dprOverride || window.devicePixelRatio || 1;
  let width;
  let height;
  if (fixedSize && fixedSize.width > 0 && fixedSize.height > 0) {
    width = Math.max(Math.round(fixedSize.width), 10);
    height = Math.max(Math.round(fixedSize.height), 10);
  } else {
    const rect = canvas.getBoundingClientRect();
    width = Math.max(Math.round(rect.width), 10);
    height = Math.max(Math.round(rect.height), 10);
  }

  if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
  }

  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);
  return { ctx, width, height };
}

function drawTimeline(canvas, plan, model, opts = {}, dprOverride, fixedSize) {
  if (!plan || !model) return;
  const { ctx, width, height } = prepCanvas(canvas, dprOverride, fixedSize);
  if (width < 40 || height < 40) return;
  canvas._zones = paintTimeline(ctx, width, height, plan, model, opts);
}

/**
 * Draws one timeline into any 2D context using CSS-pixel coordinates. Used
 * both for the live model cards and for the offscreen PNG report.
 */
function paintTimeline(ctx, width, height, plan, model, opts = {}) {
  if (!plan || !model || width < 40 || height < 40) return [];
  const fontFamily = isRTL()
    ? "'Segoe UI', Tahoma, 'Noto Naskh Arabic', system-ui, sans-serif"
    : "'Segoe UI', system-ui, sans-serif";

  if ("direction" in ctx) ctx.direction = isRTL() ? "rtl" : "ltr";

  const start = plan.core.maghrib;
  const end = plan.core.fajr;
  const span = end - start;
  if (!(span > 0)) return [];

  const x0 = PAD.left;
  const x1 = width - PAD.right;
  const plotW = Math.max(x1 - x0, 1);
  const y0 = PAD.top;
  const y1 = height - PAD.bottom;
  const barH = Math.max(y1 - y0, 1);
  const toX = (ms) => x0 + ((ms - start) / span) * plotW;

  // Track background
  ctx.fillStyle = "#0E1319";
  ctx.fillRect(x0, y0, plotW, barH);
  ctx.strokeStyle = "#232C37";
  ctx.lineWidth = 1;
  ctx.strokeRect(x0 + 0.5, y0 + 0.5, plotW - 1, barH - 1);

  // Hour ticks / labels
  const step = hourTickStep(plotW, span);
  const cursor = new Date(start);
  cursor.setMinutes(0, 0, 0);
  cursor.setHours(cursor.getHours() + 1);
  let guard = 0;
  while (cursor.getTime() < end && guard++ < 48) {
    const hour = cursor.getHours();
    if (step === 1 || hour % step === 0) {
      const x = toX(cursor.getTime());
      ctx.strokeStyle = "rgba(255, 255, 255, 0.055)";
      ctx.beginPath();
      ctx.moveTo(x, y0);
      ctx.lineTo(x, y1);
      ctx.stroke();

      ctx.fillStyle = "#98A2AF";
      ctx.font = `${isRTL() ? 10 : 9.5}px ${fontFamily}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(hourLabel(cursor.getTime()), x, 13);
    }
    cursor.setHours(cursor.getHours() + 1);
  }

  // Segments
  const zones = [];
  for (const seg of model.segments || []) {
    const s = Math.max(seg.start, start);
    const e = Math.min(seg.end, end);
    if (!(e > s)) continue;

    const sx = toX(s);
    const ex = toX(e);
    const sw = Math.max(ex - sx, 1);
    const color = KIND_COLOR[seg.kind] || KIND_COLOR.awake;

    ctx.globalAlpha = 0.94;
    ctx.fillStyle = color;
    ctx.fillRect(sx, y0 + 1, sw, barH - 2);
    ctx.globalAlpha = 1;

    ctx.strokeStyle = "rgba(10, 13, 17, 0.35)";
    ctx.beginPath();
    ctx.moveTo(ex, y0 + 1);
    ctx.lineTo(ex, y1 - 1);
    ctx.stroke();

    if (opts.labels && sw > (isRTL() ? 74 : 58)) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(sx + 3, y0, sw - 6, barH);
      ctx.clip();
      ctx.fillStyle = "rgba(10, 13, 17, 0.84)";
      ctx.font = `600 ${isRTL() ? 11 : 10}px ${fontFamily}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(segmentLabel(seg.name), sx + sw / 2, y0 + barH / 2, sw - 10);
      ctx.restore();
    }

    zones.push({ x0: sx, x1: ex, y0, y1, seg });
  }

  // Endpoint labels
  ctx.fillStyle = "#98A2AF";
  ctx.font = `${isRTL() ? 10 : 9.5}px ${fontFamily}`;
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  ctx.fillText(`${tr("Maghrib", "المغرب")} ${fmtTime(start)}`, x0, height - 6);
  ctx.textAlign = "right";
  ctx.fillText(`${tr("Fajr", "الفجر")} ${fmtTime(end)}`, x1, height - 6);

  return zones;
}

function hourTickStep(plotW, span) {
  const hours = span / HOUR_MS;
  if (!(hours > 0)) return 1;
  const perHour = plotW / hours;
  if (perHour >= 46) return 1;
  if (perHour >= 26) return 2;
  if (perHour >= 18) return 3;
  return 4;
}

// ---------------------------------------------------------------------------
// Tooltip
// ---------------------------------------------------------------------------

function attachHover(canvas) {
  if (canvas._hoverReady) return;
  canvas._hoverReady = true;

  canvas.addEventListener("mousemove", (ev) => {
    const rect = canvas.getBoundingClientRect();
    const x = ev.clientX - rect.left;
    const y = ev.clientY - rect.top;
    const zones = canvas._zones || [];
    const hit = zones.find((z) => x >= z.x0 && x <= z.x1 && y >= z.y0 && y <= z.y1);
    if (!hit) {
      hideTooltip();
      return;
    }
    showTooltip(ev.clientX, ev.clientY, hit.seg);
  });

  canvas.addEventListener("mouseleave", hideTooltip);
}

let tooltipHideTimer = null;

function clearTooltipHideTimer() {
  if (tooltipHideTimer !== null) {
    clearTimeout(tooltipHideTimer);
    tooltipHideTimer = null;
  }
}

function positionTooltip(clientX, clientY) {
  const tip = $("tooltip");
  const gap = 14;
  const rect = tip.getBoundingClientRect();
  let left = clientX + gap;
  let top = clientY + gap;
  if (left + rect.width > window.innerWidth - 8) left = clientX - rect.width - gap;
  if (top + rect.height > window.innerHeight - 8) top = clientY - rect.height - gap;
  tip.style.left = `${Math.max(8, left)}px`;
  tip.style.top = `${Math.max(8, top)}px`;
}

function showTooltip(clientX, clientY, seg) {
  clearTooltipHideTimer();
  const tip = $("tooltip");
  tip.innerHTML = `
    <div class="tt-title">${esc(segmentLabel(seg.name))}</div>
    <div class="tt-row">${esc(fmtTime(seg.start))} – ${esc(fmtTime(seg.end))}</div>
    <div class="tt-row">${esc(kindLabel(seg.kind))} · ${esc(fmtDur(seg.end - seg.start))}</div>`;
  tip.classList.remove("hidden");
  positionTooltip(clientX, clientY);
}

function hideTooltip() {
  clearTooltipHideTimer();
  $("tooltip").classList.add("hidden");
}

// ---------------------------------------------------------------------------
// Section navigation and back-to-top
// ---------------------------------------------------------------------------

function initSectionNav() {
  const links = Array.from(document.querySelectorAll(".section-nav a[href^='#']"));
  const targets = links
    .map((link) => ({ link, el: document.querySelector(link.getAttribute("href")) }))
    .filter((item) => item.el);
  if (!targets.length) return;

  const setActive = (id) => {
    for (const { link, el } of targets) {
      const active = el.id === id;
      link.classList.toggle("active", active);
      if (active) link.setAttribute("aria-current", "true");
      else link.removeAttribute("aria-current");
    }
  };

  const update = () => {
    const atBottom =
      window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4;
    if (atBottom) {
      setActive(targets[targets.length - 1].el.id);
      return;
    }

    const offset = window.innerWidth <= 980 ? 130 : 90;
    let current = targets[0].el.id;
    for (const { el } of targets) {
      if (el.getBoundingClientRect().top <= offset) current = el.id;
    }
    setActive(current);
  };

  window.addEventListener("scroll", update, { passive: true });
  window.addEventListener("resize", update);
  update();
}

function initToTop() {
  const button = $("toTop");
  if (!button) return;

  const update = () => button.classList.toggle("visible", window.scrollY > 480);
  window.addEventListener("scroll", update, { passive: true });

  button.addEventListener("click", () => {
    const reduceMotion =
      window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: 0, behavior: reduceMotion ? "auto" : "smooth" });
  });

  update();
}

// ---------------------------------------------------------------------------
// Comparison of locations
// ---------------------------------------------------------------------------

const COMPARE_MAX_ROWS = 5;
const COMPARE_EN = {
  compareBusy: "Comparing locations…",
  compareNone: "Select at least one location to compare.",
  compareIncomplete: "Complete both country and city for every checked row.",
  compareLoadingCities: "Wait for the city list to finish loading.",
  compareDone: "Compared {count} locations.",
  comparePartial: "Compared {ok} of {total} locations; {failed} could not be loaded.",
  compareStale: "Settings changed. Run the comparison again to refresh the results.",
  compareCurrentAdded: "Current location added to the comparison.",
  compareCurrentExists: "Current location is already included in the comparison.",
  compareCurrentFull: "All five rows are in use. Choose “Select country” on a row to clear it first.",
  compareCitiesFailed: "Could not load cities for this country.",
  compareNoCities: "No cities are available for this territory. Choose another country.",
};

let compareRows = [];
let compareResults = null;
let compareStatusState = null;
let compareSeq = 0;
let compareBusy = false;
let comparePendingSignature = null;
let compareChartMetric = "total_sleep";

const COMPARE_CHART_METRICS = [
  {
    id: "total_sleep",
    en: "Total sleep",
    arKey: "compareSleep",
    get: (plan, model) => model.total_sleep,
  },
  {
    id: "qiyam",
    en: "Qiyam",
    arKey: "compareQiyam",
    get: (plan, model) => model.qiyam,
  },
  {
    id: "postIshaAwake",
    en: "Awake after Isha",
    arKey: "compareAwake",
    get: (plan, model) => postIshaAwake(plan, model),
  },
];
const COMPARE_CHART_DASHES = ["", "8 4", "2 4", "10 4 2 4", "5 3"];

function compareUiText(key, vars) {
  const template = isRTL() ? AR[key] ?? COMPARE_EN[key] : COMPARE_EN[key] || "";
  const values = vars || {};
  return String(template).replace(/\{(\w+)\}/g, (_, name) => values[name] ?? "");
}

function setCompareState(state) {
  compareStatusState = state;
  renderCompareStatus();
}

function renderCompareStatus() {
  const el = $("compareStatus");
  if (el) {
    if (!compareStatusState) {
      el.textContent = "";
      el.className = "status compare-status";
    } else {
      const text =
        compareStatusState.type === "error"
          ? translateError(compareStatusState.text || "")
          : compareUiText(compareStatusState.key, compareStatusState.vars);
      el.textContent = text;
      el.className =
        "status compare-status" + (compareStatusState.kind ? ` ${compareStatusState.kind}` : "");
    }
  }
  syncCompareRetryButton();
}

function syncCompareRetryButton() {
  const retry = $("compareRetryBtn");
  if (!retry) return;
  retry.hidden = !(compareStatusState && compareStatusState.retry) || compareBusy;
}

function compareHasLoadingRows() {
  return compareRows.some((row) => row.loading && row.use.checked);
}

function updateCompareButton() {
  const button = $("compareBtn");
  if (!button) return;
  const loading = compareHasLoadingRows();
  button.disabled = !META || compareBusy || !compareRows.length || loading;
  button.classList.toggle("busy", compareBusy);
  if (compareBusy) button.setAttribute("aria-busy", "true");
  else button.removeAttribute("aria-busy");

  const currentButton = $("compareUseCurrentBtn");
  if (currentButton) {
    const input = $("cityFilter");
    const select = $("citySelect");
    const currentReady = !!(
      META &&
      input &&
      select &&
      !input.disabled &&
      select.value &&
      input.value === select.value
    );
    currentButton.disabled = !currentReady || compareBusy;
  }
  syncCompareRetryButton();
}

function clearCompareResultsDom() {
  const box = $("compareResults");
  if (box) box.innerHTML = "";
  const hint = $("compareScrollHint");
  if (hint) hint.hidden = true;
  const section = $("compareSection");
  if (section) section.classList.remove("has-results");
}

function invalidateCompareResults(keepStatus = false) {
  compareResults = null;
  comparePendingSignature = null;
  clearCompareResultsDom();
  if (compareBusy) {
    compareSeq++;
    compareBusy = false;
  }
  if (!keepStatus) compareStatusState = null;
  updateCompareButton();
  renderCompareStatus();
}

function compareColumns() {
  return [
    ["Location", "الموقع", AR.compareLocation, "core"],
    ["Maghrib", "المغرب", AR.compareMaghrib, "core"],
    ["Isha", "العشاء", AR.compareIsha, "core"],
    ["Fajr", "الفجر", AR.compareFajr, "core"],
    ["Night length", "طول الليلة", AR.compareNight, "core"],
    ["Total sleep", "إجمالي النوم", AR.compareSleep, "model"],
    ["Qiyam", "القيام", AR.compareQiyam, "model"],
    ["Wake", "الاستيقاظ", AR.compareWake, "model"],
    ["Sleep again", "النوم مجددًا", AR.compareSleepAgain, "model"],
    ["Awake after Isha", "اليقظة بعد العشاء", AR.compareAwake, "model"],
  ];
}

function locationLabel(location) {
  const city = (location && location.city) || "—";
  const country = (location && location.country) || "";
  const code =
    (location && location.countryCode) ||
    (META && META.countryCodes && META.countryCodes[country]) ||
    "";
  const sep = isRTL() ? "، " : ", ";
  return country ? `${city}${sep}${countryDisplay(country, code)}` : city;
}

function postIshaAwake(plan, model) {
  const start = plan.core.isha;
  const end = plan.core.fajr;
  if (!(end > start)) return 0;
  let total = 0;
  for (const seg of model.segments || []) {
    if (seg.kind !== "awake" && seg.kind !== "travel" && seg.kind !== "wait") continue;
    total += Math.max(0, Math.min(seg.end, end) - Math.max(seg.start, start));
  }
  return total;
}

function compareChartMetricDef(id) {
  return COMPARE_CHART_METRICS.find((metric) => metric.id === id) || COMPARE_CHART_METRICS[0];
}

function compareChartMetricLabel(metric) {
  return tr(metric.en, AR[metric.arKey] || metric.en);
}

function niceCompareChartScale(maxMinutes) {
  const max = Math.max(Number(maxMinutes) || 0, 1);
  const steps = [10, 15, 20, 30, 45, 60, 90, 120, 180, 240, 360];
  const step = steps.find((candidate) => candidate >= max / 4) || 360;
  return { step, top: Math.max(step, Math.ceil(max / step) * step) };
}

function compareChartHtml(okPlans, reference) {
  const metric = compareChartMetricDef(compareChartMetric);
  const metricLabel = compareChartMetricLabel(metric);
  const rtl = isRTL();
  const W = 760;
  const H = 340;
  const plotTop = 30;
  const plotBottom = 282;
  const plotLeft = rtl ? 24 : 70;
  const plotRight = rtl ? W - 70 : W - 24;
  const plotW = plotRight - plotLeft;
  const plotH = plotBottom - plotTop;
  const models = reference.models || [];
  const modelCount = Math.max(models.length, 1);
  const xAt = (index) => {
    if (modelCount <= 1) return (plotLeft + plotRight) / 2;
    const t = index / (modelCount - 1);
    return rtl ? plotRight - t * plotW : plotLeft + t * plotW;
  };

  const series = okPlans.map((plan, planIndex) => {
    const values = models.map((_, modelIndex) => {
      const model = plan.models && plan.models[modelIndex];
      if (!model) return null;
      const raw = Number(metric.get(plan, model));
      const ms = Number.isFinite(raw) ? Math.max(raw, 0) : 0;
      return { ms, minutes: ms / 60000, modelIndex };
    });
    return {
      plan,
      planIndex,
      values,
      label: locationLabel(plan.location || {}),
    };
  });

  const maxMinutes = Math.max(
    1,
    ...series.flatMap((s) => s.values.filter(Boolean).map((v) => v.minutes))
  );
  const scale = niceCompareChartScale(maxMinutes);
  const ticks = [];
  for (let value = 0; value <= scale.top + 1e-6; value += scale.step) ticks.push(value);
  const yAt = (minutes) => plotBottom - (minutes / scale.top) * plotH;
  const valueSep = rtl ? "، " : ", ";
  const groupSep = rtl ? "؛ " : ". ";

  const grid = ticks
    .map((value) => {
      const y = yAt(value).toFixed(1);
      return `<line class="${value === 0 ? "chart-axis-line" : "chart-grid-line"}" x1="${plotLeft}" y1="${y}" x2="${plotRight}" y2="${y}"/>`;
    })
    .join("");
  const guides = models
    .map((_, index) => {
      const x = xAt(index).toFixed(1);
      return `<line class="chart-guide-line" x1="${x}" y1="${plotTop}" x2="${x}" y2="${plotBottom}"/>`;
    })
    .join("");
  const yLabels = ticks
    .map((value) => {
      const y = (yAt(value) + 3.5).toFixed(1);
      const x = rtl ? plotRight + 14 : plotLeft - 14;
      const anchor = rtl ? "start" : "end";
      return `<text class="chart-tick" x="${x}" y="${y}" text-anchor="${anchor}">${esc(fmtDur(value * 60000))}</text>`;
    })
    .join("");
  const xLabels = models
    .map((_, index) => {
      const x = xAt(index).toFixed(1);
      return `<text class="chart-model-tick" x="${x}" y="${plotBottom + 25}" text-anchor="middle">${index + 1}</text>`;
    })
    .join("");

  const lines = series
    .map((s, seriesIndex) => {
      const dash = COMPARE_CHART_DASHES[seriesIndex] || "";
      const dashAttr = dash ? ` stroke-dasharray="${dash}"` : "";
      const d = s.values
        .filter(Boolean)
        .map((v, index) => {
          const x = xAt(v.modelIndex).toFixed(1);
          const y = yAt(v.minutes).toFixed(1);
          return `${index ? "L" : "M"}${x} ${y}`;
        })
        .join(" ");
      return `<g class="chart-series series-${seriesIndex}"><path class="chart-series-line" d="${d}"${dashAttr}/></g>`;
    })
    .join("");

  const points = series
    .map((s, seriesIndex) =>
      s.values
        .filter(Boolean)
        .map((v) => {
          const x = xAt(v.modelIndex).toFixed(1);
          const y = yAt(v.minutes).toFixed(1);
          return `
            <g class="chart-point-group series-${seriesIndex}" data-chart-plan="${s.planIndex}" data-chart-model="${v.modelIndex}">
              <circle class="chart-point-hit" cx="${x}" cy="${y}" r="12"/>
              <circle class="chart-point" cx="${x}" cy="${y}" r="4.2"/>
            </g>`;
        })
        .join("")
    )
    .join("");

  const legend = series
    .map((s, seriesIndex) => {
      const dash = COMPARE_CHART_DASHES[seriesIndex] || "";
      const dashAttr = dash ? ` stroke-dasharray="${dash}"` : "";
      return `
        <li class="chart-legend-item">
          <svg class="chart-legend-swatch series-${seriesIndex}" viewBox="0 0 28 10" width="28" height="10" aria-hidden="true" focusable="false">
            <line class="chart-legend-line" x1="1" y1="5" x2="27" y2="5"${dashAttr}/>
            <circle class="chart-legend-dot" cx="14" cy="5" r="3"/>
          </svg>
          <span>${esc(s.label)}</span>
        </li>`;
    })
    .join("");

  const metricButtons = COMPARE_CHART_METRICS.map((item) => {
    const active = item.id === metric.id;
    return `<button class="chart-metric-btn${active ? " active" : ""}" type="button" data-chart-metric="${item.id}" aria-pressed="${active ? "true" : "false"}">${esc(compareChartMetricLabel(item))}</button>`;
  }).join("");

  const subtitle = tr(
    "{metric} for each location across the seven models.",
    AR.compareChartSub
  ).replace("{metric}", metricLabel);
  const svgTitle = `${metricLabel} — ${tr(
    "Comparison across the seven models",
    AR.compareChartSvgTitle
  )}`;
  const summary = series
    .map((s) => {
      const values = s.values.map((v) => (v ? fmtDur(v.ms) : "—")).join(valueSep);
      return `${s.label}: ${values}`;
    })
    .join(groupSep);
  const svgDesc =
    tr(
      "Colored lines show {metric} for each location across the seven models.",
      AR.compareChartSvgDesc
    ).replace("{metric}", metricLabel) + (summary ? ` ${summary}` : "");

  const plotBgX = plotLeft - 8;
  const plotBgY = plotTop - 8;
  const plotBgW = plotRight - plotLeft + 16;
  const plotBgH = plotH + 16;
  const axisTitleX = ((plotLeft + plotRight) / 2).toFixed(1);

  return `
    <div class="compare-chart" id="compareChart">
      <div class="compare-chart-head">
        <div class="compare-chart-copy">
          <h3 class="compare-chart-title">${esc(tr("Comparison at a glance", AR.compareChartTitle))}</h3>
          <p class="compare-chart-sub">${esc(subtitle)}</p>
        </div>
        <div class="chart-metrics" role="group" aria-label="${esc(
          tr("Graph metric", AR.compareChartMetricGroup)
        )}">
          ${metricButtons}
        </div>
      </div>
      <ul class="chart-legend" aria-label="${esc(
        tr("Locations in the graph", AR.compareChartLegend)
      )}">${legend}</ul>
      <div class="compare-chart-scroll" tabindex="0" role="region" aria-label="${esc(
        tr(
          "Comparison line graph. Swipe sideways to see all seven models.",
          AR.compareChartScrollAria
        )
      )}">
        <svg class="compare-chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="compareChartSvgTitle compareChartSvgDesc" preserveAspectRatio="xMidYMid meet" xmlns="http://www.w3.org/2000/svg">
          <title id="compareChartSvgTitle">${esc(svgTitle)}</title>
          <desc id="compareChartSvgDesc">${esc(svgDesc)}</desc>
          <rect class="chart-plot-bg" x="${plotBgX}" y="${plotBgY}" width="${plotBgW}" height="${plotBgH}" rx="9"/>
          <g class="chart-grid">${grid}</g>
          <g class="chart-guides">${guides}</g>
          <g class="chart-series-lines">${lines}</g>
          <g class="chart-points">${points}</g>
          <g class="chart-labels">
            ${yLabels}${xLabels}
            <text class="chart-axis-title" x="${axisTitleX}" y="${plotBottom + 48}" text-anchor="middle">${esc(
              tr("Model", AR.compareModel)
            )}</text>
          </g>
        </svg>
      </div>
    </div>`;
}

function wireCompareChart(box, okPlans) {
  const chart = box.querySelector("#compareChart");
  if (!chart) return;
  const metric = compareChartMetricDef(compareChartMetric);
  const metricLabel = compareChartMetricLabel(metric);
  const tip = $("tooltip");

  const show = (hit, ev) => {
    const planIndex = Number(hit.dataset.chartPlan);
    const modelIndex = Number(hit.dataset.chartModel);
    const plan = okPlans[planIndex];
    const model = plan && plan.models && plan.models[modelIndex];
    if (!model) return;
    const reference = okPlans[0];
    const refModel = (reference.models && reference.models[modelIndex]) || model;
    const text = localizedModel(refModel, modelIndex, reference);
    const raw = Number(metric.get(plan, model));
    const value = Number.isFinite(raw) ? Math.max(raw, 0) : 0;
    clearTooltipHideTimer();
    tip.innerHTML = `
      <div class="tt-title"><span class="tt-swatch series-${planIndex}" aria-hidden="true"></span>${esc(
        locationLabel(plan.location || {})
      )}</div>
      <div class="tt-row">${esc(tr("Model", AR.compareModel))} ${modelIndex + 1} · ${esc(text.name)}</div>
      <div class="tt-row">${esc(metricLabel)}: <strong>${esc(fmtDur(value))}</strong></div>`;
    tip.classList.remove("hidden");
    positionTooltip(ev.clientX, ev.clientY);
    if (ev.pointerType === "touch") {
      tooltipHideTimer = setTimeout(hideTooltip, 4500);
    }
  };

  chart.querySelectorAll(".chart-point-group").forEach((hit) => {
    hit.addEventListener("pointermove", (ev) => {
      if (ev.pointerType !== "touch") show(hit, ev);
    });
    hit.addEventListener("pointerdown", (ev) => {
      if (ev.pointerType !== "touch") show(hit, ev);
    });
    hit.addEventListener("pointerup", (ev) => {
      if (ev.pointerType === "touch") show(hit, ev);
    });
    hit.addEventListener("pointerleave", (ev) => {
      if (ev.pointerType !== "touch") hideTooltip();
    });
  });

  const scroller = chart.querySelector(".compare-chart-scroll");
  if (scroller) scroller.addEventListener("scroll", hideTooltip, { passive: true });
}

function buildCompareRow(index) {
  const el = document.createElement("div");
  el.className = "compare-row";
  el.dataset.row = String(index);

  const checkWrap = document.createElement("label");
  checkWrap.className = "compare-check";
  const use = document.createElement("input");
  use.type = "checkbox";
  use.id = `compareUse${index}`;
  checkWrap.append(use);

  const country = document.createElement("select");
  country.className = "compare-country";
  country.id = `compareCountry${index}`;

  const comboRoot = document.createElement("div");
  comboRoot.className = "combobox compare-combo";

  const input = document.createElement("input");
  input.type = "text";
  input.id = `compareCity${index}`;
  input.className = "compare-city-input";
  input.setAttribute("role", "combobox");
  input.setAttribute("aria-autocomplete", "list");
  input.setAttribute("aria-expanded", "false");
  input.setAttribute("aria-controls", `compareCityList${index}`);
  input.setAttribute("aria-haspopup", "listbox");
  input.autocomplete = "off";
  input.spellcheck = false;

  const toggle = document.createElement("button");
  toggle.type = "button";
  toggle.className = "combo-toggle";
  toggle.id = `compareCityToggle${index}`;
  toggle.tabIndex = -1;
  toggle.textContent = "▾";

  const list = document.createElement("ul");
  list.className = "combo-list";
  list.id = `compareCityList${index}`;
  list.setAttribute("role", "listbox");
  list.hidden = true;

  comboRoot.append(input, toggle, list);

  const select = document.createElement("select");
  select.className = "compare-city-backing";
  select.hidden = true;
  select.tabIndex = -1;
  select.setAttribute("aria-hidden", "true");

  el.append(checkWrap, country, comboRoot, select);

  const row = {
    index,
    el,
    checkWrap,
    use,
    country,
    comboRoot,
    input,
    toggle,
    list,
    select,
    seq: 0,
    combo: null,
    loading: false,
    hasCities: false,
  };

  row.combo = createCombobox({
    root: comboRoot,
    input,
    toggle,
    list,
    select,
    getEmptyText: () => tr("No matching cities", AR.cityNoMatches),
    getMoreText: cityMoreMessage,
  });
  row.combo.setDisabled(true);

  country.addEventListener("change", () => handleCompareCountryChange(row));
  select.addEventListener("change", () => {
    invalidateCompareResults();
  });
  use.addEventListener("change", () => {
    invalidateCompareResults();
    if (row.use.checked && !row.hasCities) {
      row.use.checked = false;
      updateCompareButton();
    }
  });

  return row;
}

function setCompareRowUseEnabled(row, enabled) {
  row.use.disabled = !enabled;
  row.checkWrap.classList.toggle("is-disabled", !enabled);
  row.el.classList.toggle("is-unavailable", !enabled);
}

function populateCompareCountries() {
  if (!META) return;
  const choose = tr("Select country", AR.compareChooseCountry);
  for (const row of compareRows) {
    const current = row.country.value;
    row.country.innerHTML =
      `<option value="">${esc(choose)}</option>` +
      META.countries
        .map((country) => {
          const code = META.countryCodes && META.countryCodes[country];
          return `<option value="${esc(country)}">${esc(countryDisplay(country, code))}</option>`;
        })
        .join("");
    if (current && META.countries.includes(current)) row.country.value = current;
    else row.country.value = "";
  }
}

function refreshCompareRowsLanguage() {
  if (!compareRows.length) return;
  const sep = isRTL() ? " " : " ";
  for (const row of compareRows) {
    const n = row.index + 1;
    row.input.placeholder = tr("Search cities…", AR.citySearchPlaceholder);
    row.input.setAttribute("aria-label", `${tr("City", AR.compareCity)}${sep}${n}`);
    row.toggle.setAttribute("aria-label", tr("Show cities", AR.ariaShowCities));
    row.country.setAttribute("aria-label", `${tr("Country / territory", AR.compareCountry)}${sep}${n}`);
    row.use.setAttribute("aria-label", `${tr("Include this location", "تضمين هذا الموقع")}${sep}${n}`);
  }
  populateCompareCountries();
}

async function loadCompareRowCities(row, country, preselect, { check = true } = {}) {
  const seq = ++row.seq;
  row.loading = false;
  row.hasCities = false;
  // Clear the previous country's city and options synchronously so a stale
  // pairing can never be submitted while the new city list is loading.
  row.combo.close();
  row.combo.setOptions([], "", { allowEmpty: true });
  row.combo.setDisabled(true);
  setCompareRowUseEnabled(row, false);
  row.use.checked = !!country && check;
  updateCompareButton();
  if (!country) return false;

  row.loading = true;
  updateCompareButton();
  try {
    const cities = await fetchCities(country);
    if (seq !== row.seq || row.country.value !== country) return null;
    row.loading = false;
    if (!cities.length) {
      row.use.checked = false;
      setCompareRowUseEnabled(row, false);
      updateCompareButton();
      setCompareState({ type: "key", kind: "warn", key: "compareNoCities" });
      return false;
    }
    const chosen = preselect && cities.includes(preselect) ? preselect : "";
    row.combo.setOptions(cities, chosen, { allowEmpty: true });
    row.combo.setDisabled(false);
    row.hasCities = true;
    setCompareRowUseEnabled(row, true);
    row.use.checked = check;
    updateCompareButton();
    return true;
  } catch {
    if (seq !== row.seq || row.country.value !== country) return null;
    row.loading = false;
    row.use.checked = false;
    setCompareRowUseEnabled(row, false);
    updateCompareButton();
    setCompareState({ type: "key", kind: "error", key: "compareCitiesFailed" });
    return false;
  }
}

function handleCompareCountryChange(row) {
  const country = row.country.value;
  invalidateCompareResults();
  loadCompareRowCities(row, country, null, { check: true });
}

function initCompareRows() {
  if (!META || compareRows.length) return;
  const wrap = $("compareRows");
  if (!wrap) return;
  wrap.innerHTML = "";
  for (let i = 0; i < COMPARE_MAX_ROWS; i++) {
    const row = buildCompareRow(i);
    setCompareRowUseEnabled(row, false);
    compareRows.push(row);
    wrap.append(row.el);
  }

  // Populate each country <select> first so assigning a value below sticks.
  refreshCompareRowsLanguage();

  const initialCountry = $("countrySelect").value || META.defaults.country;
  const initialCity = $("citySelect").value || META.defaults.city;
  const first = compareRows[0];
  first.country.value = initialCountry;
  loadCompareRowCities(first, initialCountry, initialCity, { check: true });
}

function readCompareLocations() {
  const locations = [];
  for (const row of compareRows) {
    if (!row.use.checked) continue;
    locations.push({
      row,
      country: row.country.value,
      city: row.country.value ? row.combo.getValue() : "",
    });
  }
  return locations;
}

function compareSettingsPayload() {
  const form = readForm();
  return {
    method: form.method,
    date: form.date,
    travelMinutes: form.travelMinutes,
    sleepLatency: form.sleepLatency,
    sleepCycle: form.sleepCycle,
    maghrib: form.maghrib,
    isha: form.isha,
  };
}

function compareSignature() {
  return JSON.stringify({
    settings: compareSettingsPayload(),
    locations: readCompareLocations().map((l) => ({ country: l.country, city: l.city })),
  });
}

function validateCompare(locations) {
  if (compareHasLoadingRows()) {
    return { type: "key", kind: "warn", key: "compareLoadingCities" };
  }
  if (!locations.length) {
    return { type: "key", kind: "error", key: "compareNone" };
  }
  if (locations.some((l) => !l.country || !l.city)) {
    return { type: "key", kind: "error", key: "compareIncomplete" };
  }
  const seen = new Set();
  for (const loc of locations) {
    const key = `${loc.country}::${loc.city}`.toLowerCase();
    if (seen.has(key)) {
      return {
        type: "error",
        kind: "error",
        text: "Each comparison location must be unique.",
      };
    }
    seen.add(key);
  }
  return null;
}

function compareSettingsSnapshotHtml(payload) {
  if (!payload || !Number.isFinite(payload.travelMinutes)) return "";
  const settings = payload;
  const min = tr("min", AR.unitMin);
  const sep = isRTL() ? "، " : ", ";
  const dateText = formatPlanDate({ date: payload.date }) || "—";
  const methodText = methodName(payload.method, String(payload.method == null ? "" : payload.method));
  const routine = (label, detail) => {
    if (!detail) return "";
    const parts = [
      `${label} · ${placeName(detail.place)}: ${detail.minutes} ${min}`,
    ];
    if (detail.place === "Mosque") {
      parts.push(`${tr("Iqama", AR.iqamaLabel)}: ${detail.iqama} ${min}`);
    }
    return parts.join(sep);
  };
  const chips = [
    `${tr("Mosque travel", AR.mosqueTravel)}: ${settings.travelMinutes} ${min}`,
    `${tr("Fall asleep", AR.fallAsleep)}: ${settings.sleepLatency} ${min}`,
    `${tr("Sleep cycle", AR.cycleLabel)}: ${settings.sleepCycle} ${min}`,
    routine(tr("Maghrib", AR.maghrib), settings.maghrib),
    routine(tr("Isha", AR.isha), settings.isha),
  ].filter(Boolean);

  return `
    <div class="compare-context">
      <div class="compare-context-head">
        <span>${esc(dateText)}</span>
        <span class="compare-context-sep" aria-hidden="true">·</span>
        <span>${esc(methodText)}</span>
      </div>
      <div class="compare-context-chips">
        ${chips.map((chip) => `<span class="compare-chip">${esc(chip)}</span>`).join("")}
      </div>
    </div>`;
}

function renderCompareResults() {
  const box = $("compareResults");
  const section = $("compareSection");
  if (!box) return;
  if (!compareResults || !Array.isArray(compareResults.results) || !compareResults.results.length) {
    clearCompareResultsDom();
    return;
  }

  const results = compareResults.results;
  const okPlans = results.filter((r) => r && r.ok && r.plan).map((r) => r.plan);
  const failures = results.filter((r) => !r || !r.ok);

  let html = compareSettingsSnapshotHtml(compareResults.payload);
  if (failures.length) {
    html += `
      <div class="compare-errors" role="alert">
        <h3>${esc(tr("Some locations could not be loaded", "تعذر تحميل بعض المواقع"))}</h3>
        <ul>
          ${failures
            .map((failure) => {
              const label = locationLabel(failure.location || {});
              return `<li><strong>${esc(label)}</strong> — ${esc(
                translateError((failure && failure.error) || "")
              )}</li>`;
            })
            .join("")}
        </ul>
      </div>`;
  }

  if (okPlans.length) {
    const reference = okPlans[0];
    html += compareChartHtml(okPlans, reference);
    const columns = compareColumns();
    const groups = reference.models
      .map((refModel, modelIndex) => {
        const text = localizedModel(refModel, modelIndex, reference);
        const rowsHtml = okPlans
          .map((plan) => {
            const model = plan.models[modelIndex];
            if (!model) return "";
            return `
              <tr>
                <th scope="row" class="col-core">${esc(locationLabel(plan.location || {}))}</th>
                <td class="col-core">${esc(fmtTime(plan.core.maghrib))}</td>
                <td class="col-core">${esc(fmtTime(plan.core.isha))}</td>
                <td class="col-core">${esc(fmtTime(plan.core.fajr))}</td>
                <td class="col-core">${esc(fmtDur(plan.core.night))}</td>
                <td class="col-model">${esc(fmtDur(model.total_sleep))}</td>
                <td class="col-model">${esc(fmtDur(model.qiyam))}</td>
                <td class="col-model">${esc(fmtTime(model.wake))}</td>
                <td class="col-model">${esc(fmtTime(model.sleep_again))}</td>
                <td class="col-model">${esc(fmtDur(postIshaAwake(plan, model)))}</td>
              </tr>`;
          })
          .join("");

        return `
          <div class="compare-group" data-model-index="${modelIndex}">
            <h3 class="compare-group-title">
              <span class="model-index" aria-hidden="true">${modelIndex + 1}</span>
              <span>${esc(text.name)}</span>
            </h3>
            <div class="table-wrap" tabindex="0" role="region" aria-label="${esc(text.name)}">
              <table class="compare-table" aria-label="${esc(text.name)}">
                <thead>
                  <tr>
                    ${columns
                      .map(
                        ([en, ar, arOverride, kind]) =>
                          `<th scope="col" class="col-${kind}">${esc(
                            isRTL() ? arOverride || ar : en
                          )}</th>`
                      )
                      .join("")}
                  </tr>
                </thead>
                <tbody>${rowsHtml}</tbody>
              </table>
            </div>
          </div>`;
      })
      .join("");
    html += `<div class="compare-model-groups">${groups}</div>`;
  }

  box.innerHTML = html;
  if (okPlans.length) wireCompareChart(box, okPlans);
  const hint = $("compareScrollHint");
  if (hint) hint.hidden = okPlans.length === 0;
  if (section) section.classList.add("has-results");
}

async function runCompare() {
  if (!META || compareBusy) return;
  if (compareHasLoadingRows()) {
    setCompareState({ type: "key", kind: "warn", key: "compareLoadingCities" });
    return;
  }
  const locations = readCompareLocations();
  const validation = validateCompare(locations);
  if (validation) {
    compareResults = null;
    comparePendingSignature = null;
    clearCompareResultsDom();
    setCompareState(validation);
    updateCompareButton();
    return;
  }

  const seq = ++compareSeq;
  compareBusy = true;
  const payload = {
    ...compareSettingsPayload(),
    locations: locations.map((l) => ({ country: l.country, city: l.city })),
  };
  const signature = JSON.stringify({
    settings: compareSettingsPayload(),
    locations: locations.map((l) => ({ country: l.country, city: l.city })),
  });
  comparePendingSignature = signature;
  updateCompareButton();
  compareResults = null;
  clearCompareResultsDom();
  setCompareState({ type: "key", kind: "busy", key: "compareBusy" });

  try {
    const data = await apiJson(
      "/api/compare",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      },
      65000
    );
    if (seq !== compareSeq) return;
    const results = data && Array.isArray(data.results) ? data.results : [];
    if (!results.length) {
      throw new Error("Unexpected response from the local server. Please try again.");
    }
    compareResults = {
      date: data.date || payload.date,
      results,
      signature,
      payload,
    };
    renderCompareResults();
    const total = results.length;
    const okCount = results.filter((r) => r && r.ok).length;
    if (okCount === total) {
      setCompareState({
        type: "key",
        kind: "ok",
        key: "compareDone",
        vars: { count: okCount },
        retry: false,
      });
    } else {
      setCompareState({
        type: "key",
        kind: okCount > 0 ? "warn" : "error",
        key: "comparePartial",
        vars: { ok: okCount, total, failed: total - okCount },
        retry: total - okCount > 0,
      });
    }
  } catch (err) {
    if (seq !== compareSeq) return;
    compareResults = null;
    clearCompareResultsDom();
    setCompareState({
      type: "error",
      kind: "error",
      text: (err && err.message) || String(err),
      retry: true,
    });
  } finally {
    if (seq === compareSeq) {
      compareBusy = false;
      comparePendingSignature = null;
      updateCompareButton();
    }
  }
}

function compareRowMatches(row, country, city) {
  return (
    row.country.value === country &&
    row.hasCities &&
    !row.loading &&
    row.combo.getValue() === city
  );
}

async function useCurrentLocationInCompare() {
  if (!META || compareBusy) return;
  const country = $("countrySelect").value;
  const city = $("citySelect").value;
  const input = $("cityFilter");
  if (!country || !city || !input || input.disabled || input.value !== city) return;

  const existing = compareRows.find((row) => compareRowMatches(row, country, city));
  if (existing) {
    if (existing.use.checked) {
      setCompareState({ type: "key", kind: "ok", key: "compareCurrentExists" });
      return;
    }
    if (existing.use.disabled) return;
    invalidateCompareResults();
    existing.use.checked = true;
    updateCompareButton();
    setCompareState({ type: "key", kind: "ok", key: "compareCurrentAdded" });
    return;
  }

  const target = compareRows.find((row) => !row.country.value);
  if (!target) {
    setCompareState({ type: "key", kind: "warn", key: "compareCurrentFull" });
    return;
  }

  invalidateCompareResults();
  target.country.value = country;
  const added = await loadCompareRowCities(target, country, city, { check: true });
  if (added === true) {
    setCompareState({ type: "key", kind: "ok", key: "compareCurrentAdded" });
  }
}

// ---------------------------------------------------------------------------
// Export: offscreen PNG report and print/PDF
// ---------------------------------------------------------------------------

const PRINT_DPR = 2.5;
// A4 portrait (210mm) minus 10mm margins on each side, at 96 CSS px/inch.
const PRINT_CANVAS_WIDTH = 718;
const PRINT_CANVAS_HEIGHT = 176;
const printCanvasWidths = new Map();
let exportingPng = false;
let toastTimer = null;

function updateExportButtons() {
  const ready = !!(META || PLAN);
  const busyExport = exportingPng || monthlyExportingPng;
  const disabled = !ready || busyExport || monthlyBusy;
  const png = $("exportPngBtn");
  const pdf = $("exportPdfBtn");
  if (png) {
    png.disabled = disabled;
    png.classList.toggle("busy", busyExport);
    if (busyExport) png.setAttribute("aria-busy", "true");
    else png.removeAttribute("aria-busy");
  }
  if (pdf) pdf.disabled = disabled;
}

function showToast(message, kind = "ok") {
  const el = $("toast");
  if (!el) return;
  el.textContent = message;
  el.className = `toast ${kind}`;
  el.hidden = false;
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.hidden = true;
    toastTimer = null;
  }, 4000);
}

function roundRectPath(ctx, x, y, w, h, radius) {
  const r = Math.min(radius, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function drawPanel(ctx, x, y, w, h, fill = "#11161D", stroke = "#29323E", radius = 16) {
  roundRectPath(ctx, x, y, w, h, radius);
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1;
    ctx.stroke();
  }
}

function wrapCanvasText(ctx, text, maxWidth) {
  const words = String(text || "").split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const lines = [];
  let line = "";
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (!line || ctx.measureText(candidate).width <= maxWidth) {
      line = candidate;
    } else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function buildReportCanvas(plan) {
  const W = 1400;
  const SCALE = 2;
  const rtl = isRTL();
  const family = rtl
    ? "'Segoe UI', Tahoma, 'Noto Naskh Arabic', system-ui, sans-serif"
    : "'Segoe UI', system-ui, sans-serif";
  const outer = 56;
  const innerW = W - outer * 2;
  const cardPad = 26;
  const contentW = innerW - cardPad * 2;
  const cardGap = 18;

  // A tiny offscreen context is used purely for text measurement.
  const measureCanvas = document.createElement("canvas");
  const mctx = measureCanvas.getContext("2d");

  const eyebrow = tr("Prophet Dawud Sleep", AR.brand || "نوم النبي داود");
  const location = locationLabel(plan.location || {});
  const titleText = location;
  const dateText = formatPlanDate(plan);
  const methodText = methodName(plan.location.method, plan.location.methodName);
  const metaText = `${dateText} · ${methodText}`;
  const s = plan.settings;
  const settingsText = tr(
    `Maghrib ${s.maghrib.minutes} min (${s.maghrib.place}) · Isha ${s.isha.minutes} min (${s.isha.place}) · Travel ${s.travelMinutes} min · Fall asleep ${s.sleepLatency} min · Cycle ${s.sleepCycle} min`,
    `المغرب ${s.maghrib.minutes} د (${placeName(s.maghrib.place)}) · العشاء ${s.isha.minutes} د (${placeName(s.isha.place)}) · الانتقال ${s.travelMinutes} د · الدخول في النوم ${s.sleepLatency} د · الدورة ${s.sleepCycle} د`
  );

  mctx.font = `700 40px ${family}`;
  const titleLines = wrapCanvasText(mctx, titleText, innerW);
  mctx.font = `600 21px ${family}`;
  const metaLines = wrapCanvasText(mctx, metaText, innerW);
  mctx.font = `400 16px ${family}`;
  const settingsLines = wrapCanvasText(mctx, settingsText, innerW);

  const headerH =
    30 + 10 + titleLines.length * 50 + (metaLines.length ? 12 + metaLines.length * 30 : 0) +
    (settingsLines.length ? 8 + settingsLines.length * 24 : 0) + 26;

  const glance = glanceCards(plan);
  const glanceCols = 3;
  const glanceGap = 16;
  const glanceCardW = (innerW - glanceGap * (glanceCols - 1)) / glanceCols;
  const glanceCardH = 118;
  const glanceRows = Math.ceil(glance.length / glanceCols);
  const glanceHeadingH = 42 + glanceRows * glanceCardH + (glanceRows - 1) * glanceGap + 30;

  const prayerH = 96 + 26;
  const prayerItems = plan.prayers || [];

  // Legend flow lines.
  mctx.font = `400 15px ${family}`;
  const legendItems = [
    [KIND_COLOR.sleep, tr("Sleep", AR.kindSleep)],
    [KIND_COLOR.prayer, tr("Prayer / Qiyam", AR.kindPrayer)],
    [KIND_COLOR.awake, tr("Awake", AR.kindAwake)],
    [KIND_COLOR.travel, tr("Travel", AR.kindTravel)],
    [KIND_COLOR.wait, tr("Wait for iqama", AR.kindWait)],
    [KIND_COLOR.cycle, tr("Sleep cycle", AR.kindCycle)],
  ];
  const legendPad = 18;
  const legendMaxW = innerW - legendPad * 2;
  const legendLineH = 30;
  const legendLines = [[]];
  let legendLineW = 0;
  for (const [color, label] of legendItems) {
    const itemW = 22 + mctx.measureText(label).width + 26;
    if (legendLineW > 0 && legendLineW + itemW > legendMaxW) {
      legendLines.push([]);
      legendLineW = 0;
    }
    legendLines[legendLines.length - 1].push({ color, label, width: itemW });
    legendLineW += itemW;
  }
  const legendH = legendPad * 2 + legendLines.length * legendLineH + 20;

  const timelineH = 156;
  const metricsH = 58;
  const modelLayouts = plan.models.map((model, index) => {
    const text = localizedModel(model, index, plan);
    mctx.font = `700 24px ${family}`;
    const nameLines = wrapCanvasText(mctx, text.name, contentW - 54);
    mctx.font = `400 16.5px ${family}`;
    const descLines = wrapCanvasText(mctx, text.description, contentW);
    const noteFull = text.note
      ? `${tr("Note", "ملاحظة")}: ${text.note}`
      : "";
    mctx.font = `400 15.5px ${family}`;
    const noteLines = noteFull ? wrapCanvasText(mctx, noteFull, contentW - 18) : [];
    const descH = descLines.length * 25;
    const noteH = noteLines.length ? 14 + noteLines.length * 22 : 0;
    const height =
      cardPad + nameLines.length * 32 + 8 + descH + 14 + timelineH + 14 + metricsH + noteH + cardPad;
    return { text, nameLines, descLines, noteLines, height };
  });
  const modelsTotalH =
    46 + modelLayouts.reduce((sum, item) => sum + item.height, 0) + (modelLayouts.length - 1) * cardGap + 30;
  const footerH = 62;

  const H = Math.ceil(outer + headerH + glanceHeadingH + prayerH + legendH + modelsTotalH + footerH + outer);

  const canvas = document.createElement("canvas");
  canvas.width = Math.round(W * SCALE);
  canvas.height = Math.round(H * SCALE);
  const ctx = canvas.getContext("2d");
  ctx.setTransform(SCALE, 0, 0, SCALE, 0, 0);
  if ("direction" in ctx) ctx.direction = rtl ? "rtl" : "ltr";

  // Background
  ctx.fillStyle = "#0A0D11";
  ctx.fillRect(0, 0, W, H);
  const grad = ctx.createRadialGradient(W * 0.2, 0, 0, W * 0.2, 0, W * 0.75);
  grad.addColorStop(0, "rgba(217, 197, 143, 0.07)");
  grad.addColorStop(1, "rgba(217, 197, 143, 0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, Math.min(H, 700));

  const align = rtl ? "right" : "left";
  const anchorX = rtl ? W - outer : outer;

  let y = outer;
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = align;

  // Header
  ctx.fillStyle = "#D9C58F";
  ctx.font = `700 20px ${family}`;
  ctx.fillText(eyebrow, anchorX, y + 20);
  y += 30 + 10;

  ctx.fillStyle = "#F4F6F8";
  ctx.font = `700 40px ${family}`;
  for (const line of titleLines) {
    ctx.fillText(line, anchorX, y + 40);
    y += 50;
  }
  if (metaLines.length) {
    y += 12;
    ctx.fillStyle = "#C7CFD9";
    ctx.font = `600 21px ${family}`;
    for (const line of metaLines) {
      ctx.fillText(line, anchorX, y + 22);
      y += 30;
    }
  }
  if (settingsLines.length) {
    y += 8;
    ctx.fillStyle = "#8F99A6";
    ctx.font = `400 16px ${family}`;
    for (const line of settingsLines) {
      ctx.fillText(line, anchorX, y + 17);
      y += 24;
    }
  }
  y += 26;

  // Glance cards
  ctx.fillStyle = "#F4F6F8";
  ctx.font = `700 24px ${family}`;
  ctx.fillText(tr("Night at a glance", AR.glanceHeading || "الليلة في لمحة"), anchorX, y + 24);
  y += 42;

  glance.forEach((card, i) => {
    const col = i % glanceCols;
    const row = Math.floor(i / glanceCols);
    const x = rtl
      ? outer + innerW - (col + 1) * glanceCardW - col * glanceGap
      : outer + col * (glanceCardW + glanceGap);
    const cy = y + row * (glanceCardH + glanceGap);
    drawPanel(ctx, x, cy, glanceCardW, glanceCardH, "#171D25", card.highlight ? "#D9C58F" : "#29323E", 14);
    const tx = rtl ? x + glanceCardW - 18 : x + 18;
    ctx.textAlign = align;
    ctx.fillStyle = "#98A2AF";
    ctx.font = `400 15px ${family}`;
    ctx.fillText(card.label, tx, cy + 30, glanceCardW - 36);
    ctx.fillStyle = card.highlight ? "#D9C58F" : "#F4F6F8";
    ctx.font = `700 25px ${family}`;
    ctx.fillText(card.value, tx, cy + 62, glanceCardW - 36);
    ctx.fillStyle = "#8F99A6";
    ctx.font = `400 13.5px ${family}`;
    ctx.fillText(card.sub, tx, cy + 88, glanceCardW - 36);
  });
  y += glanceRows * glanceCardH + (glanceRows - 1) * glanceGap + 30;

  // Prayer strip
  drawPanel(ctx, outer, y, innerW, 96, "#11161D", "#29323E", 14);
  const cellW = (innerW - 24) / Math.max(prayerItems.length, 1);
  prayerItems.forEach((p, i) => {
    const col = rtl ? prayerItems.length - 1 - i : i;
    const cx = outer + 12 + col * cellW;
    const cxAnchor = rtl ? cx + cellW - 14 : cx + 14;
    ctx.textAlign = align;
    ctx.fillStyle = "#98A2AF";
    ctx.font = `400 13.5px ${family}`;
    ctx.fillText(prayerLabel(p.key, p.label), cxAnchor, y + 34, cellW - 20);
    ctx.fillStyle = "#F4F6F8";
    ctx.font = `700 21px ${family}`;
    ctx.fillText(p.at !== null ? fmtTime(p.at) : "—", cxAnchor, y + 68, cellW - 20);
    if (i > 0) {
      ctx.strokeStyle = "rgba(255,255,255,0.06)";
      ctx.beginPath();
      ctx.moveTo(cx, y + 16);
      ctx.lineTo(cx, y + 80);
      ctx.stroke();
    }
  });
  y += prayerH;

  // Legend
  const legendY = y;
  const legendHeight = legendPad * 2 + legendLines.length * legendLineH;
  drawPanel(ctx, outer, legendY, innerW, legendHeight, "#11161D", "#29323E", 14);
  mctx.font = `400 15px ${family}`;
  legendLines.forEach((lineItems, lineIndex) => {
    let cursorX = rtl ? outer + innerW - legendPad : outer + legendPad;
    const lineY = legendY + legendPad + lineIndex * legendLineH + 19;
    for (const item of lineItems) {
      if (rtl) {
        const labelW = item.width - 48;
        ctx.fillStyle = "#D7DDE5";
        ctx.textAlign = "right";
        ctx.font = `400 15px ${family}`;
        ctx.fillText(item.label, cursorX, lineY);
        const dotX = cursorX - labelW - 14;
        ctx.fillStyle = item.color;
        ctx.beginPath();
        ctx.arc(dotX, lineY - 5, 6, 0, Math.PI * 2);
        ctx.fill();
        cursorX -= item.width;
      } else {
        ctx.fillStyle = item.color;
        ctx.beginPath();
        ctx.arc(cursorX + 6, lineY - 5, 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#D7DDE5";
        ctx.textAlign = "left";
        ctx.font = `400 15px ${family}`;
        ctx.fillText(item.label, cursorX + 20, lineY);
        cursorX += item.width;
      }
    }
  });
  y += legendH;

  // Models
  ctx.textAlign = align;
  ctx.fillStyle = "#F4F6F8";
  ctx.font = `700 24px ${family}`;
  ctx.fillText(tr("The seven models", AR.modelsHeading || "النماذج السبعة"), anchorX, y + 24);
  y += 46;

  plan.models.forEach((model, index) => {
    const layout = modelLayouts[index];
    const cardX = outer;
    const cardY = y;
    drawPanel(ctx, cardX, cardY, innerW, layout.height, "#11161D", "#29323E", 16);

    const leftX = cardX + cardPad;
    const rightX = cardX + innerW - cardPad;
    const tx = rtl ? rightX : leftX;
    let cy = cardY + cardPad;

    // Title with number badge
    const badge = 34;
    const badgeX = rtl ? rightX - badge : leftX;
    roundRectPath(ctx, badgeX, cy, badge, badge, 10);
    ctx.fillStyle = "rgba(217, 197, 143, 0.12)";
    ctx.fill();
    ctx.strokeStyle = "rgba(217, 197, 143, 0.35)";
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = "#D9C58F";
    ctx.font = `700 17px ${family}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(String(index + 1), badgeX + badge / 2, cy + badge / 2 + 1);

    ctx.textBaseline = "alphabetic";
    ctx.textAlign = align;
    ctx.fillStyle = "#F4F6F8";
    ctx.font = `700 24px ${family}`;
    const titleX = rtl ? rightX - badge - 14 : leftX + badge + 14;
    layout.nameLines.forEach((line, i) => {
      ctx.fillText(line, titleX, cy + 25 + i * 32);
    });
    cy += layout.nameLines.length * 32 + 8;

    ctx.fillStyle = "#A7B1BE";
    ctx.font = `400 16.5px ${family}`;
    for (const line of layout.descLines) {
      ctx.fillText(line, tx, cy + 19);
      cy += 25;
    }
    cy += 14;

    // Timeline (always drawn left-to-right)
    ctx.save();
    ctx.translate(leftX, cy);
    ctx.beginPath();
    ctx.rect(0, 0, contentW, timelineH);
    ctx.clip();
    paintTimeline(ctx, contentW, timelineH, plan, model, { labels: true });
    ctx.restore();
    cy += timelineH + 14;

    // Metrics row
    const metrics = [
      [tr("Sleep", "نوم"), fmtDur(model.total_sleep)],
      [tr("Qiyam", "قيام"), fmtDur(model.qiyam)],
      [tr("Wake", "الاستيقاظ"), fmtTime(model.wake)],
      [tr("Sleep again", "النوم مجددًا"), fmtTime(model.sleep_again)],
    ];
    const metricW = contentW / metrics.length;
    metrics.forEach(([label, value], i) => {
      const col = rtl ? metrics.length - 1 - i : i;
      const mx = leftX + col * metricW;
      const mxAnchor = rtl ? mx + metricW - 10 : mx + 10;
      ctx.textAlign = align;
      ctx.fillStyle = "#98A2AF";
      ctx.font = `400 13.5px ${family}`;
      ctx.fillText(label, mxAnchor, cy + 17);
      ctx.fillStyle = "#F4F6F8";
      ctx.font = `700 19px ${family}`;
      ctx.fillText(value, mxAnchor, cy + 43, metricW - 20);
    });
    cy += metricsH;

    if (layout.noteLines.length) {
      cy += 14;
      // subtle accent bar on the leading edge
      ctx.fillStyle = "rgba(217, 197, 143, 0.55)";
      const barX = rtl ? rightX - 3 : leftX;
      ctx.fillRect(barX, cy - 2, 3, layout.noteLines.length * 22 + 4);
      ctx.fillStyle = "#AEB8C5";
      ctx.font = `400 15.5px ${family}`;
      ctx.textAlign = align;
      const noteX = rtl ? rightX - 16 : leftX + 16;
      layout.noteLines.forEach((line, i) => {
        ctx.fillText(line, noteX, cy + 16 + i * 22);
      });
    }

    y += layout.height + cardGap;
  });

  y += 30 - cardGap + 6;

  // Footer
  ctx.textAlign = "center";
  ctx.fillStyle = "#7E8895";
  ctx.font = `400 15px ${family}`;
  const footer = tr(
    "Generated by Prophet Dawud Sleep",
    AR.printGeneratedBy || "أُنشئ بواسطة نوم النبي داود"
  );
  ctx.fillText(footer, W / 2, y + 18);
  ctx.textAlign = align;

  return canvas;
}

function canvasToBlob(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("PNG export failed."));
    }, "image/png");
  });
}

function slugPart(value) {
  return (
    String(value || "")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9\u0600-\u06FF]+/gi, "-")
      .replace(/^-+|-+$/g, "") || "report"
  );
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

async function exportPng() {
  if (!PLAN || exportingPng) return;
  exportingPng = true;
  updateExportButtons();
  try {
    const canvas = buildReportCanvas(PLAN);
    const blob = await canvasToBlob(canvas);
    const filename = `prophet-dawud-sleep-${slugPart(PLAN.location.city)}-${slugPart(PLAN.date || todayISO())}.png`;
    downloadBlob(blob, filename);
    showToast(tr("PNG image downloaded.", AR.exportPngDone), "ok");
  } catch (err) {
    console.error("[export]", err);
    showToast(tr("Could not create the image. Please try again.", AR.exportFailed), "error");
  } finally {
    exportingPng = false;
    updateExportButtons();
  }
}

function buildPrintHeader() {
  const el = $("printHeader");
  if (!el || !PLAN) return;
  const plan = PLAN;
  const sep = isRTL() ? "، " : ", ";
  const loc = `${plan.location.city}${sep}${countryDisplay(plan.location.country, plan.location.countryCode)}`;
  el.innerHTML = `
    <div class="print-title">${esc(tr("Prophet Dawud Sleep", "نوم النبي داود"))}</div>
    <div class="print-meta">
      <strong>${esc(loc)}</strong>
      <span>${esc(formatPlanDate(plan))}</span>
      <span>${esc(methodName(plan.location.method, plan.location.methodName))}</span>
    </div>`;
}

function setPrintCanvasWidths(active) {
  if (active) {
    for (const { canvas } of renderMap.values()) {
      if (!canvas.isConnected) continue;
      if (!printCanvasWidths.has(canvas)) printCanvasWidths.set(canvas, canvas.style.width);
      canvas.style.width = `${PRINT_CANVAS_WIDTH}px`;
    }
    return;
  }
  for (const [canvas, width] of printCanvasWidths) {
    if (canvas.isConnected) canvas.style.width = width;
  }
  printCanvasWidths.clear();
}

function preparePrint() {
  if (!PLAN) return;
  buildPrintHeader();
  hideTooltip();
  // Draw crisp, page-width timelines regardless of the on-screen zoom, then
  // restore each card's zoom once printing finishes. Passing explicit print
  // dimensions keeps the backing store correct even if layout is deferred.
  setPrintCanvasWidths(true);
  drawRegistered(PRINT_DPR, { width: PRINT_CANVAS_WIDTH, height: PRINT_CANVAS_HEIGHT });
}

function exportPdf() {
  if (!PLAN || exportingPng) return;
  preparePrint();
  window.print();
}

function restoreAfterPrint() {
  setPrintCanvasWidths(false);
  buildPrintHeader();
  drawRegistered();
  scheduleTimelineRedraw();
}

// ---------------------------------------------------------------------------
// Monthly report: cache, preview, PNG export and print/PDF
// ---------------------------------------------------------------------------

const MONTHLY_FALLBACK_MODEL_NAMES = [
  "Exact Hadith Fractions",
  "Sleep After Isha",
  "Post-Isha Fraction Plan",
  "Prayer-Routine Recovery",
  "Maghrib-to-Isha Qiyam Credit",
  "Sleep Cycle Plan",
  "Night After Isha Prayer (Isha End → Fajr)",
];

const MONTHLY_EN = {
  exportMonthLabel: "Month",
  exportModelLabel: "Model",
  monthlyHeading: "Monthly report",
  monthlyIntro:
    "Choose a month and model above, then export PNG or print/PDF. Select a month to preview the report here.",
  monthlyBusy: "Loading the monthly report…",
  monthlyDone: "Monthly report ready for {count} nights.",
  monthlyPartial: "Loaded {ok} of {total} nights; {failed} could not be loaded.",
  monthlyNightsAnalyzed: "Nights analyzed",
  monthlyAvgSleep: "Average sleep",
  monthlyTotalSleep: "Total sleep",
  monthlyAvgQiyam: "Average Qiyam",
  monthlyTotalQiyam: "Total Qiyam",
  monthlyAvgAwake: "Average awake after Isha",
  monthlyWarningTitle: "Some nights could not be loaded",
  monthlyChartTitle: "Total sleep by night",
  monthlyChartSub: "{model} — total sleep each night",
  monthlyChartEmpty: "No successful nights to chart.",
  monthlyDailyHeading: "Daily schedule",
  monthlyDate: "Date",
  monthlyFailedNight: "Could not load this night",
  monthlyFootNote: "Monthly totals use the current location, method and sleep settings.",
  monthlyPngDone: "Monthly PNG report downloaded.",
  monthlyPdfPreparing: "Monthly report prepared for printing.",
};

let monthlyCache = new Map();
let monthlyBusy = false;
let monthlyAbort = null;
let monthlySeq = 0;
let monthlyRetryAction = null;
let monthlyLastSignature = null;
let monthlyReport = null;
let monthlyReportSignature = null;
let monthlyStatusState = null;
let monthlyExportingPng = false;
let monthlyPrintReport = null;
let monthlyPrintModelIndex = 0;
let printMode = "legacy";

function monthlyText(key, vars) {
  let text = isRTL()
    ? AR[key] != null
      ? AR[key]
      : MONTHLY_EN[key] || ""
    : MONTHLY_EN[key] || "";
  if (vars) {
    for (const [name, value] of Object.entries(vars)) {
      text = text.replace(new RegExp(`\\{${name}\\}`, "g"), String(value));
    }
  }
  return text;
}

function parseMonthValue(value) {
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(String(value || "").trim());
  if (!match) return null;
  const year = Number(match[1]);
  if (year < 1000 || year > 9999) return null;
  return { text: `${match[1]}-${match[2]}`, year, month: Number(match[2]) };
}

function formatMonthLabel(value) {
  const parsed = parseMonthValue(value);
  if (!parsed) return String(value || "—");
  const d = new Date(parsed.year, parsed.month - 1, 1);
  try {
    return new Intl.DateTimeFormat(isRTL() ? "ar-EG-u-nu-latn" : "en-US", {
      month: "long",
      year: "numeric",
    }).format(d);
  } catch {
    return parsed.text;
  }
}

function formatMonthlyDay(dateText, opts = {}) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateText || ""));
  if (!match) return String(dateText || "—");
  const d = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  const options = { day: "numeric", month: "short" };
  if (opts.weekday !== false) options.weekday = opts.weekday || "short";
  if (opts.year) options.year = "numeric";
  try {
    return new Intl.DateTimeFormat(isRTL() ? "ar-EG-u-nu-latn" : "en-US", options).format(d);
  } catch {
    return dateText;
  }
}

function formatMonthlyDayNumber(dateText) {
  const match = /^\d{4}-\d{2}-(\d{2})$/.exec(String(dateText || ""));
  return match ? String(Number(match[1])) : "";
}

function monthlyFallbackModel(index) {
  const name = MONTHLY_FALLBACK_MODEL_NAMES[index] || `Model ${index + 1}`;
  return { name: `${index + 1}. ${name}`, description: "", note: "" };
}

function monthlyPlanForReport(report) {
  if (!report || !Array.isArray(report.days)) return null;
  for (const day of report.days) {
    if (day && day.ok && day.plan && Array.isArray(day.plan.models)) return day.plan;
  }
  return null;
}

function monthlyModelDisplay(index, report = null, withNumber = true) {
  const plan = monthlyPlanForReport(report) || PLAN || null;
  const model = (plan && plan.models && plan.models[index]) || monthlyFallbackModel(index);
  let loc;
  try {
    loc = localizedModel(model, index, plan);
  } catch {
    loc = {
      name: isRTL() ? AR_MODEL_NAMES[index] || model.name : model.name.replace(/^\d+\.\s*/, ""),
      description: "",
      note: "",
    };
  }
  const bare = String(loc.name || model.name || "").replace(/^\d+\.\s*/, "");
  return { ...loc, name: bare, label: withNumber ? `${index + 1}. ${bare}` : bare, model };
}

function refreshMonthlyModelOptions() {
  const select = $("exportModel");
  if (!select) return;
  const previous = select.value;
  let html = "";
  for (let i = 0; i < 7; i += 1) {
    const info = monthlyModelDisplay(i, monthlyReport, true);
    html += `<option value="${i}">${esc(info.label)}</option>`;
  }
  select.innerHTML = html;
  if (previous && Array.from(select.options).some((option) => option.value === previous)) {
    select.value = previous;
  } else if (!select.value) {
    select.value = "0";
  }
}

function syncMonthlyMonthDefault() {
  const input = $("exportMonth");
  if (!input || parseMonthValue(input.value)) return;
  const dateValue = ($("dateInput") && $("dateInput").value) || todayISO();
  const monthValue = String(dateValue).slice(0, 7);
  input.value = parseMonthValue(monthValue) ? monthValue : todayISO().slice(0, 7);
}

function getMonthlyModelIndex() {
  const select = $("exportModel");
  const parsed = select ? Number(select.value) : 0;
  if (!Number.isInteger(parsed) || parsed < 0 || parsed > 6) return 0;
  return parsed;
}

function monthlySelection() {
  const form = readForm();
  const monthInput = $("exportMonth");
  return {
    month: monthInput ? String(monthInput.value || "").trim() : "",
    country: form.country,
    city: form.city,
    method: form.method,
    travelMinutes: form.travelMinutes,
    sleepLatency: form.sleepLatency,
    sleepCycle: form.sleepCycle,
    maghrib: { ...form.maghrib },
    isha: { ...form.isha },
  };
}

function monthlyPayload(selection) {
  return {
    month: selection.month,
    country: selection.country,
    city: selection.city,
    method: selection.method,
    travelMinutes: selection.travelMinutes,
    sleepLatency: selection.sleepLatency,
    sleepCycle: selection.sleepCycle,
    maghrib: { ...selection.maghrib },
    isha: { ...selection.isha },
  };
}

function monthlySignature(selection = monthlySelection()) {
  return JSON.stringify(selection);
}

function validateMonthlySelection(selection) {
  if (!parseMonthValue(selection.month)) {
    return { type: "error", kind: "error", text: "Month must be in YYYY-MM format." };
  }
  if (!selection.country || !selection.city) {
    return { type: "error", kind: "error", text: "Choose both a country and a city." };
  }
  return null;
}

function monthlyStats(report) {
  const days = Array.isArray(report && report.days) ? report.days : [];
  const okDays = [];
  const failedDays = [];
  for (const day of days) {
    if (day && day.ok && day.plan && Array.isArray(day.plan.models)) okDays.push(day);
    else failedDays.push(day || { date: "", ok: false, error: "" });
  }
  return {
    days,
    okDays,
    failedDays,
    total: days.length,
    okCount: okDays.length,
    failedCount: failedDays.length,
  };
}

function monthlySummary(report, modelIndex) {
  const stats = monthlyStats(report);
  let count = 0;
  let totalSleep = 0;
  let totalQiyam = 0;
  let totalAwake = 0;
  let minSleep = null;
  let maxSleep = 0;
  const points = [];
  for (const day of stats.days) {
    const plan = day && day.ok && day.plan ? day.plan : null;
    const model = plan && Array.isArray(plan.models) ? plan.models[modelIndex] : null;
    const date = (day && day.date) || (plan && plan.date) || "";
    if (!model || !plan.core) {
      points.push({ date, ok: false, ms: null, error: (day && day.error) || "" });
      continue;
    }
    const sleep = Math.max(0, Number(model.total_sleep) || 0);
    const qiyam = Math.max(0, Number(model.qiyam) || 0);
    const awake = Math.max(0, postIshaAwake(plan, model) || 0);
    count += 1;
    totalSleep += sleep;
    totalQiyam += qiyam;
    totalAwake += awake;
    if (minSleep === null || sleep < minSleep) minSleep = sleep;
    if (sleep > maxSleep) maxSleep = sleep;
    points.push({
      date,
      ok: true,
      ms: sleep,
      qiyam,
      awake,
      model,
      maghrib: plan.core.maghrib,
      isha: plan.core.isha,
      fajr: plan.core.fajr,
      wake: model.wake,
      sleep_again: model.sleep_again,
    });
  }
  return {
    p: points,
    points,
    count,
    okCount: stats.okCount,
    failedCount: stats.failedCount,
    failedDays: stats.failedDays,
    totalDays: stats.total,
    totalSleep,
    avgSleep: count ? totalSleep / count : 0,
    totalQiyam,
    avgQiyam: count ? totalQiyam / count : 0,
    totalAwake,
    avgAwake: count ? totalAwake / count : 0,
    minSleep: minSleep === null ? 0 : minSleep,
    maxSleep,
  };
}

function monthlyContextChips(report) {
  const settings = report && report.settings;
  if (!settings || !Number.isFinite(Number(settings.travelMinutes))) return [];
  const min = tr("min", AR.unitMin);
  const sep = isRTL() ? "، " : ", ";
  const routine = (label, detail) => {
    if (!detail) return "";
    const parts = [`${label} · ${placeName(detail.place)}: ${detail.minutes} ${min}`];
    if (detail.place === "Mosque") {
      parts.push(`${tr("Iqama", AR.iqamaLabel)}: ${detail.iqama} ${min}`);
    }
    return parts.join(sep);
  };
  return [
    `${tr("Mosque travel", AR.mosqueTravel)}: ${settings.travelMinutes} ${min}`,
    `${tr("Fall asleep", AR.fallAsleep)}: ${settings.sleepLatency} ${min}`,
    `${tr("Sleep cycle", AR.cycleLabel)}: ${settings.sleepCycle} ${min}`,
    routine(tr("Maghrib", AR.maghrib), settings.maghrib),
    routine(tr("Isha", AR.isha), settings.isha),
  ].filter(Boolean);
}

function monthlyContextHtml(report) {
  const loc = locationLabel(report.location || {});
  const monthText = formatMonthLabel(report.month);
  const methodText = methodName(
    report.location && report.location.method,
    report.location && report.location.methodName
  );
  const chips = monthlyContextChips(report);
  return `
    <div class="compare-context monthly-context">
      <div class="compare-context-head">
        <strong>${esc(monthText)}</strong>
        <span class="compare-context-sep" aria-hidden="true">·</span>
        <span>${esc(loc)}</span>
        <span class="compare-context-sep" aria-hidden="true">·</span>
        <span>${esc(methodText || "—")}</span>
      </div>
      <div class="compare-context-chips">
        ${chips.map((chip) => `<span class="compare-chip">${esc(chip)}</span>`).join("")}
      </div>
    </div>`;
}

function monthlyChartSvg(report, modelIndex, idPrefix = "monthlyPreview") {
  const summary = monthlySummary(report, modelIndex);
  const points = summary.points;
  const okValues = points.filter((p) => p.ok).map((p) => p.ms);
  if (!okValues.length) {
    return `<p class="monthly-chart-empty">${esc(monthlyText("monthlyChartEmpty"))}</p>`;
  }

  const W = 900;
  const H = 260;
  const rtl = isRTL();
  const plotTop = 20;
  const plotBottom = 204;
  const plotLeft = rtl ? 28 : 68;
  const plotRight = rtl ? W - 68 : W - 28;
  const plotW = Math.max(1, plotRight - plotLeft);
  const plotH = plotBottom - plotTop;
  const maxSleep = Math.max(...okValues);
  const topHours = Math.max(4, Math.ceil(maxSleep / 3600000 / 2) * 2);
  const topMs = topHours * 3600000;
  const yAt = (ms) => plotBottom - (Math.max(0, Math.min(topMs, ms)) / topMs) * plotH;
  const n = Math.max(points.length, 1);
  const xAt = (index) => {
    const t = n > 1 ? index / (n - 1) : 0.5;
    return rtl ? plotRight - t * plotW : plotLeft + t * plotW;
  };

  const gridLines = [];
  for (let i = 0; i <= 4; i += 1) {
    const value = (topMs * i) / 4;
    const y = yAt(value);
    const labelX = rtl ? plotRight + 8 : plotLeft - 8;
    const labelAnchor = rtl ? "start" : "end";
    gridLines.push(
      `<line class="monthly-chart-grid-line" x1="${plotLeft.toFixed(1)}" y1="${y.toFixed(1)}" x2="${plotRight.toFixed(1)}" y2="${y.toFixed(1)}"/>` +
        `<text class="monthly-chart-axis" x="${labelX.toFixed(1)}" y="${(y + 4).toFixed(1)}" text-anchor="${labelAnchor}">${esc(fmtDur(value))}</text>`
    );
  }

  const missingLines = [];
  points.forEach((point, index) => {
    if (point.ok) return;
    const x = xAt(index);
    missingLines.push(
      `<line class="monthly-chart-missing" x1="${x.toFixed(1)}" y1="${plotTop}" x2="${x.toFixed(1)}" y2="${plotBottom}"/>`
    );
  });

  const segments = [];
  let current = [];
  for (const point of points) {
    if (point.ok) {
      current.push(point);
    } else if (current.length) {
      segments.push(current);
      current = [];
    }
  }
  if (current.length) segments.push(current);

  const linePaths = [];
  const areaPaths = [];
  const dots = [];
  points.forEach((point, index) => {
    if (!point.ok) return;
    const x = xAt(index);
    const y = yAt(point.ms);
    dots.push(`<circle class="monthly-chart-dot" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3.3"/>`);
  });

  // Build paths with the original indices so gaps stay gaps.
  for (const segment of segments) {
    const coords = [];
    for (const point of segment) {
      const index = points.indexOf(point);
      coords.push([xAt(index), yAt(point.ms)]);
    }
    if (!coords.length) continue;
    const lineD = coords
      .map(([x, y], index) => `${index === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`)
      .join(" ");
    linePaths.push(`<path class="monthly-chart-line" d="${lineD}"/>`);
    if (coords.length > 1) {
      const areaD =
        `${lineD} L${coords[coords.length - 1][0].toFixed(1)} ${plotBottom} ` +
        `L${coords[0][0].toFixed(1)} ${plotBottom} Z`;
      areaPaths.push(`<path class="monthly-chart-area" d="${areaD}"/>`);
    }
  }

  const labelIndexes = Array.from(
    new Set([0, Math.floor((n - 1) * 0.25), Math.floor((n - 1) * 0.5), Math.floor((n - 1) * 0.75), n - 1])
  ).filter((index) => index >= 0 && index < points.length);
  const xLabels = labelIndexes
    .map((index) => {
      const text = formatMonthlyDayNumber(points[index].date);
      return `<text class="monthly-chart-axis" x="${xAt(index).toFixed(1)}" y="${plotBottom + 24}" text-anchor="middle">${esc(text)}</text>`;
    })
    .join("");

  const title = monthlyText("monthlyChartTitle");
  const modelInfo = monthlyModelDisplay(modelIndex, report, false);
  const desc = monthlyText("monthlyChartSub", { model: modelInfo.name });
  return `
    <svg class="monthly-chart" viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="${idPrefix}Title ${idPrefix}Desc">
      <title id="${idPrefix}Title">${esc(title)}</title>
      <desc id="${idPrefix}Desc">${esc(desc)}</desc>
      <g class="monthly-chart-grid">${gridLines.join("")}</g>
      <g class="monthly-chart-missing-lines">${missingLines.join("")}</g>
      <g class="monthly-chart-areas">${areaPaths.join("")}</g>
      <g class="monthly-chart-lines">${linePaths.join("")}</g>
      <g class="monthly-chart-dots">${dots.join("")}</g>
      <g class="monthly-chart-labels">${xLabels}</g>
    </svg>`;
}

function monthlyReportHtml(report, modelIndex, opts = {}) {
  const print = !!opts.print;
  const stats = monthlyStats(report);
  const summary = monthlySummary(report, modelIndex);
  const modelInfo = monthlyModelDisplay(modelIndex, report, false);
  const modelLabel = monthlyModelDisplay(modelIndex, report, true).label;
  const monthLabel = formatMonthLabel(report.month);
  const loc = locationLabel(report.location || {});
  const methodText = methodName(
    report.location && report.location.method,
    report.location && report.location.methodName
  );

  const summaryCards = [
    {
      label: monthlyText("monthlyNightsAnalyzed"),
      value: `${summary.count} / ${summary.totalDays}`,
    },
    { label: monthlyText("monthlyAvgSleep"), value: fmtDur(summary.avgSleep) },
    { label: monthlyText("monthlyTotalSleep"), value: fmtDur(summary.totalSleep) },
    { label: monthlyText("monthlyAvgQiyam"), value: fmtDur(summary.avgQiyam) },
    { label: monthlyText("monthlyTotalQiyam"), value: fmtDur(summary.totalQiyam) },
    { label: monthlyText("monthlyAvgAwake"), value: fmtDur(summary.avgAwake) },
  ];

  const columns = [
    { key: "date", label: monthlyText("monthlyDate") },
    { key: "maghrib", label: tr("Maghrib", AR.compareMaghrib) },
    { key: "isha", label: tr("Isha", AR.compareIsha) },
    { key: "fajr", label: tr("Fajr", AR.compareFajr) },
    { key: "sleep", label: monthlyText("monthlyTotalSleep") },
    { key: "qiyam", label: tr("Qiyam", AR.compareQiyam) },
    { key: "wake", label: tr("Wake", AR.compareWake) },
    { key: "sleep_again", label: tr("Sleep again", AR.compareSleepAgain) },
    { key: "awake", label: tr("Awake after Isha", AR.compareAwake) },
  ];

  const tableRows = summary.points
    .map((point) => {
      if (point.ok) {
        return `<tr>
          <th scope="row" class="col-date">${esc(formatMonthlyDay(point.date))}</th>
          <td>${esc(fmtTime(point.maghrib))}</td>
          <td>${esc(fmtTime(point.isha))}</td>
          <td>${esc(fmtTime(point.fajr))}</td>
          <td>${esc(fmtDur(point.ms))}</td>
          <td>${esc(fmtDur(point.qiyam))}</td>
          <td>${esc(fmtTime(point.wake))}</td>
          <td>${esc(fmtTime(point.sleep_again))}</td>
          <td>${esc(fmtDur(point.awake))}</td>
        </tr>`;
      }
      const failedText = point.error
        ? translateError(point.error)
        : monthlyText("monthlyFailedNight");
      return `<tr class="monthly-failed-row">
        <th scope="row" class="col-date">${esc(formatMonthlyDay(point.date))}</th>
        <td class="monthly-failed-cell" colspan="${columns.length - 1}">
          <span class="monthly-failed-badge">${esc(monthlyText("monthlyFailedNight"))}</span>
          <span>${esc(failedText)}</span>
        </td>
      </tr>`;
    })
    .join("");

  const warningHtml = stats.failedCount
    ? `<div class="monthly-warning" role="alert">
        <h3>${esc(monthlyText("monthlyWarningTitle"))} (${stats.failedCount})</h3>
        <ul>
          ${stats.failedDays
            .map((day) => {
              const dayLabel = formatMonthlyDay(day.date, { year: true });
              const errText = day.error ? translateError(day.error) : monthlyText("monthlyFailedNight");
              return `<li><strong>${esc(dayLabel)}</strong> — ${esc(errText)}</li>`;
            })
            .join("")}
        </ul>
      </div>`
    : "";

  const printHead = print
    ? `<div class="monthly-print-head">
        <div class="monthly-print-brand">${esc(tr("Prophet Dawud Sleep", AR.brand || "نوم النبي داود"))}</div>
        <div class="monthly-print-meta">
          <strong>${esc(monthLabel)}</strong>
          <span>${esc(loc)}</span>
          <span>${esc(modelLabel)}</span>
          <span>${esc(methodText || "—")}</span>
        </div>
      </div>`
    : "";

  const footer = `<div class="monthly-foot">
      <p class="monthly-footnote">${esc(monthlyText("monthlyFootNote"))}</p>
      ${
        print
          ? ""
          : `<p class="monthly-generated">${esc(
              tr("Generated by Prophet Dawud Sleep", AR.printGeneratedBy)
            )}</p>`
      }
    </div>`;

  return `
    <div class="monthly-report${print ? " monthly-report-print" : ""}">
      ${printHead}
      <div class="monthly-report-head">
        <div>
          <h3>${esc(modelLabel)}</h3>
          <p>${esc(modelInfo.description || "")}</p>
        </div>
        <div class="monthly-report-context">
          <strong>${esc(monthLabel)}</strong>
          <span>${esc(loc)}</span>
          <span>${esc(methodText || "—")}</span>
        </div>
      </div>
      ${monthlyContextHtml(report)}
      ${warningHtml}
      <div class="monthly-summary-grid">
        ${summaryCards
          .map(
            (card) =>
              `<div class="monthly-summary-card"><span class="monthly-summary-label">${esc(card.label)}</span><strong class="monthly-summary-value">${esc(card.value)}</strong></div>`
          )
          .join("")}
      </div>
      <div class="monthly-chart-card">
        <div class="monthly-chart-head">
          <h3>${esc(monthlyText("monthlyChartTitle"))}</h3>
          <p>${esc(monthlyText("monthlyChartSub", { model: modelInfo.name }))}</p>
        </div>
        ${monthlyChartSvg(report, modelIndex, print ? "monthlyPrintChart" : "monthlyPreviewChart")}
      </div>
      <div class="monthly-table-section">
        <h3 class="monthly-table-title">${esc(monthlyText("monthlyDailyHeading"))} — ${esc(modelLabel)}</h3>
        <div class="table-wrap monthly-table-wrap" role="region" tabindex="0" aria-label="${esc(monthlyText("monthlyDailyHeading"))} — ${esc(modelLabel)}">
          <table class="monthly-table">
            <thead>
              <tr>${columns.map((col) => `<th scope="col">${esc(col.label)}</th>`).join("")}</tr>
            </thead>
            <tbody>${tableRows}</tbody>
          </table>
        </div>
      </div>
      ${footer}
    </div>`;
}

function renderMonthlyResults() {
  const section = $("monthlyResults");
  const body = $("monthlyReportBody");
  if (!section || !body) return;
  if (!monthlyReport || !Array.isArray(monthlyReport.days)) {
    section.hidden = true;
    body.innerHTML = "";
    return;
  }
  const modelIndex = getMonthlyModelIndex();
  body.innerHTML = monthlyReportHtml(monthlyReport, modelIndex, { print: false });
  section.hidden = false;
}

function syncMonthlyRetryButton() {
  const btn = $("exportRetryBtn");
  if (!btn) return;
  const show = !!monthlyRetryAction && !monthlyBusy && !monthlyExportingPng;
  btn.hidden = !show;
  btn.disabled = !show;
}

function renderMonthlyStatus() {
  const el = $("exportStatus");
  if (el) {
    el.className = "status export-status";
    if (!monthlyStatusState) {
      el.textContent = "";
    } else {
      const state = monthlyStatusState;
      el.classList.add(state.kind || "info");
      if (state.type === "error") {
        el.textContent = translateError(state.text || "");
      } else if (state.type === "key") {
        el.textContent = monthlyText(state.key, state.vars);
      } else {
        el.textContent = state.text || "";
      }
    }
  }
  syncMonthlyRetryButton();
  updateExportButtons();
}

function abandonMonthlyRequest() {
  if (monthlyAbort) {
    const controller = monthlyAbort;
    monthlyAbort = null;
    monthlySeq += 1;
    controller.abort();
  }
  monthlyBusy = false;
}

function invalidateMonthly(options = {}) {
  const clearCache = options.clearCache !== false;
  abandonMonthlyRequest();
  monthlyReport = null;
  monthlyReportSignature = null;
  monthlyLastSignature = null;
  monthlyStatusState = null;
  monthlyRetryAction = null;
  if (clearCache) monthlyCache.clear();
  renderMonthlyResults();
  renderMonthlyStatus();
}

function monthlyRetryHandler(purpose) {
  return () => {
    if (purpose === "png") return exportMonthlyPng({ force: true });
    if (purpose === "pdf") return exportMonthlyPdf({ force: true });
    return loadMonthlyPreview({ force: true });
  };
}

function setMonthlyLoadedStatus(report, purpose) {
  const stats = monthlyStats(report);
  if (stats.failedCount > 0) {
    monthlyStatusState = {
      type: "key",
      kind: "warn",
      key: "monthlyPartial",
      vars: { ok: stats.okCount, total: stats.total, failed: stats.failedCount },
    };
    monthlyRetryAction = monthlyRetryHandler(purpose);
  } else {
    monthlyStatusState = {
      type: "key",
      kind: "ok",
      key: "monthlyDone",
      vars: { count: stats.okCount },
    };
    monthlyRetryAction = null;
  }
}

async function ensureMonthlyReport(options = {}) {
  const force = !!options.force;
  const purpose = options.purpose || "preview";
  const selection = monthlySelection();
  const signature = monthlySignature(selection);
  const validation = validateMonthlySelection(selection);

  abandonMonthlyRequest();

  if (validation) {
    monthlyReport = null;
    monthlyReportSignature = null;
    monthlyLastSignature = null;
    monthlyStatusState = validation;
    monthlyRetryAction = monthlyRetryHandler(purpose);
    renderMonthlyResults();
    renderMonthlyStatus();
    return null;
  }

  if (!force && monthlyCache.has(signature)) {
    const cached = monthlyCache.get(signature);
    monthlyReport = cached;
    monthlyReportSignature = signature;
    monthlyLastSignature = signature;
    refreshMonthlyModelOptions();
    setMonthlyLoadedStatus(cached, purpose);
    renderMonthlyResults();
    renderMonthlyStatus();
    return cached;
  }

  const seq = ++monthlySeq;
  const controller = new AbortController();
  monthlyAbort = controller;
  monthlyBusy = true;
  monthlyLastSignature = signature;
  monthlyStatusState = { type: "key", kind: "busy", key: "monthlyBusy" };
  monthlyRetryAction = null;
  if (monthlyReportSignature !== signature) {
    monthlyReport = null;
    monthlyReportSignature = null;
  }
  renderMonthlyResults();
  renderMonthlyStatus();

  try {
    const data = await apiJson(
      "/api/month",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(monthlyPayload(selection)),
      },
      120000,
      controller.signal
    );
    if (seq !== monthlySeq || controller.signal.aborted) return null;
    const report = {
      month: data.month || selection.month,
      location: data.location || {
        country: selection.country,
        city: selection.city,
        method: selection.method,
      },
      settings: data.settings || selection,
      days: Array.isArray(data.days) ? data.days : [],
    };
    monthlyCache.set(signature, report);
    monthlyReport = report;
    monthlyReportSignature = signature;
    monthlyLastSignature = signature;
    refreshMonthlyModelOptions();
    setMonthlyLoadedStatus(report, purpose);
    renderMonthlyResults();
    return report;
  } catch (err) {
    if (seq !== monthlySeq) return null;
    if (err && (err.cancelled || err.name === "AbortError")) return null;
    monthlyReport = null;
    monthlyReportSignature = null;
    monthlyStatusState = {
      type: "error",
      kind: "error",
      text: (err && err.message) || String(err),
    };
    monthlyRetryAction = monthlyRetryHandler(purpose);
    renderMonthlyResults();
    return null;
  } finally {
    if (seq === monthlySeq) {
      monthlyBusy = false;
      if (monthlyAbort === controller) monthlyAbort = null;
      renderMonthlyStatus();
    }
  }
}

async function loadMonthlyPreview(options = {}) {
  return ensureMonthlyReport({ force: !!options.force, purpose: "preview" });
}

async function handleMonthlyMonthChange() {
  const signature = monthlySignature();
  if (monthlyReportSignature && monthlyReportSignature !== signature) {
    abandonMonthlyRequest();
    monthlyReport = null;
    monthlyReportSignature = null;
    monthlyStatusState = null;
    monthlyRetryAction = null;
    renderMonthlyResults();
    renderMonthlyStatus();
  }
  await loadMonthlyPreview();
}

function handleMonthlyModelChange() {
  if (monthlyReport) renderMonthlyResults();
}

function createMonthlyMeasureContext() {
  const canvas = document.createElement("canvas");
  return canvas.getContext("2d");
}

function buildMonthlyReportCanvas(report, modelIndex) {
  const W = 1200;
  const SCALE = 2;
  const rtl = isRTL();
  const family = rtl
    ? "'Segoe UI', Tahoma, 'Noto Naskh Arabic', system-ui, sans-serif"
    : "'Segoe UI', system-ui, sans-serif";
  const outer = 42;
  const innerW = W - outer * 2;
  const gap = 18;
  const mctx = createMonthlyMeasureContext();

  const stats = monthlyStats(report);
  const summary = monthlySummary(report, modelIndex);
  const modelInfo = monthlyModelDisplay(modelIndex, report, false);
  const modelLabel = monthlyModelDisplay(modelIndex, report, true).label;
  const monthLabel = formatMonthLabel(report.month);
  const loc = locationLabel(report.location || {});
  const methodText = methodName(
    report.location && report.location.method,
    report.location && report.location.methodName
  );
  const brand = tr("Prophet Dawud Sleep", AR.brand || "نوم النبي داود");

  const contextTitle = `${monthLabel} · ${loc} · ${methodText || "—"}`;
  const contextChips = monthlyContextChips(report);
  mctx.font = `600 18px ${family}`;
  const contextTitleLines = wrapCanvasText(mctx, contextTitle, innerW - 40);
  mctx.font = `400 14px ${family}`;
  const chipText = contextChips.join("  •  ");
  const chipLines = chipText ? wrapCanvasText(mctx, chipText, innerW - 40) : [];
  const contextH = 22 + contextTitleLines.length * 28 + (chipLines.length ? 10 + chipLines.length * 21 : 0) + 14;

  const summaryCards = [
    { label: monthlyText("monthlyNightsAnalyzed"), value: `${summary.count} / ${summary.totalDays}` },
    { label: monthlyText("monthlyAvgSleep"), value: fmtDur(summary.avgSleep) },
    { label: monthlyText("monthlyTotalSleep"), value: fmtDur(summary.totalSleep) },
    { label: monthlyText("monthlyAvgQiyam"), value: fmtDur(summary.avgQiyam) },
    { label: monthlyText("monthlyTotalQiyam"), value: fmtDur(summary.totalQiyam) },
    { label: monthlyText("monthlyAvgAwake"), value: fmtDur(summary.avgAwake) },
  ];
  const summaryCols = 3;
  const summaryRows = Math.ceil(summaryCards.length / summaryCols);
  const summaryCardW = (innerW - gap * (summaryCols - 1)) / summaryCols;
  const summaryCardH = 92;
  const summaryH = summaryRows * summaryCardH + (summaryRows - 1) * gap;

  let warnLines = [];
  let warnH = 0;
  if (stats.failedCount > 0) {
    const failedText = stats.failedDays
      .map((day) => {
        const dayLabel = formatMonthlyDay(day.date, { weekday: false });
        const errText = day.error ? translateError(day.error) : monthlyText("monthlyFailedNight");
        return `${dayLabel}: ${errText}`;
      })
      .join(" • ");
    mctx.font = `400 14px ${family}`;
    warnLines = wrapCanvasText(mctx, failedText, innerW - 40);
    warnH = 54 + warnLines.length * 21 + 14;
  }

  const chartH = 390;
  const tablePad = 14;
  const tableInnerPad = 12;
  const tableTitleH = 54;
  const tableHeaderH = 38;
  const rowH = 34;
  const tablePanelH = tableTitleH + tableHeaderH + summary.points.length * rowH + tablePad;
  const footerH = 72;

  let y = 0;
  const headerH = 146;
  y += headerH + 22;
  const contextY = y;
  y += contextH + gap;
  const summaryY = y;
  y += summaryH + gap;
  const warnY = y;
  if (warnH) y += warnH + gap;
  const chartY = y;
  y += chartH + gap;
  const tableY = y;
  y += tablePanelH + 18;
  const footerY = y;
  y += footerH;
  const H = Math.ceil(y + outer);

  const canvas = document.createElement("canvas");
  canvas.width = Math.round(W * SCALE);
  canvas.height = Math.round(H * SCALE);
  const ctx = canvas.getContext("2d");
  ctx.setTransform(SCALE, 0, 0, SCALE, 0, 0);
  if ("direction" in ctx) ctx.direction = rtl ? "rtl" : "ltr";

  // Background
  ctx.fillStyle = "#0A0D11";
  ctx.fillRect(0, 0, W, H);
  const bgGrad = ctx.createRadialGradient(W * 0.2, 0, 0, W * 0.2, 0, W * 0.8);
  bgGrad.addColorStop(0, "rgba(217, 197, 143, 0.08)");
  bgGrad.addColorStop(1, "rgba(217, 197, 143, 0)");
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, W, Math.min(H, 760));

  const align = rtl ? "right" : "left";
  const startX = rtl ? W - outer : outer;
  const endX = rtl ? outer : W - outer;
  const endAlign = rtl ? "left" : "right";

  // Dark brand header
  const headGrad = ctx.createLinearGradient(0, 0, W, headerH);
  headGrad.addColorStop(0, "#172231");
  headGrad.addColorStop(1, "#0F141B");
  ctx.fillStyle = headGrad;
  ctx.fillRect(0, 0, W, headerH);
  ctx.fillStyle = "#D9C58F";
  ctx.fillRect(0, headerH - 3, W, 3);
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = align;
  ctx.fillStyle = "#F4F6F8";
  ctx.font = `700 38px ${family}`;
  ctx.fillText(brand, startX, 72, innerW * 0.62);
  ctx.fillStyle = "#98A2AF";
  ctx.font = `500 17px ${family}`;
  ctx.fillText(monthlyText("monthlyHeading"), startX, 108);
  ctx.textAlign = endAlign;
  ctx.fillStyle = "#D9C58F";
  ctx.font = `700 30px ${family}`;
  ctx.fillText(monthLabel, endX, 78, innerW * 0.36);
  ctx.fillStyle = "#C7CFD9";
  ctx.font = `500 16px ${family}`;
  ctx.fillText(modelLabel, endX, 110, innerW * 0.42);

  // Context panel
  drawPanel(ctx, outer, contextY, innerW, contextH, "#151C25", "#29323E", 16);
  let cy = contextY + 22;
  ctx.textAlign = align;
  ctx.fillStyle = "#F4F6F8";
  ctx.font = `600 18px ${family}`;
  for (const line of contextTitleLines) {
    ctx.fillText(line, startX, cy + 18, innerW - 40);
    cy += 28;
  }
  if (chipLines.length) {
    cy += 6;
    ctx.fillStyle = "#AEB9C6";
    ctx.font = `400 14px ${family}`;
    for (const line of chipLines) {
      ctx.fillText(line, startX, cy + 15, innerW - 40);
      cy += 21;
    }
  }

  // Summary cards
  summaryCards.forEach((card, index) => {
    const col = index % summaryCols;
    const row = Math.floor(index / summaryCols);
    const physicalCol = rtl ? summaryCols - 1 - col : col;
    const x = outer + physicalCol * (summaryCardW + gap);
    const cyCard = summaryY + row * (summaryCardH + gap);
    drawPanel(ctx, x, cyCard, summaryCardW, summaryCardH, "#171D25", "#29323E", 14);
    const tx = rtl ? x + summaryCardW - 18 : x + 18;
    ctx.textAlign = align;
    ctx.fillStyle = "#98A2AF";
    ctx.font = `400 13.5px ${family}`;
    ctx.fillText(card.label, tx, cyCard + 34, summaryCardW - 36);
    ctx.fillStyle = index === 0 ? "#D9C58F" : "#F4F6F8";
    ctx.font = `700 27px ${family}`;
    ctx.fillText(card.value, tx, cyCard + 70, summaryCardW - 36);
  });

  // Partial failure warning
  if (warnH) {
    drawPanel(ctx, outer, warnY, innerW, warnH, "#2A1F12", "#8A5A1E", 14);
    const wx = rtl ? W - outer - 20 : outer + 20;
    ctx.textAlign = align;
    ctx.fillStyle = "#F3C77E";
    ctx.font = `700 16px ${family}`;
    ctx.fillText(`⚠ ${monthlyText("monthlyWarningTitle")} (${stats.failedCount})`, wx, warnY + 30, innerW - 40);
    ctx.fillStyle = "#E5CFAF";
    ctx.font = `400 14px ${family}`;
    let wy = warnY + 52;
    for (const line of warnLines) {
      ctx.fillText(line, wx, wy, innerW - 40);
      wy += 21;
    }
  }

  // Monthly chart panel
  drawPanel(ctx, outer, chartY, innerW, chartH, "#11161D", "#29323E", 16);
  const chartTextX = rtl ? W - outer - 20 : outer + 20;
  ctx.textAlign = align;
  ctx.fillStyle = "#F4F6F8";
  ctx.font = `700 20px ${family}`;
  ctx.fillText(monthlyText("monthlyChartTitle"), chartTextX, chartY + 34, innerW - 40);
  ctx.fillStyle = "#98A2AF";
  ctx.font = `400 14px ${family}`;
  ctx.fillText(monthlyText("monthlyChartSub", { model: modelInfo.name }), chartTextX, chartY + 58, innerW - 40);

  const chartPlotTop = chartY + 88;
  const chartPlotBottom = chartY + chartH - 48;
  const chartPlotLeft = outer + (rtl ? 24 : 78);
  const chartPlotRight = outer + innerW - (rtl ? 78 : 24);
  const chartPlotW = Math.max(1, chartPlotRight - chartPlotLeft);
  const chartPlotH = chartPlotBottom - chartPlotTop;
  const okValues = summary.points.filter((point) => point.ok).map((point) => point.ms);
  if (!okValues.length) {
    ctx.textAlign = "center";
    ctx.fillStyle = "#8F99A6";
    ctx.font = `400 16px ${family}`;
    ctx.fillText(monthlyText("monthlyChartEmpty"), W / 2, chartPlotTop + chartPlotH / 2);
  } else {
    const maxSleep = Math.max(...okValues);
    const topHours = Math.max(4, Math.ceil(maxSleep / 3600000 / 2) * 2);
    const topMs = topHours * 3600000;
    const yAt = (ms) => chartPlotBottom - (Math.max(0, Math.min(topMs, ms)) / topMs) * chartPlotH;
    const n = Math.max(summary.points.length, 1);
    const xAt = (index) => {
      const t = n > 1 ? index / (n - 1) : 0.5;
      return rtl ? chartPlotRight - t * chartPlotW : chartPlotLeft + t * chartPlotW;
    };

    ctx.lineWidth = 1;
    ctx.font = `400 12px ${family}`;
    ctx.fillStyle = "#8F99A6";
    for (let i = 0; i <= 4; i += 1) {
      const value = (topMs * i) / 4;
      const gy = yAt(value);
      ctx.strokeStyle = "rgba(255,255,255,0.08)";
      ctx.beginPath();
      ctx.moveTo(chartPlotLeft, gy);
      ctx.lineTo(chartPlotRight, gy);
      ctx.stroke();
      ctx.textAlign = rtl ? "left" : "right";
      ctx.fillText(fmtDur(value), rtl ? chartPlotRight + 8 : chartPlotLeft - 8, gy + 4);
    }

    summary.points.forEach((point, index) => {
      if (point.ok) return;
      const mx = xAt(index);
      ctx.strokeStyle = "rgba(255,255,255,0.07)";
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(mx, chartPlotTop);
      ctx.lineTo(mx, chartPlotBottom);
      ctx.stroke();
      ctx.setLineDash([]);
    });

    let segment = [];
    const flushSegment = () => {
      if (!segment.length) return;
      ctx.beginPath();
      segment.forEach((item, index) => {
        const x = xAt(item.index);
        const y = yAt(item.ms);
        if (index === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.strokeStyle = "#D9C58F";
      ctx.lineWidth = 2.5;
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      ctx.stroke();
      if (segment.length > 1) {
        const areaGrad = ctx.createLinearGradient(0, chartPlotTop, 0, chartPlotBottom);
        areaGrad.addColorStop(0, "rgba(217,197,143,0.24)");
        areaGrad.addColorStop(1, "rgba(217,197,143,0)");
        ctx.beginPath();
        segment.forEach((item, index) => {
          const x = xAt(item.index);
          const y = yAt(item.ms);
          if (index === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        const firstX = xAt(segment[0].index);
        const lastX = xAt(segment[segment.length - 1].index);
        ctx.lineTo(lastX, chartPlotBottom);
        ctx.lineTo(firstX, chartPlotBottom);
        ctx.closePath();
        ctx.fillStyle = areaGrad;
        ctx.fill();
      }
      segment = [];
    };

    summary.points.forEach((point, index) => {
      if (!point.ok) {
        flushSegment();
        return;
      }
      segment.push({ index, ms: point.ms });
    });
    flushSegment();

    summary.points.forEach((point, index) => {
      if (!point.ok) return;
      ctx.beginPath();
      ctx.arc(xAt(index), yAt(point.ms), 3.4, 0, Math.PI * 2);
      ctx.fillStyle = "#D9C58F";
      ctx.fill();
    });

    const labelIndexes = Array.from(
      new Set([0, Math.floor((n - 1) * 0.25), Math.floor((n - 1) * 0.5), Math.floor((n - 1) * 0.75), n - 1])
    ).filter((index) => index >= 0 && index < summary.points.length);
    ctx.textAlign = "center";
    ctx.fillStyle = "#98A2AF";
    ctx.font = `400 12px ${family}`;
    for (const index of labelIndexes) {
      const text = formatMonthlyDayNumber(summary.points[index].date);
      ctx.fillText(text, xAt(index), chartPlotBottom + 24);
    }
  }

  // Daily table panel
  drawPanel(ctx, outer, tableY, innerW, tablePanelH, "#11161D", "#29323E", 16);
  const tableTextX = rtl ? W - outer - 20 : outer + 20;
  ctx.textAlign = align;
  ctx.fillStyle = "#F4F6F8";
  ctx.font = `700 20px ${family}`;
  ctx.fillText(
    `${monthlyText("monthlyDailyHeading")} — ${modelLabel}`,
    tableTextX,
    tableY + 36,
    innerW - 40
  );

  const tableCols = [
    { key: "date", label: monthlyText("monthlyDate"), flex: 1.4 },
    { key: "maghrib", label: tr("Maghrib", AR.compareMaghrib), flex: 0.85 },
    { key: "isha", label: tr("Isha", AR.compareIsha), flex: 0.8 },
    { key: "fajr", label: tr("Fajr", AR.compareFajr), flex: 0.8 },
    { key: "sleep", label: monthlyText("monthlyTotalSleep"), flex: 1.02 },
    { key: "qiyam", label: tr("Qiyam", AR.compareQiyam), flex: 0.95 },
    { key: "wake", label: tr("Wake", AR.compareWake), flex: 0.9 },
    { key: "sleep_again", label: tr("Sleep again", AR.compareSleepAgain), flex: 1.05 },
    { key: "awake", label: tr("Awake after Isha", AR.compareAwake), flex: 1.1 },
  ];
  const tableAvailW = innerW - tablePad * 2;
  const totalFlex = tableCols.reduce((sum, col) => sum + col.flex, 0);
  const physicalCols = rtl ? tableCols.slice().reverse() : tableCols;
  const colBoxes = {};
  let cx = outer + tablePad;
  for (const col of physicalCols) {
    const width = (tableAvailW * col.flex) / totalFlex;
    colBoxes[col.key] = { x: cx, w: width };
    cx += width;
  }

  const headerTop = tableY + tableTitleH;
  ctx.fillStyle = "#1A222D";
  ctx.fillRect(outer + 2, headerTop, innerW - 4, tableHeaderH);
  const cellPad = 8;
  physicalCols.forEach((col) => {
    const box = colBoxes[col.key];
    const tx = rtl ? box.x + box.w - cellPad : box.x + cellPad;
    const ta = rtl ? "right" : "left";
    ctx.textAlign = ta;
    ctx.fillStyle = "#98A2AF";
    ctx.font = `700 11.5px ${family}`;
    ctx.fillText(col.label, tx, headerTop + 24, box.w - cellPad * 2);
  });

  const rowsTop = headerTop + tableHeaderH;
  const cellValue = (point, key) => {
    if (key === "date") return formatMonthlyDay(point.date, { weekday: false });
    if (key === "sleep" || key === "qiyam" || key === "awake") return fmtDur(point[key === "sleep" ? "ms" : key]);
    if (key === "wake" || key === "sleep_again") return fmtTime(point[key]);
    return fmtTime(point[key]);
  };

  summary.points.forEach((point, rowIndex) => {
    const rowTop = rowsTop + rowIndex * rowH;
    if (rowIndex % 2) {
      ctx.fillStyle = "rgba(255,255,255,0.022)";
      ctx.fillRect(outer + 2, rowTop, innerW - 4, rowH);
    }
    if (!point.ok) {
      ctx.fillStyle = "rgba(180,70,70,0.11)";
      ctx.fillRect(outer + 2, rowTop, innerW - 4, rowH);
      const dateBox = colBoxes.date;
      ctx.fillStyle = "#D7DDE5";
      ctx.font = `600 12.5px ${family}`;
      ctx.textAlign = rtl ? "right" : "left";
      ctx.fillText(
        formatMonthlyDay(point.date, { weekday: false }),
        rtl ? dateBox.x + dateBox.w - cellPad : dateBox.x + cellPad,
        rowTop + 22,
        dateBox.w - cellPad * 2
      );
      const failText = `⚠ ${point.error ? translateError(point.error) : monthlyText("monthlyFailedNight")}`;
      ctx.fillStyle = "#E6A7A7";
      ctx.font = `400 12.5px ${family}`;
      if (rtl) {
        const msgRight = dateBox.x - cellPad;
        const msgLeft = outer + tablePad;
        ctx.textAlign = "right";
        ctx.fillText(failText, msgRight, rowTop + 22, Math.max(20, msgRight - msgLeft));
      } else {
        const msgLeft = dateBox.x + dateBox.w + cellPad;
        const msgRight = outer + innerW - tablePad;
        ctx.textAlign = "left";
        ctx.fillText(failText, msgLeft, rowTop + 22, Math.max(20, msgRight - msgLeft));
      }
      return;
    }
    for (const col of physicalCols) {
      const box = colBoxes[col.key];
      const tx = rtl ? box.x + box.w - cellPad : box.x + cellPad;
      ctx.textAlign = rtl ? "right" : "left";
      const isDate = col.key === "date";
      ctx.fillStyle = isDate ? "#D7DDE5" : "#E8EDF2";
      ctx.font = `${isDate ? 600 : 400} 12.5px ${family}`;
      ctx.fillText(cellValue(point, col.key), tx, rowTop + 22, box.w - cellPad * 2);
    }
  });

  // Footer
  ctx.textAlign = "center";
  ctx.fillStyle = "#8F99A6";
  ctx.font = `400 13px ${family}`;
  ctx.fillText(monthlyText("monthlyFootNote"), W / 2, footerY + 20, innerW);
  ctx.fillStyle = "#B7C1CD";
  ctx.font = `500 13px ${family}`;
  ctx.fillText(
    `${tr("Generated by Prophet Dawud Sleep", AR.printGeneratedBy)} · ${monthLabel} · ${modelLabel}`,
    W / 2,
    footerY + 44,
    innerW
  );

  return canvas;
}

async function exportMonthlyPng(options = {}) {
  if (monthlyExportingPng || exportingPng) return;
  const report = await ensureMonthlyReport({ force: !!options.force, purpose: "png" });
  if (!report || monthlyExportingPng) return;
  monthlyExportingPng = true;
  updateExportButtons();
  syncMonthlyRetryButton();
  try {
    const modelIndex = getMonthlyModelIndex();
    const canvas = buildMonthlyReportCanvas(report, modelIndex);
    const blob = await canvasToBlob(canvas);
    const loc = report.location || {};
    const filename = `prophet-dawud-sleep-monthly-${report.month}-${slugPart(loc.city || "city")}-model-${modelIndex + 1}.png`;
    downloadBlob(blob, filename);
    showToast(monthlyText("monthlyPngDone"), "ok");
  } catch (err) {
    console.error("[monthly-export]", err);
    showToast(tr("Could not create the image. Please try again.", AR.exportFailed), "error");
  } finally {
    monthlyExportingPng = false;
    updateExportButtons();
    syncMonthlyRetryButton();
  }
}

function buildMonthlyPrint() {
  const container = $("monthlyPrint");
  if (!container) return;
  if (!monthlyPrintReport) {
    container.innerHTML = "";
    return;
  }
  const report = monthlyPrintReport;
  const modelIndex = monthlyPrintModelIndex;
  const modelInfo = monthlyModelDisplay(modelIndex, report, true);
  const loc = locationLabel(report.location || {});
  const monthLabel = formatMonthLabel(report.month);
  container.innerHTML =
    monthlyReportHtml(report, modelIndex, { print: true }) +
    `<div class="print-footer monthly-print-footer">${esc(
      `${tr("Generated by Prophet Dawud Sleep", AR.printGeneratedBy)} · ${monthLabel} · ${loc} · ${modelInfo.label}`
    )}</div>`;
}

function exportMonthlyPdf(options = {}) {
  if (monthlyExportingPng || exportingPng) return Promise.resolve();
  return ensureMonthlyReport({ force: !!options.force, purpose: "pdf" }).then((report) => {
    if (!report) return;
    monthlyPrintReport = report;
    monthlyPrintModelIndex = getMonthlyModelIndex();
    printMode = "monthly";
    document.body.classList.add("monthly-print-mode");
    buildMonthlyPrint();
    try {
      window.print();
    } catch (err) {
      console.error("[monthly-print]", err);
      document.body.classList.remove("monthly-print-mode");
      const container = $("monthlyPrint");
      if (container) container.innerHTML = "";
      monthlyPrintReport = null;
      monthlyPrintModelIndex = 0;
      printMode = "legacy";
      showToast(tr("Could not create the image. Please try again.", AR.exportFailed), "error");
    }
  });
}

function prepareActivePrint() {
  if (printMode === "monthly") {
    buildMonthlyPrint();
    return;
  }
  preparePrint();
}

function restoreActivePrint() {
  if (printMode === "monthly") {
    document.body.classList.remove("monthly-print-mode");
    const container = $("monthlyPrint");
    if (container) container.innerHTML = "";
    monthlyPrintReport = null;
    monthlyPrintModelIndex = 0;
    printMode = "legacy";
    return;
  }
  restoreAfterPrint();
}

// ---------------------------------------------------------------------------
// Language
// ---------------------------------------------------------------------------

function captureEnglish() {
  document.querySelectorAll("[data-i18n]").forEach((el) => {
    EN_TEXT.set(el, el.textContent);
  });
  document.querySelectorAll("[data-i18n-html]").forEach((el) => {
    EN_HTML.set(el, el.innerHTML);
  });
  document.querySelectorAll("[data-i18n-aria]").forEach((el) => {
    EN_ARIA.set(el, el.getAttribute("aria-label") || "");
  });
  document.querySelectorAll("[data-i18n-title]").forEach((el) => {
    EN_ATTR_TITLE.set(el, el.getAttribute("title") || "");
  });
  document.querySelectorAll("[data-i18n-placeholder]").forEach((el) => {
    EN_PLACEHOLDER.set(el, el.getAttribute("placeholder") || "");
  });
}

function applyLanguage() {
  document.documentElement.lang = LANG;
  document.documentElement.dir = isRTL() ? "rtl" : "ltr";
  document.title = isRTL() ? AR.title : EN_TITLE;

  for (const [el, english] of EN_TEXT) {
    const key = el.dataset.i18n;
    el.textContent = isRTL() ? AR[key] ?? english : english;
  }
  for (const [el, english] of EN_HTML) {
    const key = el.dataset.i18nHtml;
    el.innerHTML = isRTL() ? AR[key] ?? english : english;
  }
  for (const [el, english] of EN_ARIA) {
    const key = el.dataset.i18nAria;
    el.setAttribute("aria-label", isRTL() ? AR[key] ?? english : english);
  }
  for (const [el, english] of EN_ATTR_TITLE) {
    const key = el.dataset.i18nTitle;
    el.setAttribute("title", isRTL() ? AR[key] ?? english : english);
  }
  for (const [el, english] of EN_PLACEHOLDER) {
    const key = el.dataset.i18nPlaceholder;
    el.setAttribute("placeholder", isRTL() ? AR[key] ?? english : english);
  }

  // Dismiss a toast from the previous language so it cannot show stale text.
  if (toastTimer) {
    clearTimeout(toastTimer);
    toastTimer = null;
  }
  const toast = $("toast");
  if (toast) toast.hidden = true;

  const toggle = $("langToggle");
  if (toggle) {
    toggle.textContent = isRTL() ? "EN" : "العربية";
    const label = isRTL() ? "Switch to English" : "التبديل إلى العربية";
    toggle.setAttribute("aria-label", label);
    toggle.title = label;
  }

  const toTop = $("toTop");
  if (toTop) toTop.title = toTop.getAttribute("aria-label") || "";

  updateIqamaTitles();

  if (META) {
    const selectedMethod = $("methodSelect").value;
    populateCountries(META.countries);
    populateMethods(META.methods);
    if (selectedMethod) $("methodSelect").value = selectedMethod;
    updateMethodInfo();
    renderMethodTable();
    if (PLAN) renderAll();
  }

  refreshCompareRowsLanguage();
  renderCompareStatus();
  if (compareResults) renderCompareResults();
  refreshMonthlyModelOptions();
  renderMonthlyResults();
  renderMonthlyStatus();
  updateExportButtons();
  syncSettingsUi();
  renderStatus();
}

// ---------------------------------------------------------------------------
// Events and boot
// ---------------------------------------------------------------------------

function invalidateCompareIfStale() {
  const signature = compareSignature();
  const busyStale = compareBusy && comparePendingSignature !== signature;
  const resultsStale = !!compareResults && compareResults.signature !== signature;
  if (!busyStale && !resultsStale) return;
  invalidateCompareResults();
  setCompareState({ type: "key", kind: "warn", key: "compareStale" });
}

function wireEvents() {
  if (eventsWired) return;
  eventsWired = true;

  $("settingsForm").addEventListener("submit", (ev) => {
    ev.preventDefault();
    invalidateCompareIfStale();
    invalidateMonthly();
    fetchPlan();
  });

  $("settingsToggle").addEventListener("click", () => {
    setSettingsOpen(!settingsOpen, true);
  });

  $("settingsSummary").addEventListener("click", () => {
    setSettingsOpen(true, true);
    $("settingsToggle").focus();
  });

  $("langToggle").addEventListener("click", () => {
    setLang(isRTL() ? "en" : "ar");
    applyLanguage();
  });

  $("resetBtn").addEventListener("click", async () => {
    if (!META) return;
    applyDefaults(META.defaults);
    invalidateCompareIfStale();
    invalidateMonthly();
    await loadCitiesAndPlan(META.defaults.country, META.defaults.city);
  });

  $("countrySelect").addEventListener("change", () => {
    invalidateMonthly();
    loadCitiesAndPlan($("countrySelect").value, null);
  });

  for (const id of ["citySelect", "methodSelect", "dateInput"]) {
    $(id).addEventListener("change", () => {
      if (id === "citySelect") updateCompareButton();
      if (id === "methodSelect") {
        updateMethodInfo();
        renderMethodTable();
        invalidateCompareIfStale();
      } else if (id === "dateInput") {
        invalidateCompareIfStale();
      }
      invalidateMonthly();
      fetchPlan();
    });
  }

  for (const prefix of ["maghrib", "isha"]) {
    $(`${prefix}Place`).addEventListener("change", () => {
      syncPrayerPlace(prefix);
      invalidateCompareIfStale();
      invalidateMonthly();
      fetchPlan();
    });
  }

  const recalc = debounce(() => {
    invalidateCompareIfStale();
    invalidateMonthly();
    fetchPlan();
  }, 350);
  for (const id of [
    "travelMinutes",
    "sleepLatency",
    "sleepCycle",
    "maghribMinutes",
    "maghribIqama",
    "ishaMinutes",
    "ishaIqama",
  ]) {
    $(id).addEventListener("change", recalc);
  }

  $("retryBtn").addEventListener("click", () => {
    const action = retryAction;
    clearRetry();
    if (action) action();
  });

  $("compareBtn").addEventListener("click", () => {
    runCompare();
  });

  $("compareRetryBtn").addEventListener("click", () => {
    runCompare();
  });

  $("compareUseCurrentBtn").addEventListener("click", () => {
    useCurrentLocationInCompare();
  });

  $("compareResults").addEventListener("click", (ev) => {
    const btn = ev.target && ev.target.closest ? ev.target.closest("[data-chart-metric]") : null;
    if (!btn) return;
    const next = btn.dataset.chartMetric;
    if (
      !next ||
      next === compareChartMetric ||
      !COMPARE_CHART_METRICS.some((metric) => metric.id === next)
    ) {
      return;
    }
    const box = $("compareResults");
    const oldScroll = box.querySelector(".compare-chart-scroll");
    const scrollLeft = oldScroll ? oldScroll.scrollLeft : 0;
    compareChartMetric = next;
    hideTooltip();
    renderCompareResults();
    const fresh = box.querySelector(`[data-chart-metric="${next}"]`);
    if (fresh) fresh.focus({ preventScroll: true });
    const newScroll = box.querySelector(".compare-chart-scroll");
    if (newScroll) newScroll.scrollLeft = scrollLeft;
  });

  $("exportMonth").addEventListener("change", () => {
    handleMonthlyMonthChange();
  });

  $("exportModel").addEventListener("change", () => {
    handleMonthlyModelChange();
  });

  $("exportPngBtn").addEventListener("click", () => {
    exportMonthlyPng();
  });

  $("exportPdfBtn").addEventListener("click", () => {
    exportMonthlyPdf();
  });

  $("exportRetryBtn").addEventListener("click", () => {
    const action = monthlyRetryAction;
    if (action) action();
  });

  window.addEventListener("beforeprint", prepareActivePrint);
  window.addEventListener("afterprint", restoreActivePrint);

  let resizeTimer = null;
  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      // Print media can temporarily resize the viewport; keep the crisp
      // PRINT_DPR canvases prepared by preparePrint until afterprint.
      if (printCanvasWidths.size) return;
      drawRegistered();
    }, 120);
  });

  window.addEventListener("scroll", hideTooltip, { passive: true });

  initSectionNav();
  initToTop();
}

async function init() {
  settingsOpen = readSettingsOpen();
  syncSettingsUi();

  if (!cityCombo) {
    cityCombo = createCombobox({
      root: $("cityCombo"),
      input: $("cityFilter"),
      toggle: $("cityToggle"),
      list: $("cityList"),
      select: $("citySelect"),
      getEmptyText: () => tr("No matching cities", AR.cityNoMatches),
      getMoreText: cityMoreMessage,
    });
  }
  cityCombo.setDisabled(true);

  wireEvents();
  syncMonthlyMonthDefault();
  refreshMonthlyModelOptions();
  renderMonthlyStatus();
  updateExportButtons();
  clearRetry();
  setStatusKey("statusLoading");
  setBusy(true);

  try {
    const data = await apiJson("/api/meta", {}, 15000);
    META = data;

    populateCountries(META.countries);
    populateMethods(META.methods);
    applyDefaults(META.defaults);
    renderMethodTable();

    if (META.hadith && META.hadith.url) $("hadithLink").href = META.hadith.url;
    if (META.githubUrl) $("githubLink").href = META.githubUrl;

    initCompareRows();
    updateCompareButton();
    await loadCitiesAndPlan(META.defaults.country, META.defaults.city);
  } catch (err) {
    setBusy(false);
    setStatusError((err && err.message) || String(err));
    showRetry(() => init());
  }
}

captureEnglish();
applyLanguage();
document.addEventListener("DOMContentLoaded", init);
