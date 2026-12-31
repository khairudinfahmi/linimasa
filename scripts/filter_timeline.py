#!/usr/bin/env python3
"""Filter Google Maps Timeline JSON exports into a 100% complete, privacy-safe dataset.

Supports both:
- New on-device Google Timeline exports (`semanticSegments` + `rawSignals`)
  with neighbor-clamped matching, rawSignals gap-fill densification, safe
  endpoint anchoring (eliminating teleport chords), multi-stop loop distance
  correction, uncovered GPS trip recovery, and 5m Douglas-Peucker precision.
- Legacy Google Takeout exports (`timelineObjects`)

Uses only the Python standard library and never prints raw coordinates or PII.
"""

from __future__ import annotations

import argparse
import bisect
import collections
import datetime
import json
import math
import os
import re
import statistics
import sys
from typing import Any

COORD_RE = re.compile(r"-?\d+(?:\.\d+)?")
EARTH_RADIUS_M = 6371000.0
DP_EPSILON_DEG = 0.000045  # ~5 meters curve precision
MIN_TRIP_M = 50.0
ENDPOINT_SNAP_M = 20.0
MAX_ANCHOR_GAP_M = 1200.0
SPIKE_LEG_M = 5000.0
SPIKE_RETURN_M = 1500.0
MATCH_PAD_S = 30.0
RAW_ACC_MAX_M = 40.0
RAW_GAP_FILL_S = 45.0
GPS_HOP_NOISE_M = 15.0
RECOVERED_HOP_NOISE_M = 20.0
RECOVERED_GAP_SPLIT_S = 1200.0
RECOVERED_MIN_PATH_M = 300.0
RECOVERED_MIN_DISP_M = 250.0

WORKSPACE_ROOT = os.path.realpath(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
)


def parse_latlng_str(value: Any) -> tuple[float, float] | None:
    """Parse '<lat>°, <lng>°' or 'geo:<lat>,<lng>' strings with range checks."""
    if not isinstance(value, str):
        return None
    parts = COORD_RE.findall(value)
    if len(parts) < 2:
        return None
    try:
        lat = float(parts[0])
        lng = float(parts[1])
    except ValueError:
        return None
    if not (math.isfinite(lat) and math.isfinite(lng)):
        return None
    if not (-90.0 <= lat <= 90.0 and -180.0 <= lng <= 180.0):
        return None
    return (lat, lng)


def parse_e7_loc(obj: Any) -> tuple[float, float] | None:
    """Parse legacy Google Takeout E7 coordinate objects."""
    if not isinstance(obj, dict):
        return None
    lat_e7 = obj.get("latitudeE7")
    lng_e7 = obj.get("longitudeE7")
    if lat_e7 is None:
        lat_e7 = obj.get("latE7")
    if lng_e7 is None:
        lng_e7 = obj.get("lngE7")
    if lat_e7 is None or lng_e7 is None:
        return None
    try:
        lat = float(lat_e7) / 1e7
        lng = float(lng_e7) / 1e7
    except (TypeError, ValueError):
        return None
    if not (math.isfinite(lat) and math.isfinite(lng)):
        return None
    if not (-90.0 <= lat <= 90.0 and -180.0 <= lng <= 180.0):
        return None
    return (lat, lng)


def parse_timestamp(value: Any) -> tuple[float, str] | None:
    """Parse ISO-8601 timestamp or millisecond epoch into (epoch_s, iso_str)."""
    if isinstance(value, str) and value:
        try:
            iso = value[:-1] + "+00:00" if value.endswith("Z") else value
            dt = datetime.datetime.fromisoformat(iso)
            if dt.tzinfo is None:
                dt = dt.replace(tzinfo=datetime.timezone.utc)
            return (dt.timestamp(), dt.isoformat(timespec="seconds"))
        except ValueError:
            return None
    if isinstance(value, (int, float)) and math.isfinite(value):
        sec = float(value) / 1000.0 if abs(value) > 1e11 else float(value)
        dt = datetime.datetime.fromtimestamp(sec, tz=datetime.timezone.utc)
        return (sec, dt.isoformat(timespec="seconds"))
    return None


def haversine_m(a: tuple[float, float], b: tuple[float, float]) -> float:
    lat1 = math.radians(a[0])
    lon1 = math.radians(a[1])
    lat2 = math.radians(b[0])
    lon2 = math.radians(b[1])
    dlat = lat2 - lat1
    dlon = lon2 - lon1
    h = (
        math.sin(dlat * 0.5) ** 2
        + math.cos(lat1) * math.cos(lat2) * math.sin(dlon * 0.5) ** 2
    )
    return 2.0 * EARTH_RADIUS_M * math.asin(min(1.0, math.sqrt(h)))


def polyline_length_m(points: list[tuple[float, float]], min_hop_m: float = 0.0) -> float:
    total = 0.0
    for i in range(1, len(points)):
        d = haversine_m(points[i - 1], points[i])
        if d >= min_hop_m:
            total += d
    return total


