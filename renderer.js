/*
 * Night of Dawud Planner — renderer (Node.js / Electron port)
 * UI logic ported from the Python tkinter app.
 */
const P = window.DawudPrayer;

// ============================================================
// STATE
// ============================================================

const state = {
  selectedDate: new Date(),
  weekStart: null,
  result: null,
  lastCountry: null,
  fetchGeneration: 0,
  cardsPerRow: 3,
  customModelName: null,
  customModelSpec: null,
};

// DOM refs
const els = {
  countryCombo: document.getElementById("countryCombo"),
  cityCombo: document.getElementById("cityCombo"),
  methodCombo: document.getElementById("methodCombo"),
  methodInfo: document.getElementById("methodInfo"),
  fetchBtn: document.getElementById("fetchBtn"),
  recalcBtn: document.getElementById("recalcBtn"),
  customBtn: document.getElementById("customBtn"),
  compareBtn: document.getElementById("compareBtn"),
  travelMinutes: document.getElementById("travelMinutes"),
  sleepLatency: document.getElementById("sleepLatency"),
  sleepCycle: document.getElementById("sleepCycle"),
  status: document.getElementById("status"),
  daysHolder: document.getElementById("daysHolder"),
  weekPrev: document.getElementById("weekPrev"),
  weekNext: document.getElementById("weekNext"),
  goToday: document.getElementById("goToday"),
  openCalendar: document.getElementById("openCalendar"),
  fixedDate: document.getElementById("fixedDate"),
  prayerCells: document.getElementById("prayerCells"),
  dashboardContent: document.getElementById("dashboardContent"),
  modelsGrid: document.getElementById("modelsGrid"),
  comparisonTable: document.getElementById("comparisonTable"),
  tabs: document.querySelectorAll(".tab"),
  tabPanels: document.querySelectorAll(".tab-panel"),
  editCustomBtn: document.getElementById("editCustomBtn"),
  compare5Btn: document.getElementById("compare5Btn"),
  exportCurrent: document.getElementById("exportCurrent"),
  exportFull: document.getElementById("exportFull"),
};

// ============================================================
// SEARCHABLE COMBOBOX (port of SearchableCombobox)
// ============================================================

class SearchableCombo {
  constructor(el, values = []) {
    this.el = el;
    this.allValues = [...values].sort();
    this.input = document.createElement("input");
    this.input.type = "text";
    this.input.className = "combo-input";
    this.input.placeholder = "Search…";
    this.el.appendChild(this.input);

    this.list = document.createElement("div");
    this.list.className = "combo-list";
    this.el.appendChild(this.list);
    this.list.style.display = "none";

    this.lastMatches = [];
    this.popupVisible = false;

    this.input.addEventListener("input", () => this.filter());
    this.input.addEventListener("keydown", (e) => this.onKey(e));
    this.input.addEventListener("focus", () => this.filter());
    document.addEventListener("mousedown", (e) => {
      if (!this.el.contains(e.target)) this.hide();
    });

    this.setValues(values);
  }

  setValues(values) {
    this.allValues = [...new Set(values)].sort();
    this.input.value = "";
    this.hide();
  }

  get value() { return this.input.value.trim(); }
  set value(v) { this.input.value = v || ""; }

  matchesFor(typed) {
    if (!typed) return [];
    const t = typed.toLowerCase();
    const begins = [], contains = [];
    for (const item of this.allValues) {
      const low = item.toLowerCase();
      if (low.startsWith(t)) begins.push(item);
      else if (low.includes(t)) contains.push(item);
    }
    return begins.concat(contains);
  }

  filter() {
    const typed = this.value;
    const matches = this.matchesFor(typed);
    this.lastMatches = matches.slice(0, 100);

    if (typed && this.lastMatches.length) {
      this.show(this.lastMatches);
    } else {
      this.hide();
    }
  }

  show(matches) {
    this.list.innerHTML = "";
    const visible = matches.slice(0, 10);
    for (const item of visible) {
      const d = document.createElement("div");
      d.className = "combo-item";
      d.textContent = item;
      d.addEventListener("mousedown", (e) => {
        e.preventDefault();
        this.accept(item);
      });
      this.list.appendChild(d);
    }
    this.list.style.display = "block";
    this.position();
    this.popupVisible = true;
  }

  position() {
    const rect = this.input.getBoundingClientRect();
    this.list.style.left = rect.left + "px";
    this.list.style.width = Math.max(rect.width, 220) + "px";
    this.list.style.top = (rect.bottom + window.scrollY) + "px";
  }

  hide() {
    this.list.style.display = "none";
    this.popupVisible = false;
  }

  accept(value) {
    if (!value) return;
    this.value = value;
    this.hide();
    this.input.focus();
    this.input.dispatchEvent(new Event("change"));
  }

  onKey(e) {
    if (e.key === "Escape") { this.hide(); return; }
    if (e.key === "Enter") {
      if (this.lastMatches.length) {
        this.accept(this.lastMatches[0]);
        e.preventDefault();
      }
      return;
    }
    if (e.key === "ArrowDown") {
      if (this.popupVisible && this.list.firstElementChild) {
        this.list.firstElementChild.classList.add("highlighted");
        this.list.firstElementChild.scrollIntoView({ block: "nearest" });
      }
      e.preventDefault();
      return;
    }
  }

  set(v) { this.value = v; }
}

// ============================================================
// INIT
// ============================================================

function init() {
  // Method combo
  for (const [methodId, data] of Object.entries(P.METHODS)) {
    const opt = document.createElement("option");
    opt.value = methodId;
    opt.textContent = `${data.short} — ${data.name}`;
    els.methodCombo.appendChild(opt);
  }
  els.methodCombo.value = P.DEFAULT_METHOD;
  els.methodCombo.addEventListener("change", onMethodChanged);
  onMethodChanged();

  // Searchable combos
  state.countryCombo = new SearchableCombo(els.countryCombo, P.countryNames);
  state.cityCombo = new SearchableCombo(els.cityCombo, []);

  state.countryCombo.input.addEventListener("change", onCountryChanged);
  state.countryCombo.input.addEventListener("blur", onCountryChanged);

  state.countryCombo.set("Egypt");
  loadCities("Egypt", false);
  if (P.getCities("Egypt").includes("Cairo")) state.cityCombo.set("Cairo");

  // Settings defaults already in HTML

  // Date picker
  rebuildWeekButtons();

  // Tab switching
  els.tabs.forEach(tab => {
    tab.addEventListener("click", () => {
      els.tabs.forEach(t => t.classList.remove("active"));
      tab.classList.add("active");
      els.tabPanels.forEach(p => p.classList.remove("active"));
      document.getElementById("panel" + tab.dataset.tab).classList.add("active");
    });
  });

  // Actions
  els.fetchBtn.addEventListener("click", () => startFetch(false));
  els.recalcBtn.addEventListener("click", recalculatePlan);
  els.customBtn.addEventListener("click", openCustomModelBuilder);
  els.compareBtn.addEventListener("click", openLocationComparison);
  els.editCustomBtn.addEventListener("click", openCustomModelBuilder);
  els.compare5Btn.addEventListener("click", openLocationComparison);

  // Week nav
  els.weekPrev.addEventListener("click", () => shiftWeek(-7));
  els.weekNext.addEventListener("click", () => shiftWeek(7));
  els.goToday.addEventListener("click", goToday);
  els.openCalendar.addEventListener("click", openMonthCalendar);

  // PNG export
  els.exportCurrent.addEventListener("click", () => {
    closeDialog("pngDialog");
    exportPng("current", `dawud_planner_${state.selectedDate.toISOString().slice(0,10)}.png`);
  });
  els.exportFull.addEventListener("click", () => {
    closeDialog("pngDialog");
    exportPng("full", `dawud_full_report_${state.selectedDate.toISOString().slice(0,10)}.png`);
  });

  // Dialog closes
  document.getElementById("pngClose").addEventListener("click", () => closeDialog("pngDialog"));
  document.getElementById("cmpClose").addEventListener("click", () => closeDialog("compareDialog"));

  // Initial status
  setStatus("Ready.");
}

