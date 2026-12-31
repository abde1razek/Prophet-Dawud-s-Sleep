"use strict";

/**
 * Prophet Dawud Sleep — local Node server.
 *
 * Serves the browser UI from ./public and exposes a small JSON API:
 *   GET  /api/meta              countries, methods, defaults
 *   GET  /api/cities?country=   city list for a country
 *   POST /api/plan              fetch prayer times + build all night models
 *   POST /api/month             build a full month of plans for one location
 *   POST /api/compare           build plans for up to 5 locations at once
 *
 * The heavy calculation engine lives in ./engine.js (shared with the
 * original desktop port) and is used here unchanged. The full country/city
 * index lives in ./data/locations.json and is loaded once at startup.
 */

const http = require("node:http");
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const path = require("node:path");
const engine = require("./engine.js");

const PORT = Number(process.env.PORT) || 4173;
const HOST = process.env.HOST || "127.0.0.1";
const PUBLIC_DIR = path.join(__dirname, "public");
const LOCATIONS_FILE = path.join(__dirname, "data", "locations.json");

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

const DEFAULTS = {
  country: "Egypt",
  city: "Cairo",
  method: 5,
  travelMinutes: 10,
  sleepLatency: 10,
  sleepCycle: 90,
  maghrib: { place: "Home", minutes: 10, iqama: 10 },
  isha: { place: "Home", minutes: 10, iqama: 15 },
};

// Standard parameters behind each AlAdhan calculation method. Angles are in
// degrees below the horizon; ishaInterval means "fixed minutes after Maghrib".
const METHOD_DETAILS = {
  1: { fajrAngle: 18, ishaAngle: 18, ishaInterval: null, region: "Pakistan, South Asia" },
  2: { fajrAngle: 15, ishaAngle: 15, ishaInterval: null, region: "North America" },
  3: { fajrAngle: 18, ishaAngle: 17, ishaInterval: null, region: "Europe, worldwide" },
  4: { fajrAngle: 18.5, ishaAngle: null, ishaInterval: 90, region: "Saudi Arabia" },
  5: { fajrAngle: 19.5, ishaAngle: 17.5, ishaInterval: null, region: "Egypt, Africa" },
  8: { fajrAngle: 19.5, ishaAngle: null, ishaInterval: 90, region: "Gulf states" },
};

// Complete country/city index: every ISO country or territory plus its cities.
// The dataset itself is loaded once and kept in memory for fast lookups.
const LOCATIONS = JSON.parse(fs.readFileSync(LOCATIONS_FILE, "utf8"));
const LOCATION_BY_COUNTRY = new Map(LOCATIONS.map((entry) => [entry.name, entry]));
const COUNTRY_NAMES = LOCATIONS.map((entry) => entry.name).sort((a, b) =>
  a.localeCompare(b, "en")
);
const COUNTRY_CODES = Object.fromEntries(LOCATIONS.map((entry) => [entry.name, entry.code]));

function getCitiesFor(country) {
  const entry = LOCATION_BY_COUNTRY.get(country);
  return entry ? entry.cities : [];
}

const PRAYER_KEYS = ["Fajr", "Sunrise", "Dhuhr", "Asr", "Maghrib", "Isha"];
const PRAYER_LABELS = {
  Fajr: "Fajr",
  Sunrise: "Sunrise",
  Dhuhr: "Dhuhr",
  Asr: "Asr",
  Maghrib: "Maghrib",
  Isha: "Isha",
};

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

function toMs(value) {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value.getTime();
  return value;
}