def remove_return_spikes(
    points: list[tuple[float, float]],
) -> list[tuple[float, float]]:
    """Drop isolated single-point return-spike glitches without cutting real gaps."""
    if len(points) < 3:
        return points
    cleaned = [points[0]]
    i = 1
    n = len(points)
    while i < n - 1:
        prev_pt = cleaned[-1]
        cur_pt = points[i]
        next_pt = points[i + 1]
        d_prev = haversine_m(prev_pt, cur_pt)
        d_next = haversine_m(cur_pt, next_pt)
        d_skip = haversine_m(prev_pt, next_pt)
        if d_prev > SPIKE_LEG_M and d_next > SPIKE_LEG_M and d_skip < SPIKE_RETURN_M:
            i += 1
            continue
        cleaned.append(cur_pt)
        i += 1
    cleaned.append(points[-1])
    return cleaned


def _perp_dist_deg(
    pt: tuple[float, float],
    start: tuple[float, float],
    end: tuple[float, float],
) -> float:
    dx = end[1] - start[1]
    dy = end[0] - start[0]
    if dx == 0.0 and dy == 0.0:
        return math.hypot(pt[1] - start[1], pt[0] - start[0])
    t = ((pt[1] - start[1]) * dx + (pt[0] - start[0]) * dy) / (dx * dx + dy * dy)
    t = 0.0 if t < 0.0 else (1.0 if t > 1.0 else t)
    proj_x = start[1] + t * dx
    proj_y = start[0] + t * dy
    return math.hypot(pt[1] - proj_x, pt[0] - proj_y)


def douglas_peucker(
    points: list[tuple[float, float]], epsilon: float = DP_EPSILON_DEG
) -> list[tuple[float, float]]:
    """Iterative Douglas-Peucker polyline simplification."""
    n = len(points)
    if n <= 2:
        return points
    keep = [False] * n
    keep[0] = True
    keep[n - 1] = True
    stack: list[tuple[int, int]] = [(0, n - 1)]
    while stack:
        s_idx, e_idx = stack.pop()
        if e_idx - s_idx <= 1:
            continue
        max_dist = -1.0
        split_idx = s_idx
        s_pt = points[s_idx]
        e_pt = points[e_idx]
        for idx in range(s_idx + 1, e_idx):
            d = _perp_dist_deg(points[idx], s_pt, e_pt)
            if d > max_dist:
                max_dist = d
                split_idx = idx
        if max_dist > epsilon:
            keep[split_idx] = True
            stack.append((s_idx, split_idx))
            stack.append((split_idx, e_idx))
    return [points[i] for i in range(n) if keep[i]]


def dedup_adjacent(
    points: list[tuple[float, float]],
) -> list[tuple[float, float]]:
    out: list[tuple[float, float]] = []
    for pt in points:
        rounded = (round(pt[0], 5), round(pt[1], 5))
        if not out or out[-1] != rounded:
            out.append(rounded)
    return out


def normalize_mode(raw: Any) -> str:
    if not isinstance(raw, str) or not raw.strip():
        return "UNKNOWN"
    mode = raw.strip().upper()
    if mode.startswith("UNKNOWN"):
        return "UNKNOWN"
    return mode


def _matches_year(iso_str: str, target_year: int | None) -> bool:
    if target_year is None:
        return True
    return len(iso_str) >= 4 and iso_str[:4].isdigit() and int(iso_str[:4]) == target_year


