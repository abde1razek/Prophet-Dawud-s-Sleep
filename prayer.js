/*
 * Night of Dawud Planner — core calculation logic (Node.js port)
 *
 * Ported from the Python app.py. All time math works in milliseconds
 * internally; Date objects are used for wall-clock points in time.
 */

// ---------------------------------------------------------------------------
// CONFIG
// ---------------------------------------------------------------------------

const API_BASE = "https://api.aladhan.com/v1";
const DEFAULT_METHOD = 5;
const HADITH_URL = "https://sunnah.com/bukhari:1131";
const GITHUB_URL = "https://github.com/abde1razek";

// Theme
const BG = "#0A0D11";
const PANEL = "#11161D";
const CARD = "#171D25";
const CARD_2 = "#1D2530";
const BORDER = "#29323E";

const TEXT = "#F4F6F8";
const MUTED = "#98A2AF";

const ACCENT = "#D9C58F";
const ACCENT_DARK = "#8F783D";
const SLEEP_COLOR = "#7BC4A4";
const PRAYER_COLOR = "#D6B762";
const AWAKE_COLOR = "#8391A2";
const TRAVEL_COLOR = "#78A8D8";
const WAIT_COLOR = "#E39B76";
const CYCLE_COLOR = "#B99BEA";
const CUSTOM_COLOR = "#80C7D7";

const SUCCESS = "#8BD5AE";
const ERROR = "#FF9A9A";

const HADITH_TEXT =
  'Allah\'s Messenger (ﷺ) told me, "The most beloved prayer to Allah is that ' +
  'of David and the most beloved fasts to Allah are those of David. He used ' +
  'to sleep for half of the night and then pray for one third of the night ' +
  'and again sleep for its sixth part and used to fast on alternate days."';

// ---------------------------------------------------------------------------
// PRAYER CALCULATION METHODS
// ---------------------------------------------------------------------------

const METHODS = {
  5: {
    name: "Egyptian General Authority of Survey",
    short: "Egypt",
    info:
      "Commonly used in Egypt. Prayer times can still differ by a few " +
      "minutes from a local mosque timetable.",
  },
  3: {
    name: "Muslim World League",
    short: "MWL",
    info:
      "Widely used internationally, including by many communities in Europe.",
  },
  4: {
    name: "Umm Al-Qura University, Makkah",
    short: "Umm Al-Qura",
    info:
      "Commonly used in Saudi Arabia and uses Umm Al-Qura conventions.",
  },
  2: {
    name: "Islamic Society of North America",
    short: "ISNA",
    info:
      "Commonly used by many Muslim communities in North America.",
  },
  1: {
    name: "University of Islamic Sciences, Karachi",
    short: "Karachi",
    info:
      "Commonly used in Pakistan and parts of South Asia.",
  },
  8: {
    name: "Gulf Region",
    short: "Gulf",
    info:
      "Calculation parameters commonly used in parts of the Gulf region.",
  },
};

// ---------------------------------------------------------------------------
// TIME HELPERS
// ---------------------------------------------------------------------------

/**
 * Parse "H:MM" or "HH:MM" into [hour, minute].
 */
function extractTime(value) {
  const match = /(\d{1,2}):(\d{2})/.exec(value);
  if (!match) throw new Error(`Cannot parse time: ${value}`);
  return [parseInt(match[1], 10), parseInt(match[2], 10)];
}

/**
 * Build a Date for the given calendar day at the parsed time.
 */
function prayerDateTime(day, value) {
  const [hour, minute] = extractTime(value);
  return new Date(day.getFullYear(), day.getMonth(), day.getDate(), hour, minute, 0, 0);
}

/**
 * Coerce a Date or epoch-ms timestamp into a Date.
 */
function asDate(x) {
  return x instanceof Date ? x : new Date(x);
}

/**
 * Clock string "h:MM AM/PM" with no leading zero on the hour.
 * Accepts a Date or epoch-ms timestamp.
 */
function clock(dt) {
  return formatTime(asDate(dt), true);
}

/**
 * Short clock string "h:MM".
 * Accepts a Date or epoch-ms timestamp.
 */
function shortClock(dt) {
  return formatTime(asDate(dt), false);
}

function formatTime(dt, withAmPm) {
  let hours = dt.getHours();
  const minutes = dt.getMinutes();
  let ampm = "";
  if (withAmPm) {
    ampm = hours >= 12 ? " PM" : " AM";
    hours = hours % 12;
    if (hours === 0) hours = 12;
  }
  const minStr = minutes.toString().padStart(2, "0");
  return `${hours}:${minStr}${ampm}`;
}

/**
 * Format a duration (ms) as "Xh Ym" / "Xh" / "Ym".
 */
function duration(ms) {
  const minutes = Math.max(Math.round(ms / 60000), 0);
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  if (hours && mins) return `${hours}h ${mins}m`;
  if (hours) return `${hours}h`;
  return `${mins}m`;
}

/**
 * Clip [start, end] to [clipStart, clipEnd]. Returns [start, end] or null.
 * All args are timestamps (ms).
 */
function clipSegment(start, end, clipStart, clipEnd) {
  let s = Math.max(start, clipStart);
  let e = Math.min(end, clipEnd);
  if (e <= s) return null;
  return [s, e];
}

/**
 * Sum durations of segments whose kind is "sleep" or "cycle".
 */
function sumSleep(segments) {
  let total = 0;
  for (const seg of segments) {
    if (seg.kind === "sleep" || seg.kind === "cycle") {
      total += seg.end - seg.start;
    }
  }
  return total;
}

/**
 * Overlap of two intervals [startA,endA] and [startB,endB] in ms.
 */
function overlapTd(startA, endA, startB, endB) {
  const s = Math.max(startA, startB);
  const e = Math.min(endA, endB);
  if (e <= s) return 0;
  return e - s;
}

// ---------------------------------------------------------------------------
// LOCATION DATABASE (embedded; replaces pycountry + geonamescache)
// ---------------------------------------------------------------------------

/**
 * Minimal embedded country/city data so the app works offline.
 * Each country: { name, code, cities: [...] }
 */
