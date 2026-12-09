#!/usr/bin/env python3
"""
Offline deterministic 30.00s theatrical ambient soundscape synthesizer for ESCAPEMENT.

Synced to the 7-act 30.0s showcase:
  - Continuous bed (0.0-30.0s): warm dark wooden watchmaker room tone, antique
    mechanical anchor-escapement ticking (2 Hz bench skeleton clock right-biased +
    1 Hz distant wall pendulum left-biased), and soft left-biased rain against
    leaded workshop windows.
  - Act 4 Neon Strip shimmer (~13.4-17.6s): subtle airy glass / fluorescent ballast
    hum shimmer gently swelling and panning across the workshop as the neon tube sweeps.
  - Act 5 Storm & Thunder (~17.6-22.8s): rain intensifies against the leaded window,
    synced with realistic synthesized distant rolling thunder (main double-strike
    crack/rumble around 19.85s & 20.10s + softer distant sheet-thunder rumble around
    22.40s) colored by brick/timber workshop reverberation.
  - Act 6-7 Depth Drift & Cinema Finale (22.8-30.0s): storm recedes cleanly back into
    intimate rain, warm workshop air, and resonant escapement ticking before a silky
    closing fade.

Zero downloads, zero external files, deterministic seed.
Outputs a 48 kHz 16-bit stereo WAV normalized to -18.0 LUFS (True Peak <= -1.5 dBFS),
verified via ffmpeg ebur128.
"""

import argparse
import math
import os
import re
import subprocess
import tempfile
import wave
import numpy as np


SR = 48000
DURATION = 30.0


def one_pole_lp(x: np.ndarray, cutoff_hz: float, sr: int = SR) -> np.ndarray:
    """Smooth zero-phase Butterworth-like low-pass filter via FFT."""
    freqs = np.fft.rfftfreq(len(x), d=1.0 / sr)
    h = 1.0 / np.sqrt(1.0 + (freqs / cutoff_hz) ** 4)
    return np.fft.irfft(np.fft.rfft(x) * h, n=len(x))


def bandpass_fft(x: np.ndarray, lo_hz: float, hi_hz: float, sr: int = SR) -> np.ndarray:
    freqs = np.fft.rfftfreq(len(x), d=1.0 / sr)
    hp = 1.0 / np.sqrt(1.0 + (lo_hz / np.maximum(freqs, 1e-3)) ** 4)
    lp = 1.0 / np.sqrt(1.0 + (freqs / hi_hz) ** 4)
    hp[0] = 0.0
    return np.fft.irfft(np.fft.rfft(x) * hp * lp, n=len(x))


def pink_noise(rng: np.random.Generator, n: int, alpha: float = 0.55) -> np.ndarray:
    white = rng.standard_normal(n)
    freqs = np.fft.rfftfreq(n, d=1.0 / SR)
    spec = np.fft.rfft(white)
    scale = 1.0 / np.maximum(freqs, 12.0) ** alpha
    scale[0] = 0.0
    y = np.fft.irfft(spec * scale, n=n)
    return y / (np.std(y) + 1e-9)


def smoothstep_arr(edge0: float, edge1: float, x: np.ndarray) -> np.ndarray:
    u = np.clip((x - edge0) / max(edge1 - edge0, 1e-6), 0.0, 1.0)
    return u * u * (3.0 - 2.0 * u)


def window_envelope(t: np.ndarray, t_in0: float, t_in1: float, t_out0: float, t_out1: float) -> np.ndarray:
    return smoothstep_arr(t_in0, t_in1, t) * (1.0 - smoothstep_arr(t_out0, t_out1, t))


def make_room_ir(rng: np.random.Generator, length_s: float = 0.58) -> tuple[np.ndarray, np.ndarray]:
    """Short warm wooden workshop early reflections + soft dark tail."""
    n = int(SR * length_s)
    t = np.arange(n) / SR
    env = np.exp(-t * 7.4)
    ir_l = one_pole_lp(rng.standard_normal(n) * env, 2400.0) * 0.22
    ir_r = one_pole_lp(rng.standard_normal(n) * env, 2200.0) * 0.22
    ir_l[0] += 1.0
    ir_r[0] += 1.0
    for delay_ms, g_l, g_r in [
        (11.5, 0.24, 0.14),
        (19.0, 0.13, 0.22),
        (34.0, 0.11, 0.10),
        (52.0, 0.07, 0.08),
    ]:
        idx = int(SR * delay_ms / 1000.0)
        if idx < n:
            ir_l[idx] += g_l
            ir_r[idx] += g_r
    return ir_l, ir_r


