/**
 * Main controller for the Linimasa 2026 9:16 Recap Studio.
 * All data stays strictly local in browser memory; no PII is logged or uploaded.
 */

import {
  MAX_UPLOAD_BYTES,
  MONTH_LABEL_ID,
  MODE_LABELS_ID,
  COLOR_THEMES,
  getModePrimaryColor,
  prepareDataset,
  filterDatasetByMonth,
  formatDistanceId,
  formatClock,
} from './parser.js';
import { RecapRenderer } from './renderer.js';
import { exportCanvasToMp4, probeWebCodecsMp4Support } from './mp4-encoder.js';

const el = {
  canvas: document.getElementById('recap-canvas'),
  tileOverlay: document.getElementById('tile-overlay'),
  tileOverlayText: document.getElementById('tile-overlay-text'),
  tileOverlayProgress: document.getElementById('tile-overlay-progress'),
  btnPlay: document.getElementById('btn-play'),
  btnRestart: document.getElementById('btn-restart'),
  scrubber: document.getElementById('scrubber'),
  timeReadout: document.getElementById('time-readout'),
  dateReadout: document.getElementById('date-readout'),
  statusBanner: document.getElementById('status-banner'),
  statDistance: document.getElementById('stat-distance'),
  statTrips: document.getElementById('stat-trips'),
  statDays: document.getElementById('stat-days'),
  statLongest: document.getElementById('stat-longest'),
  auditTotalTrips: document.getElementById('audit-total-trips'),
  auditLoopKm: document.getElementById('audit-loop-km'),
  auditRecovered: document.getElementById('audit-recovered'),
  auditChords: document.getElementById('audit-chords'),
  auditRawPts: document.getElementById('audit-raw-pts'),
  auditTolerance: document.getElementById('audit-tolerance'),
  selectResolution: document.getElementById('select-resolution'),
  selectFps: document.getElementById('select-fps'),
  btnExport: document.getElementById('btn-export'),
  btnCancelExport: document.getElementById('btn-cancel-export'),
  btnSnapshot: document.getElementById('btn-snapshot'),
  exportProgressWrap: document.getElementById('export-progress-wrap'),
  exportProgress: document.getElementById('export-progress'),
  exportStatusText: document.getElementById('export-status-text'),
  codecHint: document.getElementById('codec-hint'),
  selectTheme: document.getElementById('select-theme'),
  selectColorBy: document.getElementById('select-color-by'),
  modeLegend: document.getElementById('mode-legend'),
  selectDuration: document.getElementById('select-duration'),
  selectBasemap: document.getElementById('select-basemap'),
  selectCamera: document.getElementById('select-camera'),
  selectMonth: document.getElementById('select-month'),
  chkBadges: document.getElementById('chk-badges'),
  chkHud: document.getElementById('chk-hud'),
  chkCityLabels: document.getElementById('chk-city-labels'),
  chkPrivacy: document.getElementById('chk-privacy'),
  sliderGlow: document.getElementById('slider-glow'),
  glowValue: document.getElementById('glow-value'),
  sliderOpacity: document.getElementById('slider-opacity'),
  opacityValue: document.getElementById('opacity-value'),
  inputTitle: document.getElementById('input-title'),
  inputSubtitle: document.getElementById('input-subtitle'),
  inputWatermark: document.getElementById('input-watermark'),
  dropzone: document.getElementById('dropzone'),
  fileInput: document.getElementById('file-input'),
};

const state = {
  fullDataset: null,
  activeDataset: null,
  playing: false,
  exporting: false,
  currentTime: 0,
  lastFrameMs: 0,
  rafId: 0,
  tileRedrawQueued: false,
  exportAbort: null,
  mediaRecorder: null,
  recordStream: null,
};

const renderer = new RecapRenderer(el.canvas, () => {
  if (!state.playing && !state.exporting && !state.tileRedrawQueued) {
    state.tileRedrawQueued = true;
    requestAnimationFrame(() => {
      state.tileRedrawQueued = false;
      renderCurrentFrame();
    });
  }
});

function showBanner(message, kind = 'info') {
  el.statusBanner.textContent = message;
  el.statusBanner.classList.remove('is-error', 'is-success');
  if (kind === 'error') el.statusBanner.classList.add('is-error');
  if (kind === 'success') el.statusBanner.classList.add('is-success');
  el.statusBanner.hidden = false;
}