const COUNTRY_DATA = [
  { name: "Afghanistan", code: "AF", cities: ["Kabul", "Herat", "Mazar-i-Sharif", "Kandahar", "Jalalabad"] },
  { name: "Albania", code: "AL", cities: ["Tirana", "Durrës", "Vlorë", "Shkodër", "Elbasan"] },
  { name: "Algeria", code: "DZ", cities: ["Algiers", "Oran", "Constantine", "Annaba", "Blida"] },
  { name: "Andorra", code: "AD", cities: ["Andorra la Vella", "Escaldes-Engordany", "Encamp", "Sant Julià de Lòria", "La Massana"] },
  { name: "Angola", code: "AO", cities: ["Luanda", "Huambo", "Lobito", "Benguela", "Kuito"] },
  { name: "Argentina", code: "AR", cities: ["Buenos Aires", "Córdoba", "Rosario", "Mendoza", "La Plata"] },
  { name: "Australia", code: "AU", cities: ["Sydney", "Melbourne", "Brisbane", "Perth", "Adelaide"] },
  { name: "Austria", code: "AT", cities: ["Vienna", "Graz", "Linz", "Salzburg", "Innsbruck"] },
  { name: "Bahrain", code: "BH", cities: ["Manama", "Riffa", "Muharraq", "Hamad Town", "A'ali"] },
  { name: "Bangladesh", code: "BD", cities: ["Dhaka", "Chittagong", "Khulna", "Rajshahi", "Sylhet"] },
  { name: "Belgium", code: "BE", cities: ["Brussels", "Antwerp", "Ghent", "Charleroi", "Liège"] },
  { name: "Brazil", code: "BR", cities: ["São Paulo", "Rio de Janeiro", "Brasília", "Salvador", "Fortaleza"] },
  { name: "Canada", code: "CA", cities: ["Toronto", "Montreal", "Vancouver", "Calgary", "Ottawa"] },
  { name: "Chad", code: "TD", cities: ["N'Djamena", "Moundou", "Sarh", "Abéché", "Kélo"] },
  { name: "China", code: "CN", cities: ["Beijing", "Shanghai", "Guangzhou", "Shenzhen", "Chengdu"] },
  { name: "Comoros", code: "KM", cities: ["Moroni", "Moutsamoudou", "Fomboni", "Domoni", "Tsembehou"] },
  { name: "Djibouti", code: "DJ", cities: ["Djibouti City", "Ali Sabieh", "Tadjoura", "Obock", "Dikhil"] },
  { name: "Egypt", code: "EG", cities: ["Cairo", "Alexandria", "Giza", "Shubra El-Kheima", "Port Said", "Suez", "Luxor", "Asyut", "Ismailia", "Fayoum", "Tanta", "Zagazig", "Aswan", "Damietta", "Damanhur"] },
  { name: "Eritrea", code: "ER", cities: ["Asmara", "Keren", "Massawa", "Assab", "Mendefera"] },
  { name: "Ethiopia", code: "ET", cities: ["Addis Ababa", "Dire Dawa", "Mekelle", "Gondar", "Adama"] },
  { name: "France", code: "FR", cities: ["Paris", "Marseille", "Lyon", "Toulouse", "Nice"] },
  { name: "Germany", code: "DE", cities: ["Berlin", "Hamburg", "Munich", "Cologne", "Frankfurt"] },
  { name: "Ghana", code: "GH", cities: ["Accra", "Kumasi", "Tamale", "Sekondi-Takoradi", "Sunyani"] },
  { name: "India", code: "IN", cities: ["Delhi", "Mumbai", "Bangalore", "Hyderabad", "Chennai", "Kolkata", "Pune", "Ahmedabad"] },
  { name: "Indonesia", code: "ID", cities: ["Jakarta", "Surabaya", "Medan", "Bandung", "Bekasi"] },
  { name: "Iran", code: "IR", cities: ["Tehran", "Mashhad", "Isfahan", "Karaj", "Shiraz", "Tabriz", "Qom", "Ahvaz", "Rasht", "Kermanshah", "Urmia"] },
  { name: "Iraq", code: "IQ", cities: ["Baghdad", "Basra", "Mosul", "Erbil", "Sulaymaniyah", "Najaf", "Karbala", "Kirkuk", "Nasiriyah", "Hillah"] },
  { name: "Ireland", code: "IE", cities: ["Dublin", "Cork", "Galway", "Limerick", "Waterford"] },
  { name: "Italy", code: "IT", cities: ["Rome", "Milan", "Naples", "Turin", "Palermo", "Genoa", "Bologna", "Florence", "Bari", "Catania"] },
  { name: "Jordan", code: "JO", cities: ["Amman", "Zarqa", "Irbid", "Russeifa", "Wadi Al Seer"] },
  { name: "Kenya", code: "KE", cities: ["Nairobi", "Mombasa", "Kisumu", "Nakuru", "Eldoret"] },
  { name: "Kuwait", code: "KW", cities: ["Kuwait City", "Hawalli", "Farwaniya", "Ahmadi", "Jabriya"] },
  { name: "Lebanon", code: "LB", cities: ["Beirut", "Tripoli", "Sidon", "Tyre", "Nabatieh", "Baalbek"] },
  { name: "Libya", code: "LY", cities: ["Tripoli", "Benghazi", "Misrata", "Bayda", "Zliten"] },
  { name: "Malaysia", code: "MY", cities: ["Kuala Lumpur", "George Town", "Ipoh", "Shah Alam", "Petaling Jaya"] },
  { name: "Mauritania", code: "MR", cities: ["Nouakchott", "Nouadhibou", "Néma", "Kaédi", "Rosso"] },
  { name: "Morocco", code: "MA", cities: ["Casablanca", "Rabat", "Fes", "Marrakech", "Tangier", "Salé", "Meknes", "Oujda", "Kenitra", "Agadir"] },
  { name: "Nigeria", code: "NG", cities: ["Lagos", "Kano", "Ibadan", "Kaduna", "Port Harcourt", "Abuja", "Benin City", "Maiduguri", "Zaria", "Jos"] },
  { name: "Oman", code: "OM", cities: ["Muscat", "Seeb", "Salalah", "Sohar", "Bawshar", "Nizwa", "Sur", "Barka", "Rustaq", "Ibra"] },
  { name: "Pakistan", code: "PK", cities: ["Karachi", "Lahore", "Faisalabad", "Rawalpindi", "Peshawar", "Islamabad", "Multan", "Hyderabad", "Gujranwala", "Sialkot", "Quetta", "Sukkur", "Sargodha", "Bahawalpur", "Rahim Yar Khan", "Sahiwal", "Okara", "Wah Cantonment", "Dera Ghazi Khan", "Kasur", "Sheikhupura", "Jhelum", "Sahiwal", "Kamoke", "Mandi Bahauddin", "Mianwali", "Vehari", "Gujrat", "Shikarpur", "Jacobabad", "Larkana", "Nawabshah"] },
  { name: "Palestine", code: "PS", cities: ["Gaza", "Hebron", "Ramallah", "Nablus", "Bethlehem", "Jenin", "Tulkarm", "Qalqilya", "Al-Bireh", "Beit Lahia", "Beit Hanoun", "Khan Yunis", "Rafah", "Deir al-Balah", "Jabalia"] },
  { name: "Qatar", code: "QA", cities: ["Doha", "Al Rayyan", "Al Wakrah", "Al Khor", "Umm Salal"] },
  { name: "Saudi Arabia", code: "SA", cities: ["Riyadh", "Jeddah", "Mecca", "Medina", "Dammam", "Taif", "Tabuk", "Khamis Mushait", "Al-Ahsa", "Hafar Al-Batin", "Arar", "Sakaka", "Jubail", "Yanbu", "Abha", "Najran", "Hail", "Al Baha", "Jizan", "Qassim", "Dhahran", "Khobar", "Ras Tanura", "Dawadmi", "Wadi ad-Dawasir", "Afif", "Qurayyat", "Afif", "Al Kharj", "Al Qunfudhah", "Balqarn", "Baljurashi", "Bisha", "Farasan", "Gizan", "Huraimila", "Khafji", "Layla", "Munaikh", "Qara", "Rahimah", "Ras Al-Khair", "Safwa", "Salwa", "Sharah", "Sulail", "Tathlith", "Turaif", "Umm Lajj", "Wadi Bin Hashbal", "Zulfi"] },
  { name: "Senegal", code: "SN", cities: ["Dakar", "Pikine", "Touba", "Thiès", "Kaolack", "Saint-Louis", "Diourbel", "Fatick", "Ziguinchor", "Rufisque"] },
  { name: "Sierra Leone", code: "SL", cities: ["Freetown", "Bo", "Kenema", "Makeni", "Koidu"] },
  { name: "Singapore", code: "SG", cities: ["Singapore"] },
  { name: "Somalia", code: "SO", cities: ["Mogadishu", "Hargeisa", "Bosaso", "Kismayo", "Galkayo"] },
  { name: "South Africa", code: "ZA", cities: ["Johannesburg", "Cape Town", "Durban", "Pretoria", "Port Elizabeth"] },
  { name: "Spain", code: "ES", cities: ["Madrid", "Barcelona", "Valencia", "Seville", "Zaragoza", "Málaga", "Murcia", "Palma"] },
  { name: "Sudan", code: "SD", cities: ["Khartoum", "Omdurman", "Khartoum North", "Port Sudan", "Kassala", "El Obeid", "Nyala", "Wad Madani", "Al-Qadarif", "Sannar", "Dongola", "Atbara", "Ed Dueim", "Kosti", "Shendi", "Renk", "Sawakin", "Abu Zabad", "Kassala", "El Fau", "Ad-Damazin", "Ed Damazin", "Fasha", "Gadarif", "Ghatin", "Gineina", "Jebel Awliya", "Kajbar", "Kassala", "Khor Abu Habl", "Korti", "Kowgi", "Melliet", "Nora", "Rubatab", "Sawakin", "Shendi", "Singa", "Tandalti", "Um Ruwaba", "Umb Kaddada", "Wad Banda", "Zalingei"] },
  { name: "Sweden", code: "SE", cities: ["Stockholm", "Gothenburg", "Malmö", "Uppsala", "Västerås"] },
  { name: "Switzerland", code: "CH", cities: ["Zurich", "Geneva", "Basel", "Lausanne", "Bern"] },
  { name: "Syria", code: "SY", cities: ["Damascus", "Aleppo", "Homs", "Latakia", "Hama", "Idlib", "Deir ez-Zor", "Raqqa", "Al-Hasakah", "Qamishli", "Daraa", "As-Suwayda", "Tartous", "Palmyra", "Al-Thawrah", "Menbij", "Jisr ash-Shugur", "Abu Kamal", "Al-Bab", "Al-Malikiyah", "Armanaz", "Ar-Rastan", "Baniyas", "Darkoush", "Deir ez-Zor", "Douma", "Emar", "Harem", "Jarablus", "Jassim", "Jisr al-Shughur", "Kafranbel", "Khan Shaykhun", "Maarat al-Numan", "Muhambal", "Mreh", "Nawa", "Qalaat al-Madiq", "Qardaha", "Raqqa", "Ras al-Ayn", "Salamiyah", "Sarmin", "Sharah", "Souran", "Sweda", "Tell Abyad", "Tall Rifaat", "Tartus", "Zabdani", "Zaidiyah"] },
  { name: "Tunisia", code: "TN", cities: ["Tunis", "Sfax", "Sousse", "Ettadhamen", "Kairouan", "Gabès", "Bizerte", "Ariana", "Gafsa", "Ksar Hellal"] },
  { name: "Turkey", code: "TR", cities: ["Istanbul", "Ankara", "Izmir", "Bursa", "Adana", "Gaziantep", "Konya", "Antalya", "Diyarbakır", "Mersin", "Samsun", "Sanliurfa", "Malatya", "Kayseri", "Trabzon", "Erzurum", "Van", "Eskisehir", "Diyarbakir", "Kahramanmaras", "Denizli", "Sivas", "Adiyaman", "Elazig", "Ordu", "Usak", "Sivas", "Tokat", "Cankiri", "Corum", "Aksaray", "Karaman", "Konya", "Niğde", "Mardin", "Batman", "Siirt", "Sirnak", "Mus", "Bitlis", "Hakkari", "Agri", "Kars", "Ardahan", "Igdir", "Yalova", "Bolu", "Duzce", "Zonguldak", "Kastamonu", "Sinop", "Samsun", "Tokat", "Amasya", "Ordu", "Giresun", "Trabzon", "Rize", "Artvin", "Ardahan", "Kars", "Agri", "Igdir", "Erzurum", "Bayburt", "Gumushane", "Trabzon", "Rize", "Artvin", "Ardahan", "Kars", "Agri", "Mus", "Bitlis", "Van", "Hakkari", "Sirnak", "Siirt", "Batman", "Mardin", "Sanliurfa", "Diyarbakir", "Elazig", "Bingol", "Tunceli", "Erzincan", "Gumushane", "Ordu", "Giresun", "Trabzon", "Rize", "Artvin", "Ardahan", "Kars", "Agri", "Igdir", "Erzurum"] },
  { name: "Uganda", code: "UG", cities: ["Kampala", "Gulu", "Lira", "Mbarara", "Jinja"] },
  { name: "United Arab Emirates", code: "AE", cities: ["Dubai", "Abu Dhabi", "Sharjah", "Al Ain", "Ajman"] },
  { name: "United Kingdom", code: "GB", cities: ["London", "Birmingham", "Manchester", "Glasgow", "Liverpool", "Leeds", "Edinburgh", "Bristol"] },
  { name: "United States", code: "US", cities: ["New York", "Los Angeles", "Chicago", "Houston", "Phoenix", "Philadelphia", "San Antonio", "San Diego", "Dallas", "San Jose", "Dearborn", "Patterson", "Brooklyn", "Houston", "Chicago", "Los Angeles"] },
  { name: "Yemen", code: "YE", cities: ["Sana'a", "Aden", "Taiz", "Hodeidah", "Mukalla", "Ibb", "Dhamar", "Say'un", "Zabid", "Al Hudaydah"] },
];