def make_thunder_ir(rng: np.random.Generator, length_s: float = 1.45) -> tuple[np.ndarray, np.ndarray]:
    """Dark outdoor-to-indoor reverberant tail for distant thunder heard through brick & glass."""
    n = int(SR * length_s)
    t = np.arange(n) / SR
    env = np.exp(-t * 2.8) * (1.0 - np.exp(-t * 16.0))
    tail_l = one_pole_lp(rng.standard_normal(n) * env, 380.0)
    tail_r = one_pole_lp(rng.standard_normal(n) * env, 350.0)
    # Unit-energy normalize diffuse tails so IR convolution preserves predictable gain
    tail_l = tail_l / (np.sqrt(np.sum(tail_l * tail_l)) + 1e-9) * 0.55
    tail_r = tail_r / (np.sqrt(np.sum(tail_r * tail_r)) + 1e-9) * 0.55
    ir_l = tail_l.copy()
    ir_r = tail_r.copy()
    ir_l[0] += 0.82
    # Left window faces storm, slight acoustic delay across workshop to right ear
    r_delay = int(0.0035 * SR)
    ir_r[r_delay] += 0.72
    for delay_ms, g_l, g_r in [
        (42.0, 0.20, 0.16),
        (118.0, 0.14, 0.17),
        (240.0, 0.11, 0.10),
        (410.0, 0.08, 0.09),
    ]:
        idx = int(SR * delay_ms / 1000.0)
        if idx < n:
            ir_l[idx] += g_l
            ir_r[idx] += g_r
    return ir_l, ir_r


def fft_convolve(x: np.ndarray, h: np.ndarray) -> np.ndarray:
    n = len(x) + len(h) - 1
    nfft = 1 << (n - 1).bit_length()
    y = np.fft.irfft(np.fft.rfft(x, n=nfft) * np.fft.rfft(h, n=nfft), n=nfft)
    return y[: len(x)]