def parse_semantic_segments(
    data: dict[str, Any], target_year: int | None
) -> tuple[list[dict[str, Any]], list[list[float]], dict[str, Any]]:
    segs = data.get("semanticSegments")
    if not isinstance(segs, list):
        return ([], [], {})

    tp_set: set[tuple[float, float, float]] = set()
    tp_points: list[tuple[float, float, float, str]] = []
    visit_points: list[tuple[float, float, float, float]] = []
    raw_activities: list[
        tuple[
            float,
            float,
            str,
            str,
            tuple[float, float] | None,
            tuple[float, float] | None,
            float,
            str,
        ]
    ] = []
    privacy_buckets: dict[str, list[tuple[float, float]]] = {
        "INFERRED_HOME": [],
        "WORK": [],
    }

    for seg in segs:
        if not isinstance(seg, dict):
            continue

        tp = seg.get("timelinePath")
        if isinstance(tp, list):
            for entry in tp:
                if not isinstance(entry, dict):
                    continue
                ll = parse_latlng_str(entry.get("point"))
                ts = parse_timestamp(entry.get("time"))
                if ll and ts:
                    dedup_key = (round(ts[0], 3), round(ll[0], 6), round(ll[1], 6))
                    if dedup_key not in tp_set:
                        tp_set.add(dedup_key)
                        tp_points.append((ts[0], ll[0], ll[1], ts[1]))

        visit = seg.get("visit")
        if isinstance(visit, dict):
            tc = visit.get("topCandidate")
            if isinstance(tc, dict):
                sem_type = str(tc.get("semanticType", "")).upper()
                loc = tc.get("placeLocation")
                ll = parse_latlng_str(
                    loc.get("latLng") if isinstance(loc, dict) else None
                )
                if ll:
                    if sem_type in privacy_buckets:
                        privacy_buckets[sem_type].append(ll)
                    vst = parse_timestamp(seg.get("startTime"))
                    vet = parse_timestamp(seg.get("endTime"))
                    if vst and vet:
                        visit_points.append((vst[0], vet[0], ll[0], ll[1]))

        act = seg.get("activity")
        if isinstance(act, dict):
            st_parsed = parse_timestamp(seg.get("startTime"))
            et_parsed = parse_timestamp(seg.get("endTime"))
            if not st_parsed or not et_parsed:
                continue
            st_epoch, st_iso = st_parsed
            et_epoch, et_iso = et_parsed
            if et_epoch < st_epoch:
                et_epoch = st_epoch
                et_iso = st_iso
            sll = parse_latlng_str(
                act.get("start", {}).get("latLng")
                if isinstance(act.get("start"), dict)
                else None
            )
            ell = parse_latlng_str(
                act.get("end", {}).get("latLng")
                if isinstance(act.get("end"), dict)
                else None
            )
            dist_m = act.get("distanceMeters")
            try:
                dist_val = float(dist_m) if dist_m is not None else 0.0
                if not math.isfinite(dist_val) or dist_val < 0.0:
                    dist_val = 0.0
            except (TypeError, ValueError):
                dist_val = 0.0
            tc = act.get("topCandidate")
            mode = normalize_mode(tc.get("type") if isinstance(tc, dict) else None)
            raw_activities.append(
                (st_epoch, et_epoch, st_iso, et_iso, sll, ell, dist_val, mode)
            )

    # High-accuracy rawSignals.position index for gap densification
    raw_positions: list[tuple[float, float, float]] = []
    raw_signals = data.get("rawSignals")
    if isinstance(raw_signals, list):
        for sig in raw_signals:
            if not isinstance(sig, dict):
                continue
            pos = sig.get("position")
            if not isinstance(pos, dict):
                continue
            acc = pos.get("accuracyMeters")
            if acc is not None:
                try:
                    acc_val = float(acc)
                    if not math.isfinite(acc_val) or acc_val > RAW_ACC_MAX_M:
                        continue
                except (TypeError, ValueError):
                    continue
            ll = (
                parse_latlng_str(pos.get("LatLng"))
                or parse_latlng_str(pos.get("latLng"))
                or parse_latlng_str(pos.get("point"))
            )
            ts = parse_timestamp(pos.get("timestamp"))
            if ll and ts:
                raw_positions.append((ts[0], ll[0], ll[1]))

    tp_points.sort(key=lambda item: item[0])
    tp_times = [item[0] for item in tp_points]
    raw_positions.sort(key=lambda item: item[0])
    raw_times = [item[0] for item in raw_positions]
    raw_activities.sort(key=lambda item: item[0])
    visit_by_end = sorted(visit_points, key=lambda item: item[1])
    visit_ends = [item[1] for item in visit_by_end]
    visit_by_start = sorted(visit_points, key=lambda item: item[0])
    visit_starts = [item[0] for item in visit_by_start]

    def find_prev_refs(t_epoch: float, i0_idx: int, act_idx: int) -> list[tuple[float, float]]:
        refs: list[tuple[float, float]] = []
        if i0_idx > 0 and 0.0 <= (t_epoch - tp_points[i0_idx - 1][0]) <= 7200.0:
            refs.append((tp_points[i0_idx - 1][1], tp_points[i0_idx - 1][2]))
        if act_idx > 0 and 0.0 <= (t_epoch - raw_activities[act_idx - 1][1]) <= 7200.0:
            prev_ell = raw_activities[act_idx - 1][5]
            if prev_ell is not None:
                refs.append(prev_ell)
        vi = bisect.bisect_right(visit_ends, t_epoch + 60.0) - 1
        if vi >= 0 and abs(t_epoch - visit_by_end[vi][1]) <= 7200.0:
            refs.append((visit_by_end[vi][2], visit_by_end[vi][3]))
        return refs

    def find_next_refs(t_epoch: float, i1_idx: int, act_idx: int) -> list[tuple[float, float]]:
        refs: list[tuple[float, float]] = []
        if i1_idx < len(tp_points) and 0.0 <= (tp_points[i1_idx][0] - t_epoch) <= 7200.0:
            refs.append((tp_points[i1_idx][1], tp_points[i1_idx][2]))
        if act_idx + 1 < len(raw_activities) and 0.0 <= (raw_activities[act_idx + 1][0] - t_epoch) <= 7200.0:
            next_sll = raw_activities[act_idx + 1][4]
            if next_sll is not None:
                refs.append(next_sll)
        vi = bisect.bisect_left(visit_starts, t_epoch - 60.0)
        if vi < len(visit_by_start) and abs(visit_by_start[vi][0] - t_epoch) <= 7200.0:
            refs.append((visit_by_start[vi][2], visit_by_start[vi][3]))
        return refs

    used_tp = [False] * len(tp_points)
    fused_entries: list[tuple[float, dict[str, Any]]] = []

    raw_activities_in_year = 0
    activity_trips_kept = 0
    stationary_skipped = 0
    fake_chords_fixed = 0
    undercounted_km_fixed = 0.0
    raw_pts_merged = 0

    for idx, (st_epoch, et_epoch, st_iso, et_iso, sll, ell, dist_m, mode) in enumerate(
        raw_activities
    ):
        prev_et = raw_activities[idx - 1][1] if idx > 0 else -1e18
        next_st = raw_activities[idx + 1][0] if idx + 1 < len(raw_activities) else 1e18
        lo_t = max(st_epoch - MATCH_PAD_S, prev_et + 1.0)
        hi_t = min(et_epoch + MATCH_PAD_S, next_st - 1.0)

        i0 = bisect.bisect_left(tp_times, lo_t)
        i1 = bisect.bisect_right(tp_times, hi_t)
        for k in range(i0, i1):
            used_tp[k] = True

        if not _matches_year(st_iso, target_year):
            continue
        raw_activities_in_year += 1

        matched: list[tuple[float, float, float]] = [
            (tp_points[k][0], tp_points[k][1], tp_points[k][2]) for k in range(i0, i1)
        ]

        # Densify sparse windows using high-accuracy rawSignals.position
        if raw_positions:
            r0 = bisect.bisect_left(raw_times, st_epoch)
            r1 = bisect.bisect_right(raw_times, et_epoch)
            if r1 > r0:
                if len(matched) < 2:
                    matched = [
                        (raw_positions[k][0], raw_positions[k][1], raw_positions[k][2])
                        for k in range(r0, r1)
                    ]
                    raw_pts_merged += len(matched)
                else:
                    m_times = [x[0] for x in matched]
                    extras: list[tuple[float, float, float]] = []
                    for k in range(r0, r1):
                        rt = raw_positions[k][0]
                        pos_idx = bisect.bisect_left(m_times, rt)
                        d_prev = (rt - m_times[pos_idx - 1]) if pos_idx > 0 else 1e9
                        d_next = (m_times[pos_idx] - rt) if pos_idx < len(m_times) else 1e9
                        if min(d_prev, d_next) > RAW_GAP_FILL_S:
                            extras.append(
                                (rt, raw_positions[k][1], raw_positions[k][2])
                            )
                    if extras:
                        matched.extend(extras)
                        matched.sort(key=lambda x: x[0])
                        raw_pts_merged += len(extras)

        pts: list[tuple[float, float]] = [(x[1], x[2]) for x in matched]
        has_matched = len(matched) > 0
        t_first = matched[0][0] if has_matched else st_epoch
        t_last = matched[-1][0] if has_matched else et_epoch

        # Physics-consistent endpoint anchoring: keeps true highway starts/ends
        # confirmed by neighbor continuity & plausible speed, while rejecting
        # instantaneous Google teleport chords (even on 2-3 point segments).
        if sll is not None:
            if not pts:
                pts.insert(0, sll)
            else:
                g0 = haversine_m(sll, pts[0])
                dt0 = max(1.0, t_first - st_epoch)
                prev_refs = find_prev_refs(st_epoch, i0, idx)
                consistent_prev = any(haversine_m(sll, r) <= 800.0 for r in prev_refs)
                plausible_speed = t_first > st_epoch + 25.0 and (g0 / dt0) <= 38.0
                if g0 <= MAX_ANCHOR_GAP_M or (consistent_prev and plausible_speed):
                    already_interior = any(
                        haversine_m(sll, p) <= 35.0 for p in pts[1:]
                    )
                    if g0 > ENDPOINT_SNAP_M and not already_interior:
                        pts.insert(0, sll)
                else:
                    fake_chords_fixed += 1

        if ell is not None:
            if not has_matched:
                if not pts or haversine_m(ell, pts[-1]) > ENDPOINT_SNAP_M:
                    pts.append(ell)
            else:
                g1 = haversine_m(ell, pts[-1])
                dt1 = max(1.0, et_epoch - t_last)
                next_refs = find_next_refs(et_epoch, i1, idx)
                consistent_next = any(haversine_m(ell, r) <= 800.0 for r in next_refs)
                plausible_speed = et_epoch > t_last + 25.0 and (g1 / dt1) <= 38.0
                if g1 <= MAX_ANCHOR_GAP_M or (consistent_next and plausible_speed):
                    already_interior = any(
                        haversine_m(ell, p) <= 35.0 for p in pts[:-1]
                    )
                    if g1 > ENDPOINT_SNAP_M and not already_interior:
                        pts.append(ell)
                else:
                    fake_chords_fixed += 1

        if (
            len(pts) < 2
            and sll is not None
            and ell is not None
            and (not has_matched or haversine_m(sll, ell) <= MAX_ANCHOR_GAP_M)
        ):
            pts = [sll, ell]

        if len(pts) < 2:
            stationary_skipped += 1
            continue

        pts = remove_return_spikes(pts)
        if len(pts) < 2:
            stationary_skipped += 1
            continue

        gps_m = polyline_length_m(pts, min_hop_m=GPS_HOP_NOISE_M)
        dur_s = max(60.0, et_epoch - st_epoch)
        if (gps_m > dist_m * 1.25 and len(pts) >= 6) or (
            dist_m < 100.0 and gps_m >= 250.0 and (gps_m / dur_s) <= 35.0
        ):
            true_m = gps_m
            undercounted_km_fixed += max(0.0, (gps_m - dist_m) / 1000.0)
        elif dist_m > 0.0:
            true_m = dist_m
        else:
            true_m = gps_m

        simplified = douglas_peucker(pts, DP_EPSILON_DEG)
        rounded = dedup_adjacent(simplified)

        if true_m < MIN_TRIP_M or len(rounded) < 2:
            stationary_skipped += 1
            continue

        activity_trips_kept += 1
        fused_entries.append(
            (
                st_epoch,
                {
                    "id": 0,
                    "s": st_iso,
                    "e": et_iso,
                    "d": round(true_m / 1000.0, 2),
                    "m": mode,
                    "p": [[pt[0], pt[1]] for pt in rounded],
                },
            )
        )

    # Recover genuine trips recorded in timelinePath outside activity segments
    uncovered_runs: list[tuple[int, int, list[tuple[float, float, float, str]]]] = []
    cur_run: list[tuple[float, float, float, str]] = []
    cur_indices: list[int] = []
    for k, pt in enumerate(tp_points):
        if not used_tp[k]:
            if cur_run:
                dt = pt[0] - cur_run[-1][0]
                hop_m = haversine_m((cur_run[-1][1], cur_run[-1][2]), (pt[1], pt[2]))
                is_moving_gap = (
                    dt <= 5400.0 and hop_m >= 250.0 and (hop_m / max(1.0, dt)) <= 35.0
                )
                if dt > RECOVERED_GAP_SPLIT_S and not is_moving_gap:
                    uncovered_runs.append((cur_indices[0], cur_indices[-1], cur_run))
                    cur_run = [pt]
                    cur_indices = [k]
                else:
                    cur_run.append(pt)
                    cur_indices.append(k)
            else:
                cur_run = [pt]
                cur_indices = [k]
        elif cur_run:
            uncovered_runs.append((cur_indices[0], cur_indices[-1], cur_run))
            cur_run = []
            cur_indices = []
    if cur_run:
        uncovered_runs.append((cur_indices[0], cur_indices[-1], cur_run))

    recovered_gps_trips = 0
    recovered_gps_km = 0.0

    for first_k, last_k, run in uncovered_runs:
        if len(run) < 2:
            continue
        start_offset = 0
        end_offset = len(run) - 1
        if first_k > 0 and end_offset - start_offset >= 1:
            prev_anchor = (tp_points[first_k - 1][1], tp_points[first_k - 1][2])
            p0 = (run[0][1], run[0][2])
            p1 = (run[1][1], run[1][2])
            if (
                haversine_m(prev_anchor, p0) > 2000.0
                and haversine_m(p0, p1) > 2000.0
                and haversine_m(prev_anchor, p1) < 400.0
            ):
                start_offset += 1
        if last_k + 1 < len(tp_points) and end_offset - start_offset >= 1:
            next_anchor = (tp_points[last_k + 1][1], tp_points[last_k + 1][2])
            pn = (run[end_offset][1], run[end_offset][2])
            pm = (run[end_offset - 1][1], run[end_offset - 1][2])
            if (
                haversine_m(pm, pn) > 2000.0
                and haversine_m(pn, next_anchor) > 2000.0
                and haversine_m(pm, next_anchor) < 400.0
            ):
                end_offset -= 1

        # Trim leading/trailing stationary jitter (<20m)
        s_i = start_offset
        while s_i + 1 <= end_offset and haversine_m(
            (run[s_i][1], run[s_i][2]), (run[s_i + 1][1], run[s_i + 1][2])
        ) < RECOVERED_HOP_NOISE_M:
            s_i += 1
        e_i = end_offset
        while e_i > s_i + 1 and haversine_m(
            (run[e_i][1], run[e_i][2]), (run[e_i - 1][1], run[e_i - 1][2])
        ) < RECOVERED_HOP_NOISE_M:
            e_i -= 1
        trimmed = list(run[s_i : e_i + 1])
        if len(trimmed) < 2:
            continue
        st_iso = trimmed[0][3]
        if not _matches_year(st_iso, target_year):
            continue

        core_coords = remove_return_spikes([(p[1], p[2]) for p in trimmed])
        if len(core_coords) < 2:
            continue

        core_len_m = polyline_length_m(core_coords, min_hop_m=RECOVERED_HOP_NOISE_M)
        core_disp = max(haversine_m(core_coords[0], c) for c in core_coords)
        if core_len_m < RECOVERED_MIN_PATH_M or core_disp < RECOVERED_MIN_DISP_M:
            continue

        # Directly bridge already-valid GPS_TRACK to adjacent activity boundary point
        actual_first_k = first_k + s_i
        actual_last_k = first_k + e_i
        if actual_first_k > 0 and used_tp[actual_first_k - 1]:
            prev_tp = tp_points[actual_first_k - 1]
            dt_prev = trimmed[0][0] - prev_tp[0]
            hop_prev = haversine_m(
                (prev_tp[1], prev_tp[2]), (trimmed[0][1], trimmed[0][2])
            )
            if 0.0 < dt_prev <= 900.0 and hop_prev >= 30.0 and (hop_prev / dt_prev) <= 35.0:
                trimmed.insert(0, prev_tp)
        if actual_last_k + 1 < len(tp_points) and used_tp[actual_last_k + 1]:
            next_tp = tp_points[actual_last_k + 1]
            dt_next = next_tp[0] - trimmed[-1][0]
            hop_next = haversine_m(
                (trimmed[-1][1], trimmed[-1][2]), (next_tp[1], next_tp[2])
            )
            if 0.0 < dt_next <= 900.0 and hop_next >= 30.0 and (hop_next / dt_next) <= 35.0:
                trimmed.append(next_tp)

        st_iso = trimmed[0][3]
        et_iso = trimmed[-1][3]
        coords = remove_return_spikes([(p[1], p[2]) for p in trimmed])
        plen_m = polyline_length_m(coords, min_hop_m=RECOVERED_HOP_NOISE_M)

        simplified = douglas_peucker(coords, DP_EPSILON_DEG)
        rounded = dedup_adjacent(simplified)
        if len(rounded) < 2:
            continue

        dist_km = plen_m / 1000.0
        recovered_gps_trips += 1
        recovered_gps_km += dist_km
        fused_entries.append(
            (
                trimmed[0][0],
                {
                    "id": 0,
                    "s": st_iso,
                    "e": et_iso,
                    "d": round(dist_km, 2),
                    "m": "GPS_TRACK",
                    "p": [[pt[0], pt[1]] for pt in rounded],
                },
            )
        )

    fused_entries.sort(key=lambda pair: pair[0])
    trips: list[dict[str, Any]] = []
    for idx, (_, trip_obj) in enumerate(fused_entries):
        trip_obj["id"] = idx
        trips.append(trip_obj)

    privacy_centers: list[list[float]] = []
    for key in ("INFERRED_HOME", "WORK"):
        pts = privacy_buckets[key]
        if pts:
            med_lat = round(statistics.median(p[0] for p in pts), 4)
            med_lng = round(statistics.median(p[1] for p in pts), 4)
            privacy_centers.append([med_lat, med_lng])

    audit = {
        "rawActivities": raw_activities_in_year,
        "activityTripsKept": activity_trips_kept,
        "stationaryNoiseSkipped": stationary_skipped,
        "recoveredGpsTrips": recovered_gps_trips,
        "recoveredGpsKm": round(recovered_gps_km, 1),
        "undercountedLoopKmFixed": round(undercounted_km_fixed, 1),
        "fakeTeleportChordsFixed": fake_chords_fixed,
        "rawSignalsPointsMerged": raw_pts_merged,
        "rawTimelinePathPoints": len(tp_points),
        "simplificationToleranceM": 5,
    }

    return (trips, privacy_centers, audit)