function setStatus(text, color = P.MUTED) {
  els.status.textContent = text;
  els.status.style.color = color;
}

// ============================================================
// LOCATION
// ============================================================

function onCountryChanged() {
  const country = state.countryCombo.value;
  if (country === state.lastCountry) return;
  loadCities(country, false);
}

function loadCities(country, preserveCity = true) {
  const currentCity = preserveCity ? state.cityCombo.value : "";
  const cities = P.getCities(country);
  state.cityCombo.setValues(cities);
  state.lastCountry = country;
  if (preserveCity && cities.includes(currentCity)) {
    state.cityCombo.set(currentCity);
  } else {
    state.cityCombo.set("");
  }
}

function onMethodChanged() {
  const methodId = parseInt(els.methodCombo.value, 10);
  const data = P.METHODS[methodId];
  els.methodInfo.textContent = `Method ${methodId}: ${data.info} Use the method that matches your local mosque or official timetable.`;
}

// ============================================================
// DATE PICKER
// ============================================================

function startOfWeek(date) {
  const d = new Date(date);
  const day = d.getDay(); // 0 = Sun
  const diff = d.getDate() - day + (day === 0 ? -6 : 1); // Monday start
  d.setDate(diff);
  d.setHours(0, 0, 0, 0);
  return d;
}

function rebuildWeekButtons() {
  state.weekStart = startOfWeek(state.selectedDate);
  els.daysHolder.innerHTML = "";
  for (let i = 0; i < 7; i++) {
    const day = new Date(state.weekStart);
    day.setDate(state.weekStart.getDate() + i);
    const btn = document.createElement("button");
    btn.className = "daybtn";
    const isToday = isSameDay(day, new Date());
    const isSelected = isSameDay(day, state.selectedDate);
    btn.classList.add(isSelected ? "active" : "", isToday ? "today" : "");
    btn.textContent = (isToday ? "Today" : day.toLocaleDateString(undefined, { weekday: "short" })) + "\n" + day.toLocaleDateString(undefined, { day: "numeric", month: "short" });
    btn.addEventListener("click", () => selectDate(day, true));
    els.daysHolder.appendChild(btn);
  }
}

function isSameDay(a, b) {
  return a.toDateString() === b.toDateString();
}

function updateDayButtons() {
  const buttons = els.daysHolder.querySelectorAll(".daybtn");
  buttons.forEach((btn, i) => {
    const day = new Date(state.weekStart);
    day.setDate(state.weekStart.getDate() + i);
    btn.classList.toggle("active", isSameDay(day, state.selectedDate));
    btn.classList.toggle("today", isSameDay(day, new Date()));
  });
}

function shiftWeek(days) {
  state.weekStart = new Date(state.weekStart);
  state.weekStart.setDate(state.weekStart.getDate() + days);
  rebuildWeekButtons();
}

function goToday() {
  const today = new Date();
  state.weekStart = startOfWeek(today);
  rebuildWeekButtons();
  selectDate(today, true);
}

function selectDate(selected, autoFetch = true) {
  state.selectedDate = new Date(selected);
  state.selectedDate.setHours(0, 0, 0, 0);
  state.weekStart = startOfWeek(state.selectedDate);
  rebuildWeekButtons();
  clearFixedPrayerTimes();
  setStatus(`Selected ${state.selectedDate.toLocaleDateString(undefined, { weekday: "long", year: "numeric", month: "long", day: "numeric" })}.`);
  if (autoFetch) startFetch(true);
}

function openMonthCalendar() {
  // Simple calendar popup
  const dlg = document.createElement("div");
  dlg.className = "dialog";
  dlg.innerHTML = `
    <div class="dialog-content" style="width:430px;max-width:95vw;">
      <div class="dialog-header"><h2>Choose a date</h2></div>
      <div class="dialog-body" style="padding:14px 16px;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
          <button id="calPrev" class="btn">‹</button>
          <div id="calTitle" style="font-weight:bold;"></div>
          <button id="calNext" class="btn">›</button>
        </div>
        <div id="calGrid" style="display:grid;grid-template-columns:repeat(7,1fr);gap:2px;text-align:center;"></div>
      </div>
      <div class="dialog-footer"><button class="btn" id="calClose">Close</button></div>
    </div>
  `;
  document.body.appendChild(dlg);

  const calState = { year: state.selectedDate.getFullYear(), month: state.selectedDate.getMonth() };
  const calTitle = dlg.getElementById("calTitle");
  const calGrid = dlg.getElementById("calGrid");
  const calPrev = dlg.getElementById("calPrev");
  const calNext = dlg.getElementById("calNext");

  function render() {
    const first = new Date(calState.year, calState.month, 1);
    calTitle.textContent = first.toLocaleDateString(undefined, { month: "long", year: "numeric" });
    calGrid.innerHTML = "";
    const weekdays = ["Mon","Tue","Wed","Thu","Fri","Sat","Sun"];
    for (const wd of weekdays) {
      const cell = document.createElement("div");
      cell.textContent = wd; cell.style.fontSize = "7px"; cell.style.color = P.MUTED; cell.style.fontWeight = "bold"; cell.style.padding = "3px";
      calGrid.appendChild(cell);
    }
    const startOffset = (first.getDay() + 6) % 7; // Monday = 0
    for (let i = 0; i < startOffset; i++) {
      calGrid.appendChild(document.createElement("div"));
    }
    const daysInMonth = new Date(calState.year, calState.month + 1, 0).getDate();
    for (let day = 1; day <= daysInMonth; day++) {
      const cell = document.createElement("button");
      cell.className = "btn";
      cell.style.padding = "6px 2px"; cell.style.fontSize = "9px";
      const cur = new Date(calState.year, calState.month, day);
      if (isSameDay(cur, state.selectedDate)) { cell.style.background = P.ACCENT; cell.style.color = "#111"; }
      else if (isSameDay(cur, new Date())) { cell.style.background = P.CARD_2; cell.style.color = P.TEXT; }
      else { cell.style.background = P.CARD; cell.style.color = P.TEXT; }
      cell.addEventListener("click", () => {
        dlg.remove();
        selectDate(new Date(calState.year, calState.month, day), true);
      });
      calGrid.appendChild(cell);
    }
  }
  calPrev.addEventListener("click", () => { calState.month--; if (calState.month < 0) { calState.month = 11; calState.year--; } render(); });
  calNext.addEventListener("click", () => { calState.month++; if (calState.month > 11) { calState.month = 0; calState.year++; } render(); });
  dlg.getElementById("calClose").addEventListener("click", () => dlg.remove());
  render();
}