function buildLocationMap() {
  const countryNameToCode = new Map();
  const citiesByCountry = new Map();
  const countryNames = [];
  for (const c of COUNTRY_DATA) {
    countryNameToCode.set(c.name, c.code);
    countryNames.push(c.name);
    citiesByCountry.set(c.code, [...c.cities].sort());
  }
  countryNames.sort();
  return { countryNameToCode, citiesByCountry, countryNames };
}

const { countryNameToCode, citiesByCountry, countryNames } = buildLocationMap();

function getCities(countryName) {
  const code = countryNameToCode.get(countryName);
  if (!code) return [];
  return citiesByCountry.get(code) || [];
}

// ---------------------------------------------------------------------------
// PRAYER TIMES API
// ---------------------------------------------------------------------------

async function fetchPrayerData(day, city, country, method) {
  const dateStr = `${String(day.getDate()).padStart(2, "0")}-${String(day.getMonth() + 1).padStart(2, "0")}-${day.getFullYear()}`;
  const url = `${API_BASE}/timingsByCity/${dateStr}`;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 20000);
  try {
    const resp = await fetch(`${url}?city=${encodeURIComponent(city)}&country=${encodeURIComponent(country)}&method=${method}`, { signal: controller.signal });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const payload = await resp.json();
    if (payload.code !== 200) throw new Error(payload.status || "Prayer Times API error");
    return payload.data;
  } finally {
    clearTimeout(timeoutId);
  }
}

