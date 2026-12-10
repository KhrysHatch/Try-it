// tune_signals.h — synthetic test voices and measurement helpers for the pitch
// corrector tests and demo renderer (desktop only).
#pragma once
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <algorithm>
#include <cstring>
#include <functional>
#include <random>
#include <string>
#include <vector>

namespace sig {

constexpr double kPi = 3.14159265358979323846;

inline double midiToHz(double m) { return 440.0 * std::pow(2.0, (m - 69) / 12.0); }
inline double hzToMidi(double f) { return 69 + 12 * std::log2(f / 440.0); }

/// Vowel-like spectral envelope (three formants of "ah"), independent of pitch, so a
/// formant-preserving shifter should leave it where it is.
inline double vowelEnvelope(double f) {
    auto peak = [](double f, double fc, double bw, double g) { double x = (f - fc) / bw; return g / (1 + x * x); };
    return peak(f, 730, 90, 1.0) + peak(f, 1090, 110, 0.6) + peak(f, 2440, 160, 0.25) + 0.02;
}

/// Additive "voice": harmonics weighted by the vowel envelope, following a pitch contour
/// given as a MIDI note per sample time. Amplitude envelope with soft attack/release.
inline std::vector<float> voice(double sr, double seconds, const std::function<double(double)>& note,
                                double amp = 0.3, double breath = 0.0, uint32_t seed = 1) {
    const int n = int(sr * seconds);
    std::vector<float> out(n);
    std::mt19937 rng(seed);
    std::normal_distribution<double> g(0, 1);
    double phase = 0;
    for (int i = 0; i < n; ++i) {
        const double t = i / sr;
        const double f0 = midiToHz(note(t));
        phase += f0 / sr;
        phase -= std::floor(phase);
        double s = 0;
        for (int k = 1; k * f0 < std::min(8000.0, sr * 0.45); ++k)
            s += vowelEnvelope(k * f0) * std::sin(2 * kPi * k * phase) / std::sqrt(double(k));
        const double env = std::min(1.0, t / 0.02) * std::min(1.0, (seconds - t) / 0.03);
        out[i] = float(amp * env * (s * 0.35 + breath * g(rng)));
    }
    return out;
}

/// Pitch by normalised autocorrelation (independent of the plug-in's YIN), in Hz.
inline double measurePitch(const std::vector<float>& x, size_t start, size_t len, double sr,
                           double fmin = 60, double fmax = 1200, double* clarity = nullptr) {
    if (start + len + size_t(sr / fmin) + 2 > x.size()) { if (clarity) *clarity = 0; return 0; }
    const int lo = int(sr / fmax), hi = int(sr / fmin) + 1;
    std::vector<double> r(hi + 2, 0);
    double best = -1; int bt = -1;
    double e0 = 0; for (size_t i = 0; i < len; ++i) e0 += double(x[start + i]) * x[start + i];
    for (int t = lo; t <= hi + 1; ++t) {
        double c = 0, e1 = 0;
        for (size_t i = 0; i < len; ++i) { c += double(x[start + i]) * x[start + i + t]; e1 += double(x[start + i + t]) * x[start + i + t]; }
        r[t] = c / std::sqrt(e0 * e1 + 1e-20);
    }
    // First peak that comes within 7% of the global maximum (avoids sub-octave picks).
    double gmax = -1; for (int t = lo; t <= hi; ++t) gmax = std::max(gmax, r[t]);
    for (int t = lo + 1; t <= hi; ++t)
        if (r[t] >= r[t - 1] && r[t] >= r[t + 1] && r[t] > 0.93 * gmax) { bt = t; best = r[t]; break; }
    if (bt < 0) { if (clarity) *clarity = 0; return 0; }
    double a = r[bt - 1], b = r[bt], c = r[bt + 1], den = a - 2 * b + c, tt = bt;
    if (std::fabs(den) > 1e-12) tt += 0.5 * (a - c) / den;
    if (clarity) *clarity = best;
    return sr / tt;
}

/// Spectral centroid (Hz) of a Hann-windowed stretch, by direct DFT up to 5 kHz.
inline double centroid(const std::vector<float>& x, size_t start, size_t len, double sr) {
    double num = 0, den = 0;
    for (double f = 50; f < 5000; f += 10) {
        double re = 0, im = 0;
        for (size_t i = 0; i < len; ++i) {
            const double w = 0.5 - 0.5 * std::cos(2 * kPi * i / (len - 1));
            const double ph = 2 * kPi * f * i / sr;
            re += w * x[start + i] * std::cos(ph); im -= w * x[start + i] * std::sin(ph);
        }
        const double m = re * re + im * im;
        num += f * m; den += m;
    }
    return den > 0 ? num / den : 0;
}

inline double rms(const std::vector<float>& x, size_t start, size_t len) {
    double s = 0; for (size_t i = start; i < start + len && i < x.size(); ++i) s += double(x[i]) * x[i];
    return std::sqrt(s / double(len));
}

// ---------------------------------------------------------------- WAV I/O
inline void writeWav(const std::string& path, const std::vector<std::vector<float>>& ch, int sr) {
    FILE* f = std::fopen(path.c_str(), "wb");
    if (!f) { std::perror(path.c_str()); return; }
    const uint16_t nch = uint16_t(ch.size()), bits = 24, ba = uint16_t(nch * 3), pcm = 1;
    const uint32_t n = uint32_t(ch[0].size()), data = n * ba, riff = 36 + data, fmtLen = 16, rate = uint32_t(sr), br = rate * ba;
    std::fwrite("RIFF", 1, 4, f); std::fwrite(&riff, 4, 1, f); std::fwrite("WAVEfmt ", 1, 8, f);
    std::fwrite(&fmtLen, 4, 1, f); std::fwrite(&pcm, 2, 1, f); std::fwrite(&nch, 2, 1, f);
    std::fwrite(&rate, 4, 1, f); std::fwrite(&br, 4, 1, f); std::fwrite(&ba, 2, 1, f); std::fwrite(&bits, 2, 1, f);
    std::fwrite("data", 1, 4, f); std::fwrite(&data, 4, 1, f);
    for (uint32_t i = 0; i < n; ++i)
        for (auto& c : ch) {
            const int32_t v = int32_t(std::lround(std::fmax(-1.0, std::fmin(1.0, c[i])) * 8388607.0));
            const uint8_t b[3] = {uint8_t(v), uint8_t(v >> 8), uint8_t(v >> 16)};
            std::fwrite(b, 1, 3, f);
        }
    std::fclose(f);
}

/// Reads 16/24/32-bit PCM or 32-bit float WAV. Returns false on anything else.
inline bool rd(void* p, size_t n, FILE* f) { return std::fread(p, 1, n, f) == n; }

inline bool readWav(const std::string& path, std::vector<std::vector<float>>& ch, int& sr) {
    FILE* f = std::fopen(path.c_str(), "rb");
    if (!f) return false;
    char id[4]; uint32_t size;
    if (!rd(id, 4, f) || std::string(id, 4) != "RIFF") { std::fclose(f); return false; }
    if (!rd(&size, 4, f) || !rd(id, 4, f)) { std::fclose(f); return false; }
    uint16_t fmt = 0, nch = 0, bits = 0; uint32_t rate = 0;
    bool ok = false;
    while (rd(id, 4, f) && rd(&size, 4, f)) {
        const std::string tag(id, 4);
        if (tag == "fmt ") {
            std::vector<uint8_t> b(std::max<uint32_t>(size, 16));
            if (!rd(b.data(), size, f)) break;
            fmt = uint16_t(b[0] | b[1] << 8); nch = uint16_t(b[2] | b[3] << 8);
            rate = uint32_t(b[4] | b[5] << 8 | b[6] << 16 | b[7] << 24); bits = uint16_t(b[14] | b[15] << 8);
            if (fmt == 0xFFFE && size >= 26) fmt = uint16_t(b[24] | b[25] << 8);  // WAVE_FORMAT_EXTENSIBLE
        } else if (tag == "data" && nch) {
            const int bps = bits / 8;
            const size_t frames = size / (bps * nch);
            ch.assign(nch, std::vector<float>(frames));
            std::vector<uint8_t> raw(size);
            if (!rd(raw.data(), size, f)) break;
            for (size_t i = 0; i < frames; ++i)
                for (int c = 0; c < nch; ++c) {
                    const uint8_t* p = &raw[(i * nch + c) * bps];
                    float v = 0;
                    if (fmt == 3 && bits == 32) std::memcpy(&v, p, 4);
                    else if (bits == 16) v = int16_t(p[0] | p[1] << 8) / 32768.f;
                    else if (bits == 24) v = float(int32_t(uint32_t(p[0]) << 8 | uint32_t(p[1]) << 16 | uint32_t(p[2]) << 24) >> 8) / 8388608.f;
                    else if (bits == 32) v = float(int32_t(p[0] | p[1] << 8 | p[2] << 16 | uint32_t(p[3]) << 24) / 2147483648.0);
                    ch[c][i] = v;
                }
            ok = true;
            break;
        } else {
            std::fseek(f, long(size + (size & 1)), SEEK_CUR);
        }
    }
    std::fclose(f);
    sr = int(rate);
    return ok && (fmt == 1 || fmt == 3);
}

}  // namespace sig