function hideBanner() {
  el.statusBanner.hidden = true;
}

function pickSupportedMimeType() {
  if (typeof MediaRecorder === 'undefined') return null;
  const candidates = [
    { mime: 'video/mp4;codecs=avc1.42E01E', ext: 'mp4', label: 'MP4 (H.264)' },
    { mime: 'video/mp4;codecs=avc1', ext: 'mp4', label: 'MP4 (H.264)' },
    { mime: 'video/mp4', ext: 'mp4', label: 'MP4' },
    { mime: 'video/webm;codecs=vp9', ext: 'webm', label: 'WebM (VP9)' },
    { mime: 'video/webm;codecs=vp8', ext: 'webm', label: 'WebM (VP8)' },
    { mime: 'video/webm', ext: 'webm', label: 'WebM' },
  ];
  for (const c of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(c.mime)) return c;
    } catch {
      // Ignore unsupported mime probe
    }
  }
  return { mime: '', ext: 'webm', label: 'WebM' };
}

function renderModeLegend(dataset) {
  el.modeLegend.replaceChildren();
  if (!dataset?.summary?.modes) return;

  const entries = Object.entries(dataset.summary.modes).sort((a, b) => b[1] - a[1]);
  const themeKey = el.selectTheme.value;
  const colorBy = el.selectColorBy.value;
  const theme = COLOR_THEMES[themeKey] || COLOR_THEMES.apple;
  const modeKmMap = dataset.summary.modeKm || {};

  for (let i = 0; i < entries.length; i += 1) {
    const [mode, count] = entries[i];
    const hex =
      colorBy === 'mode'
        ? getModePrimaryColor(mode, themeKey)
        : theme.colors[i % theme.colors.length];

    const li = document.createElement('li');
    li.className = 'mode-legend-item';

    const dot = document.createElement('span');
    dot.className = 'mode-legend-dot';
    dot.setAttribute('aria-hidden', 'true');
    if (/^#[0-9a-fA-F]{6}$/.test(hex)) {
      dot.style.setProperty('--dot-color', hex);
    }

    const name = document.createElement('span');
    name.className = 'mode-legend-name';
    name.textContent = MODE_LABELS_ID[mode] || mode;

    const meta = document.createElement('span');
    const kmVal = Number(modeKmMap[mode] ?? 0);
    meta.textContent = `· ${count.toLocaleString('id-ID')} · ${Math.round(kmVal).toLocaleString('id-ID')} km`;

    li.appendChild(dot);
    li.appendChild(name);
    li.appendChild(meta);
    el.modeLegend.appendChild(li);
  }
}

function updateStatsUI(dataset) {
  if (!dataset || !dataset.summary) {
    el.statDistance.textContent = '—';
    el.statTrips.textContent = '—';
    el.statDays.textContent = '—';
    el.statLongest.textContent = '—';
    el.auditTotalTrips.textContent = '—';
    el.auditLoopKm.textContent = '—';
    el.auditRecovered.textContent = '—';
    el.auditChords.textContent = '—';
    el.auditRawPts.textContent = '—';
    el.auditTolerance.textContent = '—';
    el.modeLegend.replaceChildren();
    return;
  }
  const s = dataset.summary;
  el.statDistance.textContent = formatDistanceId(s.totalDistanceKm);
  el.statTrips.textContent = s.totalTrips.toLocaleString('id-ID');
  el.statDays.textContent = `${s.activeDays.toLocaleString('id-ID')} hari`;
  el.statLongest.textContent = formatDistanceId(s.longestTripKm);
  renderModeLegend(dataset);

  const a = dataset.audit;
  if (a) {
    el.auditTotalTrips.textContent = `${(a.activityTripsKept ?? 0).toLocaleString('id-ID')} + ${(a.recoveredGpsTrips ?? 0).toLocaleString('id-ID')} GPS`;
    el.auditLoopKm.textContent = `+${Number(a.undercountedLoopKmFixed ?? 0).toLocaleString('id-ID', { maximumFractionDigits: 1 })} km`;
    el.auditRecovered.textContent = `${(a.recoveredGpsTrips ?? 0).toLocaleString('id-ID')} trip (+${Number(a.recoveredGpsKm ?? 0).toLocaleString('id-ID', { maximumFractionDigits: 1 })} km)`;
    el.auditChords.textContent = `${(a.fakeTeleportChordsFixed ?? 0).toLocaleString('id-ID')} garis`;
    el.auditRawPts.textContent = `+${(a.rawSignalsPointsMerged ?? 0).toLocaleString('id-ID')} titik`;
    el.auditTolerance.textContent = `±${a.simplificationToleranceM ?? 5} meter`;
  } else {
    el.auditTotalTrips.textContent = s.totalTrips.toLocaleString('id-ID');
    el.auditLoopKm.textContent = '—';
    el.auditRecovered.textContent = '—';
    el.auditChords.textContent = '—';
    el.auditRawPts.textContent = '—';
    el.auditTolerance.textContent = '±5 meter';
  }

  const hasPrivacy = Array.isArray(dataset.privacyCenters) && dataset.privacyCenters.length > 0;
  el.chkPrivacy.disabled = !hasPrivacy;
  if (!hasPrivacy) {
    el.chkPrivacy.checked = false;
    renderer.updateOptions({ privacyMask: false });
  }
}