def parse_legacy_takeout(
    data: dict[str, Any], target_year: int | None
) -> tuple[list[dict[str, Any]], list[list[float]], dict[str, Any]]:
    objs = data.get("timelineObjects")
    if not isinstance(objs, list):
        return ([], [], {})

    privacy_buckets: dict[str, list[tuple[float, float]]] = {
        "HOME": [],
        "WORK": [],
    }
    raw_entries: list[
        tuple[float, str, str, list[tuple[float, float]], float, str]
    ] = []
    raw_count = 0
    skipped = 0

    for obj in objs:
        if not isinstance(obj, dict):
            continue

        pv = obj.get("placeVisit")
        if isinstance(pv, dict):
            loc = pv.get("location")
            if isinstance(loc, dict):
                sem = str(loc.get("semanticType", "")).upper()
                if "HOME" in sem:
                    ll = parse_e7_loc(loc)
                    if ll:
                        privacy_buckets["HOME"].append(ll)
                elif "WORK" in sem:
                    ll = parse_e7_loc(loc)
                    if ll:
                        privacy_buckets["WORK"].append(ll)

        act = obj.get("activitySegment")
        if not isinstance(act, dict):
            continue
        dur = act.get("duration") if isinstance(act.get("duration"), dict) else {}
        st_parsed = parse_timestamp(
            dur.get("startTimestamp") or dur.get("startTimestampMs")
        )
        et_parsed = parse_timestamp(
            dur.get("endTimestamp") or dur.get("endTimestampMs")
        )
        if not st_parsed or not et_parsed:
            continue
        st_iso = st_parsed[1]
        if not _matches_year(st_iso, target_year):
            continue
        raw_count += 1

        pts: list[tuple[float, float]] = []
        sll = parse_e7_loc(act.get("startLocation"))
        ell = parse_e7_loc(act.get("endLocation"))

        srp = act.get("simplifiedRawPath")
        if isinstance(srp, dict) and isinstance(srp.get("points"), list):
            for p in srp["points"]:
                ll = parse_e7_loc(p)
                if ll:
                    pts.append(ll)
        if len(pts) < 2:
            wp = act.get("waypointPath")
            if isinstance(wp, dict) and isinstance(wp.get("waypoints"), list):
                pts = []
                for p in wp["waypoints"]:
                    ll = parse_e7_loc(p)
                    if ll:
                        pts.append(ll)

        if sll is not None and (
            not pts or len(pts) <= 3 or haversine_m(sll, pts[0]) <= MAX_ANCHOR_GAP_M
        ):
            if not pts or haversine_m(sll, pts[0]) > ENDPOINT_SNAP_M:
                pts.insert(0, sll)
        if ell is not None and (
            not pts or len(pts) <= 3 or haversine_m(ell, pts[-1]) <= MAX_ANCHOR_GAP_M
        ):
            if not pts or haversine_m(ell, pts[-1]) > ENDPOINT_SNAP_M:
                pts.append(ell)
        if len(pts) < 2:
            skipped += 1
            continue

        dist_m = act.get("distance")
        try:
            dist_val = float(dist_m) if dist_m is not None else 0.0
            if not math.isfinite(dist_val) or dist_val < 0.0:
                dist_val = 0.0
        except (TypeError, ValueError):
            dist_val = 0.0
        mode = normalize_mode(act.get("activityType"))
        raw_entries.append((st_parsed[0], st_iso, et_parsed[1], pts, dist_val, mode))

    raw_entries.sort(key=lambda item: item[0])
    trips: list[dict[str, Any]] = []
    for _, st_iso, et_iso, pts, dist_m, mode in raw_entries:
        pts = remove_return_spikes(pts)
        gps_m = polyline_length_m(pts, min_hop_m=GPS_HOP_NOISE_M)
        true_m = gps_m if (gps_m > dist_m * 1.25 and len(pts) >= 6) else (dist_m or gps_m)
        simplified = douglas_peucker(pts, DP_EPSILON_DEG)
        rounded = dedup_adjacent(simplified)
        if len(rounded) < 2 or true_m < MIN_TRIP_M:
            skipped += 1
            continue
        trips.append(
            {
                "id": len(trips),
                "s": st_iso,
                "e": et_iso,
                "d": round(true_m / 1000.0, 2),
                "m": mode,
                "p": [[pt[0], pt[1]] for pt in rounded],
            }
        )

    privacy_centers: list[list[float]] = []
    for key in ("HOME", "WORK"):
        pts = privacy_buckets[key]
        if pts:
            privacy_centers.append(
                [
                    round(statistics.median(p[0] for p in pts), 4),
                    round(statistics.median(p[1] for p in pts), 4),
                ]
            )

    audit = {
        "rawActivities": raw_count,
        "activityTripsKept": len(trips),
        "stationaryNoiseSkipped": skipped,
        "recoveredGpsTrips": 0,
        "recoveredGpsKm": 0.0,
        "undercountedLoopKmFixed": 0.0,
        "fakeTeleportChordsFixed": 0,
        "rawSignalsPointsMerged": 0,
        "rawTimelinePathPoints": 0,
        "simplificationToleranceM": 5,
    }
    return (trips, privacy_centers, audit)