def synth_thunder_event(
    rng: np.random.Generator,
    n_total: int,
    onset_s: float,
    strength: float = 1.0,
    crack_amount: float = 1.0,
    tail_s: float = 3.2,
    echo_offsets: tuple[tuple[float, float], ...] = ((0.0, 1.0), (0.36, 0.58), (0.88, 0.44), (1.52, 0.28)),
) -> tuple[np.ndarray, np.ndarray]:
    """Synthesize a realistic distant rolling thunder bolt heard indoors."""
    start_idx = int(round(onset_s * SR))
    dur_s = tail_s + 2.2
    m = int(round(dur_s * SR))
    if start_idx >= n_total or m <= 0:
        return np.zeros(n_total), np.zeros(n_total)

    tt = np.arange(m, dtype=np.float64) / SR

    # Multi-band noise sources (sub rumble, body roll, muffled crack)
    n_sub = bandpass_fft(pink_noise(rng, m, alpha=0.85), 26.0, 92.0)
    n_mid = bandpass_fft(pink_noise(rng, m, alpha=0.65), 85.0, 260.0)
    n_hi = bandpass_fft(pink_noise(rng, m, alpha=0.45), 240.0, 880.0)

    # Organic rolling atmospheric modulation (irregular sky reflections)
    mod_slow = one_pole_lp(rng.standard_normal(m), 2.4)
    mod_slow = 0.65 + 0.45 * np.tanh(mod_slow / (np.std(mod_slow) + 1e-9))
    mod_mid = one_pole_lp(rng.standard_normal(m), 5.8)
    mod_mid = 0.72 + 0.35 * np.tanh(mod_mid / (np.std(mod_mid) + 1e-9))

    sub_env = np.zeros(m)
    mid_env = np.zeros(m)
    hi_env = np.zeros(m)

    for delay_s, amp in echo_offsets:
        dt = tt - delay_s
        active = dt >= 0.0
        dt_pos = np.maximum(dt, 0.0)
        # Sub-bass blooms slightly slower and rolls longest
        sub_e = (1.0 - np.exp(-dt_pos / 0.085)) * np.exp(-dt_pos / (tail_s * 0.58))
        # Mid-low rolling rumble
        mid_e = (1.0 - np.exp(-dt_pos / 0.045)) * np.exp(-dt_pos / (tail_s * 0.34))
        # Muffled glass-filtered crack burst (mainly on initial strike)
        hi_decay = 0.24 if delay_s < 0.05 else 0.32
        hi_scale = crack_amount if delay_s < 0.05 else crack_amount * 0.35
        hi_e = (1.0 - np.exp(-dt_pos / 0.018)) * np.exp(-dt_pos / hi_decay) * hi_scale

        sub_env += np.where(active, sub_e * amp, 0.0)
        mid_env += np.where(active, mid_e * amp, 0.0)
        hi_env += np.where(active, hi_e * amp, 0.0)

    # Slight subtle window-pane sub-resonance thump on strong bolts
    pane_thump = (
        np.sin(2.0 * np.pi * 48.0 * tt) * np.exp(-tt / 0.28) * (1.0 - np.exp(-tt / 0.025)) * 0.22 * crack_amount
    )

    mono_l = (
        n_sub * sub_env * mod_slow * 0.62
        + n_mid * mid_env * mod_mid * 0.44
        + n_hi * hi_env * 0.22
        + pane_thump
    ) * strength

    # Decorrelated right channel for wide cavernous distant thunder image (biased left toward window)
    n_sub_r = bandpass_fft(pink_noise(rng, m, alpha=0.85), 26.0, 92.0)
    n_mid_r = bandpass_fft(pink_noise(rng, m, alpha=0.65), 85.0, 250.0)
    mono_r = (
        (0.55 * n_sub + 0.45 * n_sub_r) * sub_env * mod_slow * 0.54
        + (0.45 * n_mid + 0.55 * n_mid_r) * mid_env * mod_mid * 0.37
        + n_hi * hi_env * 0.16
        + pane_thump * 0.78
    ) * strength

    # Gentle soft saturation keeps rumble lush and full without harsh sample spikes
    mono_l = np.tanh(mono_l * 1.15) / 1.15
    mono_r = np.tanh(mono_r * 1.15) / 1.15

    # Smooth tail fade-out on buffer end
    tail_fade = min(int(0.25 * SR), m)
    if tail_fade > 0:
        w = 0.5 + 0.5 * np.cos(np.pi * np.arange(tail_fade) / tail_fade)
        mono_l[-tail_fade:] *= w
        mono_r[-tail_fade:] *= w

    out_l = np.zeros(n_total)
    out_r = np.zeros(n_total)
    end_idx = min(n_total, start_idx + m)
    seg_len = end_idx - start_idx
    if seg_len > 0:
        out_l[start_idx:end_idx] = mono_l[:seg_len]
        # Tiny 3.5ms left-to-right delay from leaded window on left side of workshop
        r_off = int(0.0035 * SR)
        r_start = start_idx + r_off
        if r_start < n_total:
            r_seg = min(m, n_total - r_start)
            out_r[r_start : r_start + r_seg] = mono_r[:r_seg]
    return out_l, out_r


