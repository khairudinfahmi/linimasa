/**
 * Client-side 100% precision parser & Web Mercator preprocessor for Google Maps Timeline data.
 * Supports pre-filtered schema v1, new on-device semanticSegments (+ rawSignals fusion &
 * uncovered GPS trip recovery), and legacy Takeout timelineObjects.
 */

export const COLOR_THEMES = {
  apple: {
    label: 'Apple Maps',
    colors: ['#0A84FF', '#30D158', '#FF9F0A', '#FF453A', '#40C8E0', '#5E5CE6'],
    accent: '#0A84FF',
    accentSecondary: '#0A84FF',
    modeColors: {
      MOTORCYCLING: { primary: '#0A84FF', variants: ['#0A84FF', '#007AFF', '#0066D6'] },
      IN_PASSENGER_VEHICLE: { primary: '#30D158' },
      IN_BUS: { primary: '#FF9F0A' },
      WALKING: { primary: '#40C8E0' },
      GPS_TRACK: { primary: '#FF453A' },
      CYCLING: { primary: '#32ADE6' },
      IN_TRAIN: { primary: '#AF52DE' },
      IN_SUBWAY: { primary: '#5E5CE6' },
      FLYING: { primary: '#FFD60A' },
      RUNNING: { primary: '#30D158' },
      UNKNOWN: { primary: '#8E8E93' },
    },
  },
  gmaps: {
    label: 'Google Maps',
    colors: ['#1A73E8', '#34A853', '#F9AB00', '#EA4335', '#12B5CB', '#1967D2'],
    accent: '#1A73E8',
    accentSecondary: '#1A73E8',
    modeColors: {
      MOTORCYCLING: { primary: '#1A73E8', variants: ['#1A73E8', '#4285F4', '#1558B0'] },
      IN_PASSENGER_VEHICLE: { primary: '#34A853' },
      IN_BUS: { primary: '#F9AB00' },
      WALKING: { primary: '#12B5CB' },
      GPS_TRACK: { primary: '#EA4335' },
      CYCLING: { primary: '#12B5CB' },
      IN_TRAIN: { primary: '#9334E6' },
      IN_SUBWAY: { primary: '#1967D2' },
      FLYING: { primary: '#F9AB00' },
      RUNNING: { primary: '#34A853' },
      UNKNOWN: { primary: '#80868B' },
    },
  },
  strava: {
    label: 'Strava / Outdoor',
    colors: ['#FC4C02', '#2563EB', '#16A34A', '#EAB308', '#0EA5E9', '#DC2626'],
    accent: '#FC4C02',
    accentSecondary: '#FC4C02',
    modeColors: {
      MOTORCYCLING: { primary: '#FC4C02', variants: ['#FC4C02', '#FF6320', '#DC4100'] },
      IN_PASSENGER_VEHICLE: { primary: '#2563EB' },
      IN_BUS: { primary: '#EAB308' },
      WALKING: { primary: '#16A34A' },
      GPS_TRACK: { primary: '#E11D48' },
      CYCLING: { primary: '#0EA5E9' },
      IN_TRAIN: { primary: '#7C3AED' },
      IN_SUBWAY: { primary: '#0284C7' },
      FLYING: { primary: '#F59E0B' },
      RUNNING: { primary: '#16A34A' },
      UNKNOWN: { primary: '#64748B' },
    },
  },
  coral: {
    label: 'Coral & Teal',
    colors: ['#F43F5E', '#14B8A6', '#F59E0B', '#22C55E', '#6366F1', '#0EA5E9'],
    accent: '#14B8A6',
    accentSecondary: '#F43F5E',
    modeColors: {
      MOTORCYCLING: { primary: '#F43F5E', variants: ['#F43F5E', '#FB5370', '#E11D48'] },
      IN_PASSENGER_VEHICLE: { primary: '#14B8A6' },
      IN_BUS: { primary: '#F59E0B' },
      WALKING: { primary: '#22C55E' },
      GPS_TRACK: { primary: '#6366F1' },
      CYCLING: { primary: '#0EA5E9' },
      IN_TRAIN: { primary: '#8B5CF6' },
      IN_SUBWAY: { primary: '#06B6D4' },
      FLYING: { primary: '#EAB308' },
      RUNNING: { primary: '#22C55E' },
      UNKNOWN: { primary: '#94A3B8' },
    },
  },
};

export const NEON_PALETTE = COLOR_THEMES.apple.colors;

const ORDERED_MODES = [
  'MOTORCYCLING',
  'IN_PASSENGER_VEHICLE',
  'WALKING',
  'GPS_TRACK',
  'IN_BUS',
  'CYCLING',
  'IN_TRAIN',
  'IN_SUBWAY',
  'FLYING',
  'RUNNING',
  'UNKNOWN',
];

export const MONTH_SHORT_ID = [
  'JAN', 'FEB', 'MAR', 'APR', 'MEI', 'JUN',
  'JUL', 'AGU', 'SEP', 'OKT', 'NOV', 'DES',
];

export const MONTH_LABEL_ID = [
  'Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun',
  'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des',
];

export const MONTH_LETTER_ID = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];

export const MODE_LABELS_ID = {
  MOTORCYCLING: 'Motor',
  IN_PASSENGER_VEHICLE: 'Mobil',
  WALKING: 'Jalan',
  GPS_TRACK: 'Rute GPS',
  IN_BUS: 'Bus',
  CYCLING: 'Sepeda',
  IN_TRAIN: 'Kereta',
  IN_SUBWAY: 'MRT',
  FLYING: 'Pesawat',
  RUNNING: 'Lari',
  UNKNOWN: 'Lainnya',
};

export const MODE_SHORT_ID = {
  MOTORCYCLING: 'MOTOR',
  IN_PASSENGER_VEHICLE: 'MOBIL',
  WALKING: 'JALAN',
  GPS_TRACK: 'GPS',
  IN_BUS: 'BUS',
  CYCLING: 'SEPEDA',
  IN_TRAIN: 'KERETA',
  IN_SUBWAY: 'MRT',
  FLYING: 'PESAWAT',
  RUNNING: 'LARI',
  UNKNOWN: 'TRIP',
};