async function fetchNightInformation(selectedDate, city, country, method) {
  const todayData = await fetchPrayerData(selectedDate, city, country, method);
  const tomorrowDate = new Date(selectedDate);
  tomorrowDate.setDate(tomorrowDate.getDate() + 1);
  const tomorrowData = await fetchPrayerData(tomorrowDate, city, country, method);

  const today = todayData.timings;
  const tomorrow = tomorrowData.timings;

  return {
    todayData,
    tomorrowData,
    maghrib: prayerDateTime(selectedDate, today.Maghrib),
    isha: prayerDateTime(selectedDate, today.Isha),
    fajr_next: prayerDateTime(tomorrowDate, tomorrow.Fajr),
  };
}

// ---------------------------------------------------------------------------
// NIGHT CORE
// ---------------------------------------------------------------------------

function calculateNightCore(maghrib, isha, fajr) {
  const night = fajr.getTime() - maghrib.getTime();
  if (night <= 0) throw new Error("Next-day Fajr must be after Maghrib.");

  const half = night / 2;
  const third = night / 3;
  const sixth = night / 6;

  return {
    maghrib,
    isha,
    fajr,
    night,
    half,
    third,
    sixth,
    wake: new Date(maghrib.getTime() + half),
    last_third: new Date(maghrib.getTime() + night * (2 / 3)),
    final_sixth: new Date(maghrib.getTime() + night * (5 / 6)),
    two_thirds: night * (2 / 3),
  };
}

// ---------------------------------------------------------------------------
// PRAYER ROUTINE
// ---------------------------------------------------------------------------

function buildPrayerRoutine(prayerName, prayerTime, place, prayerMinutes, travelMinutes, iqamaWaitMinutes) {
  const prayerDelta = prayerMinutes * 60000;
  const prayerTimeMs = prayerTime.getTime();

  if (place === "Home") {
    const prayerStart = prayerTimeMs;
    const prayerEnd = prayerStart + prayerDelta;
    return {
      name: prayerName,
      place,
      start: prayerTimeMs,
      adhan: prayerTimeMs,
      departure: null,
      arrival: null,
      iqama_time: null,
      prayer_start: prayerStart,
      prayer_end: prayerEnd,
      end: prayerEnd,
      late_by: 0,
      segments: [
        { name: `${prayerName} prayer`, start: prayerStart, end: prayerEnd, kind: "prayer" },
      ],
      prayer_minutes: prayerMinutes,
      travel_minutes: 0,
      iqama_wait_minutes: 0,
    };
  }

  const travelDelta = travelMinutes * 60000;
  const iqamaDelta = iqamaWaitMinutes * 60000;
  const iqamaTime = prayerTimeMs + iqamaDelta;
  const departure = prayerTimeMs;
  const arrival = departure + travelDelta;
  const prayerStart = Math.max(arrival, iqamaTime);
  const lateBy = Math.max(arrival - iqamaTime, 0);
  const prayerEnd = prayerStart + prayerDelta;
  const returnHome = prayerEnd + travelDelta;

  const segments = [];
  if (travelMinutes) {
    segments.push({ name: `Travel to ${prayerName}`, start: departure, end: arrival, kind: "travel" });
  }
  if (arrival < iqamaTime) {
    segments.push({ name: "Wait for iqama", start: arrival, end: iqamaTime, kind: "wait" });
  }
  segments.push({ name: `${prayerName} prayer`, start: prayerStart, end: prayerEnd, kind: "prayer" });
  if (travelMinutes) {
    segments.push({ name: "Travel home", start: prayerEnd, end: returnHome, kind: "travel" });
  }

  return {
    name: prayerName,
    place,
    start: prayerTimeMs,
    adhan: prayerTimeMs,
    departure,
    arrival,
    iqama_time: iqamaTime,
    prayer_start: prayerStart,
    prayer_end: prayerEnd,
    end: returnHome,
    late_by: lateBy,
    segments,
    prayer_minutes: prayerMinutes,
    travel_minutes: travelMinutes,
    iqama_wait_minutes: iqamaWaitMinutes,
  };
}