def synth_escapement_bed(
    duration: float = DURATION,
    seed: int = 20260412,
    neon_start: float = 13.4,
    neon_end: float = 17.6,
    storm_start: float = 17.6,
    storm_end: float = 22.8,
    thunder_strike1: float = 19.85,
    thunder_strike2: float = 20.10,
    thunder_sheet: float = 22.40,
) -> tuple[np.ndarray, np.ndarray]:
    rng = np.random.default_rng(seed)
    n = int(round(duration * SR))
    t = np.arange(n, dtype=np.float64) / SR

    # 1. Warm dark wooden watchmaker room tone (deep muted cabinet hum + soft pink bed)
    room_l = bandpass_fft(pink_noise(rng, n), 38.0, 310.0) * 0.21
    room_r = bandpass_fft(pink_noise(rng, n), 38.0, 310.0) * 0.21
    breath = 0.74 + 0.26 * np.sin(2.0 * np.pi * t / 12.5 - 0.4)
    drone = (
        0.54 * np.sin(2.0 * np.pi * 65.41 * t)
        + 0.30 * np.sin(2.0 * np.pi * 98.00 * t + 0.7)
        + 0.16 * np.sin(2.0 * np.pi * 130.81 * t + 1.9)
    ) * breath * 0.042
    room_l += drone
    room_r += drone * 0.96

    # 2. Left-biased distant rain against leaded workshop windows
    # Gently intensifies during Act 5 Storm (~17.6-22.8s)
    storm_env = window_envelope(t, storm_start - 0.3, storm_start + 1.0, storm_end - 0.1, storm_end + 1.5)
    rain_swell_l = 1.0 + 1.25 * storm_env
    rain_swell_r = 1.0 + 0.80 * storm_env

    rain_body_l = bandpass_fft(pink_noise(rng, n), 340.0, 3500.0) * 0.082 * rain_swell_l
    rain_body_r = bandpass_fft(pink_noise(rng, n), 370.0, 3100.0) * 0.058 * rain_swell_r
    rain_air_l = bandpass_fft(rng.standard_normal(n), 2700.0, 6600.0) * 0.013 * rain_swell_l
    rain_air_r = bandpass_fft(rng.standard_normal(n), 2700.0, 6200.0) * 0.009 * rain_swell_r

    # Sparse steady raindrops across the full 30s + denser storm patter during Act 5
    drops_l = np.zeros(n)
    drops_r = np.zeros(n)
    base_drops = rng.uniform(0.3, duration - 0.5, size=115)
    storm_drops = rng.uniform(max(0.5, storm_start - 0.2), min(duration - 0.5, storm_end + 0.8), size=85)
    all_drops = np.concatenate([base_drops, storm_drops])
    for dt in all_drops:
        idx = int(dt * SR)
        dlen = int(0.032 * SR)
        if idx + dlen >= n:
            continue
        td = np.arange(dlen) / SR
        in_storm = storm_start <= dt <= storm_end + 0.4
        f0 = rng.uniform(950.0, 3100.0) if in_storm else rng.uniform(1150.0, 3200.0)
        amp = rng.uniform(0.008, 0.022) if in_storm else rng.uniform(0.005, 0.015)
        ping = np.sin(2.0 * np.pi * f0 * td) * np.exp(-td * rng.uniform(155.0, 285.0)) * amp
        pan_l = rng.uniform(0.64, 0.90)
        pan_r = math.sqrt(max(0.0, 1.0 - pan_l * pan_l))
        drops_l[idx : idx + dlen] += ping * pan_l
        drops_r[idx : idx + dlen] += ping * pan_r

    # 3. Act 4 Neon Strip act (~13.4-17.6s): airy glass / fluorescent ballast hum shimmer
    neon_env = window_envelope(t, neon_start - 0.35, neon_start + 0.55, neon_end - 0.45, neon_end + 0.45)
    # Subtle smooth pan sweep tracking the glowing bar crossing the room
    neon_phase = np.clip((t - neon_start) / max(neon_end - neon_start, 0.5), 0.0, 1.0)
    neon_pan = 0.5 + 0.26 * np.sin(2.0 * np.pi * neon_phase - 0.6)  # 0.24..0.76
    neon_pan_l = np.sqrt(1.0 - neon_pan)
    neon_pan_r = np.sqrt(neon_pan)

    # Soft warm 120Hz ballast hum + delicate harmonic overtones (velvety, never harsh)
    hum_mod = 0.92 + 0.08 * np.sin(2.0 * np.pi * 1.4 * t)
    ballast_hum = (
        0.52 * np.sin(2.0 * np.pi * 120.0 * t + 0.2)
        + 0.28 * np.sin(2.0 * np.pi * 240.0 * t + 1.1)
        + 0.14 * np.sin(2.0 * np.pi * 360.0 * t + 2.0)
        + 0.06 * np.sin(2.0 * np.pi * 600.0 * t + 0.5)
    ) * hum_mod * 0.048 * neon_env

    # Airy ionized glass shimmer (silky narrow-band high-mid sheen)
    shimmer_l = bandpass_fft(rng.standard_normal(n), 2900.0, 5600.0) * 0.022 * neon_env * neon_pan_l
    shimmer_r = bandpass_fft(rng.standard_normal(n), 2900.0, 5600.0) * 0.022 * neon_env * neon_pan_r
    # Delicate pure glass harmonic whisper
    glass_tone = (
        0.65 * np.sin(2.0 * np.pi * 1920.0 * t)
        + 0.35 * np.sin(2.0 * np.pi * 2880.0 * t + 1.3)
    ) * 0.0045 * neon_env

    neon_l = ballast_hum * (0.72 + 0.28 * neon_pan_l) + shimmer_l + glass_tone * neon_pan_l
    neon_r = ballast_hum * (0.72 + 0.28 * neon_pan_r) + shimmer_r + glass_tone * neon_pan_r

    # 4. Act 5 Distant Rolling Thunder synced to Storm lightning strikes
    th1_l, th1_r = synth_thunder_event(
        rng,
        n,
        onset_s=thunder_strike1,
        strength=0.14,
        crack_amount=0.80,
        tail_s=2.2,
        echo_offsets=((0.0, 1.0), (0.34, 0.52), (0.85, 0.34)),
    )
    th2_l, th2_r = synth_thunder_event(
        rng,
        n,
        onset_s=thunder_strike2,
        strength=0.19,
        crack_amount=1.05,
        tail_s=3.0,
        echo_offsets=((0.0, 1.0), (0.32, 0.62), (0.78, 0.45), (1.38, 0.30), (2.05, 0.16)),
    )
    th3_l, th3_r = synth_thunder_event(
        rng,
        n,
        onset_s=thunder_sheet,
        strength=0.11,
        crack_amount=0.30,
        tail_s=2.4,
        echo_offsets=((0.0, 0.85), (0.48, 0.55), (1.12, 0.30)),
    )
    thunder_dry_l = th1_l + th2_l + th3_l
    thunder_dry_r = th1_r + th2_r + th3_r

    th_ir_l, th_ir_r = make_thunder_ir(rng)
    thunder_wet_l = fft_convolve(thunder_dry_l, th_ir_l) * 0.90
    thunder_wet_r = fft_convolve(thunder_dry_r, th_ir_r) * 0.90

    # 5. Antique mechanical watchmaker escapement ticking (continuous across all 30s)
    # 2.0 Hz bench skeleton clock (right-of-center) + 1.0 Hz distant wall pendulum (left-of-center)
    ticks_l = np.zeros(n)
    ticks_r = np.zeros(n)

    beat_idx = 0
    t_tick = 0.28
    while t_tick < duration - 0.25:
        is_tick = (beat_idx % 2 == 0)
        jitter = (0.004 if is_tick else -0.004) + rng.uniform(-0.0008, 0.0008)
        idx = int((t_tick + jitter) * SR)
        tlen = int(0.045 * SR)
        if 0 <= idx and idx + tlen < n:
            tt = np.arange(tlen) / SR
            f_metal = 2650.0 if is_tick else 2380.0
            f_hi = 4350.0 if is_tick else 3920.0
            f_wood = 470.0 if is_tick else 415.0
            imp = (
                0.55 * np.sin(2.0 * np.pi * f_metal * tt) * np.exp(-tt * 310.0)
                + 0.28 * np.sin(2.0 * np.pi * f_hi * tt) * np.exp(-tt * 420.0)
                + 0.38 * np.sin(2.0 * np.pi * f_wood * tt) * np.exp(-tt * 145.0)
            )
            imp[:18] += rng.standard_normal(18) * np.linspace(0.28, 0.0, 18)
            # Subtle presence lift during workbench/point sweep (~10s) and warm Depth Drift finale (~26s),
            # dipping gently behind the Storm rumble (~20s)
            presence = (
                0.86
                + 0.28 * math.exp(-0.5 * ((t_tick - 9.8) / 3.6) ** 2)
                + 0.24 * math.exp(-0.5 * ((t_tick - 26.2) / 3.2) ** 2)
                - 0.14 * math.exp(-0.5 * ((t_tick - 20.5) / 2.0) ** 2)
            )
            gain = (0.070 if is_tick else 0.056) * presence
            ticks_l[idx : idx + tlen] += imp * gain * 0.62
            ticks_r[idx : idx + tlen] += imp * gain * 0.84
        t_tick += 0.50
        beat_idx += 1

    p_idx = 0
    t_pend = 0.62
    while t_pend < duration - 0.30:
        is_a = (p_idx % 2 == 0)
        idx = int(t_pend * SR)
        tlen = int(0.055 * SR)
        if 0 <= idx and idx + tlen < n:
            tt = np.arange(tlen) / SR
            f_w = 340.0 if is_a else 295.0
            f_m = 1480.0 if is_a else 1320.0
            imp = (
                0.65 * np.sin(2.0 * np.pi * f_w * tt) * np.exp(-tt * 110.0)
                + 0.25 * np.sin(2.0 * np.pi * f_m * tt) * np.exp(-tt * 230.0)
            )
            gain = 0.036 if is_a else 0.030
            ticks_l[idx : idx + tlen] += imp * gain * 0.78
            ticks_r[idx : idx + tlen] += imp * gain * 0.54
        t_pend += 1.00
        p_idx += 1

    ir_l, ir_r = make_room_ir(rng)
    ticks_wet_l = fft_convolve(ticks_l, ir_l)
    ticks_wet_r = fft_convolve(ticks_r, ir_r)

    # 6. Mix all stems
    mix_l = room_l + rain_body_l + rain_air_l + drops_l + neon_l + thunder_wet_l + ticks_wet_l
    mix_r = room_r + rain_body_r + rain_air_r + drops_r + neon_r + thunder_wet_r + ticks_wet_r

    # Remove DC offset
    mix_l -= np.mean(mix_l)
    mix_r -= np.mean(mix_r)

    # Gentle master high-cut to keep overall tone nocturnal and velvety
    mix_l = one_pole_lp(mix_l, 8600.0)
    mix_r = one_pole_lp(mix_r, 8600.0)

    # Smooth fade-in (0.70s) and closing fade-out (1.35s)
    fade_in = int(0.70 * SR)
    fade_out = int(1.35 * SR)
    win_in = 0.5 - 0.5 * np.cos(np.pi * np.arange(fade_in) / fade_in)
    win_out = 0.5 + 0.5 * np.cos(np.pi * np.arange(fade_out) / fade_out)
    mix_l[:fade_in] *= win_in
    mix_r[:fade_in] *= win_in
    mix_l[-fade_out:] *= win_out
    mix_r[-fade_out:] *= win_out

    return mix_l, mix_r


