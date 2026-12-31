/**
 * Frame-accurate offline H.264 MP4 exporter powered by WebCodecs VideoEncoder
 * and a zero-dependency ISO BMFF (faststart ftyp + moov + mdat) muxer.
 *
 * Eliminates wall-clock MediaRecorder frame drops/freezes when tabs lose focus
 * and writes non-fragmented MP4 files with exact mvhd/tkhd/mdhd duration and
 * full stss keyframe seek tables.
 */

const MP4_EPOCH_OFFSET_SEC = 2082844800;
const FRAME_TICKS = 1000;

const AVC_CANDIDATE_CODECS = [
  'avc1.64002a', // High Profile Level 4.2 (1080p60 capable)
  'avc1.640032', // High Profile Level 5.0
  'avc1.4d002a', // Main Profile Level 4.2
  'avc1.4d0032', // Main Profile Level 5.0
  'avc1.42002a', // Baseline Profile Level 4.2
  'avc1.42E02a', // Constrained Baseline Level 4.2
  'avc1.42E01E', // Constrained Baseline Level 3.0 (720p30 fallback)
];

function asciiBytes(str) {
  const out = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i += 1) {
    out[i] = str.charCodeAt(i) & 0xff;
  }
  return out;
}

function toUint8Array(bufSource) {
  if (bufSource instanceof Uint8Array) {
    return new Uint8Array(bufSource);
  }
  if (ArrayBuffer.isView(bufSource)) {
    return new Uint8Array(bufSource.buffer, bufSource.byteOffset, bufSource.byteLength);
  }
  if (bufSource instanceof ArrayBuffer) {
    return new Uint8Array(bufSource.slice(0));
  }
  return new Uint8Array(0);
}

function box(type, ...parts) {
  let payloadLen = 0;
  for (let i = 0; i < parts.length; i += 1) {
    payloadLen += parts[i].byteLength;
  }
  const total = 8 + payloadLen;
  const out = new Uint8Array(total);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, total >>> 0, false);
  out[4] = type.charCodeAt(0) & 0xff;
  out[5] = type.charCodeAt(1) & 0xff;
  out[6] = type.charCodeAt(2) & 0xff;
  out[7] = type.charCodeAt(3) & 0xff;

  let offset = 8;
  for (let i = 0; i < parts.length; i += 1) {
    out.set(parts[i], offset);
    offset += parts[i].byteLength;
  }
  return out;
}

function fullBox(type, version, flags, ...parts) {
  const vf = new Uint8Array(4);
  vf[0] = version & 0xff;
  vf[1] = (flags >>> 16) & 0xff;
  vf[2] = (flags >>> 8) & 0xff;
  vf[3] = flags & 0xff;
  return box(type, vf, ...parts);
}

/**
 * Defensive fallback: if a driver emits Annex-B start codes instead of AVCC
 * length-prefixed NAL units, convert to 4-byte length-prefixed AVCC and extract
 * SPS/PPS to synthesize an AVCDecoderConfigurationRecord.
 */
function parseAnnexBNalus(bytes) {
  const nalus = [];
  const len = bytes.byteLength;
  let i = 0;
  let nalStart = -1;

  while (i < len - 3) {
    let startCodeLen = 0;
    if (bytes[i] === 0 && bytes[i + 1] === 0 && bytes[i + 2] === 1) {
      startCodeLen = 3;
    } else if (
      i < len - 4 &&
      bytes[i] === 0 &&
      bytes[i + 1] === 0 &&
      bytes[i + 2] === 0 &&
      bytes[i + 3] === 1
    ) {
      startCodeLen = 4;
    }
    if (startCodeLen > 0) {
      if (nalStart >= 0 && i > nalStart) {
        nalus.push(bytes.subarray(nalStart, i));
      }
      i += startCodeLen;
      nalStart = i;
    } else {
      i += 1;
    }
  }
  if (nalStart >= 0 && nalStart < len) {
    nalus.push(bytes.subarray(nalStart, len));
  }
  return nalus;
}

