/**
 * Authentic Apple Maps / Google Maps 9:16 HTML5 Canvas 2D compositor for Linimasa 2026.
 * Renders natural Esri satellite imagery, crisp light terrain maps, and dark mode tiles,
 * crisp cased cartographic route polylines (zero neon fog), white-rimmed live location
 * pucks, adaptive iOS/GMaps frosted callout pills, 3-pass guaranteed camera containment
 * (0 clipped moving points), and a complete 5-mode floating bottom recap sheet.
 */

import {
  COLOR_THEMES,
  MONTH_LABEL_ID,
  MONTH_LETTER_ID,
  MODE_LABELS_ID,
  MODE_PILL_ID,
  latLngToMercator,
  assignThemeColorIndices,
  getModePrimaryColor,
  getThemePaletteList,
  formatBadgeKm,
} from './parser.js';

const TILE_SIZE = 256;
const MAX_CACHE_TILES = 900;
const KEYFRAME_DT = 0.10;
const CAM_SMOOTH_SIGMA = 0.55;
const MAX_SMOOTH_HOP_MERC = 0.00009; // ~3.5 km; longer highway gaps stay straight
const GPS_GAP_HOP_MERC = 0.00050; // ~20 km unrecorded GPS-sleep chord -> dashed Maps connector
const MAP_FONT = 'system-ui, -apple-system, "SF Pro Display", "Segoe UI", Roboto, sans-serif';

const CURATED_CITIES = [
  { name: 'Bandung', lat: -6.9175, lng: 107.6191, tier: 'major' },
  { name: 'Jakarta', lat: -6.2088, lng: 106.8456, tier: 'major' },
  { name: 'Tangerang', lat: -6.1783, lng: 106.6319, tier: 'major' },
  { name: 'Bogor', lat: -6.5971, lng: 106.806, tier: 'major' },
  { name: 'Bekasi', lat: -6.2383, lng: 106.9756, tier: 'major' },
  { name: 'Karawang', lat: -6.3227, lng: 107.3376, tier: 'major' },
  { name: 'Subang', lat: -6.5716, lng: 107.7587, tier: 'major' },
  { name: 'Purwakarta', lat: -6.5569, lng: 107.4435, tier: 'major' },
  { name: 'Garut', lat: -7.2279, lng: 107.9087, tier: 'major' },
  { name: 'Tasikmalaya', lat: -7.3274, lng: 108.2207, tier: 'major' },
  { name: 'Ciamis', lat: -7.3257, lng: 108.3534, tier: 'major' },
  { name: 'Cirebon', lat: -6.732, lng: 108.5523, tier: 'major' },
  { name: 'Sukabumi', lat: -6.9277, lng: 106.93, tier: 'major' },
  { name: 'Sumedang', lat: -6.838, lng: 107.9276, tier: 'local' },
  { name: 'Majalengka', lat: -6.8364, lng: 108.2278, tier: 'local' },
  { name: 'Panjalu', lat: -7.1319, lng: 108.2685, tier: 'local' },
  { name: 'Kawali', lat: -7.1869, lng: 108.3614, tier: 'local' },
  { name: 'Malangbong', lat: -7.0583, lng: 108.0858, tier: 'local' },
  { name: 'Cikampek', lat: -6.4197, lng: 107.4558, tier: 'local' },
  { name: 'Ciater', lat: -6.7364, lng: 107.6595, tier: 'local' },
  { name: 'Cimahi', lat: -6.8722, lng: 107.5425, tier: 'local' },
  { name: 'Lembang', lat: -6.8115, lng: 107.6177, tier: 'local' },
  { name: 'Padalarang', lat: -6.8414, lng: 107.4765, tier: 'local' },
  { name: 'Soreang', lat: -7.0247, lng: 107.5197, tier: 'local' },
  { name: 'Cianjur', lat: -6.8168, lng: 107.1425, tier: 'local' },
  { name: 'Indramayu', lat: -6.3276, lng: 108.3249, tier: 'local' },
];

function clamp(val, lo, hi) {
  return val < lo ? lo : val > hi ? hi : val;
}

function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function easeOutCubic(t) {
  return 1 - Math.pow(1 - t, 3);
}