def soft_limit(left: np.ndarray, right: np.ndarray, ceiling_db: float = -2.2) -> tuple[np.ndarray, np.ndarray]:
    """Transparent soft-knee peak ceiling so thunder peaks stay cleanly below -1.5 dBFS."""
    ceil_lin = 10.0 ** (ceiling_db / 20.0)
    knee = ceil_lin * 0.75
    mag = np.maximum(np.abs(left), np.abs(right))
    over = np.maximum(mag - knee, 0.0)
    # Smooth tanh compression only above knee
    room = max(ceil_lin - knee, 1e-6)
    target_mag = np.where(mag > knee, knee + room * np.tanh(over / room), mag)
    gain = np.where(mag > 1e-9, target_mag / np.maximum(mag, 1e-9), 1.0)
    return left * gain, right * gain


def write_wav(path: str, left: np.ndarray, right: np.ndarray, sr: int = SR) -> None:
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    interleaved = np.empty(len(left) * 2, dtype=np.float64)
    interleaved[0::2] = np.clip(left, -0.99, 0.99)
    interleaved[1::2] = np.clip(right, -0.99, 0.99)
    pcm = np.round(interleaved * 32767.0).astype('<i2')
    with wave.open(path, 'wb') as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(sr)
        wf.writeframes(pcm.tobytes())