// ============================================================
// PRAYER STRIP
// ============================================================

function clearFixedPrayerTimes() {
  els.fixedDate.textContent = state.selectedDate.toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" });
  els.prayerCells.innerHTML = "";
  const names = ["Fajr","Sunrise","Dhuhr","Asr","Maghrib","Isha","Sleep-ready"];
  for (const name of names) {
    const cell = document.createElement("div");
    cell.className = "prayer-cell";
    const lbl = document.createElement("div"); lbl.className = "lbl"; lbl.textContent = name;
    const val = document.createElement("div"); val.className = "val"; val.textContent = "…";
    if (name === "Sleep-ready") val.classList.add("sleep-ready");
    cell.appendChild(lbl); cell.appendChild(val);
    els.prayerCells.appendChild(cell);
  }
}

function updateFixedPrayerTimes() {
  if (!state.result) return;
  const r = state.result;
  const timings = r.api.today_data.timings;
  els.fixedDate.textContent = r.date.toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" });
  const cells = els.prayerCells.querySelectorAll(".prayer-cell");
  const names = ["Fajr","Sunrise","Dhuhr","Asr","Maghrib","Isha"];
  for (let i = 0; i < names.length; i++) {
    const dt = P.prayerDateTime(r.date, timings[names[i]]);
    cells[i].querySelector(".val").textContent = P.clock(dt);
  }
  const readyCell = cells[6].querySelector(".val");
  readyCell.textContent = P.clock(new Date(r.practical.ready_after_isha));
}

// ============================================================
// FETCH
// ============================================================

function getPlanSettings() {
  const travelMinutes = parseInt(els.travelMinutes.value, 10) || 0;
  const maghribPrayerMinutes = 10;
  const ishaPrayerMinutes = 10;
  const maghribIqamaMinutes = 10;
  const ishaIqamaMinutes = 15;
  const sleepLatencyMinutes = parseInt(els.sleepLatency.value, 10) || 10;
  const sleepCycleMinutes = parseInt(els.sleepCycle.value, 10) || 90;

  if (travelMinutes < 0) throw new Error("Travel time cannot be negative.");
  if (sleepLatencyMinutes < 0) throw new Error("Fall-asleep time cannot be negative.");

  return {
    travel_minutes: travelMinutes,
    maghrib_prayer_minutes: maghribPrayerMinutes,
    isha_prayer_minutes: ishaPrayerMinutes,
    maghrib_iqama_minutes: maghribIqamaMinutes,
    isha_iqama_minutes: ishaIqamaMinutes,
    maghrib_place: "Home",
    isha_place: "Home",
    sleep_latency_minutes: sleepLatencyMinutes,
    sleep_cycle_minutes: sleepCycleMinutes,
  };
}

async function startFetch(auto = false) {
  const country = state.countryCombo.value;
  const city = state.cityCombo.value;
  if (!country || !city) {
    if (!auto) alert("Choose both a country and a city.");
    setStatus("Choose a country and city before fetching.", P.ERROR);
    return;
  }
  const method = parseInt(els.methodCombo.value, 10) || P.DEFAULT_METHOD;

  let settings;
  try { settings = getPlanSettings(); } catch (e) {
    if (!auto) alert(e.message);
    setStatus(e.message, P.ERROR);
    return;
  }

  state.fetchGeneration++;
  const generation = state.fetchGeneration;
  els.fetchBtn.disabled = true;
  clearFixedPrayerTimes();
  setStatus(`Fetching ${state.selectedDate.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}…`, P.ACCENT);

  try {
    const api = await P.fetchNightInformation(state.selectedDate, city, country, method);
    const core = P.calculateNightCore(api.maghrib, api.isha, api.fajr_next);
    const result = buildResultFromCore(state.selectedDate, city, country, method, api, core, settings);

    if (generation !== state.fetchGeneration) return; // stale

    els.fetchBtn.disabled = false;
    els.recalcBtn.disabled = false;
    state.result = result;
    setStatus(`Loaded ${result.city}, ${result.country} • ${result.date.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}`, P.SUCCESS);
    updateFixedPrayerTimes();
    renderDashboard();
    renderModelsOverview();
    renderComparisonPage();
  } catch (err) {
    if (generation !== state.fetchGeneration) return;
    els.fetchBtn.disabled = false;
    setStatus("Could not fetch prayer times.", P.ERROR);
    alert(err.message || String(err));
  }
}

function buildResultFromCore(selectedDate, city, country, method, api, core, settings) {
  const maghribRoutine = P.buildPrayerRoutine("Maghrib", core.maghrib, settings.maghrib_place, settings.maghrib_prayer_minutes, settings.travel_minutes, settings.maghrib_iqama_minutes);
  const ishaRoutine = P.buildPrayerRoutine("Isha", core.isha, settings.isha_place, settings.isha_prayer_minutes, settings.travel_minutes, settings.isha_iqama_minutes);
  const [models, practical] = P.buildModels(core, maghribRoutine, ishaRoutine, settings.sleep_latency_minutes, settings.sleep_cycle_minutes);

  if (state.customModelSpec) {
    models.push(P.buildCustomModel(core, ishaRoutine, state.customModelName || "My model", state.customModelSpec));
  }

  return {
    date: selectedDate,
    city, country, method, api, core, models, settings,
    maghrib_routine: maghribRoutine,
    isha_routine: ishaRoutine,
    practical,
  };
}

function recalculatePlan() {
  if (!state.result) return;
  let settings;
  try { settings = getPlanSettings(); } catch (e) { alert(e.message); return; }
  const r = state.result;
  state.result = buildResultFromCore(r.date, r.city, r.country, r.method, r.api, r.core, settings);
  setStatus("Plan recalculated using the existing prayer times.", P.SUCCESS);
  updateFixedPrayerTimes();
  renderDashboard();
  renderModelsOverview();
  renderComparisonPage();
}

// ============================================================
// RENDER DASHBOARD
// ============================================================