function looksLikeAnnexB(bytes) {
  if (bytes.byteLength < 4) return false;
  return (
    (bytes[0] === 0 && bytes[1] === 0 && bytes[2] === 1) ||
    (bytes[0] === 0 && bytes[1] === 0 && bytes[2] === 0 && bytes[3] === 1)
  );
}

function convertAnnexBToAvcc(bytes) {
  const nalus = parseAnnexBNalus(bytes);
  let sps = null;
  let pps = null;
  const kept = [];
  let totalBytes = 0;

  for (let i = 0; i < nalus.length; i += 1) {
    const nalu = nalus[i];
    if (!nalu.byteLength) continue;
    const nalType = nalu[0] & 0x1f;
    if (nalType === 7 && !sps) sps = new Uint8Array(nalu);
    if (nalType === 8 && !pps) pps = new Uint8Array(nalu);
    if (nalType === 9) continue; // Strip Access Unit Delimiter if present
    kept.push(nalu);
    totalBytes += 4 + nalu.byteLength;
  }

  const avcc = new Uint8Array(totalBytes);
  const dv = new DataView(avcc.buffer);
  let offset = 0;
  for (let i = 0; i < kept.length; i += 1) {
    const nalu = kept[i];
    dv.setUint32(offset, nalu.byteLength >>> 0, false);
    avcc.set(nalu, offset + 4);
    offset += 4 + nalu.byteLength;
  }
  return { avcc, sps, pps };
}

function buildAvcCFromSpsPps(sps, pps) {
  const profileIdc = sps.byteLength > 1 ? sps[1] : 0x42;
  const profileCompat = sps.byteLength > 2 ? sps[2] : 0x00;
  const levelIdc = sps.byteLength > 3 ? sps[3] : 0x2a;
  const len = 11 + sps.byteLength + pps.byteLength;
  const out = new Uint8Array(len);
  const dv = new DataView(out.buffer);
  out[0] = 1; // configurationVersion
  out[1] = profileIdc;
  out[2] = profileCompat;
  out[3] = levelIdc;
  out[4] = 0xff; // 6 bits reserved (111111) + lengthSizeMinusOne (3 => 4 bytes)
  out[5] = 0xe1; // 3 bits reserved (111) + numOfSequenceParameterSets (1)
  dv.setUint16(6, sps.byteLength, false);
  out.set(sps, 8);
  const ppsPos = 8 + sps.byteLength;
  out[ppsPos] = 1; // numOfPictureParameterSets
  dv.setUint16(ppsPos + 1, pps.byteLength, false);
  out.set(pps, ppsPos + 3);
  return out;
}

function buildFtyp() {
  const payload = new Uint8Array(24);
  const dv = new DataView(payload.buffer);
  payload.set(asciiBytes('isom'), 0);
  dv.setUint32(4, 0x00000200, false);
  payload.set(asciiBytes('isomiso2avc1mp41'), 8);
  return box('ftyp', payload);
}

function buildMvhd(timescale, durationTicks, creationSec) {
  const payload = new Uint8Array(96);
  const dv = new DataView(payload.buffer);
  dv.setUint32(0, creationSec >>> 0, false);
  dv.setUint32(4, creationSec >>> 0, false);
  dv.setUint32(8, timescale >>> 0, false);
  dv.setUint32(12, durationTicks >>> 0, false);
  dv.setInt32(16, 0x00010000, false); // rate 1.0
  dv.setUint16(20, 0x0100, false); // volume 1.0
  // Identity matrix (offsets 32..67)
  dv.setInt32(32, 0x00010000, false);
  dv.setInt32(48, 0x00010000, false);
  dv.setInt32(64, 0x40000000, false);
  dv.setUint32(92, 2, false); // next_track_ID
  return fullBox('mvhd', 0, 0, payload);
}

function buildTkhd(width, height, durationTicks, creationSec) {
  const payload = new Uint8Array(80);
  const dv = new DataView(payload.buffer);
  dv.setUint32(0, creationSec >>> 0, false);
  dv.setUint32(4, creationSec >>> 0, false);
  dv.setUint32(8, 1, false); // track_ID
  dv.setUint32(16, durationTicks >>> 0, false);
  // Identity matrix (offsets 36..71)
  dv.setInt32(36, 0x00010000, false);
  dv.setInt32(52, 0x00010000, false);
  dv.setInt32(68, 0x40000000, false);
  dv.setUint32(72, ((width & 0xffff) * 65536) >>> 0, false);
  dv.setUint32(76, ((height & 0xffff) * 65536) >>> 0, false);
  return fullBox('tkhd', 0, 0x000007, payload);
}