def measure_lufs(audio_path: str) -> tuple[float, float, float]:
    proc = subprocess.run(
        ['ffmpeg', '-hide_banner', '-nostats', '-i', audio_path, '-af', 'ebur128=peak=true', '-f', 'null', '-'],
        capture_output=True,
        text=True,
        check=True,
    )
    stderr = proc.stderr
    m_i = re.findall(r'I:\s*(-?[\d.]+)\s*LUFS', stderr)
    m_lra = re.findall(r'LRA:\s*(-?[\d.]+)\s*LU', stderr)
    m_tp = re.findall(r'Peak:\s*(-?[\d.]+)\s*dBFS', stderr)
    lufs = float(m_i[-1]) if m_i else -99.0
    lra = float(m_lra[-1]) if m_lra else 0.0
    tp = float(m_tp[-1]) if m_tp else -99.0
    return lufs, lra, tp


def main() -> None:
    ap = argparse.ArgumentParser(description='Synthesize 30.00s ESCAPEMENT 7-act theatrical workshop soundscape')
    ap.add_argument(
        '--out',
        default='/home/artem/.t3/projects/nbp-relight-lab/qa/escapement-ambient-30s.wav',
        help='Output WAV path',
    )
    ap.add_argument('--aac-out', default='', help='Optional AAC (.m4a) output path')
    ap.add_argument('--duration', type=float, default=DURATION)
    ap.add_argument('--target-lufs', type=float, default=-18.0)
    ap.add_argument('--max-tp', type=float, default=-2.0, help='Soft-limit ceiling (dBFS) to guarantee <= -1.5 dBFS')
    ap.add_argument('--seed', type=int, default=20260412)
    ap.add_argument('--neon-start', type=float, default=13.4)
    ap.add_argument('--neon-end', type=float, default=17.6)
    ap.add_argument('--storm-start', type=float, default=17.6)
    ap.add_argument('--storm-end', type=float, default=22.8)
    ap.add_argument('--thunder-strike1', type=float, default=19.85)
    ap.add_argument('--thunder-strike2', type=float, default=20.10)
    ap.add_argument('--thunder-sheet', type=float, default=22.40)
    args = ap.parse_args()

    left, right = synth_escapement_bed(
        duration=args.duration,
        seed=args.seed,
        neon_start=args.neon_start,
        neon_end=args.neon_end,
        storm_start=args.storm_start,
        storm_end=args.storm_end,
        thunder_strike1=args.thunder_strike1,
        thunder_strike2=args.thunder_strike2,
        thunder_sheet=args.thunder_sheet,
    )

    with tempfile.TemporaryDirectory() as td:
        tmp_wav = os.path.join(td, 'pass.wav')
        # Normalize raw mix to ~0.35 peak first for clean numeric range before measuring LUFS
        raw_peak = max(np.max(np.abs(left)), np.max(np.abs(right)), 1e-6)
        cur_l = left * (0.35 / raw_peak)
        cur_r = right * (0.35 / raw_peak)

        # Two-pass exact LUFS convergence with transparent peak ceiling
        for _ in range(3):
            write_wav(tmp_wav, cur_l, cur_r)
            cur_lufs, _, cur_tp = measure_lufs(tmp_wav)
            gain_db = args.target_lufs - cur_lufs
            gain_lin = 10.0 ** (gain_db / 20.0)
            cur_l = cur_l * gain_lin
            cur_r = cur_r * gain_lin
            cur_l, cur_r = soft_limit(cur_l, cur_r, ceiling_db=args.max_tp)
            if abs(gain_db) < 0.08 and cur_tp <= args.max_tp + 0.35:
                break

        write_wav(args.out, cur_l, cur_r)

    final_lufs, final_lra, final_tp = measure_lufs(args.out)
    print(f'Synthesized 30s theatrical ambient audio -> {args.out}')
    print(
        f'  Duration: {args.duration:.2f}s | 48000 Hz stereo | '
        f'Integrated: {final_lufs:.2f} LUFS | LRA: {final_lra:.1f} LU | True Peak: {final_tp:.2f} dBFS'
    )
    print(
        f'  Cue timings: Neon=[{args.neon_start:.2f}..{args.neon_end:.2f}s] | '
        f'Storm=[{args.storm_start:.2f}..{args.storm_end:.2f}s] | '
        f'Thunder={args.thunder_strike1:.2f}s, {args.thunder_strike2:.2f}s, sheet={args.thunder_sheet:.2f}s'
    )

    if args.aac_out:
        os.makedirs(os.path.dirname(os.path.abspath(args.aac_out)), exist_ok=True)
        subprocess.run(
            [
                'ffmpeg', '-y', '-loglevel', 'warning', '-i', args.out,
                '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2', args.aac_out,
            ],
            check=True,
        )
        aac_lufs, aac_lra, aac_tp = measure_lufs(args.aac_out)
        print(
            f'  AAC -> {args.aac_out} | Integrated: {aac_lufs:.2f} LUFS | '
            f'LRA: {aac_lra:.1f} LU | True Peak: {aac_tp:.2f} dBFS'
        )


if __name__ == '__main__':
    main()