// ---------------------------------------------------------------------------
// MODEL HELPERS
// ---------------------------------------------------------------------------

function postIshaAwakeTime(model, core) {
  let total = 0;
  const isha = core.isha.getTime();
  const fajr = core.fajr.getTime();
  for (const seg of (model.segments || [])) {
    if (!{ awake: 1, travel: 1, wait: 1 }[seg.kind]) continue;
    total += overlapTd(seg.start, seg.end, isha, fajr);
  }
  return total;
}

function modelNightStart(model, core) {
  return (model.night_start !== undefined ? model.night_start : core.maghrib.getTime());
}

function modelNightEnd(model, core) {
  return (model.night_end !== undefined ? model.night_end : core.fajr.getTime());
}

function modelNightLength(model, core) {
  return modelNightEnd(model, core) - modelNightStart(model, core);
}

function modelHalfDuration(model, core) {
  return (model.night_half !== undefined ? model.night_half : modelNightLength(model, core) / 2);
}

function modelThirdDuration(model, core) {
  return (model.night_third !== undefined ? model.night_third : modelNightLength(model, core) / 3);
}

function modelSixthDuration(model, core) {
  return (model.night_sixth !== undefined ? model.night_sixth : modelNightLength(model, core) / 6);
}

// ---------------------------------------------------------------------------
// SLEEP SEGMENTS BETWEEN BUSY WINDOWS
// ---------------------------------------------------------------------------

function sleepSegmentsBetween(start, end, busyWindows) {
  if (end <= start) return [];
  const clipped = [];
  for (const [bs, be] of busyWindows) {
    const ov = clipSegment(bs, be, start, end);
    if (ov) clipped.push(ov);
  }
  clipped.sort((a, b) => a[0] - b[0]);
  const merged = [];
  for (const [bs, be] of clipped) {
    if (!merged.length || bs > merged[merged.length - 1][1]) {
      merged.push([bs, be]);
    } else {
      merged[merged.length - 1][1] = Math.max(merged[merged.length - 1][1], be);
    }
  }
  const result = [];
  let cursor = start;
  for (const [bs, be] of merged) {
    if (bs > cursor) {
      result.push({ name: "Sleep", start: cursor, end: bs, kind: "sleep" });
    }
    cursor = Math.max(cursor, be);
  }
  if (cursor < end) {
    result.push({ name: "Sleep", start: cursor, end: end, kind: "sleep" });
  }
  return result;
}

// ---------------------------------------------------------------------------
// MODELS
// ---------------------------------------------------------------------------