function updateTransportUI() {
  const dur = renderer.getDuration();
  el.timeReadout.textContent = `${formatClock(state.currentTime)} / ${formatClock(dur)}`;
  const frac = dur > 0 ? Math.min(1, Math.max(0, state.currentTime / dur)) : 0;
  el.scrubber.value = String(Math.round(frac * 1000));
  el.btnPlay.textContent = state.playing ? 'Jeda' : 'Putar';
  el.btnPlay.setAttribute('aria-label', state.playing ? 'Jeda animasi' : 'Putar animasi');

  if (renderer.schedule && renderer.schedule.items.length > 0) {
    const items = renderer.schedule.items;
    let activeTrip = items[0].trip;
    for (let i = 0; i < items.length; i += 1) {
      if (items[i].tStart <= state.currentTime) activeTrip = items[i].trip;
      else break;
    }
    const mIdx = Math.max(0, Math.min(11, activeTrip.month - 1));
    el.dateReadout.textContent = `${activeTrip.day} ${MONTH_LABEL_ID[mIdx]} ${activeTrip.year}`;
  } else {
    el.dateReadout.textContent = 'Tidak ada perjalanan';
  }
}

function renderCurrentFrame() {
  renderer.render(state.currentTime);
  updateTransportUI();
}

function stopPlayback() {
  state.playing = false;
  if (state.rafId) {
    cancelAnimationFrame(state.rafId);
    state.rafId = 0;
  }
  updateTransportUI();
}

function startPlayback() {
  if (state.exporting || !state.activeDataset?.trips?.length) return;
  const dur = renderer.getDuration();
  if (state.currentTime >= dur - 0.02) {
    state.currentTime = 0;
  }
  state.playing = true;
  state.lastFrameMs = performance.now();
  updateTransportUI();

  const tick = (now) => {
    if (!state.playing || state.exporting) return;
    const dt = Math.min(0.1, (now - state.lastFrameMs) / 1000);
    state.lastFrameMs = now;
    state.currentTime += dt;
    if (state.currentTime >= dur) {
      state.currentTime = dur;
      renderCurrentFrame();
      stopPlayback();
      return;
    }
    renderCurrentFrame();
    state.rafId = requestAnimationFrame(tick);
  };
  state.rafId = requestAnimationFrame(tick);
}

function applyMonthFilter() {
  if (!state.fullDataset) return;
  const monthVal = el.selectMonth.value;
  const filtered = filterDatasetByMonth(
    state.fullDataset,
    monthVal,
    el.selectTheme.value,
    el.selectColorBy.value
  );
  if (!filtered.trips.length) {
    showBanner('Tidak ada perjalanan di bulan tersebut.', 'error');
    el.selectMonth.value = 'all';
    state.activeDataset = state.fullDataset;
  } else {
    hideBanner();
    state.activeDataset = filtered;
  }
  renderer.setDataset(state.activeDataset);
  updateStatsUI(state.activeDataset);
  state.currentTime = 0;
  renderCurrentFrame();
}

function applyDataset(dataset, sourceLabel) {
  state.fullDataset = dataset;
  el.selectMonth.value = 'all';
  state.activeDataset = dataset;
  renderer.setDataset(dataset);
  updateStatsUI(dataset);
  el.btnExport.disabled = false;
  el.btnSnapshot.disabled = false;

  const previewTime = Math.min(renderer.getDuration() * 0.18, 6.0);
  state.currentTime = previewTime;
  renderCurrentFrame();
  showBanner(
    `Data terverifikasi: ${dataset.summary.totalTrips.toLocaleString('id-ID')} trip · ${formatDistanceId(dataset.summary.totalDistanceKm)} (${sourceLabel}).`,
    'success'
  );
}