export const MODE_PILL_ID = {
  MOTORCYCLING: 'Motor',
  IN_PASSENGER_VEHICLE: 'Mobil',
  WALKING: 'Jalan',
  GPS_TRACK: 'GPS',
  IN_BUS: 'Bus',
  CYCLING: 'Sepeda',
  IN_TRAIN: 'Kereta',
  IN_SUBWAY: 'MRT',
  FLYING: 'Pesawat',
  RUNNING: 'Lari',
  UNKNOWN: 'Trip',
};

export const MAX_UPLOAD_BYTES = 100 * 1024 * 1024;
const COORD_RE = /-?\d+(?:\.\d+)?/g;
const EARTH_RADIUS_M = 6371000;
const DP_EPSILON_DEG = 0.000045; // ~5m curve fidelity
const MAX_MERC_LAT = 85.05112878;
const MATCH_PAD_MS = 30000;
const MAX_ANCHOR_GAP_M = 1200;
const ENDPOINT_SNAP_M = 20;
const RAW_ACC_MAX_M = 40;
const RAW_GAP_FILL_MS = 45000;
const GPS_HOP_NOISE_M = 15;
const REC_HOP_NOISE_M = 20;
const REC_GAP_SPLIT_MS = 1200000; // 20 min
const REC_MIN_PATH_M = 300;
const REC_MIN_DISP_M = 250;

export function getModePrimaryColor(mode, themeKey = 'apple') {
  const theme = COLOR_THEMES[themeKey] || COLOR_THEMES.apple;
  const entry = theme.modeColors[mode] || theme.modeColors.UNKNOWN;
  return entry.primary;
}

export function getThemePaletteList(themeKey = 'apple', colorBy = 'mode') {
  const theme = COLOR_THEMES[themeKey] || COLOR_THEMES.apple;
  if (colorBy !== 'mode') {
    return theme.colors.slice();
  }
  const list = [];
  for (let i = 0; i < ORDERED_MODES.length; i += 1) {
    const m = ORDERED_MODES[i];
    const spec = theme.modeColors[m] || theme.modeColors.UNKNOWN;
    if (Array.isArray(spec.variants) && spec.variants.length > 0) {
      for (const v of spec.variants) list.push(v);
    } else {
      list.push(spec.primary);
    }
  }
  return list;
}

function buildModeBucketMap(themeKey) {
  const theme = COLOR_THEMES[themeKey] || COLOR_THEMES.apple;
  const list = [];
  const modeBuckets = {};
  for (let i = 0; i < ORDERED_MODES.length; i += 1) {
    const m = ORDERED_MODES[i];
    const spec = theme.modeColors[m] || theme.modeColors.UNKNOWN;
    const indices = [];
    if (Array.isArray(spec.variants) && spec.variants.length > 0) {
      for (const v of spec.variants) {
        indices.push(list.length);
        list.push(v);
      }
    } else {
      indices.push(list.length);
      list.push(spec.primary);
    }
    modeBuckets[m] = indices;
  }
  return { list, modeBuckets };
}

/**
 * Deterministically assign colors either semantically by transport mode (default)
 * or with non-repeating per-trip variation across the active theme palette.
 */
export function assignThemeColorIndices(trips, themeKey = 'apple', colorBy = 'mode') {
  const theme = COLOR_THEMES[themeKey] || COLOR_THEMES.apple;
  if (colorBy === 'mode') {
    const { list, modeBuckets } = buildModeBucketMap(themeKey);
    let lastMotorShade = -1;
    for (let i = 0; i < trips.length; i += 1) {
      const trip = trips[i];
      const buckets = modeBuckets[trip.m] || modeBuckets.UNKNOWN;
      let idx = buckets[0];
      if (buckets.length > 1) {
        let pick = (i * 5 + Math.round(trip.d * 3)) % buckets.length;
        if (pick === lastMotorShade) pick = (pick + 1) % buckets.length;
        lastMotorShade = pick;
        idx = buckets[pick];
      }
      trip.colorIdx = idx;
      trip.colorHex = list[idx];
    }
    return list;
  }

  const len = theme.colors.length;
  let prev = -1;
  for (let i = 0; i < trips.length; i += 1) {
    let idx;
    if (i < Math.min(4, len)) {
      idx = i % len;
    } else {
      const seed = Math.abs((i * 7 + Math.round(trips[i].d * 13)) % len);
      idx = seed;
      if (idx === prev) {
        idx = (idx + 1 + (i % Math.max(1, len - 2))) % len;
      }
    }
    if (idx === prev) {
      idx = (idx + 1) % len;
    }
    trips[i].colorIdx = idx;
    trips[i].colorHex = theme.colors[idx];
    prev = idx;
  }
  return theme.colors.slice();
}

export function latLngToMercator(lat, lng) {
  const clampedLat = Math.max(-MAX_MERC_LAT, Math.min(MAX_MERC_LAT, lat));
  const rad = (clampedLat * Math.PI) / 180;
  const mx = (lng + 180) / 360;
  const my = (1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) * 0.5;
  return [mx, my];
}

export function haversineM(a, b) {
  const lat1 = (a[0] * Math.PI) / 180;
  const lon1 = (a[1] * Math.PI) / 180;
  const lat2 = (b[0] * Math.PI) / 180;
  const lon2 = (b[1] * Math.PI) / 180;
  const dlat = lat2 - lat1;
  const dlon = lon2 - lon1;
  const h =
    Math.sin(dlat * 0.5) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dlon * 0.5) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