function buildEdts(durationTicks, mediaTimeTicks) {
  const payload = new Uint8Array(16);
  const dv = new DataView(payload.buffer);
  dv.setUint32(0, 1, false); // entry_count
  dv.setUint32(4, durationTicks >>> 0, false);
  dv.setInt32(8, mediaTimeTicks | 0, false);
  dv.setInt16(12, 1, false); // media_rate_integer
  dv.setInt16(14, 0, false); // media_rate_fraction
  return box('edts', fullBox('elst', 0, 0, payload));
}

function buildMdhd(timescale, durationTicks, creationSec) {
  const payload = new Uint8Array(20);
  const dv = new DataView(payload.buffer);
  dv.setUint32(0, creationSec >>> 0, false);
  dv.setUint32(4, creationSec >>> 0, false);
  dv.setUint32(8, timescale >>> 0, false);
  dv.setUint32(12, durationTicks >>> 0, false);
  dv.setUint16(16, 0x55c4, false); // 'und'
  dv.setUint16(18, 0, false);
  return fullBox('mdhd', 0, 0, payload);
}

function buildHdlr() {
  const nameBytes = asciiBytes('VideoHandler\0');
  const payload = new Uint8Array(20 + nameBytes.byteLength);
  payload.set(asciiBytes('vide'), 4);
  payload.set(nameBytes, 20);
  return fullBox('hdlr', 0, 0, payload);
}

function buildVmhd() {
  return fullBox('vmhd', 0, 0x000001, new Uint8Array(8));
}

function buildDinf() {
  const entryCount = new Uint8Array([0, 0, 0, 1]);
  const urlSelf = fullBox('url ', 0, 0x000001);
  return box('dinf', fullBox('dref', 0, 0, entryCount, urlSelf));
}

function buildStsd(width, height, avcCBytes) {
  const avc1Header = new Uint8Array(78);
  const dv = new DataView(avc1Header.buffer);
  dv.setUint16(6, 1, false); // data_reference_index = 1
  dv.setUint16(24, width & 0xffff, false);
  dv.setUint16(26, height & 0xffff, false);
  dv.setUint32(28, 0x00480000, false); // 72 dpi
  dv.setUint32(32, 0x00480000, false); // 72 dpi
  dv.setUint16(40, 1, false); // frame_count = 1
  const compName = asciiBytes('AVC Coding');
  avc1Header[42] = compName.byteLength;
  avc1Header.set(compName, 43);
  dv.setUint16(74, 0x0018, false); // depth = 24
  dv.setInt16(76, -1, false); // pre_defined = -1

  const avcCBox = box('avcC', avcCBytes);
  const paspPayload = new Uint8Array([0, 0, 0, 1, 0, 0, 0, 1]);
  const paspBox = box('pasp', paspPayload);
  const avc1Box = box('avc1', avc1Header, avcCBox, paspBox);

  const entryCount = new Uint8Array([0, 0, 0, 1]);
  return fullBox('stsd', 0, 0, entryCount, avc1Box);
}

function buildStts(sampleCount, sampleDelta) {
  const payload = new Uint8Array(12);
  const dv = new DataView(payload.buffer);
  dv.setUint32(0, 1, false);
  dv.setUint32(4, sampleCount >>> 0, false);
  dv.setUint32(8, sampleDelta >>> 0, false);
  return fullBox('stts', 0, 0, payload);
}

function buildCtts(samples, ctoShift) {
  const runs = [];
  for (let i = 0; i < samples.length; i += 1) {
    const off = (samples[i].cto + ctoShift) >>> 0;
    if (runs.length > 0 && runs[runs.length - 1].offset === off) {
      runs[runs.length - 1].count += 1;
    } else {
      runs.push({ count: 1, offset: off });
    }
  }
  const payload = new Uint8Array(4 + runs.length * 8);
  const dv = new DataView(payload.buffer);
  dv.setUint32(0, runs.length >>> 0, false);
  for (let i = 0; i < runs.length; i += 1) {
    dv.setUint32(4 + i * 8, runs[i].count >>> 0, false);
    dv.setUint32(8 + i * 8, runs[i].offset >>> 0, false);
  }
  return fullBox('ctts', 0, 0, payload);
}