async function loadDefaultDataset() {
  try {
    const resp = await fetch('/data/timeline-2026.json', { cache: 'no-store' });
    if (!resp.ok) {
      throw new Error(`HTTP ${resp.status}`);
    }
    const raw = await resp.json();
    const dataset = prepareDataset(raw, el.selectTheme.value, el.selectColorBy.value);
    applyDataset(dataset, 'Linimasa 2026 presisi penuh');
  } catch {
    el.dateReadout.textContent = 'Gagal memuat data bawaan';
    showBanner(
      'Data default /data/timeline-2026.json belum tersedia. Seret file Timeline.json Anda ke panel bawah.',
      'error'
    );
  }
}

async function handleUploadedFile(file) {
  if (!file) return;
  if (!file.name.toLowerCase().endsWith('.json')) {
    showBanner('Hanya file berekstensi .json yang didukung.', 'error');
    return;
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    showBanner('Ukuran file melebihi batas aman 100 MB.', 'error');
    return;
  }
  stopPlayback();
  showBanner('Memproses file JSON secara lokal di browser...', 'info');
  try {
    const text = await file.text();
    const parsed = JSON.parse(text);
    const dataset = prepareDataset(parsed, el.selectTheme.value, el.selectColorBy.value);
    applyDataset(dataset, 'file lokal browser');
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'File JSON tidak valid.';
    showBanner(`Gagal membaca file: ${msg}`, 'error');
  }
}

function triggerDownloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.hidden = true;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function handleSnapshot() {
  if (!state.activeDataset) return;
  try {
    el.canvas.toBlob((blob) => {
      if (!blob) {
        showBanner('Gagal membuat PNG snapshot dari kanvas.', 'error');
        return;
      }
      const year = state.activeDataset?.year ?? 2026;
      triggerDownloadBlob(blob, `linimasa-${year}-snapshot.png`);
      showBanner('Snapshot PNG berhasil disimpan.', 'success');
    }, 'image/png');
  } catch {
    showBanner('Kanvas tidak dapat diekspor karena pembatasan CORS tile peta.', 'error');
  }
}

function setControlsDisabled(disabled) {
  el.btnExport.disabled = disabled || !state.activeDataset;
  el.btnSnapshot.disabled = disabled || !state.activeDataset;
  el.btnPlay.disabled = disabled;
  el.btnRestart.disabled = disabled;
  el.scrubber.disabled = disabled;
  el.selectResolution.disabled = disabled;
  el.selectFps.disabled = disabled;
  el.selectTheme.disabled = disabled;
  el.selectColorBy.disabled = disabled;
  el.selectDuration.disabled = disabled;
  el.selectBasemap.disabled = disabled;
  el.selectCamera.disabled = disabled;
  el.selectMonth.disabled = disabled;
  el.chkBadges.disabled = disabled;
  el.chkHud.disabled = disabled;
  el.chkCityLabels.disabled = disabled;
  const hasPrivacy = Boolean(state.activeDataset?.privacyCenters?.length);
  el.chkPrivacy.disabled = disabled || !hasPrivacy;
  el.btnCancelExport.hidden = !disabled;
}

function cleanupExportHandles() {
  if (state.recordStream) {
    state.recordStream.getTracks().forEach((track) => track.stop());
    state.recordStream = null;
  }
  state.mediaRecorder = null;
  state.exportAbort = null;
}

function cancelExport() {
  if (!state.exporting) return;
  if (state.exportAbort) state.exportAbort.abort();
  if (state.mediaRecorder && state.mediaRecorder.state !== 'inactive') {
    try {
      state.mediaRecorder.stop();
    } catch {
      // Recorder already stopping
    }
  }
  el.tileOverlay.hidden = true;
  el.exportProgressWrap.hidden = true;
  cleanupExportHandles();
  state.exporting = false;
  setControlsDisabled(false);
  showBanner('Proses ekspor video dibatalkan.', 'info');
}

