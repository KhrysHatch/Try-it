// DSP.h — small, allocation-free building blocks shared by the synth engine.
// Everything here is real-time safe: no locks, no heap, no exceptions.
#pragma once
#include <cmath>
#include <cstdint>
#include <cstring>
#include <algorithm>

namespace syn {

constexpr float kPi = 3.14159265358979f;
constexpr float kTwoPi = 6.28318530717959f;

inline float clampf(float x, float lo, float hi) { return x < lo ? lo : (x > hi ? hi : x); }
inline float lerp(float a, float b, float t) { return a + (b - a) * t; }
inline float midiToHz(float n) { return 440.0f * std::exp2((n - 69.0f) * (1.0f / 12.0f)); }
inline float dbToGain(float db) { return std::pow(10.0f, db * 0.05f); }

// Smooth saturator (rational tanh approximation, exact-ish for |x|<3, hard limits beyond).
inline float softClip(float x) {
    if (x > 3.0f) return 1.0f;
    if (x < -3.0f) return -1.0f;
    float x2 = x * x;
    return x * (27.0f + x2) / (27.0f + 9.0f * x2);
}

// Asymmetric "tube/transformer" style saturation: adds 2nd harmonic (warmth) as well
// as 3rd. A DC blocker must follow it.
inline float warmSat(float x, float amount) {
    if (amount <= 0.0f) return x;
    float d = 1.0f + amount * 4.0f;
    float y = softClip(x * d + 0.15f * amount * x * x);
    return y / softClip(d); // keep small-signal gain roughly constant
}

// Fast PRNG (xorshift32). Deterministic per instance, no global state.
struct Rng {
    uint32_t s = 0x9E3779B9u;
    explicit Rng(uint32_t seed = 0x9E3779B9u) : s(seed ? seed : 1u) {}
    inline uint32_t next() { s ^= s << 13; s ^= s >> 17; s ^= s << 5; return s; }
    inline float bipolar() { return (float)(int32_t)next() * (1.0f / 2147483648.0f); }
    inline float unipolar() { return (float)(next() >> 8) * (1.0f / 16777216.0f); }
};

// ---- band-limited step / ramp residuals (2-sample polynomial approximations) ----
// t = phase in [0,1), dt = phase increment per sample.
inline float polyBlep(float t, float dt) {
    if (t < dt) { t /= dt; return t + t - t * t - 1.0f; }
    if (t > 1.0f - dt) { t = (t - 1.0f) / dt; return t * t + t + t + 1.0f; }
    return 0.0f;
}
inline float polyBlamp(float t, float dt) {
    if (t < dt) { t = t / dt - 1.0f; return -(1.0f / 3.0f) * t * t * t; }
    if (t > 1.0f - dt) { t = (t - 1.0f) / dt + 1.0f; return (1.0f / 3.0f) * t * t * t; }
    return 0.0f;
}

// ---- sine lookup (used heavily by FM + organ engines) ----
struct SineTable {
    static constexpr int N = 4096;
    float t[N + 1];
    SineTable() { for (int i = 0; i <= N; ++i) t[i] = std::sin(kTwoPi * (float)i / (float)N); }
    // phase in cycles (any real value)
    inline float operator()(float phase) const {
        phase -= std::floor(phase);
        float idx = phase * (float)N;
        int i = (int)idx;
        if (i >= N) i = N - 1;
        float f = idx - (float)i;
        return t[i] + (t[i + 1] - t[i]) * f;
    }
};
const SineTable& sineTable();

// ---- one-pole helpers ----
struct OnePoleLP {
    float a = 1.0f, z = 0.0f;
    void setCutoff(float hz, float fs) { a = 1.0f - std::exp(-kTwoPi * hz / fs); }
    inline float process(float x) { z += a * (x - z); return z; }
    void reset(float v = 0.0f) { z = v; }
};

struct DCBlocker {
    float r = 0.9995f, x1 = 0.0f, y1 = 0.0f;
    void setCutoff(float hz, float fs) { r = 1.0f - kTwoPi * hz / fs; }
    inline float process(float x) { float y = x - x1 + r * y1; x1 = x; y1 = y; return y; }
    void reset() { x1 = y1 = 0.0f; }
};

// ---- Zero-delay-feedback state variable filter (Simper / Cytomic topology) ----
// Used for the 2-pole "OTA" (SEM/Oberheim-style) filter, formants and crossovers.
struct SVF {
    float g = 0.1f, k = 1.4f, a1 = 0, a2 = 0, a3 = 0;
    float ic1 = 0.0f, ic2 = 0.0f;
    float low = 0, band = 0, high = 0;
    inline void setG(float gIn, float kIn) {
        g = gIn; k = kIn;
        a1 = 1.0f / (1.0f + g * (g + k)); a2 = g * a1; a3 = g * a2;
    }
    void set(float hz, float q, float fs) {
        float w = clampf(hz, 5.0f, fs * 0.49f);
        setG(std::tan(kPi * w / fs), 1.0f / std::max(q, 0.05f));
    }
    inline void process(float v0) {
        float v3 = v0 - ic2;
        float v1 = a1 * ic1 + a2 * v3;
        float v2 = ic2 + a2 * ic1 + a3 * v3;
        ic1 = 2.0f * v1 - ic1;
        ic2 = 2.0f * v2 - ic2;
        low = v2; band = v1; high = v0 - k * v1 - v2;
    }
    void reset() { ic1 = ic2 = 0.0f; }
};

// ---- Half-band FIR decimator (2x -> 1x). The synth voices run at twice the host
// rate so oscillator edges, filter non-linearities, FM and saturation all have
// headroom before anything folds back below Nyquist. ----
struct HalfbandDecimator {
    static constexpr int kTaps = 63;           // odd, linear phase
    static constexpr int kCenter = kTaps / 2;  // 31
    static constexpr int kBuf = 128;           // power of two ring, mirrored
    float h[kTaps];
    float buf[kBuf * 2];
    int pos = 0;