function renderDashboard() {
  if (!state.result) return;
  const r = state.result;
  const core = r.core;
  els.dashboardContent.innerHTML = "";

  // Hadith card
  els.dashboardContent.appendChild(drawHadithCard());

  // Glance section
  const glance = document.createElement("div"); glance.className = "section";
  const h = document.createElement("h2"); h.textContent = "Tonight at a glance";
  glance.appendChild(h);
  const sub = document.createElement("p");
  sub.textContent = `${r.city}, ${r.country} • ${r.date.toLocaleDateString(undefined, { weekday: "long", year: "numeric", month: "long", day: "numeric" })}`;
  glance.appendChild(sub);

  const grid = document.createElement("div"); grid.className = "card-grid";
  const items = [
    ["Night length", P.duration(core.night), "Maghrib → next Fajr"],
    ["1/2 of night", P.duration(core.half), `boundary ${P.clock(core.wake)}`],
    ["1/3 of night", P.duration(core.third), "Qiyam fraction"],
    ["1/6 of night", P.duration(core.sixth), `final sixth ${P.clock(core.final_sixth)}`],
    ["Half-night", P.clock(core.wake), P.duration(core.half)],
    ["Last third", P.clock(core.last_third), "2/3 through the night"],
    ["Isha routine ends", P.clock(r.isha_routine.end), routineSubtitle(r.isha_routine)],
    ["Ready for bed", P.clock(r.practical.ready_after_isha), "Isha prayer + return travel"],
    ["Estimated asleep", P.clock(r.practical.estimated_asleep), `+ ${r.settings.sleep_latency_minutes}m fall-asleep time"],
  ];
  for (const [label, val, note] of items) {
    grid.appendChild(makeCard(label, val, note));
  }
  glance.appendChild(grid);
  els.dashboardContent.appendChild(glance);

  // Prayer routine section
  const pr = document.createElement("div"); pr.className = "section";
  const ph = document.createElement("h2"); ph.textContent = "Prayer routine";
  pr.appendChild(ph);
  const psub = document.createElement("p");
  psub.textContent = "For mosque prayer, travel happens inside the adhan→iqama window. Only the remaining time after arrival is counted as waiting.";
  pr.appendChild(psub);

  const pgrid = document.createElement("div"); pgrid.className = "card-grid";
  const maghribToIsha = core.isha - core.maghrib;
  const pitems = [
    ["Maghrib routine", `${P.clock(r.maghrib_routine.start)} → ${P.clock(r.maghrib_routine.end)}`, routineSubtitle(r.maghrib_routine)],
    ["Maghrib adhan → Isha adhan", P.duration(maghribToIsha), `${P.clock(core.maghrib)} → ${P.clock(core.isha)}`],
    ["Isha routine", `${P.clock(r.isha_routine.start)} → ${P.clock(r.isha_routine.end)}`, routineSubtitle(r.isha_routine)],
    ["Maghrib iqama", iqamaCardValue(r.maghrib_routine), iqamaCardSubtitle(r.maghrib_routine)],
    ["Isha iqama", iqamaCardValue(r.isha_routine), iqamaCardSubtitle(r.isha_routine)],
    ["Mosque travel", `${r.settings.travel_minutes}m one way`, "Travel is not added on top of the iqama wait; it uses part of the same window."],
    ["Fall-asleep estimate", `${r.settings.sleep_latency_minutes}m`, "Added after the Isha routine"],
    ["Sleep-cycle setting", `${r.settings.sleep_cycle_minutes}m`, "Planning approximation"],
  ];
  for (const [label, val, note] of pitems) {
    pgrid.appendChild(makeCard(label, val, note));
  }
  pr.appendChild(pgrid);
  els.dashboardContent.appendChild(pr);

  // Hadith fraction timeline
  const ft = document.createElement("div"); ft.className = "section";
  const fh = document.createElement("h2"); fh.textContent = "Hadith fraction model";
  ft.appendChild(fh);
  const fsub = document.createElement("p");
  fsub.textContent = `1/2 = ${P.duration(core.half)} • 1/3 = ${P.duration(core.third)} • 1/6 = ${P.duration(core.sixth)} • 2/3 sleep = ${P.duration(core.two_thirds)}.`;
  ft.appendChild(fsub);

  const tw = document.createElement("div"); tw.className = "timeline-wrap";
  const canvas = document.createElement("canvas");
  tw.appendChild(canvas);
  drawCoreTimeline(canvas, core);
  ft.appendChild(tw);
  els.dashboardContent.appendChild(ft);

  // Quick actions
  const qa = document.createElement("div"); qa.className = "actions-row";
  const btnModels = document.createElement("button"); btnModels.className = "btn accent";
  btnModels.textContent = "Open All Models";
  btnModels.addEventListener("click", () => switchTab("models"));
  const btnComp = document.createElement("button"); btnComp.className = "btn";
  btnComp.textContent = "Open Comparison";
  btnComp.addEventListener("click", () => switchTab("comparison"));
  qa.appendChild(btnModels); qa.appendChild(btnComp);
  els.dashboardContent.appendChild(qa);

  // Bottom actions
  const ba = document.createElement("div"); ba.className = "actions-row";
  const copyBtn = document.createElement("button"); copyBtn.className = "btn accent";
  copyBtn.textContent = "Copy night summary";
  copyBtn.addEventListener("click", copySummary);
  const cmBtn = document.createElement("button"); cmBtn.className = "btn";
  cmBtn.textContent = "Build / edit custom model";
  cmBtn.addEventListener("click", openCustomModelBuilder);
  const cmpBtn = document.createElement("button"); cmpBtn.className = "btn";
  cmpBtn.textContent = "Compare 5 locations";
  cmpBtn.addEventListener("click", openLocationComparison);
  const pngBtn = document.createElement("button"); pngBtn.className = "btn accent";
  pngBtn.textContent = "Export PNG";
  pngBtn.addEventListener("click", () => {
    document.getElementById("pngDialog").style.display = "flex";
  });
  ba.appendChild(copyBtn); ba.appendChild(cmBtn); ba.appendChild(cmpBtn); ba.appendChild(pngBtn);
  els.dashboardContent.appendChild(ba);
}

function makeCard(label, val, note) {
  const card = document.createElement("div"); card.className = "card";
  const lbl = document.createElement("div"); lbl.className = "lbl"; lbl.textContent = label;
  const v = document.createElement("div"); v.className = "val"; v.textContent = val;
  card.appendChild(lbl); card.appendChild(v);
  if (note) {
    const n = document.createElement("div"); n.className = "note"; n.textContent = note;
    card.appendChild(n);
  } else {
    card.appendChild(document.createElement("div")).className = "spacer";
  }
  return card;
}

function drawHadithCard() {
  const card = document.createElement("div"); card.className = "card";
  card.style.borderColor = P.ACCENT;
  const h = document.createElement("div"); h.className = "lbl"; h.textContent = "Hadith"; h.style.color = P.ACCENT;
  const t = document.createElement("div"); t.style.fontSize = "9px"; t.style.lineHeight = "1.5"; t.style.marginBottom = "6px"; t.textContent = P.HADITH_TEXT;
  const src = document.createElement("div"); src.style.fontSize = "8px"; src.style.color = P.ACCENT; src.style.textDecoration = "underline"; src.style.cursor = "pointer"; src.textContent = "Sahih al-Bukhari 1131 — open source";
  src.addEventListener("click", () => window.electronAPI.openUrl(P.HADITH_URL));
  card.appendChild(h); card.appendChild(t); card.appendChild(src);
  return card;
}

function routineSubtitle(routine) {
  if (routine.place === "Mosque") {
    let text = `Mosque • ${routine.prayer_minutes}m prayer • iqama +${routine.iqama_wait_minutes}m • ${routine.travel_minutes}m travel each way`;
    if (routine.late_by > 0) text += ` • arrival is ${P.duration(routine.late_by)} after configured iqama`;
    return text;
  }
  return `Home • ${routine.prayer_minutes}m prayer`;
}

function iqamaCardValue(routine) {
  if (routine.place !== "Mosque") return "Home";
  return P.clock(new Date(routine.iqama_time));
}

function iqamaCardSubtitle(routine) {
  if (routine.place !== "Mosque") return "Iqama setting is ignored at home";
  if (routine.late_by > 0) return `Arrival ${P.clock(new Date(routine.arrival))} • ${P.duration(routine.late_by)} after iqama`;
  const wait = Math.max(routine.iqama_time - routine.arrival, 0);
  return `Arrival ${P.clock(new Date(routine.arrival))} • remaining wait ${P.duration(wait)}`;
}

// ============================================================
// CORE TIMELINE
// ============================================================

function drawCoreTimeline(canvas, core) {
  const ctx = canvas.getContext("2d");
  const dpr = window.devicePixelRatio || 1;
  const redraw = () => {
    const rect = canvas.parentElement.getBoundingClientRect();
    const w = Math.max(rect.width, 850);
    const h = 220;
    canvas.width = w * dpr; canvas.height = h * dpr;
    canvas.style.width = w + "px"; canvas.style.height = h + "px";
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const left = 65, right = w - 65, y = 105;
    const total = core.night;
    const xpos = (dt) => left + ((dt.getTime() - core.maghrib.getTime()) / total) * (right - left);

    const specs = [
      [core.maghrib, core.wake, P.SLEEP_COLOR, "Sleep • 1/2", "sleep"],
      [core.wake, core.final_sixth, P.PRAYER_COLOR, "Prayer / Qiyam • 1/3", "prayer"],
      [core.final_sixth, core.fajr, P.SLEEP_COLOR, "Sleep • 1/6", "sleep"],
    ];
    for (const [start, end, color, title, kind] of specs) {
      ctx.beginPath();
      ctx.moveTo(xpos(start), y); ctx.lineTo(xpos(end), y);
      ctx.strokeStyle = color; ctx.lineWidth = 12; ctx.lineCap = "round"; ctx.stroke();
      ctx.fillStyle = color; ctx.font = "bold 8px 'Segoe UI'";
      ctx.textAlign = "center";
      ctx.fillText(title, (xpos(start) + xpos(end)) / 2, y - 36);
      ctx.fillStyle = P.TEXT; ctx.font = "8px 'Segoe UI'";
      ctx.fillText(P.duration(end.getTime() - start.getTime()), (xpos(start) + xpos(end)) / 2, y - 19);
    }

    // Isha marker
    const ix = xpos(core.isha);
    ctx.beginPath(); ctx.moveTo(ix, y - 33); ctx.lineTo(ix, y + 33);
    ctx.strokeStyle = P.ACCENT; ctx.lineWidth = 2; ctx.setLineDash([4,4]); ctx.stroke(); ctx.setLineDash([]);
    ctx.beginPath(); ctx.arc(ix, y, 6, 0, Math.PI * 2); ctx.fillStyle = P.ACCENT; ctx.fill();
    ctx.fillStyle = P.ACCENT; ctx.font = "bold 8px 'Segoe UI'"; ctx.textAlign = "center";
    ctx.fillText(`Isha\n${P.shortClock(core.isha)}`, ix, y + 67);

    const points = [[core.maghrib, "Maghrib"], [core.wake, "Wake"], [core.final_sixth, "Sleep again"], [core.fajr, "Fajr"]];
    for (const [dt, label] of points) {
      const x = xpos(dt);
      ctx.beginPath(); ctx.arc(x, y, 6, 0, Math.PI * 2); ctx.fillStyle = P.TEXT; ctx.fill();
      ctx.fillStyle = P.MUTED; ctx.font = "bold 8px 'Segoe UI'"; ctx.textAlign = "center";
      ctx.fillText(label, x, y + 24);
      ctx.fillStyle = P.TEXT; ctx.font = "8px 'Segoe UI'";
      ctx.fillText(P.shortClock(dt), x, y + 41);
    }
  };
  redraw();
  window.addEventListener("resize", redraw);
}

// ============================================================
// MODELS OVERVIEW & COMPARISON
// ============================================================

function renderModelsOverview() {
  if (!state.result) return;
  const r = state.result;
  const models = r.models;
  const core = r.core;
  els.modelsGrid.innerHTML = "";

  const header = document.createElement("div"); header.className = "models-header";
  const h2 = document.createElement("h2"); h2.textContent = "All models — one screen";
  const sub = document.createElement("p"); sub.className = "sub"; sub.textContent = "Hover a segment for its exact type, time and duration.";
  const btn = document.createElement("button"); btn.className = "btn"; btn.textContent = "Edit custom model";
  btn.addEventListener("click", openCustomModelBuilder);
  header.appendChild(h2); header.appendChild(sub); header.appendChild(btn);
  els.modelsGrid.appendChild(header);

  const columns = models.length <= 6 ? 3 : 4;
  const rows = Math.ceil(models.length / columns);
  els.modelsGrid.style.gridTemplateColumns = `repeat(${columns}, 1fr)`;

  for (let i = 0; i < models.length; i++) {
    const model = models[i];
    const card = document.createElement("div"); card.className = "model-card";
    const title = document.createElement("h3"); title.textContent = model.name;
    const desc = document.createElement("div"); desc.className = "desc"; desc.textContent = model.description || "";
    const canvas = document.createElement("canvas");
    card.appendChild(title); card.appendChild(desc); card.appendChild(canvas);
    drawModelCompact(canvas, core, model);
    els.modelsGrid.appendChild(card);
  }
}

function drawModelCompact(canvas, core, model) {
  const ctx = canvas.getContext("2d");
  const dpr = window.devicePixelRatio || 1;
  const redraw = () => {
    const rect = canvas.parentElement.getBoundingClientRect();
    const w = Math.max(rect.width, 260);
    const h = 118;
    canvas.width = w * dpr; canvas.height = h * dpr;
    canvas.style.width = w + "px"; canvas.style.height = h + "px";
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const left = 17, right = w - 17, y = 44;
    const total = core.night;
    const xpos = (dt) => left + ((dt.getTime() - core.maghrib.getTime()) / total) * (right - left);

    ctx.beginPath(); ctx.moveTo(left, y); ctx.lineTo(right, y);
    ctx.strokeStyle = P.BORDER; ctx.lineWidth = 4; ctx.stroke();

    const colorMap = { sleep: P.SLEEP_COLOR, prayer: P.PRAYER_COLOR, awake: P.AWAKE_COLOR, travel: P.TRAVEL_COLOR, wait: P.WAIT_COLOR, cycle: P.CYCLE_COLOR };
    for (const seg of model.segments) {
      const clipped = P.clipSegment(seg.start, seg.end, core.maghrib.getTime(), core.fajr.getTime());
      if (!clipped) continue;
      const [s, e] = clipped;
      ctx.beginPath(); ctx.moveTo(xpos(new Date(s)), y); ctx.lineTo(xpos(new Date(e)), y);
      ctx.strokeStyle = colorMap[seg.kind] || P.AWAKE_COLOR; ctx.lineWidth = 10; ctx.lineCap = "round"; ctx.stroke();
    }

    // Isha marker
    const ix = xpos(core.isha);
    ctx.beginPath(); ctx.moveTo(ix, y - 18); ctx.lineTo(ix, y + 18);
    ctx.strokeStyle = P.ACCENT; ctx.lineWidth = 1; ctx.setLineDash([3,3]); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = P.ACCENT; ctx.font = "6px 'Segoe UI'"; ctx.textAlign = "center";
    ctx.fillText("Isha", ix, y + 29);

    ctx.fillStyle = P.TEXT; ctx.font = "bold 7px 'Segoe UI'"; ctx.textAlign = "center";
    ctx.fillText(`Sleep ${P.duration(model.total_sleep)}  •  Qiyam ${P.duration(model.qiyam)}  •  Awake ${P.duration(P.nonSleepTime(core, model.total_sleep))}`, w / 2, h - 12);
  };
  redraw();
  window.addEventListener("resize", redraw);
}

function renderComparisonPage() {
  if (!state.result) return;
  const r = state.result;
  const models = r.models;
  const core = r.core;
  els.comparisonTable.innerHTML = "";

  const header = document.createElement("div"); header.className = "models-header";
  const h2 = document.createElement("h2"); h2.textContent = "Detailed model comparison";
  const btn = document.createElement("button"); btn.className = "btn accent"; btn.textContent = "Compare 5 locations";
  btn.addEventListener("click", openLocationComparison);
  header.appendChild(h2); header.appendChild(btn);
  els.comparisonTable.appendChild(header);

  const table = document.createElement("div"); table.className = "table-wrap";
  const tbl = document.createElement("table"); tbl.className = "compare-table";
  const columns = ["Model","Wake","Sleep again","Total sleep","Qiyam","Non-sleep","Sleep %"];
  const thead = document.createElement("thead");
  const trh = document.createElement("tr");
  for (const c of columns) {
    const th = document.createElement("th"); th.textContent = c; trh.appendChild(th);
  }
  thead.appendChild(trh); tbl.appendChild(thead);
  const tbody = document.createElement("tbody");

  const nightSeconds = core.night;
  for (const model of models) {
    const tr = document.createElement("tr");
    const sleepPct = nightSeconds ? (model.total_sleep / nightSeconds * 100) : 0;
    const values = [model.name, P.clock(new Date(model.wake)), P.clock(new Date(model.sleep_again)), P.duration(model.total_sleep), P.duration(model.qiyam), P.duration(P.nonSleepTime(core, model.total_sleep)), `${sleepPct.toFixed(1)}%`];
    for (let ci = 0; ci < values.length; ci++) {
      const td = document.createElement("td"); td.textContent = values[ci];
      if (ci === 0) td.style.textAlign = "left"; td.style.fontWeight = ci === 0 ? "bold" : "normal";
      tr.appendChild(td);
    }
    tbody.appendChild(tr);
  }
  tbl.appendChild(tbody); table.appendChild(tbl); els.comparisonTable.appendChild(table);

  const info = document.createElement("div"); info.className = "info-box";
  info.textContent = "Mosque timing rule: travel TO the mosque uses the adhan→iqama window. Return travel is after prayer. The comparison uses the same Maghrib→next-Fajr night for every model.";
  els.comparisonTable.appendChild(info);
}

// ============================================================
// TAB SWITCH
// ============================================================

function switchTab(name) {
  els.tabs.forEach(t => t.classList.toggle("active", t.dataset.tab === name));
  els.tabPanels.forEach(p => p.classList.toggle("active", p.id === "panel" + name));
}

// ============================================================
// COPY SUMMARY
// ============================================================

function copySummary() {
  if (!state.result) return;
  const r = state.result;
  const c = r.core;
  const lines = [
    "Night of Dawud Planner", "",
    `${r.city}, ${r.country}`,
    r.date.toLocaleDateString(undefined, { weekday: "long", year: "numeric", month: "long", day: "numeric" }),
    "",
    `Maghrib: ${P.clock(c.maghrib)}`,
    `Isha: ${P.clock(c.isha)}`,
    `Next Fajr: ${P.clock(c.fajr)}`,
    `Maghrib → Isha: ${P.duration(c.isha - c.maghrib)}`,
    "",
    `Maghrib routine: ${P.clock(r.maghrib_routine.start)} → ${P.clock(r.maghrib_routine.end)}`,
    `Isha routine: ${P.clock(r.isha_routine.start)} → ${P.clock(r.isha_routine.end)}`,
    `Ready for bed: ${P.clock(r.practical.ready_after_isha)}`,
    `Estimated asleep: ${P.clock(r.practical.estimated_asleep)}`,
    "",
    `Night length: ${P.duration(c.night)}`,
    `1/2: ${P.duration(c.half)}`,
    `1/3: ${P.duration(c.third)}`,
    `1/6: ${P.duration(c.sixth)}`,
    "",
    "Models:",
  ];
  for (const model of r.models) {
    lines.push("", model.name, `Wake: ${P.clock(new Date(model.wake))}`, `Sleep again: ${P.clock(new Date(model.sleep_again))}`, `Total sleep: ${P.duration(model.total_sleep)}`, `Qiyam: ${P.duration(model.qiyam)}`);
  }
  navigator.clipboard.writeText(lines.join("\n")).then(() => {
    setStatus("Night summary copied to clipboard.", P.SUCCESS);
  });
}

// ============================================================
// PNG EXPORT
// ============================================================

async function exportPng(kind, initialFile) {
  try {
    const res = await window.electronAPI.exportPng({ kind, initialFile });
    if (res.ok) {
      setStatus(`Saved ${kind === "full" ? "detailed report" : "window"}:\n${res.path}`, P.SUCCESS);
    } else {
      setStatus("PNG export failed: " + (res.error || "unknown"), P.ERROR);
    }
  } catch (e) {
    setStatus("PNG export failed: " + String(e), P.ERROR);
  }
}

// ============================================================
// DIALOG HELPERS
// ============================================================

function closeDialog(id) {
  document.getElementById(id).style.display = "none";
}

// ============================================================
// CUSTOM MODEL BUILDER (table-based)
// ============================================================

function openCustomModelBuilder() {
  if (!state.result) {
    alert("Fetch prayer times first so the editor can use the real night timeline.");
    return;
  }
  const dlg = document.getElementById("customDialog");
  dlg.style.display = "flex";

  const cmIqama = document.getElementById("cmIqama");
  const cmTravel = document.getElementById("cmTravel");
  const cmName = document.getElementById("cmName");
  const cmLeft = document.getElementById("cmLeftCombo");
  const cmRight = document.getElementById("cmRightCombo");
  const cmSave = document.getElementById("cmSave");
  const cmClear = document.getElementById("cmClear");
  const cmDelete = document.getElementById("cmDelete");

  cmName.value = state.customModelName || "My custom model";

  // Populate activity selects
  const activities = ["Sleep", "Qiyam / Prayer", "Awake"];
  [cmLeft, cmRight].forEach(sel => {
    sel.innerHTML = "";
    for (const a of activities) {
      const o = document.createElement("option"); o.value = a; o.textContent = a;
      sel.appendChild(o);
    }
  });

  let selectedPointId = null;

  // Build fixed points from result
  const r = state.result;
  const core = r.core;
  const points = [
    { id: 1, time: core.maghrib.getTime(), label: "Maghrib", fixed: true },
    { id: 2, time: core.isha.getTime(), label: "Isha", fixed: true },
    { id: 3, time: core.fajr.getTime(), label: "Fajr", fixed: true },
  ];
  if (r.maghrib_routine.place === "Mosque") {
    if (state.customModelSpec && cmIqama.checked) points.push({ id: 4, time: r.maghrib_routine.iqama_time, label: "Maghrib iqama", fixed: true });
    if (state.customModelSpec && cmTravel.checked) {
      points.push({ id: 5, time: r.maghrib_routine.departure, label: "Maghrib depart", fixed: true });
      points.push({ id: 6, time: r.maghrib_routine.end, label: "Maghrib home", fixed: true });
    }
  }
  if (r.isha_routine.place === "Mosque") {
    if (state.customModelSpec && cmIqama.checked) points.push({ id: 7, time: r.isha_routine.iqama_time, label: "Isha iqama", fixed: true });
    if (state.customModelSpec && cmTravel.checked) {
      points.push({ id: 8, time: r.isha_routine.departure, label: "Isha depart", fixed: true });
      points.push({ id: 9, time: r.isha_routine.end, label: "Isha home", fixed: true });
    }
  }
  points.sort((a, b) => a.time - b.time);

  // Build segment kinds from spec or defaults
  let segmentKinds = [];
  if (state.customModelSpec) {
    for (const item of state.customModelSpec) {
      segmentKinds.push(P.CUSTOM_ACTIVITY_TO_KIND[item.activity]);
    }
  } else {
    segmentKinds = ["prayer", "sleep"];
  }
  // Normalize length
  const needed = Math.max(points.length - 1, 0);
  while (segmentKinds.length < needed) segmentKinds.push("sleep");
  segmentKinds.length = needed;

  const canvas = document.getElementById("cmCanvas");
  const ctx = canvas.getContext("2d");
  const dpr = window.devicePixelRatio || 1;

  function redraw() {
    const rect = canvas.parentElement.getBoundingClientRect();
    const w = Math.max(rect.width, 620);
    const h = 300;
    canvas.width = w * dpr; canvas.height = h * dpr;
    canvas.style.width = w + "px"; canvas.style.height = h + "px";
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const y = h * 0.53;
    const M = core.maghrib.getTime();
    const F = core.fajr.getTime();
    const night = F - M;
    const xpos = (dt) => 38 + ((dt - M) / night) * (w - 76);

    const kindColor = { sleep: P.SLEEP_COLOR, prayer: P.PRAYER_COLOR, awake: P.AWAKE_COLOR };
    const kindLabel = { sleep: "Sleep", prayer: "Qiyam / Prayer", awake: "Awake" };

    for (let i = 0; i < points.length - 1; i++) {
      const p1 = points[i], p2 = points[i + 1];
      const x1 = xpos(p1.time), x2 = xpos(p2.time);
      const kind = segmentKinds[i] || "awake";
      ctx.beginPath(); ctx.moveTo(x1, y); ctx.lineTo(x2, y);
      ctx.strokeStyle = kindColor[kind]; ctx.lineWidth = 16; ctx.lineCap = "round"; ctx.stroke();
      if (x2 - x1 > 72) {
        ctx.fillStyle = kindColor[kind]; ctx.font = "bold 8px 'Segoe UI'"; ctx.textAlign = "center";
        ctx.fillText(`${kindLabel[kind]}\n${P.duration(p2.time - p1.time)}`, (x1 + x2) / 2, y - 26);
      }
    }

    for (const p of points) {
      const x = xpos(p.time);
      const sel = selectedPointId === p.id;
      ctx.beginPath(); ctx.arc(x, y, sel ? 9 : 7, 0, Math.PI * 2);
      ctx.fillStyle = p.fixed ? P.ACCENT : P.TEXT; ctx.fill();
      if (sel) { ctx.strokeStyle = "#FFFFFF"; ctx.lineWidth = 2; ctx.stroke(); }
      ctx.fillStyle = p.fixed ? P.ACCENT : P.MUTED; ctx.font = "7px 'Segoe UI'"; ctx.textAlign = "center";
      ctx.fillText(`${p.label}\n${P.shortClock(p.time)}`, x, y + 23);
    }

    ctx.fillStyle = P.MUTED; ctx.font = "8px 'Segoe UI'"; ctx.textAlign = "center";
    ctx.fillText("Click blank timeline space to add a split point.", w / 2, h - 22);
  }
  redraw();

  function updateEditor() {
    const p = points.find(pt => pt.id === selectedPointId);
    const selLabel = document.getElementById("cmSelectedLabel");
    const timeLabel = document.getElementById("cmTimeLabel");
    if (!p) {
      selLabel.textContent = "Click a point"; timeLabel.textContent = "";
      cmLeft.value = ""; cmRight.value = "";
      cmLeft.disabled = true; cmRight.disabled = true;
      return;
    }
    const ordered = [...points].sort((a, b) => a.time - b.time);
    const idx = ordered.findIndex(pt => pt.id === p.id);
    selLabel.textContent = p.label;
    const leftDur = idx > 0 ? P.duration(p.time - ordered[idx - 1].time) : "—";
    const rightDur = idx < ordered.length - 1 ? P.duration(ordered[idx + 1].time - p.time) : "—";
    timeLabel.textContent = `${P.shortClock(p.time)}\n${p.fixed ? "Fixed point" : "Movable split point"}\n\nLeft split: ${leftDur}\nRight split: ${rightDur}`;
    if (idx > 0) { cmLeft.disabled = false; cmLeft.value = kindLabel[segmentKinds[idx - 1]] || "Awake"; }
    else { cmLeft.value = ""; cmLeft.disabled = true; }
    if (idx < ordered.length - 1) { cmRight.disabled = false; cmRight.value = kindLabel[segmentKinds[idx]] || "Awake"; }
    else { cmRight.value = ""; cmRight.disabled = true; }
  }

  function apply(side) {
    const p = points.find(pt => pt.id === selectedPointId);
    if (!p) return;
    const ordered = [...points].sort((a, b) => a.time - b.time);
    const idx = ordered.findIndex(pt => pt.id === p.id);
    const sel = side === "left" ? cmLeft : cmRight;
    if (side === "left" && idx > 0) segmentKinds[idx - 1] = P.CUSTOM_ACTIVITY_TO_KIND[sel.value];
    if (side === "right" && idx < ordered.length - 1) segmentKinds[idx] = P.CUSTOM_ACTIVITY_TO_KIND[sel.value];
    redraw(); updateEditor();
  }

  cmLeft.addEventListener("change", () => apply("left"));
  cmRight.addEventListener("change", () => apply("right"));

  canvas.addEventListener("mousedown", (e) => {
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const w = rect.width;
    const ordered = [...points].sort((a, b) => a.time - b.time);
    let nearest = null, bestDist = 9999;
    for (const p of ordered) {
      const px = 38 + ((p.time - M) / night) * (w - 76);
      const d = Math.abs(px - x);
      if (d < bestDist) { bestDist = d; nearest = p; }
    }
    if (nearest && bestDist <= 14) {
      selectedPointId = nearest.id;
      updateEditor(); redraw();
      return;
    }
    // Add new split point
    const dt = M + ((x - 38) / Math.max(w - 76, 1)) * night;
    const clamped = Math.max(M + 60000, Math.min(F - 60000, dt));
    const inherited = "sleep";
    let insertIdx = null;
    for (let i = 0; i < ordered.length - 1; i++) {
      if (ordered[i].time < clamped && clamped < ordered[i + 1].time) {
        inherited = segmentKinds[i] || "awake";
        insertIdx = i + 1;
        break;
      }
    }
    const newId = Math.max(...points.map(pt => pt.id)) + 1;
    points.push({ id: newId, time: clamped, label: "Custom split", fixed: false });
    if (insertIdx !== null) segmentKinds.splice(insertIdx, 0, inherited);
    // normalize
    const needed2 = Math.max(points.length - 1, 0);
    while (segmentKinds.length < needed2) segmentKinds.push("sleep");
    segmentKinds.length = needed2;
    selectedPointId = newId;
    updateEditor(); redraw();
  });

  cmDelete.onclick = () => {
    const p = points.find(pt => pt.id === selectedPointId);
    if (!p) return;
    if (p.fixed) { alert("Prayer, iqama and travel markers are fixed. Only white custom split points can be removed."); return; }
    const ordered = [...points].sort((a, b) => a.time - b.time);
    const idx = ordered.findIndex(pt => pt.id === p.id);
    points.splice(points.findIndex(pt => pt.id === p.id), 1);
    if (idx !== null && idx > 0 && idx < ordered.length - 1 && idx < segmentKinds.length) segmentKinds.splice(idx, 1);
    const needed3 = Math.max(points.length - 1, 0);
    while (segmentKinds.length < needed3) segmentKinds.push("sleep");
    segmentKinds.length = needed3;
    selectedPointId = null;
    updateEditor(); redraw();
  };

  cmSave.onclick = () => {
    const ordered = [...points].sort((a, b) => a.time - b.time);
    const needed4 = Math.max(ordered.length - 1, 0);
    while (segmentKinds.length < needed4) segmentKinds.push("sleep");
    segmentKinds.length = needed4;

    const spec = [];
    const activityName = { sleep: "Sleep", prayer: "Qiyam / Prayer", awake: "Awake" };
    for (let i = 0; i < ordered.length - 1; i++) {
      const minutes = Math.max(1, Math.round((ordered[i + 1].time - ordered[i].time) / 60000));
      spec.push({ activity: activityName[segmentKinds[i]], rule: "For minutes", value: minutes });
    }
    state.customModelName = cmName.value.trim() || "My custom model";
    state.customModelSpec = spec;
    dlg.style.display = "none";
    recalculatePlan();
    switchTab("models");
  };

  cmClear.onclick = () => {
    state.customModelName = null;
    state.customModelSpec = null;
    dlg.style.display = "none";
    recalculatePlan();
  };

  // Cleanup listeners on close
  const onceClose = () => {
    dlg.style.display = "none";
    cmSave.onclick = null; cmClear.onclick = null; cmDelete.onclick = null;
    cmLeft.onchange = null; cmRight.onchange = null;
    canvas.onmousedown = null;
  };
  dlg.dataset.__close = onceClose;
}

// ============================================================
// LOCATION COMPARISON
// ============================================================

async function openLocationComparison() {
  if (!state.result) {
    alert("Fetch prayer times once first, then open the comparison.");
    return;
  }
  const dlg = document.getElementById("compareDialog");
  dlg.style.display = "flex";

  const rowsHolder = document.getElementById("compareRows");
  rowsHolder.innerHTML = "";
  const rows = [];
  for (let i = 0; i < 5; i++) {
    const row = document.createElement("div");
    row.className = "row";
    const useCell = document.createElement("div"); useCell.className = "cell use";
    const cb = document.createElement("input"); cb.type = "checkbox"; cb.checked = (i === 0);
    useCell.appendChild(cb);
    const countryCell = document.createElement("div"); countryCell.className = "cell country";
    const countryBox = new SearchableCombo(countryCell, P.countryNames);
    countryBox.set(i === 0 ? state.result.country : "");
    const cityCell = document.createElement("div"); cityCell.className = "cell city";
    const cityBox = new SearchableCombo(cityCell, []);
    cityBox.setValues(P.getCities(i === 0 ? state.result.country : ""));
    if (i === 0 && P.getCities(state.result.country).includes(state.result.city)) cityBox.set(state.result.city);

    countryBox.input.addEventListener("change", () => {
      const c = countryBox.value;
      cityBox.setValues(P.getCities(c));
      cityBox.set("");
    });

    row.appendChild(useCell); row.appendChild(countryCell); row.appendChild(cityCell);
    rowsHolder.appendChild(row);
    rows.push({ enabled: cb, country: countryBox, city: cityBox });
  }

  const status = document.getElementById("compareStatus");
  const runBtn = document.getElementById("runCompare");
  const resultsWrap = document.getElementById("compareResults");

  runBtn.onclick = async () => {
    const selected = [];
    for (const { enabled, country, city } of rows) {
      if (!enabled.checked) continue;
      const c = country.value, ci = city.value;
      if (c && ci) selected.push([c, ci]);
    }
    if (!selected.length) { alert("Choose at least one country/city."); return; }
    let settings;
    try { settings = getPlanSettings(); } catch (e) { alert(e.message); return; }
    runBtn.disabled = true;
    status.textContent = "Fetching every location and every model…";
    status.style.color = P.ACCENT;
    resultsWrap.innerHTML = "";

    const method = state.result.method;
    const results = [];
    const errors = [];
    for (const [c, ci] of selected) {
      try {
        const api = await P.fetchNightInformation(state.selectedDate, ci, c, method);
        const core = P.calculateNightCore(api.maghrib, api.isha, api.fajr_next);
        const built = buildResultFromCore(state.selectedDate, ci, c, method, api, core, settings);
        results.push(built);
      } catch (err) {
        errors.push(`${c}/${ci}: ${err.message}`);
      }
    }
    runBtn.disabled = false;
    renderComparisonResults(results, errors, status);
  };

  document.getElementById("cmpClose").onclick = () => { dlg.style.display = "none"; };
}

function renderComparisonResults(results, errors, status) {
  const wrap = document.getElementById("compareResults");
  wrap.innerHTML = "";
  if (!results.length) {
    if (errors.length) status.textContent = "All locations failed: " + errors.join(" | ");
    else status.textContent = "No results.";
    status.style.color = P.ERROR;
    return;
  }

  const table = document.createElement("table"); table.className = "compare-table";
  const columns = ["model","location","maghrib","isha","fajr","night","half","third","sixth","ready","wake","sleep_again","sleep","qiyam","awake"];
  const headings = {
    model:"Model", location:"Location", maghrib:"Maghrib", isha:"Isha", fajr:"Fajr", night:"Night",
    half:"1/2", third:"1/3", sixth:"1/6", ready:"Sleep-ready", wake:"Wake", sleep_again:"Sleep again",
    sleep:"Total sleep", qiyam:"Qiyam", awake:"Post-Isha awake",
  };
  const thead = document.createElement("thead"); const trh = document.createElement("tr");
  for (const c of columns) {
    const th = document.createElement("th"); th.textContent = headings[c]; trh.appendChild(th);
  }
  thead.appendChild(trh); table.appendChild(thead);
  const tbody = document.createElement("tbody");

  for (const built of results) {
    const core = built.core;
    const location = `${built.country} / ${built.city}`;
    for (const model of built.models) {
      const tr = document.createElement("tr");
      const values = [
        model.name, location,
        P.clock(core.maghrib), P.clock(core.isha), P.clock(core.fajr),
        P.duration(core.night), P.duration(core.half), P.duration(core.third), P.duration(core.sixth),
        P.clock(built.practical.ready_after_isha),
        P.clock(model.wake), P.clock(model.sleep_again),
        P.duration(model.total_sleep), P.duration(model.qiyam),
        P.duration(P.nonSleepTime(core, model.total_sleep)),
      ];
      for (const v of values) {
        const td = document.createElement("td"); td.textContent = v; tr.appendChild(td);
      }
      tbody.appendChild(tr);
    }
  }
  table.appendChild(tbody); wrap.appendChild(table);

  status.textContent = `${results.length} location(s) × ${results[0].models.length} models`;
  status.style.color = P.SUCCESS;
  if (errors.length) status.textContent += " | Some failed: " + errors.join(" | ");
}

// ============================================================
// BOOT
// ============================================================

init();