function buildStss(samples) {
  const syncIndices = [];
  for (let i = 0; i < samples.length; i += 1) {
    if (samples[i].isKey) syncIndices.push(i + 1);
  }
  const payload = new Uint8Array(4 + syncIndices.length * 4);
  const dv = new DataView(payload.buffer);
  dv.setUint32(0, syncIndices.length >>> 0, false);
  for (let i = 0; i < syncIndices.length; i += 1) {
    dv.setUint32(4 + i * 4, syncIndices[i] >>> 0, false);
  }
  return fullBox('stss', 0, 0, payload);
}

function buildStsc() {
  const payload = new Uint8Array(16);
  const dv = new DataView(payload.buffer);
  dv.setUint32(0, 1, false); // entry_count = 1
  dv.setUint32(4, 1, false); // first_chunk = 1
  dv.setUint32(8, 1, false); // samples_per_chunk = 1
  dv.setUint32(12, 1, false); // sample_description_index = 1
  return fullBox('stsc', 0, 0, payload);
}

function buildStsz(samples) {
  const payload = new Uint8Array(8 + samples.length * 4);
  const dv = new DataView(payload.buffer);
  dv.setUint32(0, 0, false); // variable sample_size
  dv.setUint32(4, samples.length >>> 0, false);
  for (let i = 0; i < samples.length; i += 1) {
    dv.setUint32(8 + i * 4, samples[i].data.byteLength >>> 0, false);
  }
  return fullBox('stsz', 0, 0, payload);
}

function buildStco(samples, mdatPayloadOffset, use64Bit) {
  if (use64Bit) {
    const payload = new Uint8Array(4 + samples.length * 8);
    const dv = new DataView(payload.buffer);
    dv.setUint32(0, samples.length >>> 0, false);
    let offset = mdatPayloadOffset;
    for (let i = 0; i < samples.length; i += 1) {
      const hi = Math.floor(offset / 4294967296) >>> 0;
      const lo = (offset >>> 0);
      dv.setUint32(4 + i * 8, hi, false);
      dv.setUint32(8 + i * 8, lo, false);
      offset += samples[i].data.byteLength;
    }
    return fullBox('co64', 0, 0, payload);
  }

  const payload = new Uint8Array(4 + samples.length * 4);
  const dv = new DataView(payload.buffer);
  dv.setUint32(0, samples.length >>> 0, false);
  let offset = mdatPayloadOffset;
  for (let i = 0; i < samples.length; i += 1) {
    dv.setUint32(4 + i * 4, offset >>> 0, false);
    offset += samples[i].data.byteLength;
  }
  return fullBox('stco', 0, 0, payload);
}