def build_summary(trips: list[dict[str, Any]]) -> dict[str, Any]:
    if not trips:
        return {
            "totalTrips": 0,
            "totalDistanceKm": 0.0,
            "activeDays": 0,
            "longestTripKm": 0.0,
            "startDate": "",
            "endDate": "",
            "modes": {},
            "bounds": {"minLat": -6.95, "maxLat": -6.8, "minLng": 107.5, "maxLng": 107.7},
            "coreCenter": [-6.86, 107.58],
        }

    total_km = sum(t["d"] for t in trips)
    active_days = len({t["s"][:10] for t in trips})
    longest_km = max(t["d"] for t in trips)
    modes = collections.Counter(t["m"] for t in trips)

    all_lats: list[float] = []
    all_lngs: list[float] = []
    for t in trips:
        for lat, lng in t["p"]:
            all_lats.append(lat)
            all_lngs.append(lng)

    return {
        "totalTrips": len(trips),
        "totalDistanceKm": round(total_km, 2),
        "activeDays": active_days,
        "longestTripKm": round(longest_km, 1),
        "startDate": trips[0]["s"][:10],
        "endDate": trips[-1]["s"][:10],
        "modes": dict(modes.most_common()),
        "bounds": {
            "minLat": round(min(all_lats), 5),
            "maxLat": round(max(all_lats), 5),
            "minLng": round(min(all_lngs), 5),
            "maxLng": round(max(all_lngs), 5),
        },
        "coreCenter": [
            round(statistics.median(all_lats), 5),
            round(statistics.median(all_lngs), 5),
        ],
    }