    HalfbandDecimator() {
        // Kaiser-windowed sinc with cutoff at fs/4 (the host Nyquist), beta ~ 8.
        auto i0 = [](double x) {
            double sum = 1.0, term = 1.0;
            for (int k = 1; k < 40; ++k) { term *= (x / (2.0 * k)) * (x / (2.0 * k)); sum += term; }
            return sum;
        };
        const double beta = 8.0;
        const double denom = i0(beta);
        for (int n = 0; n < kTaps; ++n) {
            int m = n - kCenter;
            double sinc = (m == 0) ? 0.5 : std::sin(M_PI * m * 0.5) / (M_PI * m);
            double r = (double)m / (double)kCenter;
            double w = i0(beta * std::sqrt(std::max(0.0, 1.0 - r * r))) / denom;
            h[n] = (float)(sinc * w);
        }
        // exact half-band structure
        for (int n = 0; n < kTaps; ++n) { int m = n - kCenter; if (m != 0 && (m % 2) == 0) h[n] = 0.0f; }
        double s = 0; for (int n = 0; n < kTaps; ++n) s += h[n];
        for (int n = 0; n < kTaps; ++n) h[n] = (float)(h[n] / s);
        reset();
    }
    void reset() { std::memset(buf, 0, sizeof(buf)); pos = 0; }

    // in: 2*n samples at the oversampled rate. out: n samples.
    void process(const float* in, float* out, int n) {
        for (int i = 0; i < n; ++i) {
            for (int j = 0; j < 2; ++j) {
                pos = (pos + 1) & (kBuf - 1);
                float v = in[2 * i + j];
                buf[pos] = v; buf[pos + kBuf] = v;
            }
            // newest sample at buf[pos + kBuf], oldest needed at pos + kBuf - (kTaps-1)
            const float* x = &buf[pos + kBuf - (kTaps - 1)];
            float acc = h[kCenter] * x[kCenter];
            for (int k = 1; k <= kCenter; k += 2)
                acc += h[kCenter + k] * (x[kCenter + k] + x[kCenter - k]);
            out[i] = acc;
        }
    }
};

// Fractional delay line with linear interpolation (host rate effects).
template <int N>  // N must be a power of two
struct DelayLine {
    float buf[N];
    int w = 0;
    DelayLine() { std::memset(buf, 0, sizeof(buf)); }
    void reset() { std::memset(buf, 0, sizeof(buf)); w = 0; }
    inline void push(float x) { w = (w + 1) & (N - 1); buf[w] = x; }
    inline float read(float delaySamples) const {
        float d = clampf(delaySamples, 1.0f, (float)(N - 3));
        int di = (int)d;
        float f = d - (float)di;
        float a = buf[(w - di) & (N - 1)];
        float b = buf[(w - di - 1) & (N - 1)];
        return a + (b - a) * f;
    }
    inline float tap(int d) const { return buf[(w - d) & (N - 1)]; }
};

}  // namespace syn