function buildModels(core, maghribRoutine, ishaRoutine, sleepLatencyMinutes = 10, sleepCycleMinutes = 90) {
  const M = core.maghrib.getTime();
  const I = core.isha.getTime();
  const F = core.fajr.getTime();
  const HALF = core.half;
  const THIRD = core.third;
  const SIXTH = core.sixth;
  const WAKE = core.wake.getTime();
  const FINAL_SIXTH = core.final_sixth.getTime();

  const sleepLatency = sleepLatencyMinutes * 60000;
  const cycle = sleepCycleMinutes * 60000;

  const readyAfterIsha = ishaRoutine.end;
  const practicalSleepStart = Math.min(readyAfterIsha + sleepLatency, F);

  const models = [];

  // MODEL 1 — Exact Hadith Fractions
  models.push({
    name: "1. Exact Hadith Fractions",
    description: "The complete Maghrib → Fajr night is divided directly into 1/2 sleep, 1/3 prayer and 1/6 sleep.",
    segments: [
      { name: "Sleep", start: M, end: WAKE, kind: "sleep" },
      { name: "Prayer / Qiyam", start: WAKE, end: FINAL_SIXTH, kind: "prayer" },
      { name: "Sleep", start: FINAL_SIXTH, end: F, kind: "sleep" },
    ],
    total_sleep: HALF + SIXTH,
    qiyam: THIRD,
    wake: WAKE,
    sleep_again: FINAL_SIXTH,
    note: "Pure mathematical fraction model. It does not subtract Maghrib, Isha or travel time.",
  });

  // MODEL 2 — Sleep After Isha
  const firstSleepStart = Math.min(Math.max(practicalSleepStart, I), WAKE);
  const firstSleep = Math.max(WAKE - firstSleepStart, 0);

  const segments2 = [];
  segments2.push(...ishaRoutine.segments);
  if (ishaRoutine.end < practicalSleepStart) {
    segments2.push({ name: "Prepare / fall asleep", start: ishaRoutine.end, end: practicalSleepStart, kind: "awake" });
  }
  if (firstSleepStart < WAKE) {
    segments2.push({ name: "Sleep", start: firstSleepStart, end: WAKE, kind: "sleep" });
  }
  const practicalQiyamStart = Math.max(WAKE, practicalSleepStart);
  if (practicalQiyamStart < FINAL_SIXTH) {
    segments2.push({ name: "Prayer / Qiyam", start: practicalQiyamStart, end: FINAL_SIXTH, kind: "prayer" });
  }
  segments2.push({ name: "Final sleep", start: FINAL_SIXTH, end: F, kind: "sleep" });

  const model2Qiyam = Math.max(FINAL_SIXTH - practicalQiyamStart, 0);
  models.push({
    name: "2. Sleep After Isha",
    description: "The hadith boundaries still use the full Maghrib→Fajr night. Isha prayer is shown separately; mosque return travel and the fall-asleep buffer count as post-Isha awake time before sleep.",
    segments: segments2,
    total_sleep: firstSleep + SIXTH,
    qiyam: model2Qiyam,
    wake: practicalQiyamStart,
    sleep_again: FINAL_SIXTH,
    note: `Isha prayer ends ${clock(new Date(ishaRoutine.prayer_end))}. Ready after the routine ${clock(new Date(readyAfterIsha))}. Estimated asleep ${clock(new Date(practicalSleepStart))}.`,
  });

  // MODEL 3 — Post-Isha Fraction Plan
  let remainingStart = practicalSleepStart;
  if (remainingStart >= F) remainingStart = F - 60000;
  const remainingNight = F - remainingStart;
  const pHalf = remainingNight / 2;
  const pThird = remainingNight / 3;
  const pSixth = remainingNight / 6;
  const pWake = remainingStart + pHalf;
  const pFinalSixth = F - pSixth;

  models.push({
    name: "3. Post-Isha Fraction Plan",
    description: "Wait until the Isha routine is finished and you are estimated asleep, then divide the remaining time to Fajr into 1/2 sleep, 1/3 prayer and 1/6 sleep.",
    segments: [
      { name: "Awake / prayer routine", start: M, end: remainingStart, kind: "awake" },
      { name: "Sleep", start: remainingStart, end: pWake, kind: "sleep" },
      { name: "Prayer / Qiyam", start: pWake, end: pFinalSixth, kind: "prayer" },
      { name: "Sleep", start: pFinalSixth, end: F, kind: "sleep" },
    ],
    total_sleep: pHalf + pSixth,
    qiyam: pThird,
    wake: pWake,
    sleep_again: pFinalSixth,
    note: "This applies the fractions to the practical remaining sleep window rather than the complete Maghrib → Fajr night.",
  });

  // MODEL 4 — Prayer-Routine Recovery
  const busyWindows = [
    [maghribRoutine.start, maghribRoutine.end],
    [ishaRoutine.start, ishaRoutine.end],
  ];
  const firstHalfSleepSegments = sleepSegmentsBetween(M, WAKE, busyWindows);
  const firstHalfActualSleep = sumSleep(firstHalfSleepSegments);
  const lostFirstHalfSleep = Math.max(HALF - firstHalfActualSleep, 0);
  const desiredSecondSleep = SIXTH + lostFirstHalfSleep;
  const qiyamStart = Math.max(WAKE, ishaRoutine.end);
  const desiredSecondSleepStart = F - desiredSecondSleep;
  const compensatedSleepStart = Math.max(desiredSecondSleepStart, qiyamStart);
  const actualSecondSleep = Math.max(F - compensatedSleepStart, 0);
  const compensatedQiyam = Math.max(compensatedSleepStart - qiyamStart, 0);

  const segments4 = [...firstHalfSleepSegments];
  for (const routine of [maghribRoutine, ishaRoutine]) {
    segments4.push(...routine.segments);
  }
  if (qiyamStart < compensatedSleepStart) {
    segments4.push({ name: "Prayer / Qiyam", start: qiyamStart, end: compensatedSleepStart, kind: "prayer" });
  }
  if (compensatedSleepStart < F) {
    segments4.push({ name: "Second sleep", start: compensatedSleepStart, end: F, kind: "sleep" });
  }
  segments4.sort((a, b) => a.start - b.start);

  const recovered = Math.max(actualSecondSleep - SIXTH, 0);
  const unrecovered = Math.max(lostFirstHalfSleep - recovered, 0);
  const noteParts = [`First-half sleep lost to prayer/travel: ${duration(lostFirstHalfSleep)}. Recovered later: ${duration(recovered)}.`];
  if (unrecovered > 0) noteParts.push(` Unrecovered: ${duration(unrecovered)}.`);

  models.push({
    name: "4. Prayer-Routine Recovery",
    description: "Treat Maghrib/Isha prayer and mosque travel as real awake time. Sleep missed from the theoretical first half is added to the last sleep block when there is enough room.",
    segments: segments4,
    total_sleep: firstHalfActualSleep + actualSecondSleep,
    qiyam: compensatedQiyam,
    wake: qiyamStart,
    sleep_again: compensatedSleepStart,
    note: noteParts.join(""),
  });

  // MODEL 5 — Maghrib-to-Isha Qiyam Credit
  const preIshaCreditEnd = Math.min(ishaRoutine.prayer_end, F);
  const preIshaCredit = Math.max(preIshaCreditEnd - M, 0);
  const creditedBeforeSleep = Math.min(preIshaCredit, THIRD);
  const qiyamRemaining = Math.max(THIRD - creditedBeforeSleep, 0);
  const sleepAfterIsha = Math.min(practicalSleepStart, F);
  let laterQiyamEnd = FINAL_SIXTH;
  let laterWake, actualLaterQiyam, qiyamShortfall, sleepAgain;
  let totalSleep5, displayedWake;

  if (qiyamRemaining > 0) {
    const requestedLaterWake = laterQiyamEnd - qiyamRemaining;
    laterWake = Math.max(requestedLaterWake, sleepAfterIsha);
    actualLaterQiyam = Math.max(laterQiyamEnd - laterWake, 0);
    qiyamShortfall = Math.max(qiyamRemaining - actualLaterQiyam, 0);
    sleepAgain = laterQiyamEnd;
  } else {
    laterWake = F;
    actualLaterQiyam = 0;
    qiyamShortfall = 0;
    sleepAgain = F;
  }

  const segments5 = [];
  segments5.push(...maghribRoutine.segments);
  const betweenStart = Math.max(maghribRoutine.end, M);
  if (betweenStart < I) {
    segments5.push({ name: "Qiyam until Isha", start: betweenStart, end: I, kind: "prayer" });
  }
  segments5.push(...ishaRoutine.segments);
  if (ishaRoutine.end < sleepAfterIsha) {
    segments5.push({ name: "Prepare / fall asleep", start: ishaRoutine.end, end: sleepAfterIsha, kind: "awake" });
  }
  if (qiyamRemaining > 0) {
    if (sleepAfterIsha < laterWake) {
      segments5.push({ name: "Sleep after Isha", start: sleepAfterIsha, end: laterWake, kind: "sleep" });
    }
    if (laterWake < laterQiyamEnd) {
      segments5.push({ name: "Remaining Qiyam", start: laterWake, end: laterQiyamEnd, kind: "prayer" });
    }
    if (laterQiyamEnd < F) {
      segments5.push({ name: "Final sleep", start: laterQiyamEnd, end: F, kind: "sleep" });
    }
    totalSleep5 = Math.max(laterWake - sleepAfterIsha, 0) + Math.max(F - laterQiyamEnd, 0);
    displayedWake = laterWake;
  } else {
    if (sleepAfterIsha < F) {
      segments5.push({ name: "Sleep after Isha", start: sleepAfterIsha, end: F, kind: "sleep" });
    }
    totalSleep5 = Math.max(F - sleepAfterIsha, 0);
    displayedWake = F;
  }

  const note5Parts = [
    `Target 1/3 = ${duration(THIRD)}. `,
    `Maghrib → end of Isha routine = ${duration(preIshaCredit)}. `,
    `Remaining later Qiyam = ${duration(qiyamRemaining)}.`,
  ];
  if (qiyamShortfall > 0) note5Parts.push(` Timing leaves a shortfall of ${duration(qiyamShortfall)}.`);
  if (qiyamRemaining === 0) note5Parts.push(" No later wake is needed in this planning model.");

  models.push({
    name: "5. Maghrib-to-Isha Qiyam Credit",
    description: "Count the elapsed Maghrib-to-Isha routine period toward the one-third Qiyam target. Sleep after the routine, and only wake later if that contribution is shorter than one third of the night.",
    segments: segments5,
    total_sleep: totalSleep5,
    qiyam: creditedBeforeSleep + actualLaterQiyam,
    wake: displayedWake,
    sleep_again: sleepAgain,
    note: note5Parts.join(""),
  });

  // MODEL 6 — Sleep Cycle Planning
  const cycleStart = practicalSleepStart;
  const finalCycleStart = F - cycle;
  const cycleCandidates = [];
  if (cycleStart < finalCycleStart) {
    const maxCycles = Math.floor((finalCycleStart - cycleStart) / cycle);
    for (let count = 1; count <= maxCycles; count++) {
      const cycleEnd = cycleStart + cycle * count;
      if (cycleEnd < finalCycleStart) {
        cycleCandidates.push([count, cycleEnd]);
      }
    }
  }

  let firstCycleCount = 0;
  let cycleWake = cycleStart;
  if (cycleCandidates.length) {
    cycleCandidates.sort((a, b) => Math.abs((a[1] - WAKE)) - Math.abs((b[1] - WAKE)));
    firstCycleCount = cycleCandidates[0][0];
    cycleWake = cycleCandidates[0][1];
  }

  const finalCycleCount = finalCycleStart >= cycleWake ? 1 : 0;

  const segments6 = [];
  if (cycleStart > M) {
    segments6.push({ name: "Awake / prayer routine", start: M, end: cycleStart, kind: "awake" });
  }
  if (firstCycleCount && cycleStart < cycleWake) {
    const label = `Sleep (${firstCycleCount} cycle${firstCycleCount !== 1 ? "s" : ""})`;
    segments6.push({ name: label, start: cycleStart, end: cycleWake, kind: "cycle" });
  }
  if (finalCycleCount && cycleWake < finalCycleStart) {
    segments6.push({ name: "Prayer / Qiyam", start: cycleWake, end: finalCycleStart, kind: "prayer" });
  }
  if (finalCycleCount) {
    segments6.push({ name: "Final sleep cycle", start: finalCycleStart, end: F, kind: "cycle" });
  }

  const cycleTotalSleep = cycle * firstCycleCount + (finalCycleCount ? cycle : 0);
  const cycleQiyam = finalCycleCount ? Math.max(finalCycleStart - cycleWake, 0) : 0;

  models.push({
    name: "6. Sleep Cycle Plan",
    description: `Uses an adjustable ${sleepCycleMinutes}-minute planning cycle. Complete cycles are placed around the Qiyam period.`,
    segments: segments6,
    total_sleep: cycleTotalSleep,
    qiyam: cycleQiyam,
    wake: cycleWake,
    sleep_again: finalCycleCount ? finalCycleStart : F,
    note: `Approximate plan: ${firstCycleCount} first cycle(s) + ${finalCycleCount} final cycle. Real sleep cycles vary; the selected cycle length is only a planning aid.`,
  });

  // MODEL 7 — Night After Isha Prayer (Isha End → Fajr)
  const afterIshaStart = Math.min(ishaRoutine.prayer_end, F);
  const afterIshaNight = Math.max(F - afterIshaStart, 0);
  const aiHalf = afterIshaNight / 2;
  const aiThird = afterIshaNight / 3;
  const aiSixth = afterIshaNight / 6;
  const aiWake = afterIshaStart + aiHalf;
  const aiFinalSixth = afterIshaStart + afterIshaNight * (5 / 6);
  const aiSleepReady = Math.min(ishaRoutine.end + sleepLatency, F);

  const aiSegments = [];
  if (ishaRoutine.place === "Mosque" && ishaRoutine.prayer_end < ishaRoutine.end) {
    aiSegments.push({ name: "Travel home after Isha", start: ishaRoutine.prayer_end, end: ishaRoutine.end, kind: "travel" });
  }
  if (ishaRoutine.end < aiSleepReady) {
    aiSegments.push({ name: "Prepare / fall asleep", start: ishaRoutine.end, end: aiSleepReady, kind: "awake" });
  }
  const aiFirstSleepStart = Math.max(aiSleepReady, afterIshaStart);
  if (aiFirstSleepStart < aiWake) {
    aiSegments.push({ name: "Sleep", start: aiFirstSleepStart, end: aiWake, kind: "sleep" });
  }
  if (aiWake < aiFinalSixth) {
    aiSegments.push({ name: "Prayer / Qiyam", start: aiWake, end: aiFinalSixth, kind: "prayer" });
  }
  if (aiFinalSixth < F) {
    aiSegments.push({ name: "Final sleep", start: aiFinalSixth, end: F, kind: "sleep" });
  }
  const aiFirstSleep = Math.max(aiWake - aiFirstSleepStart, 0);

  models.push({
    name: "7. Night After Isha Prayer (Isha End → Fajr)",
    description: "The fraction clock starts when the Isha prayer itself ends, whether Isha was prayed at home or in a mosque. If it was at the mosque, return travel home happens after that starting point and is counted as post-Isha awake/travel time.",
    segments: aiSegments,
    total_sleep: aiFirstSleep + aiSixth,
    qiyam: aiThird,
    wake: aiWake,
    sleep_again: aiFinalSixth,
    night_start: afterIshaStart,
    night_end: F,
    night_length: afterIshaNight,
    night_half: aiHalf,
    night_third: aiThird,
    night_sixth: aiSixth,
    note: `Post-Isha-prayer night = ${duration(afterIshaNight)}. 1/2 = ${duration(aiHalf)}, 1/3 = ${duration(aiThird)}, 1/6 = ${duration(aiSixth)}.`,
  });

  return [models, { ready_after_isha: readyAfterIsha, estimated_asleep: practicalSleepStart }];
}