def resolve_input_path(raw_path: str) -> str:
    if os.path.isabs(raw_path):
        resolved = os.path.realpath(raw_path)
    else:
        resolved = os.path.realpath(os.path.join(WORKSPACE_ROOT, raw_path))
        if not resolved.startswith(WORKSPACE_ROOT + os.sep):
            raise ValueError("Relative input path must stay inside the workspace directory.")
    if not os.path.isfile(resolved):
        raise FileNotFoundError(f"Input file not found: {os.path.basename(resolved)}")
    if not resolved.lower().endswith(".json"):
        raise ValueError("Input file must have a .json extension.")
    return resolved


def resolve_output_path(raw_path: str) -> str:
    candidate = (
        raw_path if os.path.isabs(raw_path) else os.path.join(WORKSPACE_ROOT, raw_path)
    )
    resolved = os.path.realpath(candidate)
    if not resolved.startswith(WORKSPACE_ROOT + os.sep):
        raise ValueError("Output path must stay inside the workspace directory.")
    if not resolved.lower().endswith(".json"):
        raise ValueError("Output file must have a .json extension.")
    return resolved


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Filter Google Maps Timeline JSON into a 100% precision recap JSON."
    )
    parser.add_argument("--input", default="Linimasa.json", help="Source Timeline JSON file")
    parser.add_argument(
        "--output",
        default=os.path.join("data", "timeline-2026.json"),
        help="Destination JSON path inside workspace",
    )
    parser.add_argument(
        "--year",
        default="2026",
        help="Four-digit year to filter (or 'all' to keep every year)",
    )
    args = parser.parse_args()

    year_arg = str(args.year).strip().lower()
    if year_arg == "all":
        target_year: int | None = None
    else:
        if not (len(year_arg) == 4 and year_arg.isdigit()):
            print("Error: --year must be a 4-digit year or 'all'.", file=sys.stderr)
            return 2
        target_year = int(year_arg)

    try:
        input_path = resolve_input_path(args.input)
        output_path = resolve_output_path(args.output)
    except (ValueError, FileNotFoundError) as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 2

    with open(input_path, "r", encoding="utf-8") as fh:
        data = json.load(fh)

    if not isinstance(data, dict):
        print("Error: Expected top-level JSON object.", file=sys.stderr)
        return 2

    if "semanticSegments" in data:
        fmt = "semanticSegments"
        trips, privacy_centers, audit = parse_semantic_segments(data, target_year)
    elif "timelineObjects" in data:
        fmt = "timelineObjects"
        trips, privacy_centers, audit = parse_legacy_takeout(data, target_year)
    else:
        print(
            "Error: Unrecognized Timeline JSON format (expected semanticSegments or timelineObjects).",
            file=sys.stderr,
        )
        return 2

    summary = build_summary(trips)
    total_pts = sum(len(t["p"]) for t in trips)

    payload = {
        "version": 1,
        "year": target_year if target_year is not None else "all",
        "summary": summary,
        "audit": audit,
        "privacyCenters": privacy_centers,
        "trips": trips,
    }

    os.makedirs(os.path.dirname(output_path), exist_ok=True)
    with open(output_path, "w", encoding="utf-8") as out_fh:
        json.dump(payload, out_fh, ensure_ascii=False, separators=(",", ":"))

    out_size_kb = os.path.getsize(output_path) / 1024.0
    print(f"Format              : {fmt}")
    print(f"Year                : {payload['year']}")
    print(f"Raw activities      : {audit['rawActivities']} (kept {audit['activityTripsKept']}, stationary skipped {audit['stationaryNoiseSkipped']})")
    print(f"Recovered GPS trips : {audit['recoveredGpsTrips']} (+{audit['recoveredGpsKm']:.1f} km)")
    print(f"Total trips kept    : {summary['totalTrips']}")
    print(f"Total points (5m DP): {total_pts} (merged +{audit['rawSignalsPointsMerged']} rawSignals pts)")
    print(f"Loop km corrected   : +{audit['undercountedLoopKmFixed']:.1f} km")
    print(f"Fake chords removed : {audit['fakeTeleportChordsFixed']}")
    print(f"Total distance      : {summary['totalDistanceKm']:.1f} km")
    print(f"Active days         : {summary['activeDays']}")
    print(f"Longest trip        : {summary['longestTripKm']:.1f} km")
    print(f"Date range          : {summary['startDate']} -> {summary['endDate']}")
    print(f"Modes               : {summary['modes']}")
    print(f"Privacy zones       : {len(privacy_centers)} masked center(s) (coords omitted)")
    print(f"Output file         : {os.path.relpath(output_path, WORKSPACE_ROOT)} ({out_size_kb:.1f} KB)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