function muxFaststartMp4({ width, height, fps, samples, avcCBytes }) {
  const timescale = fps * FRAME_TICKS;
  const durationTicks = samples.length * FRAME_TICKS;
  const creationSec = (Math.floor(Date.now() / 1000) + MP4_EPOCH_OFFSET_SEC) >>> 0;

  let minCto = 0;
  let hasNonZeroCto = false;
  let totalSampleBytes = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const cto = samples[i].cto;
    if (cto !== 0) hasNonZeroCto = true;
    if (cto < minCto) minCto = cto;
    totalSampleBytes += samples[i].data.byteLength;
  }
  const ctoShift = minCto < 0 ? -minCto : 0;

  const ftyp = buildFtyp();
  const mvhd = buildMvhd(timescale, durationTicks, creationSec);
  const tkhd = buildTkhd(width, height, durationTicks, creationSec);
  const edts = buildEdts(durationTicks, ctoShift);
  const mdhd = buildMdhd(timescale, durationTicks, creationSec);
  const hdlr = buildHdlr();
  const vmhd = buildVmhd();
  const dinf = buildDinf();
  const stsd = buildStsd(width, height, avcCBytes);
  const stts = buildStts(samples.length, FRAME_TICKS);
  const ctts = hasNonZeroCto ? buildCtts(samples, ctoShift) : null;
  const stss = buildStss(samples);
  const stsc = buildStsc();
  const stsz = buildStsz(samples);

  const use64Bit = totalSampleBytes + 16 * 1024 * 1024 > 0xffffffff;
  const makeMoov = (mdatDataStart) => {
    const stco = buildStco(samples, mdatDataStart, use64Bit);
    const stblChildren = ctts
      ? [stsd, stts, ctts, stss, stsc, stsz, stco]
      : [stsd, stts, stss, stsc, stsz, stco];
    const stbl = box('stbl', ...stblChildren);
    const minf = box('minf', vmhd, dinf, stbl);
    const mdia = box('mdia', mdhd, hdlr, minf);
    const trak = box('trak', tkhd, edts, mdia);
    return box('moov', mvhd, trak);
  };

  const moovProbe = makeMoov(0);
  const mdatHeaderSize = totalSampleBytes + 8 > 0xffffffff ? 16 : 8;
  const mdatDataStart = ftyp.byteLength + moovProbe.byteLength + mdatHeaderSize;
  const moov = makeMoov(mdatDataStart);

  let mdatHeader;
  if (mdatHeaderSize === 16) {
    mdatHeader = new Uint8Array(16);
    const dv = new DataView(mdatHeader.buffer);
    dv.setUint32(0, 1, false);
    mdatHeader.set(asciiBytes('mdat'), 4);
    const bigTotal = totalSampleBytes + 16;
    dv.setUint32(8, Math.floor(bigTotal / 4294967296) >>> 0, false);
    dv.setUint32(12, bigTotal >>> 0, false);
  } else {
    mdatHeader = new Uint8Array(8);
    const dv = new DataView(mdatHeader.buffer);
    dv.setUint32(0, (totalSampleBytes + 8) >>> 0, false);
    mdatHeader.set(asciiBytes('mdat'), 4);
  }

  const blobParts = new Array(3 + samples.length);
  blobParts[0] = ftyp;
  blobParts[1] = moov;
  blobParts[2] = mdatHeader;
  for (let i = 0; i < samples.length; i += 1) {
    blobParts[3 + i] = samples[i].data;
  }
  return new Blob(blobParts, { type: 'video/mp4' });
}

export async function probeWebCodecsMp4Support(width, height, fps, bitrate) {
  if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') {
    return { supported: false, config: null };
  }

  for (let i = 0; i < AVC_CANDIDATE_CODECS.length; i += 1) {
    const codec = AVC_CANDIDATE_CODECS[i];
    const candidates = [
      {
        codec,
        width,
        height,
        bitrate,
        framerate: fps,
        avc: { format: 'avc' },
        latencyMode: 'quality',
        hardwareAcceleration: 'no-preference',
      },
      {
        codec,
        width,
        height,
        bitrate,
        framerate: fps,
        avc: { format: 'avc' },
      },
    ];
    for (let k = 0; k < candidates.length; k += 1) {
      try {
        const res = await VideoEncoder.isConfigSupported(candidates[k]);
        if (res && res.supported) {
          return { supported: true, config: res.config || candidates[k] };
        }
      } catch {
        // Probe next H.264 profile/level candidate
      }
    }
  }
  return { supported: false, config: null };
}

function waitForEncoderDrain(encoder, maxQueue, abortSignal) {
  if (encoder.encodeQueueSize <= maxQueue || abortSignal?.aborted) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      encoder.removeEventListener('dequeue', onDequeue);
      if (abortSignal) abortSignal.removeEventListener('abort', done);
      resolve();
    };
    const onDequeue = () => {
      if (encoder.encodeQueueSize <= maxQueue) done();
    };
    const timer = setTimeout(done, 45);
    encoder.addEventListener('dequeue', onDequeue);
    if (abortSignal) abortSignal.addEventListener('abort', done, { once: true });
  });
}