// ---------------------------------------------------------------------------
// CUSTOM MODEL
// ---------------------------------------------------------------------------

const CUSTOM_ACTIVITY_TO_KIND = { Sleep: "sleep", "Qiyam / Prayer": "prayer", Awake: "awake" };
const CUSTOM_RULES = [
  "For minutes",
  "For 1/2 of night",
  "For 1/3 of night",
  "For 1/6 of night",
  "Until Isha adhan",
  "Until Isha routine end",
  "Until half-night",
  "Until final sixth",
  "Until Fajr",
];

function nonSleepTime(core, totalSleep) {
  return Math.max(core.night - totalSleep, 0);
}

function buildCustomModel(core, ishaRoutine, name, spec) {
  let cursor = core.maghrib.getTime();
  const segments = [];

  for (const item of spec) {
    if (cursor >= core.fajr.getTime()) break;
    const activity = item.activity;
    const rule = item.rule;
    const value = item.value || 0;
    const kind = CUSTOM_ACTIVITY_TO_KIND[activity];

    let end;
    if (rule === "For minutes") {
      end = cursor + value * 60000;
    } else if (rule === "For 1/2 of night") {
      end = cursor + core.half;
    } else if (rule === "For 1/3 of night") {
      end = cursor + core.third;
    } else if (rule === "For 1/6 of night") {
      end = cursor + core.sixth;
    } else if (rule === "Until Isha adhan") {
      end = core.isha.getTime();
    } else if (rule === "Until Isha routine end") {
      end = ishaRoutine.end;
    } else if (rule === "Until half-night") {
      end = core.wake.getTime();
    } else if (rule === "Until final sixth") {
      end = core.final_sixth.getTime();
    } else if (rule === "Until Fajr") {
      end = core.fajr.getTime();
    } else {
      throw new Error(`Unknown custom model rule: ${rule}`);
    }

    end = Math.min(end, core.fajr.getTime());
    if (end <= cursor) continue;

    segments.push({ name: activity, start: cursor, end, kind });
    cursor = end;
  }

  if (cursor < core.fajr.getTime()) {
    segments.push({ name: "Unplanned / Awake", start: cursor, end: core.fajr.getTime(), kind: "awake" });
  }

  let totalSleep = 0;
  let qiyam = 0;
  for (const seg of segments) {
    if (seg.kind === "sleep") totalSleep += seg.end - seg.start;
    else if (seg.kind === "prayer") qiyam += seg.end - seg.start;
  }

  let wake = core.fajr.getTime();
  let sleepAgain = core.fajr.getTime();
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    if (seg.kind === "sleep" && i + 1 < segments.length && segments[i + 1].kind !== "sleep") {
      wake = seg.end;
      break;
    }
  }
  for (const seg of segments) {
    if (seg.start >= wake && seg.kind === "sleep") {
      sleepAgain = seg.start;
      break;
    }
  }

  return {
    name: `Custom — ${name}`,
    description: "User-defined model. Segments run in order from Maghrib using the selected durations or prayer/night anchors.",
    segments,
    total_sleep: totalSleep,
    qiyam,
    wake,
    sleep_again,
    note: "Custom scheduling model. It is shown as a planning tool, not as a religious ruling.",
  };
}