function clampNumber(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function parseDateInput(text) {
  if (typeof text === "string") {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text.trim());
    if (m) {
      const year = Number(m[1]);
      const month = Number(m[2]) - 1;
      const day = Number(m[3]);
      const d = new Date(year, month, day);
      // Reject rolled-over dates such as 2026-02-31.
      if (
        d.getFullYear() === year &&
        d.getMonth() === month &&
        d.getDate() === day
      ) {
        return d;
      }
    }
  }
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

function dateLabel(date) {
  return date.toLocaleDateString(undefined, {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

// ---------------------------------------------------------------------------
// Serialization: the engine uses Date objects and ms integers. JSON needs
// plain numbers, so every Date field is converted to an epoch timestamp.
// ---------------------------------------------------------------------------

function serializeSegment(seg) {
  return {
    name: seg.name,
    start: toMs(seg.start),
    end: toMs(seg.end),
    kind: seg.kind,
  };
}

function serializeRoutine(routine) {
  if (!routine) return null;
  return {
    name: routine.name,
    place: routine.place,
    start: toMs(routine.start),
    adhan: toMs(routine.adhan),
    departure: toMs(routine.departure),
    arrival: toMs(routine.arrival),
    iqama_time: toMs(routine.iqama_time),
    prayer_start: toMs(routine.prayer_start),
    prayer_end: toMs(routine.prayer_end),
    end: toMs(routine.end),
    late_by: routine.late_by || 0,
    prayer_minutes: routine.prayer_minutes,
    travel_minutes: routine.travel_minutes,
    iqama_wait_minutes: routine.iqama_wait_minutes,
    segments: (routine.segments || []).map(serializeSegment),
  };
}

function serializeModel(model) {
  const out = {
    name: model.name,
    description: model.description,
    segments: (model.segments || []).map(serializeSegment),
    total_sleep: model.total_sleep || 0,
    qiyam: model.qiyam || 0,
    wake: toMs(model.wake),
    sleep_again: toMs(model.sleep_again),
    note: model.note || "",
  };
  if (model.night_start !== undefined) out.night_start = toMs(model.night_start);
  if (model.night_end !== undefined) out.night_end = toMs(model.night_end);
  if (model.night_length !== undefined) out.night_length = model.night_length;
  if (model.night_half !== undefined) out.night_half = model.night_half;
  if (model.night_third !== undefined) out.night_third = model.night_third;
  if (model.night_sixth !== undefined) out.night_sixth = model.night_sixth;
  return out;
}

// ---------------------------------------------------------------------------
// Prayer-time cache (short-lived) so recalculating settings does not refetch
// the same day/location repeatedly.
// ---------------------------------------------------------------------------

// One cached upstream request per calendar day/location/method. Adjacent
// nights share the same day (today's Maghrib/Isha and tomorrow's Fajr), and a
// month is simply a consecutive run of these daily records.
const prayerCache = new Map();
const prayerInflight = new Map();
const PRAYER_CACHE_TTL = 10 * 60 * 1000;
const RETRY_DELAYS = [400, 900];
const MAX_COMPARE_LOCATIONS = 5;
const MONTH_CONCURRENCY = 4;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function formatDateInput(day) {
  return `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(
    day.getDate()
  ).padStart(2, "0")}`;
}

function dayCacheKey(day, city, country, method) {
  return [
    day.getFullYear(),
    day.getMonth() + 1,
    day.getDate(),
    city.toLowerCase(),
    country.toLowerCase(),
    method,
  ].join("|");
}

async function fetchPrayerDayCached(day, city, country, method) {
  const key = dayCacheKey(day, city, country, method);
  const hit = prayerCache.get(key);
  if (hit && Date.now() - hit.at < PRAYER_CACHE_TTL) return hit.value;
  if (prayerInflight.has(key)) return prayerInflight.get(key);

  const pending = fetchPrayerDayWithRetry(day, city, country, method).then((value) => {
    prayerCache.set(key, { value, at: Date.now() });
    return value;
  });
  prayerInflight.set(key, pending);
  pending.then(
    () => {
      if (prayerInflight.get(key) === pending) prayerInflight.delete(key);
    },
    () => {
      if (prayerInflight.get(key) === pending) prayerInflight.delete(key);
    }
  );
  return pending;
}

async function fetchPrayerDayWithRetry(day, city, country, method) {
  let retries = 0;
  for (;;) {
    try {
      return await engine.fetchPrayerData(day, city, country, method);
    } catch (err) {
      const info = classifyUpstreamError(err);
      if (retries >= info.retries) {
        if (!(err instanceof HttpError)) {
          // eslint-disable-next-line no-console
          console.error("[upstream] ", (err && err.message) || err);
        }
        throw info;
      }
      await sleep(RETRY_DELAYS[Math.min(retries, RETRY_DELAYS.length - 1)]);
      retries++;
    }
  }
}

function buildNightInfo(todayData, tomorrowData, selectedDate) {
  const tomorrowDate = new Date(selectedDate);
  tomorrowDate.setDate(tomorrowDate.getDate() + 1);
  const today = todayData.timings;
  const tomorrow = tomorrowData.timings;
  return {
    todayData,
    tomorrowData,
    maghrib: engine.prayerDateTime(selectedDate, today.Maghrib),
    isha: engine.prayerDateTime(selectedDate, today.Isha),
    fajr_next: engine.prayerDateTime(tomorrowDate, tomorrow.Fajr),
  };
}

async function fetchNightInfoCached(day, city, country, method) {
  const todayData = await fetchPrayerDayCached(day, city, country, method);
  const tomorrowDate = new Date(day);
  tomorrowDate.setDate(tomorrowDate.getDate() + 1);
  const tomorrowData = await fetchPrayerDayCached(tomorrowDate, city, country, method);

  // Parsing timings can fail after both daily payloads were fetched; retry the
  // pure computation with the same bounded rule used for upstream failures.
  let retries = 0;
  for (;;) {
    try {
      return buildNightInfo(todayData, tomorrowData, day);
    } catch (err) {
      const info = classifyUpstreamError(err);
      if (retries >= info.retries) {
        if (!(err instanceof HttpError)) {
          // eslint-disable-next-line no-console
          console.error("[upstream] ", (err && err.message) || err);
        }
        throw info;
      }
      retries++;
    }
  }
}

// ---------------------------------------------------------------------------
// Plan builder
// ---------------------------------------------------------------------------

function parsePlanSettings(input) {
  const method = clampNumber(input.method, DEFAULTS.method);
  if (!engine.METHODS[method]) throw new HttpError(400, "Unknown calculation method.");
  const travelMinutes = Math.round(clampNumber(input.travelMinutes, DEFAULTS.travelMinutes));
  const sleepLatency = Math.round(clampNumber(input.sleepLatency, DEFAULTS.sleepLatency));
  const sleepCycle = Math.round(clampNumber(input.sleepCycle, DEFAULTS.sleepCycle));

  const maghribPlace = input.maghrib?.place === "Mosque" ? "Mosque" : "Home";
  const ishaPlace = input.isha?.place === "Mosque" ? "Mosque" : "Home";
  const maghribMinutes = Math.round(clampNumber(input.maghrib?.minutes, 10));
  const ishaMinutes = Math.round(clampNumber(input.isha?.minutes, 10));
  const maghribIqama = Math.round(clampNumber(input.maghrib?.iqama, 10));
  const ishaIqama = Math.round(clampNumber(input.isha?.iqama, 15));

  if (travelMinutes < 0) throw new HttpError(400, "Travel time cannot be negative.");
  if (maghribMinutes < 5 || maghribMinutes > 15)
    throw new HttpError(400, "Maghrib prayer duration must be 5–15 minutes.");
  if (ishaMinutes < 5 || ishaMinutes > 15)
    throw new HttpError(400, "Isha prayer duration must be 5–15 minutes.");
  if (maghribIqama < 0 || ishaIqama < 0)
    throw new HttpError(400, "Iqama delay cannot be negative.");
  if (sleepLatency < 0) throw new HttpError(400, "Fall-asleep time cannot be negative.");
  if (sleepCycle < 60 || sleepCycle > 120)
    throw new HttpError(400, "Sleep-cycle length must be 60–120 minutes.");

  return {
    method,
    travelMinutes,
    sleepLatency,
    sleepCycle,
    maghrib: { place: maghribPlace, minutes: maghribMinutes, iqama: maghribIqama },
    isha: { place: ishaPlace, minutes: ishaMinutes, iqama: ishaIqama },
  };
}

function buildPlanFromNightInfo(country, city, dateInput, selectedDate, settings, info) {
  const {
    method,
    travelMinutes,
    sleepLatency,
    sleepCycle,
    maghrib: maghribSetting,
    isha: ishaSetting,
  } = settings;
  const core = engine.calculateNightCore(info.maghrib, info.isha, info.fajr_next);

  const maghribRoutine = engine.buildPrayerRoutine(
    "Maghrib",
    info.maghrib,
    maghribSetting.place,
    maghribSetting.minutes,
    travelMinutes,
    maghribSetting.iqama
  );
  const ishaRoutine = engine.buildPrayerRoutine(
    "Isha",
    info.isha,
    ishaSetting.place,
    ishaSetting.minutes,
    travelMinutes,
    ishaSetting.iqama
  );

  const [models, meta] = engine.buildModels(
    core,
    maghribRoutine,
    ishaRoutine,
    sleepLatency,
    sleepCycle
  );

  const timings = info.todayData.timings;
  const prayers = PRAYER_KEYS.map((key) => {
    const raw = timings[key] || "";
    let at = null;
    try {
      at = engine.prayerDateTime(selectedDate, raw).getTime();
    } catch {
      at = null;
    }
    return { key, label: PRAYER_LABELS[key], at, raw: String(raw) };
  });

  const methodInfo = engine.METHODS[method] || engine.METHODS[DEFAULTS.method];

  return {
    location: {
      country,
      city,
      countryCode: COUNTRY_CODES[country] || null,
      method,
      methodName: methodInfo ? methodInfo.name : "Unknown method",
    },
    date: dateInput || null,
    dateLabel: dateLabel(selectedDate),
    prayers,
    core: {
      maghrib: toMs(core.maghrib),
      isha: toMs(core.isha),
      fajr: toMs(core.fajr),
      night: core.night,
      half: core.half,
      third: core.third,
      sixth: core.sixth,
      twoThirds: core.two_thirds,
      wake: toMs(core.wake),
      lastThird: toMs(core.last_third),
      finalSixth: toMs(core.final_sixth),
    },
    routines: {
      maghrib: serializeRoutine(maghribRoutine),
      isha: serializeRoutine(ishaRoutine),
    },
    models: models.map(serializeModel),
    meta: {
      readyAfterIsha: toMs(meta.ready_after_isha),
      estimatedAsleep: toMs(meta.estimated_asleep),
    },
    settings: {
      travelMinutes,
      sleepLatency,
      sleepCycle,
      maghrib: { ...maghribSetting },
      isha: { ...ishaSetting },
    },
  };
}

async function buildLocationPlan(country, city, dateInput, settings) {
  const selectedDate = parseDateInput(dateInput);
  const info = await fetchNightInfoCached(selectedDate, city, country, settings.method);
  return buildPlanFromNightInfo(country, city, dateInput, selectedDate, settings, info);
}

async function buildPlan(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new HttpError(400, "Invalid JSON body.");
  }
  const country = String(input.country || "").trim();
  const city = String(input.city || "").trim();
  if (!country || !city) throw new HttpError(400, "Choose both a country and a city.");
  const settings = parsePlanSettings(input);
  return buildLocationPlan(country, city, input.date, settings);
}

function parseMonthInput(value) {
  if (typeof value !== "string") {
    throw new HttpError(400, "Month must be in YYYY-MM format.");
  }
  const text = value.trim();
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(text);
  if (!match) throw new HttpError(400, "Month must be in YYYY-MM format.");
  const year = Number(match[1]);
  if (year < 1000 || year > 9999) {
    throw new HttpError(400, "Month must be in YYYY-MM format.");
  }
  const monthIndex = Number(match[2]) - 1;
  return {
    text,
    year,
    monthIndex,
    daysInMonth: new Date(year, monthIndex + 1, 0).getDate(),
  };
}

async function mapWithConcurrency(items, limit, worker) {
  const results = new Array(items.length);
  let nextIndex = 0;
  async function run() {
    for (;;) {
      const index = nextIndex++;
      if (index >= items.length) return;
      results[index] = await worker(items[index], index);
    }
  }
  const workers = Math.min(Math.max(1, limit), items.length);
  await Promise.all(Array.from({ length: workers }, run));
  return results;
}

async function buildMonth(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new HttpError(400, "Invalid JSON body.");
  }
  const month = parseMonthInput(input.month);
  const country = String(input.country || "").trim();
  const city = String(input.city || "").trim();
  if (!country || !city || country.length > 100 || city.length > 120) {
    throw new HttpError(400, "Choose both a country and a city.");
  }
  const settings = parsePlanSettings(input);
  const dayNumbers = Array.from({ length: month.daysInMonth }, (_, index) => index + 1);
  const days = await mapWithConcurrency(dayNumbers, MONTH_CONCURRENCY, async (dayNumber) => {
    const day = new Date(month.year, month.monthIndex, dayNumber);
    const dateStr = formatDateInput(day);
    try {
      const plan = await buildLocationPlan(country, city, dateStr, settings);
      return { date: dateStr, ok: true, plan };
    } catch (err) {
      const info = err instanceof HttpError ? err : classifyUpstreamError(err);
      if (info.status >= 500) {
        // eslint-disable-next-line no-console
        console.error(`[month] ${dateStr} ${city}, ${country}: ${(err && err.message) || err}`);
      }
      return { date: dateStr, ok: false, error: info.message };
    }
  });
  const methodInfo = engine.METHODS[settings.method] || engine.METHODS[DEFAULTS.method];
  return {
    month: month.text,
    location: {
      country,
      city,
      countryCode: COUNTRY_CODES[country] || null,
      method: settings.method,
      methodName: methodInfo ? methodInfo.name : "Unknown method",
    },
    settings: {
      travelMinutes: settings.travelMinutes,
      sleepLatency: settings.sleepLatency,
      sleepCycle: settings.sleepCycle,
      maghrib: { ...settings.maghrib },
      isha: { ...settings.isha },
    },
    days,
  };
}

function parseCompareRequest(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new HttpError(400, "Invalid JSON body.");
  }
  const raw = body.locations;
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new HttpError(400, "Choose at least one country and city.");
  }
  if (raw.length > MAX_COMPARE_LOCATIONS) {
    throw new HttpError(400, "You can compare up to 5 locations at a time.");
  }
  const seen = new Set();
  const locations = raw.map((loc) => {
    if (!loc || typeof loc !== "object" || Array.isArray(loc)) {
      throw new HttpError(400, "Choose both a country and a city.");
    }
    const country = String(loc.country || "").trim();
    const city = String(loc.city || "").trim();
    if (!country || !city || country.length > 100 || city.length > 120) {
      throw new HttpError(400, "Choose both a country and a city.");
    }
    const key = `${country.toLowerCase()}|${city.toLowerCase()}`;
    if (seen.has(key)) {
      throw new HttpError(400, "Each comparison location must be unique.");
    }
    seen.add(key);
    return { country, city };
  });
  return { locations, settings: parsePlanSettings(body), date: body.date };
}