function yieldToEventLoop() {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

/**
 * Deterministic frame-by-frame offline MP4 encoder.
 * Renders exact frame timestamps t = min(duration, frameIdx / fps) for
 * totalFrames = round((duration + tailHold) * fps), immune to tab throttling.
 */
export async function exportCanvasToMp4({
  canvas,
  width,
  height,
  fps,
  bitrate,
  duration,
  tailHold = 0.35,
  renderFrameAt,
  onProgress,
  abortSignal,
}) {
  const probe = await probeWebCodecsMp4Support(width, height, fps, bitrate);
  if (!probe.supported || !probe.config) {
    throw new Error('WebCodecs H.264 tidak tersedia pada browser ini.');
  }

  const totalSec = duration + tailHold;
  const totalFrames = Math.max(1, Math.round(totalSec * fps));
  const frameDurationUs = Math.round(1_000_000 / fps);
  const keyFrameInterval = Math.max(1, Math.round(fps * 2));

  const samples = [];
  let avcCBytes = null;
  let fallbackSps = null;
  let fallbackPps = null;
  let encoderError = null;

  const encoder = new VideoEncoder({
    output: (chunk, meta) => {
      const desc = meta?.decoderConfig?.description;
      if (desc && !avcCBytes) {
        const copied = toUint8Array(desc);
        if (copied.byteLength >= 7) {
          avcCBytes = copied;
        }
      }

      let rawBytes = new Uint8Array(chunk.byteLength);
      chunk.copyTo(rawBytes);

      if (!avcCBytes && looksLikeAnnexB(rawBytes)) {
        const converted = convertAnnexBToAvcc(rawBytes);
        rawBytes = converted.avcc;
        if (converted.sps && !fallbackSps) fallbackSps = converted.sps;
        if (converted.pps && !fallbackPps) fallbackPps = converted.pps;
      }

      const dtsIndex = samples.length;
      const ptsIndex = Math.round((chunk.timestamp * fps) / 1_000_000);
      const cto = (ptsIndex - dtsIndex) * FRAME_TICKS;

      samples.push({
        data: rawBytes,
        isKey: chunk.type === 'key',
        cto,
      });
    },
    error: (err) => {
      encoderError = err instanceof Error ? err : new Error('VideoEncoder gagal memproses frame.');
    },
  });

  try {
    encoder.configure(probe.config);

    for (let frameIdx = 0; frameIdx < totalFrames; frameIdx += 1) {
      if (abortSignal?.aborted) {
        return null;
      }
      if (encoderError) {
        throw encoderError;
      }

      const simTime = Math.min(duration, frameIdx / fps);
      renderFrameAt(simTime);

      const timestampUs = Math.round((frameIdx * 1_000_000) / fps);
      const vf = new VideoFrame(canvas, {
        timestamp: timestampUs,
        duration: frameDurationUs,
      });
      try {
        encoder.encode(vf, { keyFrame: frameIdx % keyFrameInterval === 0 });
      } finally {
        vf.close();
      }

      if (encoder.encodeQueueSize > 14) {
        await waitForEncoderDrain(encoder, 8, abortSignal);
      }
      if (frameIdx % 10 === 0 || frameIdx === totalFrames - 1) {
        if (typeof onProgress === 'function') {
          onProgress(frameIdx + 1, totalFrames, simTime);
        }
        await yieldToEventLoop();
      }
    }

    if (abortSignal?.aborted) {
      return null;
    }
    if (encoderError) {
      throw encoderError;
    }

    await encoder.flush();

    if (encoderError) {
      throw encoderError;
    }
  } finally {
    if (encoder.state !== 'closed') {
      try {
        encoder.close();
      } catch {
        // Ignore already closed state
      }
    }
  }

  if (abortSignal?.aborted || !samples.length) {
    return null;
  }

  if (!avcCBytes && fallbackSps && fallbackPps) {
    avcCBytes = buildAvcCFromSpsPps(fallbackSps, fallbackPps);
  }
  if (!avcCBytes) {
    throw new Error('Metadata konfigurasi H.264 (avcC) tidak dihasilkan oleh browser.');
  }

  return muxFaststartMp4({
    width,
    height,
    fps,
    samples,
    avcCBytes,
  });
}