function isValidLatLng(lat, lng) {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

function parseLatLngStr(str) {
  if (typeof str !== 'string') return null;
  const matches = str.match(COORD_RE);
  if (!matches || matches.length < 2) return null;
  const lat = Number(matches[0]);
  const lng = Number(matches[1]);
  return isValidLatLng(lat, lng) ? [lat, lng] : null;
}

function parseE7Loc(obj) {
  if (!obj || typeof obj !== 'object') return null;
  const latE7 = obj.latitudeE7 ?? obj.latE7;
  const lngE7 = obj.longitudeE7 ?? obj.lngE7;
  if (latE7 == null || lngE7 == null) return null;
  const lat = Number(latE7) / 1e7;
  const lng = Number(lngE7) / 1e7;
  return isValidLatLng(lat, lng) ? [lat, lng] : null;
}

function parseTimestampMs(val) {
  if (typeof val === 'string' && val.length > 0) {
    const ms = Date.parse(val);
    return Number.isFinite(ms) ? ms : null;
  }
  if (typeof val === 'number' && Number.isFinite(val)) {
    return Math.abs(val) > 1e11 ? val : val * 1000;
  }
  return null;
}

function removeReturnSpikes(points) {
  if (points.length < 3) return points;
  const out = [points[0]];
  for (let i = 1; i < points.length - 1; i += 1) {
    const prev = out[out.length - 1];
    const cur = points[i];
    const next = points[i + 1];
    if (
      haversineM(prev, cur) > 5000 &&
      haversineM(cur, next) > 5000 &&
      haversineM(prev, next) < 1500
    ) {
      continue;
    }
    out.push(cur);
  }
  out.push(points[points.length - 1]);
  return out;
}

function perpDistDeg(pt, start, end) {
  const dx = end[1] - start[1];
  const dy = end[0] - start[0];
  if (dx === 0 && dy === 0) return Math.hypot(pt[1] - start[1], pt[0] - start[0]);
  let t = ((pt[1] - start[1]) * dx + (pt[0] - start[0]) * dy) / (dx * dx + dy * dy);
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(pt[1] - (start[1] + t * dx), pt[0] - (start[0] + t * dy));
}

function douglasPeucker(points, epsilon = DP_EPSILON_DEG) {
  const n = points.length;
  if (n <= 2) return points;
  const keep = new Uint8Array(n);
  keep[0] = 1;
  keep[n - 1] = 1;
  const stack = [[0, n - 1]];
  while (stack.length > 0) {
    const [sIdx, eIdx] = stack.pop();
    if (eIdx - sIdx <= 1) continue;
    let maxDist = -1;
    let split = sIdx;
    for (let i = sIdx + 1; i < eIdx; i += 1) {
      const d = perpDistDeg(points[i], points[sIdx], points[eIdx]);
      if (d > maxDist) {
        maxDist = d;
        split = i;
      }
    }
    if (maxDist > epsilon) {
      keep[split] = 1;
      stack.push([sIdx, split], [split, eIdx]);
    }
  }
  const result = [];
  for (let i = 0; i < n; i += 1) {
    if (keep[i]) result.push(points[i]);
  }
  return result;
}

function dedupAdjacent(points) {
  const out = [];
  for (let i = 0; i < points.length; i += 1) {
    const r0 = Math.round(points[i][0] * 1e5) / 1e5;
    const r1 = Math.round(points[i][1] * 1e5) / 1e5;
    if (!out.length || out[out.length - 1][0] !== r0 || out[out.length - 1][1] !== r1) {
      out.push([r0, r1]);
    }
  }
  return out;
}

function lowerBound(arr, target) {
  let lo = 0;
  let hi = arr.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (arr[mid] < target) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function upperBound(arr, target) {
  let lo = 0;
  let hi = arr.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (arr[mid] <= target) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function median(values) {
  if (!values.length) return 0;
  const sorted = values.slice().sort((a, b) => a - b);
  const mid = sorted.length >>> 1;
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) * 0.5;
}

function polylineLengthM(points, minHopM = 0) {
  let total = 0;
  for (let i = 1; i < points.length; i += 1) {
    const d = haversineM(points[i - 1], points[i]);
    if (d >= minHopM) total += d;
  }
  return total;
}

function parseDateParts(isoStr) {
  if (typeof isoStr === 'string' && /^\d{4}-\d{2}-\d{2}/.test(isoStr)) {
    return {
      year: Number(isoStr.slice(0, 4)),
      month: Number(isoStr.slice(5, 7)),
      day: Number(isoStr.slice(8, 10)),
      dateKey: isoStr.slice(0, 10),
    };
  }
  const ms = parseTimestampMs(isoStr) ?? 0;
  const dt = new Date(ms);
  const y = dt.getUTCFullYear();
  const m = dt.getUTCMonth() + 1;
  const d = dt.getUTCDate();
  return {
    year: y,
    month: m,
    day: d,
    dateKey: `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
  };
}

function enrichTrip(raw, fallbackId) {
  if (!raw || !Array.isArray(raw.p) || raw.p.length < 2) return null;
  const cleanLatLng = [];
  for (let i = 0; i < raw.p.length; i += 1) {
    const pt = raw.p[i];
    if (!Array.isArray(pt) || pt.length < 2) continue;
    const lat = Number(pt[0]);
    const lng = Number(pt[1]);
    if (!isValidLatLng(lat, lng)) continue;
    cleanLatLng.push([lat, lng]);
  }
  if (cleanLatLng.length < 2) return null;

  const dVal = Number(raw.d);
  const dKm = Number.isFinite(dVal) && dVal > 0 ? dVal : polylineLengthM(cleanLatLng, GPS_HOP_NOISE_M) / 1000;
  if (!Number.isFinite(dKm) || dKm < 0.05) return null;

  const startMs = parseTimestampMs(raw.s) ?? 0;
  const endMs = Math.max(startMs, parseTimestampMs(raw.e) ?? startMs);
  const dateParts = parseDateParts(raw.s);

  const n = cleanLatLng.length;
  const mercPts = new Float64Array(n * 2);
  const cumLen = new Float64Array(n);
  let minMx = Infinity;
  let minMy = Infinity;
  let maxMx = -Infinity;
  let maxMy = -Infinity;
  let accLen = 0;

  for (let i = 0; i < n; i += 1) {
    const [mx, my] = latLngToMercator(cleanLatLng[i][0], cleanLatLng[i][1]);
    mercPts[i * 2] = mx;
    mercPts[i * 2 + 1] = my;
    if (mx < minMx) minMx = mx;
    if (my < minMy) minMy = my;
    if (mx > maxMx) maxMx = mx;
    if (my > maxMy) maxMy = my;
    if (i > 0) {
      const dx = mx - mercPts[(i - 1) * 2];
      const dy = my - mercPts[(i - 1) * 2 + 1];
      accLen += Math.hypot(dx, dy);
    }
    cumLen[i] = accLen;
  }

  return {
    id: Number.isInteger(raw.id) ? raw.id : fallbackId,
    s: typeof raw.s === 'string' ? raw.s : new Date(startMs).toISOString(),
    e: typeof raw.e === 'string' ? raw.e : new Date(endMs).toISOString(),
    d: Math.round(dKm * 100) / 100,
    m: typeof raw.m === 'string' && raw.m ? raw.m.toUpperCase() : 'UNKNOWN',
    p: cleanLatLng,
    startMs,
    endMs,
    year: dateParts.year,
    month: dateParts.month,
    day: dateParts.day,
    dateKey: dateParts.dateKey,
    mercPts,
    cumLen,
    totalSegLen: accLen,
    bbox: { minMx, minMy, maxMx, maxMy },
    colorIdx: 0,
    colorHex: '#0A84FF',
  };
}

function buildSummaryFromTrips(trips) {
  if (!trips.length) {
    const [cx, cy] = latLngToMercator(-6.86, 107.58);
    return {
      totalTrips: 0,
      totalDistanceKm: 0,
      activeDays: 0,
      longestTripKm: 0,
      startDate: '',
      endDate: '',
      modes: {},
      modeKm: {},
      bounds: { minLat: -6.95, maxLat: -6.8, minLng: 107.5, maxLng: 107.7 },
      mercBounds: { minMx: cx - 0.0005, maxMx: cx + 0.0005, minMy: cy - 0.0005, maxMy: cy + 0.0005 },
      coreBounds: { minMx: cx - 0.0003, maxMx: cx + 0.0003, minMy: cy - 0.0003, maxMy: cy + 0.0003 },
      coreCenter: [-6.86, 107.58],
    };
  }

  let totalDistanceKm = 0;
  let longestTripKm = 0;
  const days = new Set();
  const modes = {};
  const modeKm = {};
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;
  let minMx = Infinity;
  let maxMx = -Infinity;
  let minMy = Infinity;
  let maxMy = -Infinity;
  const centerMxs = [];
  const centerMys = [];

  for (let i = 0; i < trips.length; i += 1) {
    const t = trips[i];
    totalDistanceKm += t.d;
    if (t.d > longestTripKm) longestTripKm = t.d;
    days.add(t.dateKey);
    modes[t.m] = (modes[t.m] || 0) + 1;
    modeKm[t.m] = (modeKm[t.m] || 0) + t.d;

    const bb = t.bbox;
    if (bb.minMx < minMx) minMx = bb.minMx;
    if (bb.maxMx > maxMx) maxMx = bb.maxMx;
    if (bb.minMy < minMy) minMy = bb.minMy;
    if (bb.maxMy > maxMy) maxMy = bb.maxMy;
    centerMxs.push((bb.minMx + bb.maxMx) * 0.5);
    centerMys.push((bb.minMy + bb.maxMy) * 0.5);

    for (let j = 0; j < t.p.length; j += 1) {
      const [lat, lng] = t.p[j];
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
      if (lng < minLng) minLng = lng;
      if (lng > maxLng) maxLng = lng;
    }
  }

  for (const key of Object.keys(modeKm)) {
    modeKm[key] = Math.round(modeKm[key] * 100) / 100;
  }

  centerMxs.sort((a, b) => a - b);
  centerMys.sort((a, b) => a - b);
  const pct = (arr, frac) => arr[Math.max(0, Math.min(arr.length - 1, Math.floor(frac * (arr.length - 1))))];

  return {
    totalTrips: trips.length,
    totalDistanceKm: Math.round(totalDistanceKm * 100) / 100,
    activeDays: days.size,
    longestTripKm: Math.round(longestTripKm * 10) / 10,
    startDate: trips[0].dateKey,
    endDate: trips[trips.length - 1].dateKey,
    modes,
    modeKm,
    bounds: { minLat, maxLat, minLng, maxLng },
    mercBounds: { minMx, maxMx, minMy, maxMy },
    coreBounds: {
      minMx: pct(centerMxs, 0.08),
      maxMx: pct(centerMxs, 0.92),
      minMy: pct(centerMys, 0.08),
      maxMy: pct(centerMys, 0.92),
    },
    coreCenter: [(minLat + maxLat) * 0.5, (minLng + maxLng) * 0.5],
  };
}

function parseRawSemanticSegments(data) {
  const segs = data.semanticSegments;
  const tpSeen = new Set();
  const tpPts = [];
  const visitPts = [];
  const rawActs = [];
  const privBuckets = { INFERRED_HOME: [], WORK: [] };

  for (let i = 0; i < segs.length; i += 1) {
    const seg = segs[i];
    if (!seg || typeof seg !== 'object') continue;

    if (Array.isArray(seg.timelinePath)) {
      for (let j = 0; j < seg.timelinePath.length; j += 1) {
        const entry = seg.timelinePath[j];
        if (!entry || typeof entry !== 'object') continue;
        const ll = parseLatLngStr(entry.point);
        const ts = parseTimestampMs(entry.time);
        if (ll && ts != null) {
          const dedupKey = `${Math.round(ts)}|${Math.round(ll[0] * 1e6)}|${Math.round(ll[1] * 1e6)}`;
          if (!tpSeen.has(dedupKey)) {
            tpSeen.add(dedupKey);
            tpPts.push([ts, ll[0], ll[1], typeof entry.time === 'string' ? entry.time : new Date(ts).toISOString()]);
          }
        }
      }
    }

    const tc = seg.visit?.topCandidate;
    if (tc && typeof tc === 'object') {
      const sem = String(tc.semanticType || '').toUpperCase();
      const ll = parseLatLngStr(tc.placeLocation?.latLng);
      if (ll) {
        if (sem === 'INFERRED_HOME' || sem === 'WORK') {
          privBuckets[sem].push(ll);
        }
        const vstMs = parseTimestampMs(seg.startTime);
        const vetMs = parseTimestampMs(seg.endTime);
        if (vstMs != null && vetMs != null) {
          visitPts.push([vstMs, vetMs, ll[0], ll[1]]);
        }
      }
    }

    const act = seg.activity;
    if (act && typeof act === 'object') {
      const stMs = parseTimestampMs(seg.startTime);
      const etMs = parseTimestampMs(seg.endTime);
      if (stMs == null || etMs == null) continue;
      rawActs.push({
        stMs,
        etMs: Math.max(stMs, etMs),
        s: typeof seg.startTime === 'string' ? seg.startTime : new Date(stMs).toISOString(),
        e: typeof seg.endTime === 'string' ? seg.endTime : new Date(etMs).toISOString(),
        sll: parseLatLngStr(act.start?.latLng),
        ell: parseLatLngStr(act.end?.latLng),
        distM: Number.isFinite(Number(act.distanceMeters)) ? Math.max(0, Number(act.distanceMeters)) : 0,
        m: String(act.topCandidate?.type || 'UNKNOWN').toUpperCase(),
      });
    }
  }

  const rawPos = [];
  if (Array.isArray(data.rawSignals)) {
    for (let i = 0; i < data.rawSignals.length; i += 1) {
      const pos = data.rawSignals[i]?.position;
      if (!pos || typeof pos !== 'object') continue;
      if (pos.accuracyMeters != null) {
        const acc = Number(pos.accuracyMeters);
        if (!Number.isFinite(acc) || acc > RAW_ACC_MAX_M) continue;
      }
      const ll =
        parseLatLngStr(pos.LatLng) ||
        parseLatLngStr(pos.latLng) ||
        parseLatLngStr(pos.point);
      const ts = parseTimestampMs(pos.timestamp);
      if (ll && ts != null) rawPos.push([ts, ll[0], ll[1]]);
    }
  }

  tpPts.sort((a, b) => a[0] - b[0]);
  rawPos.sort((a, b) => a[0] - b[0]);
  rawActs.sort((a, b) => a.stMs - b.stMs);
  const visitByEnd = visitPts.slice().sort((a, b) => a[1] - b[1]);
  const visitEnds = visitByEnd.map((v) => v[1]);
  const visitByStart = visitPts.slice().sort((a, b) => a[0] - b[0]);
  const visitStarts = visitByStart.map((v) => v[0]);

  const tpTimes = tpPts.map((p) => p[0]);
  const rawTimes = rawPos.map((p) => p[0]);
  const usedTp = new Uint8Array(tpPts.length);

  const findPrevRefs = (tMs, i0Idx, actIdx) => {
    const refs = [];
    if (i0Idx > 0 && tMs - tpPts[i0Idx - 1][0] >= 0 && tMs - tpPts[i0Idx - 1][0] <= 7_200_000) {
      refs.push([tpPts[i0Idx - 1][1], tpPts[i0Idx - 1][2]]);
    }
    if (actIdx > 0 && tMs - rawActs[actIdx - 1].etMs >= 0 && tMs - rawActs[actIdx - 1].etMs <= 7_200_000) {
      if (rawActs[actIdx - 1].ell) refs.push(rawActs[actIdx - 1].ell);
    }
    const vi = upperBound(visitEnds, tMs + 60_000) - 1;
    if (vi >= 0 && Math.abs(tMs - visitByEnd[vi][1]) <= 7_200_000) {
      refs.push([visitByEnd[vi][2], visitByEnd[vi][3]]);
    }
    return refs;
  };

  const findNextRefs = (tMs, i1Idx, actIdx) => {
    const refs = [];
    if (i1Idx < tpPts.length && tpPts[i1Idx][0] - tMs >= 0 && tpPts[i1Idx][0] - tMs <= 7_200_000) {
      refs.push([tpPts[i1Idx][1], tpPts[i1Idx][2]]);
    }
    if (
      actIdx + 1 < rawActs.length &&
      rawActs[actIdx + 1].stMs - tMs >= 0 &&
      rawActs[actIdx + 1].stMs - tMs <= 7_200_000
    ) {
      if (rawActs[actIdx + 1].sll) refs.push(rawActs[actIdx + 1].sll);
    }
    const vi = lowerBound(visitStarts, tMs - 60_000);
    if (vi < visitByStart.length && Math.abs(visitByStart[vi][0] - tMs) <= 7_200_000) {
      refs.push([visitByStart[vi][2], visitByStart[vi][3]]);
    }
    return refs;
  };

  const fused = [];
  let activityTripsKept = 0;
  let stationarySkipped = 0;
  let fakeChordsFixed = 0;
  let undercountedKmFixed = 0;
  let rawPtsMerged = 0;

  for (let i = 0; i < rawActs.length; i += 1) {
    const a = rawActs[i];
    const prevEt = i > 0 ? rawActs[i - 1].etMs : -Infinity;
    const nextSt = i + 1 < rawActs.length ? rawActs[i + 1].stMs : Infinity;
    const loT = Math.max(a.stMs - MATCH_PAD_MS, prevEt + 1000);
    const hiT = Math.min(a.etMs + MATCH_PAD_MS, nextSt - 1000);

    const i0 = lowerBound(tpTimes, loT);
    const i1 = upperBound(tpTimes, hiT);
    const matched = [];
    for (let k = i0; k < i1; k += 1) {
      usedTp[k] = 1;
      matched.push([tpPts[k][0], tpPts[k][1], tpPts[k][2]]);
    }

    if (rawPos.length > 0) {
      const r0 = lowerBound(rawTimes, a.stMs);
      const r1 = upperBound(rawTimes, a.etMs);
      if (r1 > r0) {
        if (matched.length < 2) {
          matched.length = 0;
          for (let k = r0; k < r1; k += 1) {
            matched.push([rawPos[k][0], rawPos[k][1], rawPos[k][2]]);
          }
          rawPtsMerged += matched.length;
        } else {
          const mTimes = matched.map((x) => x[0]);
          const extras = [];
          for (let k = r0; k < r1; k += 1) {
            const rt = rawPos[k][0];
            const idx = lowerBound(mTimes, rt);
            const dPrev = idx > 0 ? rt - mTimes[idx - 1] : Infinity;
            const dNext = idx < mTimes.length ? mTimes[idx] - rt : Infinity;
            if (Math.min(dPrev, dNext) > RAW_GAP_FILL_MS) {
              extras.push([rt, rawPos[k][1], rawPos[k][2]]);
            }
          }
          if (extras.length > 0) {
            matched.push(...extras);
            matched.sort((x, y) => x[0] - y[0]);
            rawPtsMerged += extras.length;
          }
        }
      }
    }

    let pts = matched.map((x) => [x[1], x[2]]);
    const hasMatched = matched.length > 0;
    const tFirstMs = hasMatched ? matched[0][0] : a.stMs;
    const tLastMs = hasMatched ? matched[matched.length - 1][0] : a.etMs;

    if (a.sll) {
      if (!pts.length) {
        pts.unshift(a.sll);
      } else {
        const g0 = haversineM(a.sll, pts[0]);
        const dt0S = Math.max(1, (tFirstMs - a.stMs) / 1000);
        const prevRefs = findPrevRefs(a.stMs, i0, i);
        const consistentPrev = prevRefs.some((r) => haversineM(a.sll, r) <= 800);
        const plausibleSpeed = tFirstMs > a.stMs + 25_000 && g0 / dt0S <= 38;
        if (g0 <= MAX_ANCHOR_GAP_M || (consistentPrev && plausibleSpeed)) {
          const alreadyInterior = pts.slice(1).some((p) => haversineM(a.sll, p) <= 35);
          if (g0 > ENDPOINT_SNAP_M && !alreadyInterior) pts.unshift(a.sll);
        } else {
          fakeChordsFixed += 1;
        }
      }
    }
    if (a.ell) {
      if (!hasMatched) {
        if (!pts.length || haversineM(a.ell, pts[pts.length - 1]) > ENDPOINT_SNAP_M) {
          pts.push(a.ell);
        }
      } else {
        const g1 = haversineM(a.ell, pts[pts.length - 1]);
        const dt1S = Math.max(1, (a.etMs - tLastMs) / 1000);
        const nextRefs = findNextRefs(a.etMs, i1, i);
        const consistentNext = nextRefs.some((r) => haversineM(a.ell, r) <= 800);
        const plausibleSpeed = a.etMs > tLastMs + 25_000 && g1 / dt1S <= 38;
        if (g1 <= MAX_ANCHOR_GAP_M || (consistentNext && plausibleSpeed)) {
          const alreadyInterior = pts
            .slice(0, -1)
            .some((p) => haversineM(a.ell, p) <= 35);
          if (g1 > ENDPOINT_SNAP_M && !alreadyInterior) pts.push(a.ell);
        } else {
          fakeChordsFixed += 1;
        }
      }
    }

    if (
      pts.length < 2 &&
      a.sll &&
      a.ell &&
      (!hasMatched || haversineM(a.sll, a.ell) <= MAX_ANCHOR_GAP_M)
    ) {
      pts = [a.sll, a.ell];
    }
    if (pts.length < 2) {
      stationarySkipped += 1;
      continue;
    }

    pts = removeReturnSpikes(pts);
    if (pts.length < 2) {
      stationarySkipped += 1;
      continue;
    }

    const gpsM = polylineLengthM(pts, GPS_HOP_NOISE_M);
    const durS = Math.max(60, (a.etMs - a.stMs) / 1000);
    let trueM;
    if (
      (gpsM > a.distM * 1.25 && pts.length >= 6) ||
      (a.distM < 100 && gpsM >= 250 && gpsM / durS <= 35)
    ) {
      trueM = gpsM;
      undercountedKmFixed += Math.max(0, (gpsM - a.distM) / 1000);
    } else if (a.distM > 0) {
      trueM = a.distM;
    } else {
      trueM = gpsM;
    }

    const simp = dedupAdjacent(douglasPeucker(pts, DP_EPSILON_DEG));
    if (trueM < 50 || simp.length < 2) {
      stationarySkipped += 1;
      continue;
    }

    activityTripsKept += 1;
    fused.push({
      sortMs: a.stMs,
      raw: {
        id: 0,
        s: a.s,
        e: a.e,
        d: Math.round((trueM / 1000) * 100) / 100,
        m: a.m,
        p: simp,
      },
    });
  }

  const runs = [];
  let curRun = [];
  let curIndices = [];
  for (let k = 0; k < tpPts.length; k += 1) {
    if (!usedTp[k]) {
      if (curRun.length > 0) {
        const dtMs = tpPts[k][0] - curRun[curRun.length - 1][0];
        const dtS = Math.max(1, dtMs / 1000);
        const hopM = haversineM(
          [curRun[curRun.length - 1][1], curRun[curRun.length - 1][2]],
          [tpPts[k][1], tpPts[k][2]]
        );
        const isMovingGap = dtMs <= 5_400_000 && hopM >= 250 && hopM / dtS <= 35;
        if (dtMs > REC_GAP_SPLIT_MS && !isMovingGap) {
          runs.push([curIndices[0], curIndices[curIndices.length - 1], curRun]);
          curRun = [tpPts[k]];
          curIndices = [k];
        } else {
          curRun.push(tpPts[k]);
          curIndices.push(k);
        }
      } else {
        curRun = [tpPts[k]];
        curIndices = [k];
      }
    } else if (curRun.length > 0) {
      runs.push([curIndices[0], curIndices[curIndices.length - 1], curRun]);
      curRun = [];
      curIndices = [];
    }
  }
  if (curRun.length > 0) {
    runs.push([curIndices[0], curIndices[curIndices.length - 1], curRun]);
  }

  let recoveredGpsTrips = 0;
  let recoveredGpsKm = 0;
  for (let r = 0; r < runs.length; r += 1) {
    const [firstK, lastK, run] = runs[r];
    if (run.length < 2) continue;
    let startOffset = 0;
    let endOffset = run.length - 1;
    if (firstK > 0 && endOffset - startOffset >= 1) {
      const prevAnchor = [tpPts[firstK - 1][1], tpPts[firstK - 1][2]];
      const p0 = [run[0][1], run[0][2]];
      const p1 = [run[1][1], run[1][2]];
      if (
        haversineM(prevAnchor, p0) > 2000 &&
        haversineM(p0, p1) > 2000 &&
        haversineM(prevAnchor, p1) < 400
      ) {
        startOffset += 1;
      }
    }
    if (lastK + 1 < tpPts.length && endOffset - startOffset >= 1) {
      const nextAnchor = [tpPts[lastK + 1][1], tpPts[lastK + 1][2]];
      const pn = [run[endOffset][1], run[endOffset][2]];
      const pm = [run[endOffset - 1][1], run[endOffset - 1][2]];
      if (
        haversineM(pm, pn) > 2000 &&
        haversineM(pn, nextAnchor) > 2000 &&
        haversineM(pm, nextAnchor) < 400
      ) {
        endOffset -= 1;
      }
    }

    let sIdx = startOffset;
    while (
      sIdx + 1 <= endOffset &&
      haversineM([run[sIdx][1], run[sIdx][2]], [run[sIdx + 1][1], run[sIdx + 1][2]]) < REC_HOP_NOISE_M
    ) {
      sIdx += 1;
    }
    let eIdx = endOffset;
    while (
      eIdx > sIdx + 1 &&
      haversineM([run[eIdx][1], run[eIdx][2]], [run[eIdx - 1][1], run[eIdx - 1][2]]) < REC_HOP_NOISE_M
    ) {
      eIdx -= 1;
    }
    const trimmed = run.slice(sIdx, eIdx + 1);
    if (trimmed.length < 2) continue;

    const coreCoords = removeReturnSpikes(trimmed.map((p) => [p[1], p[2]]));
    if (coreCoords.length < 2) continue;

    const coreLenM = polylineLengthM(coreCoords, REC_HOP_NOISE_M);
    let coreDisp = 0;
    for (let c = 1; c < coreCoords.length; c += 1) {
      const d = haversineM(coreCoords[0], coreCoords[c]);
      if (d > coreDisp) coreDisp = d;
    }
    if (coreLenM < REC_MIN_PATH_M || coreDisp < REC_MIN_DISP_M) continue;

    const actualFirstK = firstK + sIdx;
    const actualLastK = firstK + eIdx;
    if (actualFirstK > 0 && usedTp[actualFirstK - 1]) {
      const prevTp = tpPts[actualFirstK - 1];
      const dtS = (trimmed[0][0] - prevTp[0]) / 1000;
      const hopM = haversineM([prevTp[1], prevTp[2]], [trimmed[0][1], trimmed[0][2]]);
      if (dtS > 0 && dtS <= 900 && hopM >= 30 && hopM / dtS <= 35) {
        trimmed.unshift(prevTp);
      }
    }
    if (actualLastK + 1 < tpPts.length && usedTp[actualLastK + 1]) {
      const nextTp = tpPts[actualLastK + 1];
      const dtS = (nextTp[0] - trimmed[trimmed.length - 1][0]) / 1000;
      const hopM = haversineM(
        [trimmed[trimmed.length - 1][1], trimmed[trimmed.length - 1][2]],
        [nextTp[1], nextTp[2]]
      );
      if (dtS > 0 && dtS <= 900 && hopM >= 30 && hopM / dtS <= 35) {
        trimmed.push(nextTp);
      }
    }

    const coords = removeReturnSpikes(trimmed.map((p) => [p[1], p[2]]));
    const plenM = polylineLengthM(coords, REC_HOP_NOISE_M);
    const simp = dedupAdjacent(douglasPeucker(coords, DP_EPSILON_DEG));
    if (simp.length < 2) continue;

    const distKm = plenM / 1000;
    recoveredGpsTrips += 1;
    recoveredGpsKm += distKm;
    fused.push({
      sortMs: trimmed[0][0],
      raw: {
        id: 0,
        s: trimmed[0][3],
        e: trimmed[trimmed.length - 1][3],
        d: Math.round(distKm * 100) / 100,
        m: 'GPS_TRACK',
        p: simp,
      },
    });
  }

  fused.sort((a, b) => a.sortMs - b.sortMs);
  const rawTrips = fused.map((item, idx) => ({ ...item.raw, id: idx }));

  const privacyCenters = [];
  for (const key of ['INFERRED_HOME', 'WORK']) {
    const list = privBuckets[key];
    if (list.length > 0) {
      privacyCenters.push([
        median(list.map((x) => x[0])),
        median(list.map((x) => x[1])),
      ]);
    }
  }

  const audit = {
    rawActivities: rawActs.length,
    activityTripsKept,
    stationaryNoiseSkipped: stationarySkipped,
    recoveredGpsTrips,
    recoveredGpsKm: Math.round(recoveredGpsKm * 10) / 10,
    undercountedLoopKmFixed: Math.round(undercountedKmFixed * 10) / 10,
    fakeTeleportChordsFixed: fakeChordsFixed,
    rawSignalsPointsMerged: rawPtsMerged,
    rawTimelinePathPoints: tpPts.length,
    simplificationToleranceM: 5,
  };

  return { rawTrips, privacyCenters, audit };
}

function parseLegacyTimelineObjects(data) {
  const objs = data.timelineObjects;
  const rawTrips = [];
  const privBuckets = { HOME: [], WORK: [] };
  let rawCount = 0;
  let skipped = 0;

  for (let i = 0; i < objs.length; i += 1) {
    const obj = objs[i];
    if (!obj || typeof obj !== 'object') continue;

    const pvLoc = obj.placeVisit?.location;
    if (pvLoc && typeof pvLoc === 'object') {
      const sem = String(pvLoc.semanticType || '').toUpperCase();
      const ll = parseE7Loc(pvLoc);
      if (ll && sem.includes('HOME')) privBuckets.HOME.push(ll);
      if (ll && sem.includes('WORK')) privBuckets.WORK.push(ll);
    }

    const act = obj.activitySegment;
    if (!act || typeof act !== 'object') continue;
    const stRaw = act.duration?.startTimestamp ?? act.duration?.startTimestampMs;
    const etRaw = act.duration?.endTimestamp ?? act.duration?.endTimestampMs;
    const stMs = parseTimestampMs(stRaw);
    const etMs = parseTimestampMs(etRaw);
    if (stMs == null || etMs == null) continue;
    rawCount += 1;

    let pts = [];
    if (Array.isArray(act.simplifiedRawPath?.points)) {
      for (const p of act.simplifiedRawPath.points) {
        const ll = parseE7Loc(p);
        if (ll) pts.push(ll);
      }
    }
    if (pts.length < 2 && Array.isArray(act.waypointPath?.waypoints)) {
      pts = [];
      for (const p of act.waypointPath.waypoints) {
        const ll = parseE7Loc(p);
        if (ll) pts.push(ll);
      }
    }
    const sll = parseE7Loc(act.startLocation);
    const ell = parseE7Loc(act.endLocation);
    if (sll && (!pts.length || pts.length <= 3 || haversineM(sll, pts[0]) <= MAX_ANCHOR_GAP_M)) {
      if (!pts.length || haversineM(sll, pts[0]) > ENDPOINT_SNAP_M) pts.unshift(sll);
    }
    if (ell && (!pts.length || pts.length <= 3 || haversineM(ell, pts[pts.length - 1]) <= MAX_ANCHOR_GAP_M)) {
      if (!pts.length || haversineM(ell, pts[pts.length - 1]) > ENDPOINT_SNAP_M) pts.push(ell);
    }
    if (pts.length < 2) {
      skipped += 1;
      continue;
    }

    pts = douglasPeucker(removeReturnSpikes(pts), DP_EPSILON_DEG);
    if (pts.length < 2) {
      skipped += 1;
      continue;
    }
    const distM = Number(act.distance);
    const gpsM = polylineLengthM(pts, GPS_HOP_NOISE_M);
    const trueM = gpsM > distM * 1.25 && pts.length >= 6 ? gpsM : (Number.isFinite(distM) && distM > 0 ? distM : gpsM);
    if (trueM < 50) {
      skipped += 1;
      continue;
    }

    rawTrips.push({
      id: rawTrips.length,
      s: typeof stRaw === 'string' ? stRaw : new Date(stMs).toISOString(),
      e: typeof etRaw === 'string' ? etRaw : new Date(etMs).toISOString(),
      d: trueM / 1000,
      m: String(act.activityType || 'UNKNOWN').toUpperCase(),
      p: pts,
    });
  }

  rawTrips.sort((a, b) => (parseTimestampMs(a.s) ?? 0) - (parseTimestampMs(b.s) ?? 0));
  const privacyCenters = [];
  for (const key of ['HOME', 'WORK']) {
    const list = privBuckets[key];
    if (list.length > 0) {
      privacyCenters.push([
        median(list.map((x) => x[0])),
        median(list.map((x) => x[1])),
      ]);
    }
  }
  const audit = {
    rawActivities: rawCount,
    activityTripsKept: rawTrips.length,
    stationaryNoiseSkipped: skipped,
    recoveredGpsTrips: 0,
    recoveredGpsKm: 0,
    undercountedLoopKmFixed: 0,
    fakeTeleportChordsFixed: 0,
    rawSignalsPointsMerged: 0,
    rawTimelinePathPoints: 0,
    simplificationToleranceM: 5,
  };
  return { rawTrips, privacyCenters, audit };
}

export function prepareDataset(rawData, themeKey = 'apple', colorBy = 'mode') {
  if (!rawData || typeof rawData !== 'object') {
    throw new Error('Format JSON tidak dikenali.');
  }

  let rawTrips = [];
  let rawPrivacyCenters = [];
  let audit = null;

  if (rawData.version === 1 && Array.isArray(rawData.trips)) {
    rawTrips = rawData.trips;
    rawPrivacyCenters = Array.isArray(rawData.privacyCenters) ? rawData.privacyCenters : [];
    audit = rawData.audit && typeof rawData.audit === 'object' ? rawData.audit : null;
  } else if (Array.isArray(rawData.semanticSegments)) {
    const parsed = parseRawSemanticSegments(rawData);
    rawTrips = parsed.rawTrips;
    rawPrivacyCenters = parsed.privacyCenters;
    audit = parsed.audit;
  } else if (Array.isArray(rawData.timelineObjects)) {
    const parsed = parseLegacyTimelineObjects(rawData);
    rawTrips = parsed.rawTrips;
    rawPrivacyCenters = parsed.privacyCenters;
    audit = parsed.audit;
  } else {
    throw new Error('File JSON bukan ekspor Google Maps Timeline (semanticSegments / timelineObjects).');
  }

  const trips = [];
  for (let i = 0; i < rawTrips.length; i += 1) {
    const enriched = enrichTrip(rawTrips[i], i);
    if (enriched) trips.push(enriched);
  }
  if (!trips.length) {
    throw new Error('Tidak ditemukan data perjalanan yang valid di dalam file JSON ini.');
  }

  trips.sort((a, b) => a.startMs - b.startMs);
  assignThemeColorIndices(trips, themeKey, colorBy);

  const privacyCenters = [];
  for (let i = 0; i < rawPrivacyCenters.length; i += 1) {
    const pc = rawPrivacyCenters[i];
    if (!Array.isArray(pc) || pc.length < 2) continue;
    const lat = Number(pc[0]);
    const lng = Number(pc[1]);
    if (!isValidLatLng(lat, lng)) continue;
    const [mx, my] = latLngToMercator(lat, lng);
    const radiusMx = 350 / (40075016.686 * Math.max(0.1, Math.cos((lat * Math.PI) / 180)));
    privacyCenters.push({ lat, lng, mx, my, radiusMx });
  }

  const summary = buildSummaryFromTrips(trips);
  const year = typeof rawData.year === 'number' ? rawData.year : trips[0].year;

  return {
    version: 1,
    year,
    summary,
    audit,
    privacyCenters,
    trips,
  };
}

export function filterDatasetByMonth(dataset, monthValue, themeKey = 'apple', colorBy = 'mode') {
  if (!dataset || monthValue === 'all') {
    return dataset;
  }
  const targetMonth = Number(monthValue);
  if (!Number.isInteger(targetMonth) || targetMonth < 1 || targetMonth > 12) {
    return dataset;
  }
  const filtered = dataset.trips
    .filter((t) => t.month === targetMonth)
    .map((t) => ({ ...t }));

  assignThemeColorIndices(filtered, themeKey, colorBy);
  return {
    version: dataset.version,
    year: dataset.year,
    summary: buildSummaryFromTrips(filtered),
    audit: dataset.audit,
    privacyCenters: dataset.privacyCenters,
    trips: filtered,
  };
}

export function formatDistanceId(km) {
  if (!Number.isFinite(km)) return '0 km';
  if (km >= 100) {
    return `${Math.round(km).toLocaleString('id-ID')} km`;
  }
  if (km >= 10) {
    return `${km.toLocaleString('id-ID', { minimumFractionDigits: 0, maximumFractionDigits: 1 })} km`;
  }
  return `${km.toLocaleString('id-ID', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} km`;
}

export function formatBadgeKm(km) {
  if (!Number.isFinite(km)) return '+0 km';
  if (km >= 10) {
    return `+${Math.round(km).toLocaleString('id-ID')} km`;
  }
  const roundedInt = Math.round(km);
  if (Math.abs(km - roundedInt) <= 0.15) {
    return `+${roundedInt} km`;
  }
  return `+${km.toFixed(1).replace('.', ',')} km`;
}

export function formatClock(sec) {
  const s = Math.max(0, Math.floor(sec));
  const mm = Math.floor(s / 60);
  const ss = s % 60;
  return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}