async function buildCompare(input) {
  const { locations, settings, date } = parseCompareRequest(input);
  const results = await Promise.all(
    locations.map(async (loc) => {
      try {
        const plan = await buildLocationPlan(loc.country, loc.city, date, settings);
        return { ok: true, plan };
      } catch (err) {
        const info = err instanceof HttpError ? err : classifyUpstreamError(err);
        if (info.status >= 500) {
          // eslint-disable-next-line no-console
          console.error(`[compare] ${loc.city}, ${loc.country}: ${(err && err.message) || err}`);
        }
        return {
          ok: false,
          location: { country: loc.country, city: loc.city },
          error: info.message,
        };
      }
    })
  );
  return { date: date || null, results };
}

// ---------------------------------------------------------------------------
// HTTP plumbing
// ---------------------------------------------------------------------------

class HttpError extends Error {
  constructor(status, message, retries = 0) {
    super(message);
    this.status = status;
    this.retries = retries;
  }
}

// Turn raw engine/upstream failures into stable, user-friendly HTTP errors.
// `retries` is how many extra attempts the transient case is worth.
function classifyUpstreamError(err) {
  if (err instanceof HttpError) return err;
  const name = err && err.name;
  const message = String((err && err.message) || err || "");
  const cause = err && err.cause;
  const causeCode = cause && (cause.code || cause.name);

  if (name === "AbortError" || name === "TimeoutError") {
    return new HttpError(504, "Prayer-time service timed out. Please try again.", 1);
  }

  const httpMatch = /^HTTP (\d+)$/.exec(message);
  if (httpMatch) {
    const status = Number(httpMatch[1]);
    if (status === 400 || status === 404) {
      return new HttpError(
        404,
        "Prayer times were not found for this city and date. Try another city or check the spelling.",
        0
      );
    }
    if (status === 429) {
      return new HttpError(
        503,
        "Prayer-time service is rate limiting requests. Please wait a moment and try again.",
        2
      );
    }
    if (status >= 500) {
      return new HttpError(503, `Prayer-time service is temporarily unavailable (HTTP ${status}).`, 2);
    }
    return new HttpError(502, "Unexpected response from the prayer-time service. Please try again.", 0);
  }

  // Engine-level payload/parse failures are unexpected, even if the upstream
  // status text happens to contain words like "invalid".
  if (/Cannot parse time|Next-day Fajr must be after Maghrib|Prayer Times API error/i.test(message)) {
    return new HttpError(502, "Unexpected response from the prayer-time service. Please try again.", 1);
  }

  const networkCodes = new Set([
    "ENOTFOUND",
    "EAI_AGAIN",
    "ECONNREFUSED",
    "ECONNRESET",
    "ETIMEDOUT",
    "EHOSTUNREACH",
    "ENETUNREACH",
    "UND_ERR_CONNECT_TIMEOUT",
    "UND_ERR_SOCKET",
  ]);
  if (
    /fetch failed|network|socket/i.test(message) ||
    networkCodes.has(causeCode) ||
    (typeof causeCode === "string" && causeCode.startsWith("UND_ERR"))
  ) {
    return new HttpError(
      502,
      "Could not reach the prayer-time service. Check your internet connection and try again.",
      2
    );
  }

  if (
    /not\s*found|invalid|bad request|no prayer|unable to (?:find|locate|determine|resolve|calculate|get|geocode)\b/i.test(
      message
    )
  ) {
    return new HttpError(
      404,
      "Prayer times were not found for this city and date. Try another city or check the spelling.",
      0
    );
  }

  return new HttpError(502, "Unexpected response from the prayer-time service. Please try again.", 1);
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Content-Length": Buffer.byteLength(body),
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > 1_000_000) {
        reject(new HttpError(413, "Request body too large."));
        req.destroy();
        return;
      }
      raw += chunk;
    });
    req.on("end", () => {
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new HttpError(400, "Invalid JSON body."));
      }
    });
    req.on("error", reject);
  });
}