function easeOutBack(t) {
  const c1 = 1.65;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

function hexToRgba(hex, alpha) {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function roundRectPath(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function tileUrl(layer, z, x, y) {
  if (layer === 'satellite') {
    return `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`;
  }
  if (layer === 'maps_light') {
    return `https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/${z}/${y}/${x}`;
  }
  if (layer === 'labels') {
    return `https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/${z}/${y}/${x}`;
  }
  if (layer === 'darkLabels') {
    return `https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/${z}/${y}/${x}`;
  }
  return `https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/${z}/${y}/${x}`;
}

function extendBox(box, mx, my) {
  if (mx < box.minMx) box.minMx = mx;
  if (mx > box.maxMx) box.maxMx = mx;
  if (my < box.minMy) box.minMy = my;
  if (my > box.maxMy) box.maxMy = my;
}

function mergeBox(dst, src) {
  if (src.minMx < dst.minMx) dst.minMx = src.minMx;
  if (src.maxMx > dst.maxMx) dst.maxMx = src.maxMx;
  if (src.minMy < dst.minMy) dst.minMy = src.minMy;
  if (src.maxMy > dst.maxMy) dst.maxMy = src.maxMy;
}

export class RecapRenderer {
  constructor(canvas, onTileReady) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.onTileReady = typeof onTileReady === 'function' ? onTileReady : () => {};

    this.tileCache = new Map();
    this.dataset = null;
    this.schedule = null;
    this.visibleCities = [];
    this.activePalette = getThemePaletteList('apple', 'mode');
    this.options = {
      duration: 30,
      basemap: 'satellite',
      cameraMode: 'dynamic',
      theme: 'apple',
      colorBy: 'mode',
      showBadges: true,
      showHud: true,
      showCityLabels: true,
      privacyMask: false,
      glowIntensity: 1.0, // Interpreted as crisp cartographic strokeScale
      trailOpacity: 0.90,
      title: '2026 Recap',
      subtitle: 'Linimasa Perjalanan',
      watermark: '@khairudinfahmi',
    };
  }

  _isLightBasemap() {
    return this.options.basemap === 'maps_light';
  }

  _getTheme() {
    return COLOR_THEMES[this.options.theme] || COLOR_THEMES.apple;
  }

  _refreshColors() {
    if (this.dataset?.trips?.length) {
      this.activePalette = assignThemeColorIndices(
        this.dataset.trips,
        this.options.theme,
        this.options.colorBy
      );
    } else {
      this.activePalette = getThemePaletteList(this.options.theme, this.options.colorBy);
    }
  }

  _prepareCities() {
    if (!this.dataset?.summary?.bounds) {
      this.visibleCities = [];
      return;
    }
    const bb = this.dataset.summary.bounds;
    const pad = 0.26;
    const minLat = bb.minLat - pad;
    const maxLat = bb.maxLat + pad;
    const minLng = bb.minLng - pad;
    const maxLng = bb.maxLng + pad;
    this.visibleCities = CURATED_CITIES.filter(
      (c) => c.lat >= minLat && c.lat <= maxLat && c.lng >= minLng && c.lng <= maxLng
    ).map((c) => {
      const [mx, my] = latLngToMercator(c.lat, c.lng);
      return { ...c, mx, my };
    });
  }

  setResolution(width, height) {
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
      if (this.dataset) {
        this.rebuildSchedule();
      }
    }
  }

  setDataset(dataset) {
    this.dataset = dataset;
    this._refreshColors();
    this._prepareCities();
    this.rebuildSchedule();
  }

  updateOptions(partial) {
    const prevDur = this.options.duration;
    const prevCam = this.options.cameraMode;
    const prevTheme = this.options.theme;
    const prevColorBy = this.options.colorBy;
    Object.assign(this.options, partial);

    if (
      this.dataset &&
      (this.options.theme !== prevTheme || this.options.colorBy !== prevColorBy)
    ) {
      this._refreshColors();
      this.rebuildSchedule();
      return;
    }
    if (
      this.dataset &&
      (this.options.duration !== prevDur || this.options.cameraMode !== prevCam)
    ) {
      this.rebuildSchedule();
    }
  }

  getDuration() {
    return this.options.duration;
  }

  _zoomForBounds(bbox, padLeft, padRight, padTop, padBottom, minZoom = 6.2, maxZoom = 14.0) {
    const W = this.canvas.width;
    const H = this.canvas.height;
    const availW = Math.max(80, W - padLeft - padRight);
    const availH = Math.max(80, H - padTop - padBottom);
    const spanX = Math.max(0.00018, bbox.maxMx - bbox.minMx);
    const spanY = Math.max(0.00018, bbox.maxMy - bbox.minMy);
    const zoomX = Math.log2(availW / (TILE_SIZE * spanX));
    const zoomY = Math.log2(availH / (TILE_SIZE * spanY));
    const zoom = clamp(Math.min(zoomX, zoomY), minZoom, maxZoom);
    const worldPx = TILE_SIZE * Math.pow(2, zoom);
    const centerMx = (bbox.minMx + bbox.maxMx) * 0.5 + (padRight - padLeft) * 0.5 / worldPx;
    const centerMy = (bbox.minMy + bbox.maxMy) * 0.5 + (padBottom - padTop) * 0.5 / worldPx;
    return { cx: centerMx, cy: centerMy, zoom };
  }

  _headAtProgress(trip, progress) {
    const pts = trip.mercPts;
    const cum = trip.cumLen;
    const count = cum.length;
    if (count < 2) return [pts[0], pts[1]];
    const targetLen = clamp(progress, 0, 1) * trip.totalSegLen;
    for (let i = 1; i < count; i += 1) {
      if (cum[i] >= targetLen) {
        const segStart = cum[i - 1];
        const segLen = Math.max(1e-12, cum[i] - segStart);
        const f = clamp((targetLen - segStart) / segLen, 0, 1);
        return [
          pts[(i - 1) * 2] + (pts[i * 2] - pts[(i - 1) * 2]) * f,
          pts[(i - 1) * 2 + 1] + (pts[i * 2 + 1] - pts[(i - 1) * 2 + 1]) * f,
        ];
      }
    }
    return [pts[(count - 1) * 2], pts[(count - 1) * 2 + 1]];
  }

  _enforceContainment(cams, strictBoxes, W, H) {
    const numFrames = cams.length;
    const safeLeft = 0.11 * W;
    const safeRight = 0.89 * W;
    const safeTop = 0.17 * H;
    const safeBottom = 0.79 * H;
    const safeW = safeRight - safeLeft;
    const safeH = safeBottom - safeTop;

    const zoomCeiling = new Float64Array(numFrames);
    zoomCeiling.fill(13.5);
    const rampSteps = 8;

    for (let f = 0; f < numFrames; f += 1) {
      const box = strictBoxes[f];
      if (!box) continue;
      const spanX = Math.max(0.00001, box.maxMx - box.minMx);
      const spanY = Math.max(0.00001, box.maxMy - box.minMy);
      const zX = Math.log2(safeW / (TILE_SIZE * spanX));
      const zY = Math.log2(safeH / (TILE_SIZE * spanY));
      const reqZoom = clamp(Math.min(zX, zY), 6.2, 13.5);

      const lo = Math.max(0, f - rampSteps);
      const hi = Math.min(numFrames - 1, f + rampSteps);
      for (let k = lo; k <= hi; k += 1) {
        const d = Math.abs(k - f) / rampSteps;
        const allowed = reqZoom + easeInOutCubic(d) * 3.0;
        if (allowed < zoomCeiling[k]) zoomCeiling[k] = allowed;
      }
      if (reqZoom < zoomCeiling[f]) zoomCeiling[f] = reqZoom;
    }

    for (let f = 0; f < numFrames; f += 1) {
      if (cams[f].zoom > zoomCeiling[f]) {
        cams[f].zoom = zoomCeiling[f];
      }
    }

    const rawDx = new Float64Array(numFrames);
    const rawDy = new Float64Array(numFrames);
    const validRanges = new Array(numFrames);

    for (let f = 0; f < numFrames; f += 1) {
      const box = strictBoxes[f];
      if (!box) continue;
      const worldPx = TILE_SIZE * Math.pow(2, cams[f].zoom);
      const maxValidCx = box.minMx + (W * 0.5 - safeLeft) / worldPx;
      const minValidCx = box.maxMx - (safeRight - W * 0.5) / worldPx;
      const maxValidCy = box.minMy + (H * 0.5 - safeTop) / worldPx;
      const minValidCy = box.maxMy - (safeBottom - H * 0.5) / worldPx;
      validRanges[f] = { minValidCx, maxValidCx, minValidCy, maxValidCy };

      if (cams[f].cx < minValidCx) rawDx[f] = minValidCx - cams[f].cx;
      else if (cams[f].cx > maxValidCx) rawDx[f] = maxValidCx - cams[f].cx;

      if (cams[f].cy < minValidCy) rawDy[f] = minValidCy - cams[f].cy;
      else if (cams[f].cy > maxValidCy) rawDy[f] = maxValidCy - cams[f].cy;
    }

    const panRadius = 6;
    const panKernel = [];
    let panWsum = 0;
    for (let k = -panRadius; k <= panRadius; k += 1) {
      const w = 0.5 * (1 + Math.cos((Math.PI * k) / (panRadius + 1)));
      panKernel.push(w);
      panWsum += w;
    }

    for (let f = 0; f < numFrames; f += 1) {
      let dx = 0;
      let dy = 0;
      for (let k = -panRadius; k <= panRadius; k += 1) {
        const idx = clamp(f + k, 0, numFrames - 1);
        const w = panKernel[k + panRadius];
        dx += rawDx[idx] * w;
        dy += rawDy[idx] * w;
      }
      cams[f].cx += dx / panWsum;
      cams[f].cy += dy / panWsum;

      const vr = validRanges[f];
      if (vr) {
        const cxLo = Math.min(vr.minValidCx, vr.maxValidCx);
        const cxHi = Math.max(vr.minValidCx, vr.maxValidCx);
        const cyLo = Math.min(vr.minValidCy, vr.maxValidCy);
        const cyHi = Math.max(vr.minValidCy, vr.maxValidCy);
        cams[f].cx = clamp(cams[f].cx, cxLo, cxHi);
        cams[f].cy = clamp(cams[f].cy, cyLo, cyHi);
      }
    }
  }

  rebuildSchedule() {
    if (!this.dataset || !this.dataset.trips.length) {
      this.schedule = null;
      return;
    }

    const trips = this.dataset.trips;
    const n = trips.length;
    const duration = this.options.duration;
    const introHold = clamp(duration * 0.065, 0.95, 1.45);
    const finaleDuration = clamp(duration * 0.21, 3.0, 5.2);
    const finalePullDur = clamp(finaleDuration * 0.42, 1.05, 1.95);
    const journeyDuration = Math.max(1.0, duration - introHold - finaleDuration);
    const journeyEnd = introHold + journeyDuration;
    const lastTripTail = clamp(duration * 0.024, 0.30, 0.55);
    const spawnSpan = Math.max(0.5, journeyDuration - lastTripTail);

    const cBounds = this.dataset.summary.coreBounds;
    const coreCx = (cBounds.minMx + cBounds.maxMx) * 0.5;
    const coreCy = (cBounds.minMy + cBounds.maxMy) * 0.5;
    const excursionDistSq = 0.00045 * 0.00045; // ~18 km outside core metro center

    const isExcursion = new Uint8Array(n);
    const weights = new Float64Array(n);
    let totalWeight = 0;
    for (let i = 0; i < n; i += 1) {
      const trip = trips[i];
      const bb = trip.bbox;
      const farDx = Math.max(Math.abs(bb.minMx - coreCx), Math.abs(bb.maxMx - coreCx));
      const farDy = Math.max(Math.abs(bb.minMy - coreCy), Math.abs(bb.maxMy - coreCy));
      const outsideCore = farDx * farDx + farDy * farDy >= excursionDistSq;
      if (trip.d >= 14 || outsideCore) {
        isExcursion[i] = 1;
      }
      let w = 0.40 + 0.60 * Math.pow(Math.max(trip.d, 0.2), 0.58);
      if (isExcursion[i]) {
        w *= trip.d >= 15 ? 4.2 : 2.0;
      }
      weights[i] = w;
      totalWeight += w;
    }

    const tStarts = new Float64Array(n);
    let cumW = 0;
    for (let i = 0; i < n; i += 1) {
      const startFrac = totalWeight > 0 ? cumW / totalWeight : 0;
      tStarts[i] = introHold + startFrac * spawnSpan;
      cumW += weights[i];
    }

    const relayGapSq = 0.000085 * 0.000085; // ~3.4 km handoff tolerance
    const durScale = clamp(duration / 30, 0.65, 1.8);
    const items = new Array(n);
    for (let i = 0; i < n; i += 1) {
      const trip = trips[i];
      const tStart = tStarts[i];

      let baseDraw;
      if (trip.d >= 25) {
        baseDraw = clamp(0.68 + (trip.d - 25) * 0.005, 0.68, 1.28);
      } else if (trip.d >= 8) {
        baseDraw = 0.42 + ((trip.d - 8) / 17) * 0.30;
      } else {
        baseDraw = 0.26 + (trip.d / 8) * 0.20;
      }
      let drawDur = Math.min(baseDraw * durScale, Math.max(0.16, journeyEnd - tStart));

      // Continuous leg-to-leg relay handoff on multi-stop intercity excursions:
      // finish Leg i right as connected Leg i+1 starts so one continuous puck glides forward.
      if (i + 1 < n && (isExcursion[i] || isExcursion[i + 1])) {
        const nextTrip = trips[i + 1];
        const gapMs = nextTrip.startMs - trip.endMs;
        const ptsA = trip.mercPts;
        const ptsB = nextTrip.mercPts;
        const endMx = ptsA[ptsA.length - 2];
        const endMy = ptsA[ptsA.length - 1];
        const startMx = ptsB[0];
        const startMy = ptsB[1];
        const dx = startMx - endMx;
        const dy = startMy - endMy;
        if (gapMs >= -60_000 && gapMs <= 6 * 3600_000 && dx * dx + dy * dy <= relayGapSq) {
          const slotDur = Math.max(0.016, tStarts[i + 1] - tStart);
          drawDur = Math.min(drawDur, slotDur);
        }
      }

      items[i] = {
        trip,
        tStart,
        drawDur,
        tEnd: Math.min(journeyEnd, tStart + drawDur),
      };
    }

    // Mode-aware frosted Maps callout pill schedule (strictly finishes before journeyEnd)
    const badges = [];
    let lastRegularBadge = -10;
    const badgeCutoff = journeyEnd - 0.04;
    for (let i = 0; i < n; i += 1) {
      const item = items[i];
      if (badgeCutoff - item.tStart < 0.48) continue;
      const dKm = item.trip.d;
      if (dKm >= 22 || (item.trip.m === 'IN_BUS' && dKm >= 4)) {
        badges.push({
          itemIdx: i,
          tStart: item.tStart,
          tEnd: Math.min(badgeCutoff, item.tStart + 1.38),
          modeLabel: MODE_PILL_ID[item.trip.m] || 'Trip',
          label: formatBadgeKm(dKm),
          color: item.trip.colorHex,
          priority: item.trip.m === 'IN_BUS' || dKm >= 80 ? 3 : 2,
          dKm,
        });
        if (item.tStart > lastRegularBadge) {
          lastRegularBadge = item.tStart;
        }
      } else if (dKm >= 1.2 && item.tStart - lastRegularBadge >= 0.72) {
        let bestIdx = i;
        let bestD = dKm;
        const limit = Math.min(n, i + 6);
        for (let k = i + 1; k < limit; k += 1) {
          if (items[k].tStart <= item.tStart + 0.14 && items[k].trip.d > bestD) {
            bestD = items[k].trip.d;
            bestIdx = k;
          }
        }
        const chosen = items[bestIdx];
        if (badgeCutoff - chosen.tStart < 0.48) continue;
        badges.push({
          itemIdx: bestIdx,
          tStart: chosen.tStart,
          tEnd: Math.min(badgeCutoff, chosen.tStart + 0.98),
          modeLabel: MODE_PILL_ID[chosen.trip.m] || 'Trip',
          label: formatBadgeKm(chosen.trip.d),
          color: chosen.trip.colorHex,
          priority: 1,
          dKm: chosen.trip.d,
        });
        lastRegularBadge = chosen.tStart;
      }
    }
    badges.sort((a, b) => a.tStart - b.tStart);

    const W = this.canvas.width;
    const H = this.canvas.height;
    const fullBounds = this.dataset.summary.mercBounds;
    const coreBounds = this.dataset.summary.coreBounds;
    const fullCam = this._zoomForBounds(
      fullBounds,
      W * 0.08,
      W * 0.08,
      H * 0.14,
      H * 0.38,
      6.2,
      14.0
    );
    const regionCam = this._zoomForBounds(
      fullBounds,
      W * 0.07,
      W * 0.07,
      H * 0.13,
      H * 0.18,
      6.2,
      14.0
    );
    const cityCam = this._zoomForBounds(
      coreBounds,
      W * 0.11,
      W * 0.11,
      H * 0.16,
      H * 0.21,
      11.2,
      13.6
    );

    const numFrames = Math.ceil(duration / KEYFRAME_DT) + 1;
    const rawCams = new Array(numFrames);
    const strictBoxes = new Array(numFrames).fill(null);

    for (let f = 0; f < numFrames; f += 1) {
      const t = Math.min(duration, f * KEYFRAME_DT);

      let sBox = null;
      let contextMinMx = Infinity;
      let contextMinMy = Infinity;
      let contextMaxMx = -Infinity;
      let contextMaxMy = -Infinity;
      let hasContext = false;
      let maxTripKm = 0;

      const winStart = t - 0.55;
      const winEnd = t + 0.65;

      for (let i = 0; i < n; i += 1) {
        const it = items[i];
        if (it.tEnd < winStart) continue;
        if (it.tStart > winEnd) break;

        hasContext = true;
        const trip = it.trip;
        if (trip.d > maxTripKm) maxTripKm = trip.d;
        const bb = trip.bbox;
        if (bb.minMx < contextMinMx) contextMinMx = bb.minMx;
        if (bb.minMy < contextMinMy) contextMinMy = bb.minMy;
        if (bb.maxMx > contextMaxMx) contextMaxMx = bb.maxMx;
        if (bb.maxMy > contextMaxMy) contextMaxMy = bb.maxMy;

        // Guarantee full camera containment during movement AND post-arrival hold (0.38s)
        const postHold = trip.d >= 10 ? 0.38 : 0.12;
        if (t + 0.06 >= it.tStart && t - postHold <= it.tEnd && t < journeyEnd) {
          if (!sBox) {
            sBox = { minMx: Infinity, minMy: Infinity, maxMx: -Infinity, maxMy: -Infinity };
          }
          const rawP0 = clamp((t - it.tStart) / Math.max(0.01, it.drawDur), 0, 1);
          const rawP1 = clamp((t + 0.05 - it.tStart) / Math.max(0.01, it.drawDur), 0, 1);
          const rawPLook = clamp(rawP0 + 0.14, 0, 1);
          const h0 = this._headAtProgress(trip, easeOutCubic(rawP0));
          const h1 = this._headAtProgress(trip, easeOutCubic(rawP1));
          const hL = this._headAtProgress(trip, easeOutCubic(rawPLook));
          extendBox(sBox, h0[0], h0[1]);
          extendBox(sBox, h1[0], h1[1]);
          extendBox(sBox, hL[0], hL[1]);
          mergeBox(sBox, bb);
        }
      }
      strictBoxes[f] = sBox;

      if (this.options.cameraMode === 'region') {
        rawCams[f] = { cx: regionCam.cx, cy: regionCam.cy, zoom: regionCam.zoom };
        continue;
      }
      if (this.options.cameraMode === 'city') {
        const drift = Math.sin(t * 0.22) * 0.000018;
        rawCams[f] = {
          cx: cityCam.cx + drift,
          cy: cityCam.cy - drift * 0.6,
          zoom: cityCam.zoom,
        };
        continue;
      }

      if (!hasContext) {
        rawCams[f] = { cx: cityCam.cx, cy: cityCam.cy, zoom: cityCam.zoom };
      } else {
        const ctxBox = {
          minMx: contextMinMx,
          minMy: contextMinMy,
          maxMx: contextMaxMx,
          maxMy: contextMaxMy,
        };
        const maxZ = maxTripKm >= 15 ? 12.1 : 13.4;
        const dynCam = this._zoomForBounds(
          ctxBox,
          W * 0.13,
          W * 0.13,
          H * 0.18,
          H * 0.22,
          6.2,
          maxZ
        );
        const anchorBlend = maxTripKm >= 15 ? 0.0 : 0.18;
        rawCams[f] = {
          cx: dynCam.cx * (1 - anchorBlend) + cityCam.cx * anchorBlend,
          cy: dynCam.cy * (1 - anchorBlend) + cityCam.cy * anchorBlend,
          zoom:
            Math.min(dynCam.zoom, maxZ) * (1 - anchorBlend * 0.3) +
            cityCam.zoom * (anchorBlend * 0.3),
        };
      }
    }

    const smoothed = new Array(numFrames);
    const radius = Math.ceil((CAM_SMOOTH_SIGMA * 2.5) / KEYFRAME_DT);
    const kernel = [];
    for (let k = -radius; k <= radius; k += 1) {
      const dt = k * KEYFRAME_DT;
      kernel.push(Math.exp(-(dt * dt) / (2 * CAM_SMOOTH_SIGMA * CAM_SMOOTH_SIGMA)));
    }
    for (let f = 0; f < numFrames; f += 1) {
      let sumW = 0;
      let cx = 0;
      let cy = 0;
      let zoom = 0;
      for (let k = -radius; k <= radius; k += 1) {
        const idx = clamp(f + k, 0, numFrames - 1);
        const w = kernel[k + radius];
        cx += rawCams[idx].cx * w;
        cy += rawCams[idx].cy * w;
        zoom += rawCams[idx].zoom * w;
        sumW += w;
      }
      smoothed[f] = { cx: cx / sumW, cy: cy / sumW, zoom: zoom / sumW };
    }

    for (let f = 0; f < numFrames; f += 1) {
      const t = Math.min(duration, f * KEYFRAME_DT);
      if (t >= journeyEnd) {
        const rawP = clamp((t - journeyEnd) / finalePullDur, 0, 1);
        const e = easeInOutCubic(rawP);
        smoothed[f] = {
          cx: smoothed[f].cx + (fullCam.cx - smoothed[f].cx) * e,
          cy: smoothed[f].cy + (fullCam.cy - smoothed[f].cy) * e,
          zoom: smoothed[f].zoom + (fullCam.zoom - smoothed[f].zoom) * e,
        };
      }
    }

    if (this.options.cameraMode === 'dynamic') {
      this._enforceContainment(smoothed, strictBoxes, W, H);
    }

    this.schedule = {
      items,
      badges,
      cameras: smoothed,
      fullCam,
      introHold,
      journeyEnd,
      finaleDuration,
      finalePullDur,
      duration,
    };
  }

  sampleCamera(t) {
    if (!this.schedule) {
      return { cx: 0.7988, cy: 0.5191, zoom: 12 };
    }
    const cams = this.schedule.cameras;
    const f = clamp(t / KEYFRAME_DT, 0, cams.length - 1);
    const i0 = Math.floor(f);
    const i1 = Math.min(cams.length - 1, i0 + 1);
    const frac = f - i0;
    let zoom = cams[i0].zoom + (cams[i1].zoom - cams[i0].zoom) * frac;

    const introZoomDur = Math.max(0.85, (this.schedule.introHold || 1.1) * 1.12);
    if (t < introZoomDur) {
      const p = clamp(t / introZoomDur, 0, 1);
      zoom = Math.max(5.8, zoom - (1 - easeOutCubic(p)) * 0.95);
    }

    return {
      cx: cams[i0].cx + (cams[i1].cx - cams[i0].cx) * frac,
      cy: cams[i0].cy + (cams[i1].cy - cams[i0].cy) * frac,
      zoom,
    };
  }

  verifyCameraCoverage(stepSec = 0.05) {
    if (!this.schedule) {
      return {
        framesChecked: 0,
        activeHeadsChecked: 0,
        clippedHeads: 0,
        outsideSafeHeads: 0,
        drawnVerticesChecked: 0,
        clippedDrawnVertices: 0,
        worstEdgeMarginPx: 0,
      };
    }
    const W = this.canvas.width;
    const H = this.canvas.height;
    const safeL = 0.06 * W;
    const safeR = 0.94 * W;
    const safeT = 0.12 * H;
    const safeB = 0.85 * H;
    const duration = this.schedule.duration;
    const items = this.schedule.items;

    let framesChecked = 0;
    let activeHeadsChecked = 0;
    let clippedHeads = 0;
    let outsideSafeHeads = 0;
    let drawnVerticesChecked = 0;
    let clippedDrawnVertices = 0;
    let worstEdgeMarginPx = Infinity;

    for (let t = 0; t <= duration + 1e-6; t += stepSec) {
      const ct = Math.min(duration, t);
      const cam = this.sampleCamera(ct);
      const worldPx = TILE_SIZE * Math.pow(2, cam.zoom);
      framesChecked += 1;

      for (let i = 0; i < items.length; i += 1) {
        const it = items[i];
        if (it.tStart > ct) break;
        if (ct > it.tEnd) continue;

        const prog = easeOutCubic(clamp((ct - it.tStart) / Math.max(0.01, it.drawDur), 0, 1));
        const { headMx, headMy, coords } = this._partialTripCoords(it.trip, prog);
        const sx = (headMx - cam.cx) * worldPx + W * 0.5;
        const sy = (headMy - cam.cy) * worldPx + H * 0.5;
        activeHeadsChecked += 1;

        const margin = Math.min(sx, W - sx, sy, H - sy);
        if (margin < worstEdgeMarginPx) worstEdgeMarginPx = margin;
        if (sx < 0 || sx > W || sy < 0 || sy > H) clippedHeads += 1;
        if (sx < safeL || sx > safeR || sy < safeT || sy > safeB) outsideSafeHeads += 1;

        for (let k = 0; k < coords.length; k += 2) {
          const vx = (coords[k] - cam.cx) * worldPx + W * 0.5;
          const vy = (coords[k + 1] - cam.cy) * worldPx + H * 0.5;
          drawnVerticesChecked += 1;
          if (vx < 0 || vx > W || vy < 0 || vy > H) clippedDrawnVertices += 1;
        }
      }
    }

    return {
      framesChecked,
      activeHeadsChecked,
      clippedHeads,
      outsideSafeHeads,
      drawnVerticesChecked,
      clippedDrawnVertices,
      worstEdgeMarginPx: Number.isFinite(worstEdgeMarginPx) ? Math.round(worstEdgeMarginPx * 10) / 10 : 0,
    };
  }

  _evictCacheIfNeeded() {
    if (this.tileCache.size <= MAX_CACHE_TILES) return;
    const entries = Array.from(this.tileCache.entries());
    entries.sort((a, b) => a[1].lastUsed - b[1].lastUsed);
    const removeCount = this.tileCache.size - Math.floor(MAX_CACHE_TILES * 0.8);
    for (let i = 0; i < removeCount; i += 1) {
      if (entries[i][1].status !== 'loading') {
        this.tileCache.delete(entries[i][0]);
      }
    }
  }

  _getTile(layer, z, x, y, shouldFetch = true) {
    const key = `${layer}/${z}/${x}/${y}`;
    const existing = this.tileCache.get(key);
    if (existing) {
      existing.lastUsed = performance.now();
      return existing;
    }
    if (!shouldFetch) return null;

    this._evictCacheIfNeeded();
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    const entry = { img, status: 'loading', lastUsed: performance.now() };
    this.tileCache.set(key, entry);

    img.addEventListener('load', () => {
      entry.status = 'ok';
      entry.lastUsed = performance.now();
      this.onTileReady();
    });
    img.addEventListener('error', () => {
      entry.status = 'err';
      entry.lastUsed = performance.now();
    });
    img.src = tileUrl(layer, z, x, y);
    return entry;
  }

  _loadTilePromise(layer, z, x, y, abortSignal) {
    const key = `${layer}/${z}/${x}/${y}`;
    const existing = this.tileCache.get(key);
    if (existing && (existing.status === 'ok' || existing.status === 'err')) {
      existing.lastUsed = performance.now();
      return Promise.resolve();
    }

    return new Promise((resolve) => {
      if (abortSignal?.aborted) {
        resolve();
        return;
      }
      this._evictCacheIfNeeded();
      const img = existing?.img ?? new Image();
      if (!existing) {
        img.crossOrigin = 'anonymous';
        img.decoding = 'async';
      }
      const entry = existing ?? { img, status: 'loading', lastUsed: performance.now() };
      this.tileCache.set(key, entry);

      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        if (abortSignal) abortSignal.removeEventListener('abort', finish);
        resolve();
      };

      const timer = setTimeout(() => {
        if (entry.status === 'loading') entry.status = 'err';
        finish();
      }, 8000);

      if (abortSignal) abortSignal.addEventListener('abort', finish, { once: true });

      img.addEventListener(
        'load',
        () => {
          entry.status = 'ok';
          entry.lastUsed = performance.now();
          finish();
        },
        { once: true }
      );
      img.addEventListener(
        'error',
        () => {
          entry.status = 'err';
          entry.lastUsed = performance.now();
          finish();
        },
        { once: true }
      );

      if (!existing) {
        img.src = tileUrl(layer, z, x, y);
      }
    });
  }

  _collectVisibleTiles(cam, layer, zoomBias = 0) {
    const W = this.canvas.width;
    const H = this.canvas.height;
    const z = clamp(Math.round(cam.zoom) + zoomBias, 5, 16);
    const maxIdx = 1 << z;
    const worldPx = TILE_SIZE * Math.pow(2, cam.zoom);
    const minMx = cam.cx - (W * 0.5) / worldPx;
    const maxMx = cam.cx + (W * 0.5) / worldPx;
    const minMy = cam.cy - (H * 0.5) / worldPx;
    const maxMy = cam.cy + (H * 0.5) / worldPx;

    const tx0 = clamp(Math.floor(minMx * maxIdx), 0, maxIdx - 1);
    const tx1 = clamp(Math.floor(maxMx * maxIdx), 0, maxIdx - 1);
    const ty0 = clamp(Math.floor(minMy * maxIdx), 0, maxIdx - 1);
    const ty1 = clamp(Math.floor(maxMy * maxIdx), 0, maxIdx - 1);

    const out = [];
    for (let ty = ty0; ty <= ty1; ty += 1) {
      for (let tx = tx0; tx <= tx1; tx += 1) {
        out.push({ layer, z, x: tx, y: ty });
      }
    }
    return out;
  }

  async preloadTilesForTrack(onProgress, abortSignal) {
    if (!this.schedule) return;
    const layers =
      this.options.basemap === 'hybrid'
        ? ['satellite', 'labels']
        : this.options.basemap === 'dark'
          ? ['dark', 'darkLabels']
          : this.options.basemap === 'maps_light'
            ? ['maps_light']
            : ['satellite'];

    const seen = new Set();
    const queue = [];
    const duration = this.schedule.duration;

    for (let t = 0; t <= duration + 0.01; t += 0.25) {
      const cam = this.sampleCamera(Math.min(duration, t));
      for (const layer of layers) {
        const tiles = this._collectVisibleTiles(cam, layer, 0);
        for (const tile of tiles) {
          const key = `${tile.layer}/${tile.z}/${tile.x}/${tile.y}`;
          if (!seen.has(key)) {
            seen.add(key);
            queue.push(tile);
          }
        }
        if (layer !== 'labels' && layer !== 'darkLabels') {
          const baseTiles = this._collectVisibleTiles(cam, layer, -2);
          for (const tile of baseTiles) {
            const key = `${tile.layer}/${tile.z}/${tile.x}/${tile.y}`;
            if (!seen.has(key)) {
              seen.add(key);
              queue.push(tile);
            }
          }
        }
      }
    }

    const total = queue.length;
    let loaded = 0;
    if (typeof onProgress === 'function') onProgress(loaded, total);

    const batchSize = 12;
    for (let i = 0; i < total; i += batchSize) {
      if (abortSignal?.aborted) break;
      const batch = queue.slice(i, i + batchSize);
      await Promise.all(
        batch.map(async (tile) => {
          await this._loadTilePromise(tile.layer, tile.z, tile.x, tile.y, abortSignal);
          loaded += 1;
          if (typeof onProgress === 'function') onProgress(loaded, total);
        })
      );
    }
  }

  _drawTileLayer(ctx, cam, layer, alpha = 1.0) {
    const W = this.canvas.width;
    const H = this.canvas.height;
    const z = clamp(Math.round(cam.zoom), 5, 16);
    const maxIdx = 1 << z;
    const worldPx = TILE_SIZE * Math.pow(2, cam.zoom);
    const tileScreenSize = worldPx / maxIdx;

    const minMx = cam.cx - (W * 0.5) / worldPx;
    const maxMx = cam.cx + (W * 0.5) / worldPx;
    const minMy = cam.cy - (H * 0.5) / worldPx;
    const maxMy = cam.cy + (H * 0.5) / worldPx;

    const tx0 = clamp(Math.floor(minMx * maxIdx), 0, maxIdx - 1);
    const tx1 = clamp(Math.floor(maxMx * maxIdx), 0, maxIdx - 1);
    const ty0 = clamp(Math.floor(minMy * maxIdx), 0, maxIdx - 1);
    const ty1 = clamp(Math.floor(maxMy * maxIdx), 0, maxIdx - 1);

    ctx.save();
    ctx.globalAlpha = alpha;
    const overlap = 0.75;

    for (let ty = ty0; ty <= ty1; ty += 1) {
      for (let tx = tx0; tx <= tx1; tx += 1) {
        const sx = (tx / maxIdx - cam.cx) * worldPx + W * 0.5;
        const sy = (ty / maxIdx - cam.cy) * worldPx + H * 0.5;
        const entry = this._getTile(layer, z, tx, ty, true);
        if (entry && entry.status === 'ok') {
          ctx.drawImage(
            entry.img,
            sx - overlap * 0.5,
            sy - overlap * 0.5,
            tileScreenSize + overlap,
            tileScreenSize + overlap
          );
          continue;
        }
        if (layer === 'labels' || layer === 'darkLabels') continue;
        for (let up = 1; up <= 4; up += 1) {
          const pz = z - up;
          if (pz < 4) break;
          const shift = 1 << up;
          const px = Math.floor(tx / shift);
          const py = Math.floor(ty / shift);
          const pEntry = this._getTile(layer, pz, px, py, false);
          if (pEntry && pEntry.status === 'ok') {
            const subSize = TILE_SIZE / shift;
            const srcX = (tx - px * shift) * subSize;
            const srcY = (ty - py * shift) * subSize;
            ctx.drawImage(
              pEntry.img,
              srcX,
              srcY,
              subSize,
              subSize,
              sx - overlap * 0.5,
              sy - overlap * 0.5,
              tileScreenSize + overlap,
              tileScreenSize + overlap
            );
            break;
          }
        }
      }
    }
    ctx.restore();
  }

  _isMaskedPoint(mx, my) {
    if (!this.options.privacyMask || !this.dataset?.privacyCenters?.length) {
      return false;
    }
    const zones = this.dataset.privacyCenters;
    for (let i = 0; i < zones.length; i += 1) {
      const z = zones[i];
      const dx = mx - z.mx;
      const dy = my - z.my;
      if (dx * dx + dy * dy <= z.radiusMx * z.radiusMx) {
        return true;
      }
    }
    return false;
  }

  _drawPrivacyHalos(ctx, cam, worldPx, W, H) {
    if (!this.options.privacyMask || !this.dataset?.privacyCenters?.length) return;
    const isLight = this._isLightBasemap();
    const zones = this.dataset.privacyCenters;
    ctx.save();
    for (let i = 0; i < zones.length; i += 1) {
      const z = zones[i];
      const sx = (z.mx - cam.cx) * worldPx + W * 0.5;
      const sy = (z.my - cam.cy) * worldPx + H * 0.5;
      const sr = Math.max(18 * (W / 1080), z.radiusMx * worldPx * 1.15);
      const grad = ctx.createRadialGradient(sx, sy, sr * 0.12, sx, sy, sr);
      if (isLight) {
        grad.addColorStop(0, 'rgba(235, 238, 244, 0.94)');
        grad.addColorStop(0.6, 'rgba(235, 238, 244, 0.65)');
        grad.addColorStop(1, 'rgba(235, 238, 244, 0)');
      } else {
        grad.addColorStop(0, 'rgba(18, 22, 30, 0.90)');
        grad.addColorStop(0.6, 'rgba(18, 22, 30, 0.60)');
        grad.addColorStop(1, 'rgba(18, 22, 30, 0)');
      }
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(sx, sy, sr, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  _traceSmoothMercArray(ctx, pts, pointCount, cam, worldPx, W, H) {
    const halfW = W * 0.5;
    const halfH = H * 0.5;
    const maxHopSq = MAX_SMOOTH_HOP_MERC * MAX_SMOOTH_HOP_MERC;
    const gapHopSq = GPS_GAP_HOP_MERC * GPS_GAP_HOP_MERC;
    let penDown = false;
    let prevMx = 0;
    let prevMy = 0;
    let prevSx = 0;
    let prevSy = 0;

    for (let i = 0; i < pointCount; i += 1) {
      const mx = pts[i * 2];
      const my = pts[i * 2 + 1];
      if (this._isMaskedPoint(mx, my)) {
        if (penDown) {
          ctx.lineTo(prevSx, prevSy);
        }
        penDown = false;
        continue;
      }
      const sx = (mx - cam.cx) * worldPx + halfW;
      const sy = (my - cam.cy) * worldPx + halfH;
      if (!penDown) {
        ctx.moveTo(sx, sy);
        penDown = true;
      } else {
        const dx = mx - prevMx;
        const dy = my - prevMy;
        const hopSq = dx * dx + dy * dy;
        if (hopSq > gapHopSq) {
          // Finish solid road curve cleanly at prev vertex and lift pen over unrecorded GPS-sleep gap
          ctx.lineTo(prevSx, prevSy);
          ctx.moveTo(sx, sy);
        } else if (hopSq <= maxHopSq && i < pointCount - 1) {
          const midX = (prevSx + sx) * 0.5;
          const midY = (prevSy + sy) * 0.5;
          ctx.quadraticCurveTo(prevSx, prevSy, midX, midY);
        } else {
          ctx.lineTo(sx, sy);
        }
      }
      prevMx = mx;
      prevMy = my;
      prevSx = sx;
      prevSy = sy;
    }
    if (penDown && pointCount >= 2) {
      ctx.lineTo(prevSx, prevSy);
    }
  }

  /**
   * Traces straight unrecorded GPS-sleep hops (> ~20 km without intermediate fixes)
   * so they render as honest Google Maps Timeline dashed connectors rather than fake highways.
   */
  _traceGpsGapMercArray(ctx, pts, pointCount, cam, worldPx, W, H) {
    if (pointCount < 2) return false;
    const halfW = W * 0.5;
    const halfH = H * 0.5;
    const gapHopSq = GPS_GAP_HOP_MERC * GPS_GAP_HOP_MERC;
    let found = false;

    for (let i = 1; i < pointCount; i += 1) {
      const pmx = pts[(i - 1) * 2];
      const pmy = pts[(i - 1) * 2 + 1];
      const mx = pts[i * 2];
      const my = pts[i * 2 + 1];
      const dx = mx - pmx;
      const dy = my - pmy;
      if (dx * dx + dy * dy <= gapHopSq) continue;
      if (this._isMaskedPoint(pmx, pmy) || this._isMaskedPoint(mx, my)) continue;

      const psx = (pmx - cam.cx) * worldPx + halfW;
      const psy = (pmy - cam.cy) * worldPx + halfH;
      const sx = (mx - cam.cx) * worldPx + halfW;
      const sy = (my - cam.cy) * worldPx + halfH;
      ctx.moveTo(psx, psy);
      ctx.lineTo(sx, sy);
      found = true;
    }
    return found;
  }

  _partialTripCoords(trip, progress) {
    const pts = trip.mercPts;
    const cum = trip.cumLen;
    const count = cum.length;
    if (count < 2) return { headMx: pts[0], headMy: pts[1], coords: [] };
    const targetLen = clamp(progress, 0, 1) * trip.totalSegLen;
    const coords = [];
    let headMx = pts[0];
    let headMy = pts[1];

    for (let i = 0; i < count; i += 1) {
      const mx = pts[i * 2];
      const my = pts[i * 2 + 1];
      if (i === 0) {
        coords.push(mx, my);
        continue;
      }
      if (cum[i] < targetLen) {
        coords.push(mx, my);
        headMx = mx;
        headMy = my;
      } else {
        const segStart = cum[i - 1];
        const segLen = Math.max(1e-12, cum[i] - segStart);
        const f = clamp((targetLen - segStart) / segLen, 0, 1);
        const pmx = pts[(i - 1) * 2];
        const pmy = pts[(i - 1) * 2 + 1];
        headMx = pmx + (mx - pmx) * f;
        headMy = pmy + (my - pmy) * f;
        const fullHopDx = mx - pmx;
        const fullHopDy = my - pmy;
        const isGapSeg =
          fullHopDx * fullHopDx + fullHopDy * fullHopDy > GPS_GAP_HOP_MERC * GPS_GAP_HOP_MERC;
        if (!isGapSeg) {
          coords.push(headMx, headMy);
        }
        return {
          headMx,
          headMy,
          coords,
          activeGapSegment: isGapSeg ? [pmx, pmy, headMx, headMy] : null,
        };
      }
    }
    return { headMx, headMy, coords, activeGapSegment: null };
  }

  _drawRecentTripSettle(ctx, trip, coolFrac, cam, worldPx, W, H, scale, strokeScale, isLight) {
    const color = trip.colorHex;
    const op = this.options.trailOpacity;
    const ptCount = trip.mercPts.length >> 1;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    ctx.beginPath();
    this._traceSmoothMercArray(ctx, trip.mercPts, ptCount, cam, worldPx, W, H);

    // Subtle crisp outer casing fading to settled casing
    ctx.strokeStyle = isLight
      ? `rgba(255, 255, 255, ${0.82 + 0.14 * coolFrac})`
      : `rgba(10, 14, 22, ${0.46 + 0.14 * coolFrac})`;
    ctx.lineWidth = (4.6 + 2.2 * coolFrac) * strokeScale * scale;
    ctx.stroke();

    if (coolFrac > 0.2 && !isLight) {
      ctx.strokeStyle = `rgba(255, 255, 255, ${coolFrac * 0.52})`;
      ctx.lineWidth = (3.4 + 1.6 * coolFrac) * strokeScale * scale;
      ctx.stroke();
    }

    ctx.strokeStyle = hexToRgba(color, 0.88 * op + 0.12 * coolFrac);
    ctx.lineWidth = (2.6 + 1.2 * coolFrac) * strokeScale * scale;
    ctx.stroke();

    ctx.beginPath();
    if (this._traceGpsGapMercArray(ctx, trip.mercPts, ptCount, cam, worldPx, W, H)) {
      ctx.setLineDash([9 * scale, 9 * scale]);
      ctx.strokeStyle = isLight ? 'rgba(255, 255, 255, 0.72)' : 'rgba(10, 14, 22, 0.44)';
      ctx.lineWidth = 3.8 * strokeScale * scale;
      ctx.stroke();

      ctx.strokeStyle = hexToRgba(color, 0.62 * op);
      ctx.lineWidth = 2.2 * strokeScale * scale;
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawArrivalRing(ctx, trip, ageSec, cam, worldPx, W, H, scale, isLight) {
    const dur = 0.65;
    if (trip.d < 8 || ageSec < 0 || ageSec > dur) return;
    const pts = trip.mercPts;
    const endMx = pts[pts.length - 2];
    const endMy = pts[pts.length - 1];
    if (this._isMaskedPoint(endMx, endMy)) return;

    const p = ageSec / dur;
    const e = easeOutCubic(p);
    const sx = (endMx - cam.cx) * worldPx + W * 0.5;
    const sy = (endMy - cam.cy) * worldPx + H * 0.5;
    const radius = (8 + e * 34) * scale;

    ctx.save();
    ctx.strokeStyle = isLight
      ? hexToRgba(trip.colorHex, (1 - p) * 0.68)
      : `rgba(255, 255, 255, ${(1 - p) * 0.72})`;
    ctx.lineWidth = Math.max(1.2, 2.6 * (1 - p)) * scale;
    ctx.beginPath();
    ctx.arc(sx, sy, radius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  /**
   * Authentic Apple Maps / Google Maps active navigation polyline + location puck.
   */
  _drawActiveTrip(ctx, trip, progress, cam, worldPx, W, H, scale, strokeScale, isLight) {
    const { headMx, headMy, coords, activeGapSegment } = this._partialTripCoords(trip, progress);
    if (coords.length < 4 && !activeGapSegment) return;
    const color = trip.colorHex;

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (coords.length >= 4) {
      ctx.beginPath();
      this._traceSmoothMercArray(ctx, coords, coords.length >> 1, cam, worldPx, W, H);

      // Pass 1: Clean map drop casing
      ctx.strokeStyle = isLight ? 'rgba(0, 0, 0, 0.24)' : 'rgba(0, 0, 0, 0.54)';
      ctx.lineWidth = 8.4 * strokeScale * scale;
      ctx.stroke();

      // Pass 2: Crisp pure-white outer rim
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.96)';
      ctx.lineWidth = 5.8 * strokeScale * scale;
      ctx.stroke();

      // Pass 3: Solid vivid route core
      ctx.strokeStyle = color;
      ctx.lineWidth = 3.8 * strokeScale * scale;
      ctx.stroke();
    }

    ctx.beginPath();
    let hasActiveGap = this._traceGpsGapMercArray(ctx, coords, coords.length >> 1, cam, worldPx, W, H);
    if (activeGapSegment) {
      const [pmx, pmy, hmx, hmy] = activeGapSegment;
      if (!this._isMaskedPoint(pmx, pmy) && !this._isMaskedPoint(hmx, hmy)) {
        ctx.moveTo((pmx - cam.cx) * worldPx + W * 0.5, (pmy - cam.cy) * worldPx + H * 0.5);
        ctx.lineTo((hmx - cam.cx) * worldPx + W * 0.5, (hmy - cam.cy) * worldPx + H * 0.5);
        hasActiveGap = true;
      }
    }
    if (hasActiveGap) {
      ctx.save();
      ctx.setLineDash([10 * scale, 9 * scale]);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.82)';
      ctx.lineWidth = 4.6 * strokeScale * scale;
      ctx.stroke();
      ctx.strokeStyle = hexToRgba(color, 0.78);
      ctx.lineWidth = 2.8 * strokeScale * scale;
      ctx.stroke();
      ctx.restore();
    }

    // Authentic Apple Maps / Google Maps Location Puck
    if (!this._isMaskedPoint(headMx, headMy)) {
      const hx = (headMx - cam.cx) * worldPx + W * 0.5;
      const hy = (headMy - cam.cy) * worldPx + H * 0.5;

      // Soft translucent accuracy halo
      ctx.fillStyle = hexToRgba(color, 0.22);
      ctx.beginPath();
      ctx.arc(hx, hy, 22 * scale, 0, Math.PI * 2);
      ctx.fill();

      // White outer ring with realistic drop shadow
      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.40)';
      ctx.shadowBlur = 10 * scale;
      ctx.shadowOffsetY = 3 * scale;
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(hx, hy, 10.5 * scale, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Solid mode-colored inner dot
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(hx, hy, 6.8 * scale, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  _drawCityLabels(ctx, t, cam, worldPx, W, H, scale) {
    // Avoid duplicating native city labels rendered by Esri Topo / Boundaries tiles
    if (
      !this.options.showCityLabels ||
      this.options.basemap === 'maps_light' ||
      this.options.basemap === 'hybrid' ||
      !this.visibleCities.length ||
      !this.schedule
    ) {
      return;
    }

    const pullDur = this.schedule.finalePullDur || 1.3;
    const finaleStart = this.schedule.journeyEnd + pullDur * 0.50;
    const bottomLimit = t >= finaleStart ? 1270 * scale : 1710 * scale;
    const topLimit = 225 * scale;
    const placed = [];

    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';

    for (let i = 0; i < this.visibleCities.length; i += 1) {
      const c = this.visibleCities[i];
      if (c.tier === 'major') {
        if (cam.zoom < 7.8 || cam.zoom > 13.7) continue;
      } else if (cam.zoom < 11.2 || cam.zoom > 14.6) {
        continue;
      }

      const sx = (c.mx - cam.cx) * worldPx + W * 0.5;
      const sy = (c.my - cam.cy) * worldPx + H * 0.5;
      if (sx < 74 * scale || sx > W - 74 * scale || sy < topLimit || sy > bottomLimit) {
        continue;
      }

      const isMajor = c.tier === 'major';
      const fontSize = Math.round((isMajor ? 22 : 18) * scale);
      ctx.font = `${isMajor ? 600 : 500} ${fontSize}px ${MAP_FONT}`;
      const lw = ctx.measureText(c.name).width + 20 * scale;
      const lh = 30 * scale;

      let collides = false;
      for (const box of placed) {
        if (Math.abs(sx - box.x) < (lw + box.w) * 0.5 && Math.abs(sy - box.y) < (lh + box.h) * 0.5) {
          collides = true;
          break;
        }
      }
      if (collides) continue;
      placed.push({ x: sx, y: sy, w: lw, h: lh });

      // Clean white-rimmed city marker dot
      ctx.fillStyle = 'rgba(255, 255, 255, 0.90)';
      ctx.beginPath();
      ctx.arc(sx, sy - 16 * scale, (isMajor ? 3.2 : 2.5) * scale, 0, Math.PI * 2);
      ctx.fill();

      // Authentic Maps cartographic halo
      ctx.strokeStyle = 'rgba(10, 14, 22, 0.86)';
      ctx.lineWidth = 4.6 * scale;
      ctx.strokeText(c.name, sx, sy);

      ctx.fillStyle = isMajor ? 'rgba(255, 255, 255, 0.92)' : 'rgba(235, 240, 248, 0.84)';
      ctx.fillText(c.name, sx, sy);
    }
    ctx.restore();
  }

  _drawBadges(ctx, t, cam, worldPx, W, H, scale) {
    if (!this.options.showBadges || !this.schedule) return;
    const isLight = this._isLightBasemap();
    const active = [];
    const badges = this.schedule.badges;
    const items = this.schedule.items;

    for (let i = 0; i < badges.length; i += 1) {
      const b = badges[i];
      if (t >= b.tStart && t <= b.tEnd) active.push(b);
    }
    if (!active.length) return;

    active.sort((a, b) => b.priority - a.priority || b.tStart - a.tStart);
    const chosen = active.slice(0, 2);
    const placedCenters = [];

    ctx.save();
    for (let i = 0; i < chosen.length; i += 1) {
      const b = chosen[i];
      const item = items[b.itemIdx];
      const tripProg = clamp((t - item.tStart) / Math.max(0.01, item.drawDur), 0, 1);
      const { headMx, headMy } = this._partialTripCoords(item.trip, easeOutCubic(tripProg));
      if (this._isMaskedPoint(headMx, headMy)) continue;

      const life = clamp((t - b.tStart) / Math.max(0.1, b.tEnd - b.tStart), 0, 1);
      const alpha = life < 0.14 ? life / 0.14 : life > 0.74 ? (1 - life) / 0.26 : 1;
      const pop = life < 0.22 ? 0.82 + 0.18 * easeOutBack(life / 0.22) : 1.0;

      const modeFont = `600 ${Math.round(21 * scale)}px ${MAP_FONT}`;
      const distFont = `700 ${Math.round(24 * scale)}px ${MAP_FONT}`;
      const sepText = ' · ';

      ctx.font = modeFont;
      const modeW = ctx.measureText(b.modeLabel).width;
      const sepW = ctx.measureText(sepText).width;
      ctx.font = distFont;
      const distW = ctx.measureText(b.label).width;

      const padX = 20 * scale;
      const dotR = 5.5 * scale;
      const dotGap = 11 * scale;
      const pillW = padX + dotR * 2 + dotGap + modeW + sepW + distW + padX;
      const pillH = 50 * scale;

      const anchorX = (headMx - cam.cx) * worldPx + W * 0.5;
      const anchorY = (headMy - cam.cy) * worldPx + H * 0.5;

      let bx = anchorX;
      let by = anchorY - (56 + life * 12) * scale;
      bx = clamp(bx, 38 * scale + pillW * 0.5, W - 38 * scale - pillW * 0.5);
      by = clamp(by, 220 * scale + pillH * 0.5, H - 270 * scale - pillH * 0.5);

      for (const prev of placedCenters) {
        if (Math.abs(bx - prev.x) < pillW * 0.92 && Math.abs(by - prev.y) < pillH * 1.24) {
          by = Math.max(220 * scale + pillH * 0.5, prev.y - pillH * 1.32);
        }
      }
      placedCenters.push({ x: bx, y: by });

      ctx.save();
      ctx.globalAlpha = clamp(alpha, 0, 1);
      ctx.translate(bx, by);
      ctx.scale(pop, pop);

      const fillCol = isLight ? 'rgba(255, 255, 255, 0.94)' : 'rgba(22, 22, 26, 0.90)';
      const borderCol = isLight ? 'rgba(15, 23, 42, 0.12)' : 'rgba(255, 255, 255, 0.16)';
      const ptrW = 14 * scale;
      const ptrH = 8 * scale;

      ctx.save();
      ctx.shadowColor = isLight ? 'rgba(0, 0, 0, 0.18)' : 'rgba(0, 0, 0, 0.44)';
      ctx.shadowBlur = 16 * scale;
      ctx.shadowOffsetY = 5 * scale;

      roundRectPath(ctx, -pillW * 0.5, -pillH * 0.5, pillW, pillH, pillH * 0.5);
      ctx.fillStyle = fillCol;
      ctx.fill();

      // Callout pointer triangle facing down toward location puck
      ctx.beginPath();
      ctx.moveTo(-ptrW * 0.5, pillH * 0.5 - 1 * scale);
      ctx.lineTo(0, pillH * 0.5 + ptrH);
      ctx.lineTo(ptrW * 0.5, pillH * 0.5 - 1 * scale);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      roundRectPath(ctx, -pillW * 0.5, -pillH * 0.5, pillW, pillH, pillH * 0.5);
      ctx.lineWidth = 1.2 * scale;
      ctx.strokeStyle = borderCol;
      ctx.stroke();

      let cx = -pillW * 0.5 + padX;
      ctx.fillStyle = b.color;
      ctx.beginPath();
      ctx.arc(cx + dotR, 0, dotR, 0, Math.PI * 2);
      ctx.fill();
      cx += dotR * 2 + dotGap;

      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.font = modeFont;
      ctx.fillStyle = isLight ? 'rgba(55, 65, 81, 0.88)' : 'rgba(209, 213, 219, 0.90)';
      ctx.fillText(b.modeLabel, cx, 0.5 * scale);
      cx += modeW;

      ctx.fillStyle = isLight ? 'rgba(107, 114, 128, 0.72)' : 'rgba(156, 163, 175, 0.72)';
      ctx.fillText(sepText, cx, 0.5 * scale);
      cx += sepW;

      ctx.font = distFont;
      ctx.fillStyle = isLight ? '#111827' : '#FFFFFF';
      ctx.fillText(b.label, cx, 0.5 * scale);

      ctx.restore();
    }
    ctx.restore();
  }

  _drawOpeningTitle(ctx, t, W, H, scale) {
    const hold = this.schedule?.introHold ?? 1.15;
    if (t >= hold) return;
    const isLight = this._isLightBasemap();
    const fadeIn = Math.min(0.24, hold * 0.25);
    const fadeOutStart = hold * 0.64;
    const alpha =
      t < fadeIn
        ? t / Math.max(0.05, fadeIn)
        : t > fadeOutStart
          ? (hold - t) / Math.max(0.12, hold - fadeOutStart)
          : 1;
    if (alpha <= 0.01) return;

    const year = String(this.dataset?.year ?? 2026);
    const subtitle = (this.options.subtitle || 'Linimasa Perjalanan').trim();
    const lift = (1 - easeOutCubic(clamp(t / Math.max(0.3, hold * 0.72), 0, 1))) * 14 * scale;

    ctx.save();
    ctx.globalAlpha = clamp(alpha, 0, 1);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const cardW = 410 * scale;
    const cardH = 192 * scale;
    const cy = H * 0.47 + lift;

    ctx.save();
    ctx.shadowColor = isLight ? 'rgba(0, 0, 0, 0.16)' : 'rgba(0, 0, 0, 0.42)';
    ctx.shadowBlur = 28 * scale;
    ctx.shadowOffsetY = 10 * scale;
    roundRectPath(ctx, W * 0.5 - cardW * 0.5, cy - cardH * 0.5, cardW, cardH, 32 * scale);
    ctx.fillStyle = isLight ? 'rgba(255, 255, 255, 0.90)' : 'rgba(20, 20, 24, 0.82)';
    ctx.fill();
    ctx.restore();

    roundRectPath(ctx, W * 0.5 - cardW * 0.5, cy - cardH * 0.5, cardW, cardH, 32 * scale);
    ctx.lineWidth = 1.2 * scale;
    ctx.strokeStyle = isLight ? 'rgba(15, 23, 42, 0.10)' : 'rgba(255, 255, 255, 0.16)';
    ctx.stroke();

    ctx.fillStyle = isLight ? '#111827' : '#FFFFFF';
    ctx.font = `700 ${Math.round(92 * scale)}px ${MAP_FONT}`;
    ctx.fillText(year, W * 0.5, cy - 16 * scale);

    ctx.fillStyle = isLight ? '#4B5563' : 'rgba(229, 231, 235, 0.84)';
    ctx.font = `500 ${Math.round(24 * scale)}px ${MAP_FONT}`;
    ctx.fillText(subtitle, W * 0.5, cy + 48 * scale);
    ctx.restore();
  }

  _drawHud(ctx, t, curMonth, curDay, curMode, curColor, curKm, curTrips, W, H, scale) {
    if (!this.options.showHud || !this.schedule) return;
    const isLight = this._isLightBasemap();
    const theme = this._getTheme();
    const year = this.dataset?.year ?? 2026;
    const mIdx = clamp(curMonth - 1, 0, 11);
    const modeTitle = MODE_PILL_ID[curMode] || 'Trip';

    const pillFill = isLight ? 'rgba(255, 255, 255, 0.90)' : 'rgba(20, 20, 24, 0.82)';
    const pillBorder = isLight ? 'rgba(15, 23, 42, 0.10)' : 'rgba(255, 255, 255, 0.16)';
    const primaryInk = isLight ? '#111827' : '#FFFFFF';
    const mutedInk = isLight ? '#4B5563' : 'rgba(209, 213, 219, 0.82)';
    const shadowCol = isLight ? 'rgba(0, 0, 0, 0.14)' : 'rgba(0, 0, 0, 0.38)';

    const padX = 46 * scale;
    const topY = 88 * scale;
    const pillH = 88 * scale;
    const r = 24 * scale;

    ctx.save();

    // Top-left compact frosted Maps pill (date + live mode)
    const monthText = `${MONTH_LABEL_ID[mIdx]} ${year}`;
    const subLeft = `${curDay} ${MONTH_LABEL_ID[mIdx]} · ${modeTitle}`;
    ctx.font = `700 ${Math.round(28 * scale)}px ${MAP_FONT}`;
    const leftW1 = ctx.measureText(monthText).width;
    ctx.font = `500 ${Math.round(19 * scale)}px ${MAP_FONT}`;
    const leftW2 = 18 * scale + ctx.measureText(subLeft).width;
    const leftPillW = Math.max(leftW1, leftW2) + 48 * scale;

    ctx.save();
    ctx.shadowColor = shadowCol;
    ctx.shadowBlur = 18 * scale;
    ctx.shadowOffsetY = 6 * scale;
    roundRectPath(ctx, padX, topY, leftPillW, pillH, r);
    ctx.fillStyle = pillFill;
    ctx.fill();
    ctx.restore();

    roundRectPath(ctx, padX, topY, leftPillW, pillH, r);
    ctx.lineWidth = 1.2 * scale;
    ctx.strokeStyle = pillBorder;
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = primaryInk;
    ctx.font = `700 ${Math.round(28 * scale)}px ${MAP_FONT}`;
    ctx.fillText(monthText, padX + 24 * scale, topY + 30 * scale);

    ctx.fillStyle = curColor;
    ctx.beginPath();
    ctx.arc(padX + 29 * scale, topY + 62 * scale, 5 * scale, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = mutedInk;
    ctx.font = `500 ${Math.round(19 * scale)}px ${MAP_FONT}`;
    ctx.fillText(subLeft, padX + 42 * scale, topY + 62 * scale);

    // Top-right compact frosted Maps pill (live total km + trip count)
    const kmText = `${Math.round(curKm).toLocaleString('id-ID')} km`;
    const tripText = `${curTrips.toLocaleString('id-ID')} trip`;
    ctx.font = `700 ${Math.round(29 * scale)}px ${MAP_FONT}`;
    const rightW1 = ctx.measureText(kmText).width;
    ctx.font = `500 ${Math.round(19 * scale)}px ${MAP_FONT}`;
    const rightW2 = ctx.measureText(tripText).width;
    const rightPillW = Math.max(rightW1, rightW2) + 48 * scale;
    const rightX = W - padX - rightPillW;

    ctx.save();
    ctx.shadowColor = shadowCol;
    ctx.shadowBlur = 18 * scale;
    ctx.shadowOffsetY = 6 * scale;
    roundRectPath(ctx, rightX, topY, rightPillW, pillH, r);
    ctx.fillStyle = pillFill;
    ctx.fill();
    ctx.restore();

    roundRectPath(ctx, rightX, topY, rightPillW, pillH, r);
    ctx.lineWidth = 1.2 * scale;
    ctx.strokeStyle = pillBorder;
    ctx.stroke();

    ctx.textAlign = 'right';
    ctx.fillStyle = primaryInk;
    ctx.font = `700 ${Math.round(29 * scale)}px ${MAP_FONT}`;
    ctx.fillText(kmText, W - padX - 24 * scale, topY + 30 * scale);

    ctx.fillStyle = mutedInk;
    ctx.font = `500 ${Math.round(19 * scale)}px ${MAP_FONT}`;
    ctx.fillText(tripText, W - padX - 24 * scale, topY + 62 * scale);

    // Bottom minimal frosted timeline bar with single Maps accent color
    const railPadX = 46 * scale;
    const railCardW = W - railPadX * 2;
    const railCardH = 72 * scale;
    const railCardY = 1766 * scale;

    ctx.save();
    ctx.shadowColor = shadowCol;
    ctx.shadowBlur = 16 * scale;
    ctx.shadowOffsetY = 4 * scale;
    roundRectPath(ctx, railPadX, railCardY, railCardW, railCardH, 20 * scale);
    ctx.fillStyle = pillFill;
    ctx.fill();
    ctx.restore();

    roundRectPath(ctx, railPadX, railCardY, railCardW, railCardH, 20 * scale);
    ctx.lineWidth = 1.2 * scale;
    ctx.strokeStyle = pillBorder;
    ctx.stroke();

    const railX = railPadX + 34 * scale;
    const railW = railCardW - 68 * scale;
    const railY = railCardY + 24 * scale;

    const firstTrip = this.dataset?.trips?.[0];
    const lastTrip = this.dataset?.trips?.[this.dataset.trips.length - 1];
    const isSingleMonth = Boolean(
      firstTrip &&
      lastTrip &&
      firstTrip.year === lastTrip.year &&
      firstTrip.month === lastTrip.month
    );
    const overallFrac = isSingleMonth
      ? clamp(t / Math.max(0.5, this.schedule.journeyEnd), 0, 1)
      : clamp(((curMonth - 1) + (curDay - 1) / 31) / 11, 0, 1);

    ctx.lineCap = 'round';
    ctx.strokeStyle = isLight ? 'rgba(15, 23, 42, 0.14)' : 'rgba(255, 255, 255, 0.18)';
    ctx.lineWidth = 4 * scale;
    ctx.beginPath();
    ctx.moveTo(railX, railY);
    ctx.lineTo(railX + railW, railY);
    ctx.stroke();

    ctx.strokeStyle = theme.accent;
    ctx.lineWidth = 4 * scale;
    ctx.beginPath();
    ctx.moveTo(railX, railY);
    ctx.lineTo(railX + railW * overallFrac, railY);
    ctx.stroke();

    const markerX = railX + railW * overallFrac;
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(markerX, railY, 7.5 * scale, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = theme.accent;
    ctx.beginPath();
    ctx.arc(markerX, railY, 4.5 * scale, 0, Math.PI * 2);
    ctx.fill();

    ctx.textBaseline = 'middle';
    if (isSingleMonth) {
      const mLabel = MONTH_LABEL_ID[mIdx];
      const daysInMonth = new Date(year, curMonth, 0).getDate();
      const labelY = railCardY + 51 * scale;
      ctx.font = `500 ${Math.round(16 * scale)}px ${MAP_FONT}`;
      ctx.fillStyle = isLight ? 'rgba(71, 85, 105, 0.78)' : 'rgba(209, 213, 219, 0.68)';

      ctx.textAlign = 'left';
      ctx.fillText(`1 ${mLabel}`, railX, labelY);

      ctx.textAlign = 'right';
      ctx.fillText(`${daysInMonth} ${mLabel}`, railX + railW, labelY);

      ctx.textAlign = 'center';
      ctx.fillStyle = primaryInk;
      ctx.font = `700 ${Math.round(17 * scale)}px ${MAP_FONT}`;
      ctx.fillText(`${mLabel} ${year}`, railX + railW * 0.5, labelY);
    } else {
      ctx.textAlign = 'center';
      const step = railW / 11;
      for (let i = 0; i < 12; i += 1) {
        const mx = railX + step * i;
        const isActive = i === mIdx;
        ctx.fillStyle = isActive
          ? primaryInk
          : isLight
            ? 'rgba(71, 85, 105, 0.65)'
            : 'rgba(209, 213, 219, 0.50)';
        ctx.font = `${isActive ? 700 : 500} ${Math.round((isActive ? 18 : 16) * scale)}px ${MAP_FONT}`;
        ctx.fillText(MONTH_LETTER_ID[i], mx, railCardY + 51 * scale);
      }
    }

    ctx.restore();
  }

  /**
   * Authentic Apple Maps / Google Maps frosted floating bottom recap sheet.
   */
  _drawFinaleOverlay(ctx, t, W, H, scale) {
    if (!this.schedule || !this.dataset) return;
    const isLight = this._isLightBasemap();
    const theme = this._getTheme();
    const pullDur = this.schedule.finalePullDur || 1.3;
    const startT = this.schedule.journeyEnd + pullDur * 0.68;
    if (t < startT) return;

    const p = clamp((t - startT) / 0.68, 0, 1);
    const alpha = easeOutCubic(p);
    const rise = (1 - alpha) * 34 * scale;
    const sum = this.dataset.summary;

    const sheetX = 46 * scale;
    const sheetW = W - 92 * scale;
    const sheetH = 408 * scale;
    const sheetY = 1336 * scale + rise;
    const sheetR = 32 * scale;

    const primaryInk = isLight ? '#111827' : '#FFFFFF';
    const mutedInk = isLight ? '#4B5563' : 'rgba(209, 213, 219, 0.76)';
    const dividerCol = isLight ? 'rgba(15, 23, 42, 0.10)' : 'rgba(255, 255, 255, 0.12)';

    ctx.save();
    ctx.globalAlpha = alpha;

    ctx.save();
    ctx.shadowColor = isLight ? 'rgba(0, 0, 0, 0.16)' : 'rgba(0, 0, 0, 0.50)';
    ctx.shadowBlur = 32 * scale;
    ctx.shadowOffsetY = 12 * scale;
    roundRectPath(ctx, sheetX, sheetY, sheetW, sheetH, sheetR);
    ctx.fillStyle = isLight ? 'rgba(255, 255, 255, 0.94)' : 'rgba(20, 20, 24, 0.90)';
    ctx.fill();
    ctx.restore();

    roundRectPath(ctx, sheetX, sheetY, sheetW, sheetH, sheetR);
    ctx.lineWidth = 1.2 * scale;
    ctx.strokeStyle = isLight ? 'rgba(15, 23, 42, 0.10)' : 'rgba(255, 255, 255, 0.15)';
    ctx.stroke();

    // Authentic iOS / Maps sheet grabber handle
    roundRectPath(ctx, W * 0.5 - 24 * scale, sheetY + 14 * scale, 48 * scale, 5 * scale, 2.5 * scale);
    ctx.fillStyle = isLight ? 'rgba(15, 23, 42, 0.18)' : 'rgba(255, 255, 255, 0.24)';
    ctx.fill();

    const title = (this.options.title || '2026 Recap').trim();
    const subtitle = (this.options.subtitle || 'Linimasa Perjalanan').trim();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    ctx.fillStyle = mutedInk;
    ctx.font = `500 ${Math.round(20 * scale)}px ${MAP_FONT}`;
    ctx.fillText(subtitle, W * 0.5, sheetY + 46 * scale);

    ctx.fillStyle = primaryInk;
    ctx.font = `700 ${Math.round(30 * scale)}px ${MAP_FONT}`;
    ctx.fillText(title, W * 0.5, sheetY + 80 * scale);

    // Crisp hero total distance readout (zero neon glow)
    const numText = Math.round(sum.totalDistanceKm).toLocaleString('id-ID');
    const unitText = 'km';
    ctx.font = `700 ${Math.round(92 * scale)}px ${MAP_FONT}`;
    const numW = ctx.measureText(numText).width;
    ctx.font = `500 ${Math.round(34 * scale)}px ${MAP_FONT}`;
    const unitW = ctx.measureText(unitText).width;
    const gapUnit = 12 * scale;
    const startPairX = W * 0.5 - (numW + gapUnit + unitW) * 0.5;

    ctx.save();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = primaryInk;
    ctx.font = `700 ${Math.round(92 * scale)}px ${MAP_FONT}`;
    ctx.fillText(numText, startPairX, sheetY + 178 * scale);

    ctx.fillStyle = mutedInk;
    ctx.font = `500 ${Math.round(34 * scale)}px ${MAP_FONT}`;
    ctx.fillText(unitText, startPairX + numW + gapUnit, sheetY + 174 * scale);
    ctx.restore();

    // Subtle hairline divider
    const divW = sheetW - 96 * scale;
    ctx.strokeStyle = dividerCol;
    ctx.lineWidth = 1.2 * scale;
    ctx.beginPath();
    ctx.moveTo(W * 0.5 - divW * 0.5, sheetY + 204 * scale);
    ctx.lineTo(W * 0.5 + divW * 0.5, sheetY + 204 * scale);
    ctx.stroke();

    // 3 balanced metrics
    const cols = [
      { value: sum.totalTrips.toLocaleString('id-ID'), label: 'Perjalanan' },
      { value: sum.activeDays.toLocaleString('id-ID'), label: 'Hari Aktif' },
      { value: `${Math.round(sum.longestTripKm).toLocaleString('id-ID')} km`, label: 'Terjauh' },
    ];
    const colXs = [W * 0.5 - 260 * scale, W * 0.5, W * 0.5 + 260 * scale];
    for (let i = 0; i < 3; i += 1) {
      ctx.fillStyle = primaryInk;
      ctx.font = `700 ${Math.round(32 * scale)}px ${MAP_FONT}`;
      ctx.fillText(cols[i].value, colXs[i], sheetY + 240 * scale);

      ctx.fillStyle = mutedInk;
      ctx.font = `500 ${Math.round(18 * scale)}px ${MAP_FONT}`;
      ctx.fillText(cols[i].label, colXs[i], sheetY + 270 * scale);
    }

    // Complete ALL-mode flat segmented proportion bar + exact trip counts
    const entries = Object.entries(sum.modes || {}).sort((a, b) => b[1] - a[1]);
    if (entries.length > 0 && sum.totalTrips > 0) {
      const barW = sheetW - 96 * scale;
      const barH = 7 * scale;
      const barX = W * 0.5 - barW * 0.5;
      const barY = sheetY + 306 * scale;
      const segGap = 4 * scale;
      const minSeg = 14 * scale;
      const availBar = barW - segGap * (entries.length - 1);

      const rawWidths = entries.map((e) => Math.max(minSeg, (e[1] / sum.totalTrips) * availBar));
      const rawTotal = rawWidths.reduce((a, b) => a + b, 0);
      let cursorX = barX;

      const entryColors = entries.map(([mode], i) =>
        this.options.colorBy === 'mode'
          ? getModePrimaryColor(mode, this.options.theme)
          : theme.colors[i % theme.colors.length]
      );

      for (let i = 0; i < entries.length; i += 1) {
        const w =
          i === entries.length - 1
            ? Math.max(minSeg, barX + barW - cursorX)
            : (rawWidths[i] / rawTotal) * availBar;
        roundRectPath(ctx, cursorX, barY, w, barH, barH * 0.5);
        ctx.fillStyle = entryColors[i];
        ctx.fill();
        cursorX += w + segGap;
      }

      ctx.font = `500 ${Math.round(19 * scale)}px ${MAP_FONT}`;
      const legendItems = entries.map(([m, cnt], i) => {
        const labelName = m === 'GPS_TRACK' ? 'GPS' : (MODE_LABELS_ID[m] || m);
        return {
          text: `${labelName} ${cnt.toLocaleString('id-ID')}`,
          color: entryColors[i],
        };
      });

      const itemGap = 24 * scale;
      const maxRowW = sheetW - 60 * scale;
      const rows = [];
      let curRow = [];
      let curRowW = 0;

      for (let i = 0; i < legendItems.length; i += 1) {
        const iw = 16 * scale + ctx.measureText(legendItems[i].text).width;
        const needed = curRow.length === 0 ? iw : itemGap + iw;
        if (curRow.length > 0 && curRowW + needed > maxRowW) {
          rows.push({ items: curRow, width: curRowW });
          curRow = [{ ...legendItems[i], w: iw }];
          curRowW = iw;
        } else {
          curRow.push({ ...legendItems[i], w: iw });
          curRowW += needed;
        }
      }
      if (curRow.length > 0) rows.push({ items: curRow, width: curRowW });

      ctx.textAlign = 'left';
      for (let r = 0; r < rows.length; r += 1) {
        const row = rows[r];
        let lx = W * 0.5 - row.width * 0.5;
        const ly = barY + (36 + r * 28) * scale;
        for (let i = 0; i < row.items.length; i += 1) {
          const it = row.items[i];
          ctx.fillStyle = it.color;
          ctx.beginPath();
          ctx.arc(lx + 4.8 * scale, ly, 4.8 * scale, 0, Math.PI * 2);
          ctx.fill();

          ctx.fillStyle = primaryInk;
          ctx.fillText(it.text, lx + 16 * scale, ly + 0.5 * scale);
          lx += it.w + itemGap;
        }
      }

      if (this.options.privacyMask && this.dataset.privacyCenters.length > 0) {
        ctx.textAlign = 'center';
        ctx.fillStyle = mutedInk;
        ctx.font = `500 ${Math.round(15 * scale)}px ${MAP_FONT}`;
        ctx.fillText(
          'Zona privasi rumah & kantor disamarkan (350m)',
          W * 0.5,
          sheetY + sheetH - 18 * scale
        );
      }
    }

    ctx.restore();
  }

  _drawAttribution(ctx, W, H, scale) {
    const isLight = this._isLightBasemap();
    const text =
      this.options.basemap === 'dark' || this.options.basemap === 'maps_light'
        ? '© Esri, HERE, Garmin, OpenStreetMap'
        : '© Esri, Maxar, Earthstar Geographics';
    ctx.save();
    ctx.textBaseline = 'bottom';

    const wm = (this.options.watermark ?? '@khairudinfahmi').trim();
    if (wm) {
      ctx.save();
      ctx.textAlign = 'left';
      ctx.font = `600 ${Math.round(18 * scale)}px ${MAP_FONT}`;
      if (!isLight) {
        ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
        ctx.shadowBlur = 6 * scale;
        ctx.shadowOffsetY = 1 * scale;
      }
      ctx.fillStyle = isLight ? 'rgba(15, 23, 42, 0.72)' : 'rgba(255, 255, 255, 0.82)';
      ctx.fillText(wm, 26 * scale, H - 16 * scale);
      ctx.restore();
    }

    ctx.textAlign = 'right';
    ctx.font = `500 ${Math.round(16 * scale)}px ${MAP_FONT}`;
    ctx.fillStyle = isLight ? 'rgba(15, 23, 42, 0.58)' : 'rgba(255, 255, 255, 0.65)';
    ctx.fillText(text, W - 26 * scale, H - 16 * scale);
    ctx.restore();
  }

  render(tSec) {
    const ctx = this.ctx;
    const W = this.canvas.width;
    const H = this.canvas.height;
    const scale = W / 1080;
    const isLight = this._isLightBasemap();

    ctx.fillStyle = isLight ? '#eef2f5' : '#0c1016';
    ctx.fillRect(0, 0, W, H);

    if (!this.dataset || !this.schedule) {
      ctx.fillStyle = isLight ? '#4b5563' : '#9ca3af';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `600 ${Math.round(28 * scale)}px ${MAP_FONT}`;
      ctx.fillText('Memuat Linimasa 2026...', W * 0.5, H * 0.5);
      return;
    }

    const palette = this.activePalette;
    const t = clamp(tSec, 0, this.schedule.duration);
    const cam = this.sampleCamera(t);
    const worldPx = TILE_SIZE * Math.pow(2, cam.zoom);

    // 1. Natural crisp basemap tiles (no dark sci-fi wash!)
    if (this.options.basemap === 'dark') {
      this._drawTileLayer(ctx, cam, 'dark', 1.0);
      this._drawTileLayer(ctx, cam, 'darkLabels', 0.78);
    } else if (this.options.basemap === 'maps_light') {
      this._drawTileLayer(ctx, cam, 'maps_light', 1.0);
    } else {
      this._drawTileLayer(ctx, cam, 'satellite', 1.0);
      if (this.options.basemap === 'hybrid') {
        this._drawTileLayer(ctx, cam, 'labels', 0.85);
      }
    }

    // 2. Ultra-subtle natural cartographic polish (keeps imagery bright & real!)
    if (this.options.basemap === 'satellite' || this.options.basemap === 'hybrid') {
      const topFeather = ctx.createLinearGradient(0, 0, 0, 220 * scale);
      topFeather.addColorStop(0, 'rgba(0, 0, 0, 0.24)');
      topFeather.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = topFeather;
      ctx.fillRect(0, 0, W, 220 * scale);

      const softEdge = ctx.createRadialGradient(
        W * 0.5,
        H * 0.48,
        W * 0.44,
        W * 0.5,
        H * 0.5,
        H * 0.68
      );
      softEdge.addColorStop(0, 'rgba(0, 0, 0, 0)');
      softEdge.addColorStop(1, 'rgba(0, 0, 0, 0.14)');
      ctx.fillStyle = softEdge;
      ctx.fillRect(0, 0, W, H);
    } else if (this.options.basemap === 'dark') {
      ctx.fillStyle = 'rgba(6, 9, 14, 0.08)';
      ctx.fillRect(0, 0, W, H);
    }

    const viewMinMx = cam.cx - (W * 0.55) / worldPx;
    const viewMaxMx = cam.cx + (W * 0.55) / worldPx;
    const viewMinMy = cam.cy - (H * 0.55) / worldPx;
    const viewMaxMy = cam.cy + (H * 0.55) / worldPx;

    const settledBuckets = Array.from({ length: palette.length }, () => []);
    const recentItems = [];
    const pulseItems = [];
    const activeItems = [];

    const items = this.schedule.items;
    const nItems = items.length;
    const settleDur = 0.55;
    const finaleFadeMult = clamp(
      1 - Math.max(0, t - this.schedule.journeyEnd) / 0.35,
      0,
      1
    );

    let curKm = 0;
    let curTrips = 0;
    let curMonth = items[0].trip.month;
    let curDay = items[0].trip.day;
    let curMode = items[0].trip.m;
    let curColor = items[0].trip.colorHex;

    for (let i = 0; i < nItems; i += 1) {
      const it = items[i];
      if (it.tStart > t) break;

      const trip = it.trip;
      curMonth = trip.month;
      curDay = trip.day;
      curMode = trip.m;
      curColor = trip.colorHex;

      const bb = trip.bbox;
      const inView =
        bb.maxMx >= viewMinMx &&
        bb.minMx <= viewMaxMx &&
        bb.maxMy >= viewMinMy &&
        bb.minMy <= viewMaxMy;

      if (t >= it.tEnd) {
        curKm += trip.d;
        curTrips += 1;
        if (!inView) continue;

        const age = t - it.tEnd;
        const coolFrac = age <= settleDur ? (1 - age / settleDur) * finaleFadeMult : 0;
        if (coolFrac > 0.02) {
          recentItems.push({ trip, coolFrac });
          if (age <= 0.60 && trip.d >= 8 && finaleFadeMult > 0.05) {
            pulseItems.push({ trip, age });
          }
        } else {
          settledBuckets[trip.colorIdx % palette.length].push(trip);
        }
      } else {
        const prog = clamp((t - it.tStart) / Math.max(0.01, it.drawDur), 0, 1);
        curKm += trip.d * prog;
        curTrips += 1;
        if (inView) {
          activeItems.push({ trip, prog: easeOutCubic(prog) });
        }
      }
    }

    if (activeItems.length > 0) {
      let hero = activeItems[0].trip;
      for (let i = 1; i < activeItems.length; i += 1) {
        if (activeItems[i].trip.d > hero.d) hero = activeItems[i].trip;
      }
      curMode = hero.m;
      curColor = hero.colorHex;
    }

    const strokeScale = clamp(this.options.glowIntensity, 0.55, 1.8);
    const trailOp = this.options.trailOpacity;

    // 3. Batched crisp cartographic completed routes (casing + solid vector)
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const settledCasing = isLight ? 'rgba(255, 255, 255, 0.80)' : 'rgba(10, 14, 22, 0.48)';

    for (let c = 0; c < palette.length; c += 1) {
      const bucket = settledBuckets[c];
      if (!bucket.length) continue;
      const color = palette[c];

      ctx.beginPath();
      for (let i = 0; i < bucket.length; i += 1) {
        const pts = bucket[i].mercPts;
        this._traceSmoothMercArray(ctx, pts, pts.length >> 1, cam, worldPx, W, H);
      }

      ctx.strokeStyle = settledCasing;
      ctx.lineWidth = 4.6 * strokeScale * scale;
      ctx.stroke();

      ctx.strokeStyle = hexToRgba(color, 0.88 * trailOp);
      ctx.lineWidth = 2.6 * strokeScale * scale;
      ctx.stroke();

      // Honest Google Maps Timeline dashed connectors for unrecorded >20 km GPS-sleep gaps
      ctx.beginPath();
      let hasBucketGap = false;
      for (let i = 0; i < bucket.length; i += 1) {
        const pts = bucket[i].mercPts;
        if (this._traceGpsGapMercArray(ctx, pts, pts.length >> 1, cam, worldPx, W, H)) {
          hasBucketGap = true;
        }
      }
      if (hasBucketGap) {
        ctx.save();
        ctx.setLineDash([9 * scale, 9 * scale]);
        ctx.strokeStyle = settledCasing;
        ctx.lineWidth = 3.6 * strokeScale * scale;
        ctx.stroke();

        ctx.strokeStyle = hexToRgba(color, 0.58 * trailOp);
        ctx.lineWidth = 2.1 * strokeScale * scale;
        ctx.stroke();
        ctx.restore();
      }
    }
    ctx.restore();

    // 4. Recently completed routes settling down crisply into semantic mode colors
    for (let i = 0; i < recentItems.length; i += 1) {
      this._drawRecentTripSettle(
        ctx,
        recentItems[i].trip,
        recentItems[i].coolFrac,
        cam,
        worldPx,
        W,
        H,
        scale,
        strokeScale,
        isLight
      );
    }

    // 6. Clean arrival rings
    for (let i = 0; i < pulseItems.length; i += 1) {
      this._drawArrivalRing(
        ctx,
        pulseItems[i].trip,
        pulseItems[i].age,
        cam,
        worldPx,
        W,
        H,
        scale,
        isLight
      );
    }

    // 7. Active navigation routes + Apple/Google Maps location puck
    activeItems.sort((a, b) => a.trip.d - b.trip.d);
    for (let i = 0; i < activeItems.length; i += 1) {
      this._drawActiveTrip(
        ctx,
        activeItems[i].trip,
        activeItems[i].prog,
        cam,
        worldPx,
        W,
        H,
        scale,
        strokeScale,
        isLight
      );
    }

    // 8. Privacy blur masks (adaptive light/dark)
    this._drawPrivacyHalos(ctx, cam, worldPx, W, H);

    // 9. Cartographic Title-Case city labels (auto-skipped on maps_light/hybrid)
    this._drawCityLabels(ctx, t, cam, worldPx, W, H, scale);

    // 10. Adaptive frosted Maps callout pills with pointer triangle
    this._drawBadges(ctx, t, cam, worldPx, W, H, scale);

    // 11. Opening frosted Maps badge
    this._drawOpeningTitle(ctx, t, W, H, scale);

    // 12. Authentic frosted floating bottom recap sheet
    this._drawFinaleOverlay(ctx, t, W, H, scale);

    // 13. Compact top pills + minimal single-accent bottom rail
    const displayKm =
      curTrips >= nItems && activeItems.length === 0
        ? this.dataset.summary.totalDistanceKm
        : curKm;
    this._drawHud(ctx, t, curMonth, curDay, curMode, curColor, displayKm, curTrips, W, H, scale);

    // 14. Clean map attribution
    this._drawAttribution(ctx, W, H, scale);
  }
}