async function handleExportVideo() {
  if (state.exporting || !state.activeDataset?.trips?.length) return;
  stopPlayback();

  const [resW, resH] = el.selectResolution.value.split('x').map(Number);
  const fps = Number(el.selectFps.value) === 30 ? 30 : 60;
  const videoBps = resW >= 1080 ? (fps >= 60 ? 18_000_000 : 12_000_000) : 8_000_000;

  const wcProbe = await probeWebCodecsMp4Support(resW, resH, fps, videoBps);
  const chosenCodec = pickSupportedMimeType();
  if (!wcProbe.supported && !chosenCodec) {
    showBanner('Browser ini tidak mendukung ekspor video WebCodecs maupun MediaRecorder.', 'error');
    return;
  }

  renderer.setResolution(resW, resH);

  state.exporting = true;
  const abortController = new AbortController();
  state.exportAbort = abortController;
  setControlsDisabled(true);
  hideBanner();

  el.exportProgressWrap.hidden = false;
  el.exportProgress.value = 0;
  el.exportStatusText.textContent = 'Tahap 1/2: Mengunduh seluruh tile peta agar setiap frame tajam...';
  el.tileOverlay.hidden = false;
  el.tileOverlayProgress.value = 0;
  el.tileOverlayText.textContent = 'Menyiapkan peta...';

  await renderer.preloadTilesForTrack((loaded, total) => {
    const pct = total > 0 ? Math.round((loaded / total) * 100) : 100;
    el.tileOverlayProgress.value = pct;
    el.tileOverlayText.textContent = `Memuat tile peta (${loaded}/${total})`;
    el.exportProgress.value = Math.round(pct * 0.35);
  }, abortController.signal);

  el.tileOverlay.hidden = true;
  if (abortController.signal.aborted) return;

  const duration = renderer.getDuration();
  const tailHold = 0.35;
  state.currentTime = 0;
  renderCurrentFrame();

  // Primary path: Frame-accurate offline WebCodecs H.264 MP4 (0 dropped frames, exact mvhd duration)
  if (wcProbe.supported) {
    el.exportStatusText.textContent = `Tahap 2/2: Merender presisi ${resW}×${resH} @ ${fps} FPS (MP4 H.264)...`;
    let mp4Blob = null;
    const expectedFrames = Math.max(1, Math.round((duration + tailHold) * fps));

    try {
      mp4Blob = await exportCanvasToMp4({
        canvas: el.canvas,
        width: resW,
        height: resH,
        fps,
        bitrate: videoBps,
        duration,
        tailHold,
        renderFrameAt: (simTime) => {
          state.currentTime = simTime;
          renderCurrentFrame();
        },
        onProgress: (doneFrames, totalFrames, simTime) => {
          const pct = Math.min(100, Math.round((doneFrames / totalFrames) * 100));
          el.exportProgress.value = 35 + Math.round(pct * 0.65);
          el.exportStatusText.textContent = `Merender frame ${doneFrames}/${totalFrames} · ${formatClock(simTime)} / ${formatClock(duration)} (${pct}%)`;
        },
        abortSignal: abortController.signal,
      });
    } catch (err) {
      cleanupExportHandles();
      state.exporting = false;
      setControlsDisabled(false);
      el.exportProgressWrap.hidden = true;
      const msg = err instanceof Error ? err.message : 'Gagal mengenkode MP4.';
      showBanner(`Ekspor MP4 gagal: ${msg}`, 'error');
      return;
    }

    const wasAborted = abortController.signal.aborted;
    cleanupExportHandles();
    state.exporting = false;
    setControlsDisabled(false);
    el.exportProgressWrap.hidden = true;

    if (wasAborted || !mp4Blob) return;

    const year = state.activeDataset?.year ?? 2026;
    const filename = `linimasa-${year}-9x16-${fps}fps.mp4`;
    triggerDownloadBlob(mp4Blob, filename);
    const mb = (mp4Blob.size / (1024 * 1024)).toFixed(1);
    showBanner(
      `Video berhasil dirender presisi & diunduh: ${filename} (${mb} MB · ${expectedFrames} frame MP4 H.264).`,
      'success'
    );
    return;
  }

  // Fallback path: MediaRecorder (only when WebCodecs H.264 is unavailable)
  let stream;
  let recorder;
  try {
    stream = el.canvas.captureStream(fps);
    const recOpts = chosenCodec.mime
      ? { mimeType: chosenCodec.mime, videoBitsPerSecond: videoBps }
      : { videoBitsPerSecond: videoBps };
    recorder = new MediaRecorder(stream, recOpts);
  } catch {
    cleanupExportHandles();
    state.exporting = false;
    setControlsDisabled(false);
    el.exportProgressWrap.hidden = true;
    showBanner(
      'Gagal memulai perekaman video. Pastikan browser tidak memblokir captureStream pada kanvas.',
      'error'
    );
    return;
  }

  state.recordStream = stream;
  state.mediaRecorder = recorder;
  const chunks = [];

  recorder.addEventListener('dataavailable', (evt) => {
    if (evt.data && evt.data.size > 0) chunks.push(evt.data);
  });

  const finished = new Promise((resolve) => {
    recorder.addEventListener('stop', resolve, { once: true });
    recorder.addEventListener('error', resolve, { once: true });
  });

  el.exportStatusText.textContent = `Tahap 2/2: Merekam ${resW}×${resH} @ ${fps} FPS (${chosenCodec.label})...`;
  recorder.start(250);

  const startMs = performance.now();

  await new Promise((resolve) => {
    const step = (now) => {
      if (abortController.signal.aborted) {
        resolve();
        return;
      }
      const elapsed = (now - startMs) / 1000;
      const clampedT = Math.min(duration, elapsed);
      state.currentTime = clampedT;
      renderCurrentFrame();

      const recPct = Math.min(100, Math.round((elapsed / (duration + tailHold)) * 100));
      el.exportProgress.value = 35 + Math.round(recPct * 0.65);
      el.exportStatusText.textContent = `Merekam ${fps} FPS · ${formatClock(clampedT)} / ${formatClock(duration)} (${recPct}%)`;

      if (elapsed >= duration + tailHold) {
        resolve();
        return;
      }
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });

  if (recorder.state !== 'inactive') {
    recorder.stop();
  }
  await finished;

  const wasAborted = abortController.signal.aborted;
  cleanupExportHandles();
  state.exporting = false;
  setControlsDisabled(false);
  el.exportProgressWrap.hidden = true;

  if (wasAborted || !chunks.length) return;

  const blobType = chosenCodec.mime || 'video/webm';
  const blob = new Blob(chunks, { type: blobType });
  const year = state.activeDataset?.year ?? 2026;
  const filename = `linimasa-${year}-9x16-${fps}fps.${chosenCodec.ext}`;
  triggerDownloadBlob(blob, filename);
  const mb = (blob.size / (1024 * 1024)).toFixed(1);
  showBanner(`Video berhasil direkam & diunduh: ${filename} (${mb} MB, ${chosenCodec.label}).`, 'success');
}

function wireEvents() {
  const codec = pickSupportedMimeType();
  if (codec) {
    el.codecHint.textContent = `Format video terdeteksi browser: ${codec.label} (.${codec.ext}).`;
  } else {
    el.codecHint.textContent = 'Browser ini tidak mendukung MediaRecorder; gunakan Snapshot PNG.';
  }
  probeWebCodecsMp4Support(1080, 1920, 60, 18_000_000).then((res) => {
    if (res.supported) {
      el.codecHint.textContent =
        'Engine ekspor aktif: MP4 H.264 Presisi Frame (WebCodecs, anti-drop & seekable).';
    }
  });

  el.btnPlay.addEventListener('click', () => {
    if (state.playing) stopPlayback();
    else startPlayback();
  });

  el.btnRestart.addEventListener('click', () => {
    stopPlayback();
    state.currentTime = 0;
    renderCurrentFrame();
    startPlayback();
  });

  el.scrubber.addEventListener('input', () => {
    const targetFrac = Number(el.scrubber.value) / 1000;
    stopPlayback();
    const dur = renderer.getDuration();
    state.currentTime = targetFrac * dur;
    renderCurrentFrame();
  });

  el.selectTheme.addEventListener('change', () => {
    renderer.updateOptions({ theme: el.selectTheme.value });
    renderModeLegend(state.activeDataset);
    renderCurrentFrame();
  });

  el.selectColorBy.addEventListener('change', () => {
    renderer.updateOptions({ colorBy: el.selectColorBy.value });
    renderModeLegend(state.activeDataset);
    renderCurrentFrame();
  });

  el.selectDuration.addEventListener('change', () => {
    stopPlayback();
    const newDur = Number(el.selectDuration.value);
    const oldDur = renderer.getDuration();
    const frac = oldDur > 0 ? state.currentTime / oldDur : 0;
    renderer.updateOptions({ duration: newDur });
    state.currentTime = frac * newDur;
    renderCurrentFrame();
  });

  el.selectBasemap.addEventListener('change', () => {
    renderer.updateOptions({ basemap: el.selectBasemap.value });
    renderCurrentFrame();
  });

  el.selectCamera.addEventListener('change', () => {
    renderer.updateOptions({ cameraMode: el.selectCamera.value });
    renderCurrentFrame();
  });

  el.selectMonth.addEventListener('change', () => {
    stopPlayback();
    applyMonthFilter();
  });

  el.selectResolution.addEventListener('change', () => {
    const [w, h] = el.selectResolution.value.split('x').map(Number);
    renderer.setResolution(w, h);
    renderCurrentFrame();
  });

  el.chkBadges.addEventListener('change', () => {
    renderer.updateOptions({ showBadges: el.chkBadges.checked });
    renderCurrentFrame();
  });

  el.chkHud.addEventListener('change', () => {
    renderer.updateOptions({ showHud: el.chkHud.checked });
    renderCurrentFrame();
  });

  el.chkCityLabels.addEventListener('change', () => {
    renderer.updateOptions({ showCityLabels: el.chkCityLabels.checked });
    renderCurrentFrame();
  });

  el.chkPrivacy.addEventListener('change', () => {
    renderer.updateOptions({ privacyMask: el.chkPrivacy.checked });
    renderCurrentFrame();
  });

  el.sliderGlow.addEventListener('input', () => {
    const pct = Number(el.sliderGlow.value);
    el.glowValue.textContent = `${pct}%`;
    renderer.updateOptions({ glowIntensity: pct / 100 });
    renderCurrentFrame();
  });

  el.sliderOpacity.addEventListener('input', () => {
    const pct = Number(el.sliderOpacity.value);
    el.opacityValue.textContent = `${pct}%`;
    renderer.updateOptions({ trailOpacity: pct / 100 });
    renderCurrentFrame();
  });

  el.inputTitle.addEventListener('input', () => {
    renderer.updateOptions({ title: el.inputTitle.value });
    renderCurrentFrame();
  });

  el.inputSubtitle.addEventListener('input', () => {
    renderer.updateOptions({ subtitle: el.inputSubtitle.value });
    renderCurrentFrame();
  });

  el.inputWatermark.addEventListener('input', () => {
    renderer.updateOptions({ watermark: el.inputWatermark.value });
    renderCurrentFrame();
  });

  el.btnExport.addEventListener('click', () => {
    handleExportVideo();
  });

  el.btnCancelExport.addEventListener('click', () => {
    cancelExport();
  });

  el.btnSnapshot.addEventListener('click', () => {
    handleSnapshot();
  });

  el.fileInput.addEventListener('change', () => {
    const file = el.fileInput.files?.[0];
    if (file) handleUploadedFile(file);
    el.fileInput.value = '';
  });

  el.dropzone.addEventListener('dragover', (evt) => {
    evt.preventDefault();
    el.dropzone.classList.add('is-dragover');
  });

  el.dropzone.addEventListener('dragleave', () => {
    el.dropzone.classList.remove('is-dragover');
  });

  el.dropzone.addEventListener('drop', (evt) => {
    evt.preventDefault();
    el.dropzone.classList.remove('is-dragover');
    const file = evt.dataTransfer?.files?.[0];
    if (file) handleUploadedFile(file);
  });

  document.addEventListener('keydown', (evt) => {
    if (state.exporting) return;
    const tag = evt.target?.tagName?.toLowerCase();
    if (tag === 'input' || tag === 'select' || tag === 'textarea' || tag === 'button') return;

    if (evt.code === 'Space') {
      evt.preventDefault();
      if (state.playing) stopPlayback();
      else startPlayback();
    } else if (evt.key === 'r' || evt.key === 'R') {
      evt.preventDefault();
      stopPlayback();
      state.currentTime = 0;
      renderCurrentFrame();
      startPlayback();
    }
  });
}

// Aggregate-only framing diagnostic (returns counts & pixel margin, zero coordinates/PII)
window.__verifyLinimasaCoverage = () => renderer.verifyCameraCoverage(0.05);

wireEvents();
renderCurrentFrame();
loadDefaultDataset();