async function serveStatic(req, res, pathname) {
  const rel = pathname === "/" ? "/index.html" : pathname;
  let decoded;
  try {
    decoded = decodeURIComponent(rel);
  } catch {
    res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Bad request");
    return;
  }
  const filePath = path.normalize(path.join(PUBLIC_DIR, decoded));

  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Forbidden");
    return;
  }

  try {
    const stat = await fsp.stat(filePath);
    if (!stat.isFile()) throw new Error("not a file");
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      "Content-Type": MIME[ext] || "application/octet-stream",
      "Content-Length": stat.size,
      "Cache-Control": "no-cache",
    });
    if (req.method === "HEAD") {
      res.end();
      return;
    }
    fs.createReadStream(filePath).pipe(res);
  } catch {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not found");
  }
}

const server = http.createServer(async (req, res) => {
  let url;
  try {
    url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  } catch {
    res.writeHead(400).end("Bad request");
    return;
  }

  try {
    if (url.pathname === "/api/meta" && req.method === "GET") {
      sendJson(res, 200, {
        ok: true,
        countries: COUNTRY_NAMES,
        countryCodes: COUNTRY_CODES,
        methods: Object.entries(engine.METHODS)
          .map(([id, m]) => ({
            id: Number(id),
            name: m.name,
            short: m.short,
            info: m.info,
            ...(METHOD_DETAILS[Number(id)] || {}),
          }))
          .sort((a, b) => a.id - b.id),
        defaults: DEFAULTS,
        hadith: { text: engine.HADITH_TEXT, url: engine.HADITH_URL },
        githubUrl: engine.GITHUB_URL,
        apiBase: engine.API_BASE,
      });
      return;
    }

    if (url.pathname === "/api/cities" && req.method === "GET") {
      const country = url.searchParams.get("country") || "";
      sendJson(res, 200, { ok: true, cities: getCitiesFor(country).slice() });
      return;
    }

    if (url.pathname === "/api/plan" && req.method === "POST") {
      const body = await readJsonBody(req);
      const plan = await buildPlan(body);
      sendJson(res, 200, { ok: true, plan });
      return;
    }

    if (url.pathname === "/api/month" && req.method === "POST") {
      const body = await readJsonBody(req);
      const report = await buildMonth(body);
      sendJson(res, 200, { ok: true, ...report });
      return;
    }

    if (url.pathname === "/api/compare" && req.method === "POST") {
      const body = await readJsonBody(req);
      const comparison = await buildCompare(body);
      sendJson(res, 200, { ok: true, ...comparison });
      return;
    }

    if (url.pathname.startsWith("/api/")) {
      sendJson(res, 404, { ok: false, error: "Unknown API endpoint." });
      return;
    }

    if (req.method !== "GET" && req.method !== "HEAD") {
      res.writeHead(405, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Method not allowed");
      return;
    }

    await serveStatic(req, res, url.pathname);
  } catch (err) {
    const info = classifyUpstreamError(err);
    if (info.status >= 500 && !(err instanceof HttpError)) {
      // eslint-disable-next-line no-console
      console.error("[api] ", err);
    }
    sendJson(res, info.status, { ok: false, error: info.message });
  }
});

server.listen(PORT, HOST, () => {
  // eslint-disable-next-line no-console
  console.log(`Prophet Dawud Sleep running at http://${HOST}:${PORT}`);
});