exports.API_BASE = API_BASE; exports.DEFAULT_METHOD = DEFAULT_METHOD; exports.HADITH_URL = HADITH_URL; exports.GITHUB_URL = GITHUB_URL;
exports.BG = BG; exports.PANEL = PANEL; exports.CARD = CARD; exports.CARD_2 = CARD_2; exports.BORDER = BORDER;
exports.TEXT = TEXT; exports.MUTED = MUTED; exports.ACCENT = ACCENT; exports.ACCENT_DARK = ACCENT_DARK;
exports.SLEEP_COLOR = SLEEP_COLOR; exports.PRAYER_COLOR = PRAYER_COLOR; exports.AWAKE_COLOR = AWAKE_COLOR;
exports.TRAVEL_COLOR = TRAVEL_COLOR; exports.WAIT_COLOR = WAIT_COLOR; exports.CYCLE_COLOR = CYCLE_COLOR; exports.CUSTOM_COLOR = CUSTOM_COLOR;
exports.SUCCESS = SUCCESS; exports.ERROR = ERROR; exports.HADITH_TEXT = HADITH_TEXT;
exports.METHODS = METHODS;
exports.extractTime = extractTime; exports.prayerDateTime = prayerDateTime; exports.clock = clock; exports.shortClock = shortClock; exports.duration = duration;
exports.clipSegment = clipSegment; exports.sumSleep = sumSleep; exports.overlapTd = overlapTd;
exports.COUNTRY_DATA = COUNTRY_DATA; exports.countryNames = countryNames; exports.countryNameToCode = countryNameToCode; exports.citiesByCountry = citiesByCountry; exports.getCities = getCities;
exports.fetchPrayerData = fetchPrayerData; exports.fetchNightInformation = fetchNightInformation;
exports.calculateNightCore = calculateNightCore; exports.buildPrayerRoutine = buildPrayerRoutine;
exports.postIshaAwakeTime = postIshaAwakeTime; exports.modelNightStart = modelNightStart; exports.modelNightEnd = modelNightEnd; exports.modelNightLength = modelNightLength;
exports.modelHalfDuration = modelHalfDuration; exports.modelThirdDuration = modelThirdDuration; exports.modelSixthDuration = modelSixthDuration;
exports.sleepSegmentsBetween = sleepSegmentsBetween; exports.buildModels = buildModels; exports.CUSTOM_ACTIVITY_TO_KIND = CUSTOM_ACTIVITY_TO_KIND; exports.CUSTOM_RULES = CUSTOM_RULES;
exports.nonSleepTime = nonSleepTime; exports.buildCustomModel = buildCustomModel;

// Support both Node (module.exports) and browser (window.DawudPrayer)
if (typeof module !== "undefined" && module.exports) {
  module.exports = exports;
} else if (typeof window !== "undefined") {
  window.DawudPrayer = exports;
}
