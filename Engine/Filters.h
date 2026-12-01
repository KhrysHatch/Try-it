// Filters.h — the voice filters.
//
// MoogLadder: a zero-delay-feedback model of the 4-pole transistor ladder in which
// EVERY stage carries its own tanh() non-linearity (the differential transistor
// pairs), plus a tanh at the input/feedback summing node. The non-linear system is
// solved once per sample by linearising each tanh around the current state
// ("cheap" ZDF method popularised by Teemu Voipio / mystran), which keeps the
// filter correctly tuned up to Nyquist, stable at any resonance, and able to
// self-oscillate cleanly — while still compressing, thickening and "growling" as
// you push level into it, exactly the way the hardware does.
#pragma once
#include "DSP.h"

namespace syn {

struct MoogLadder {
    float s[4] = {0, 0, 0, 0};
    float zi = 0.0f;
    float y1 = 0.0f;  // 2-pole tap, for the 12 dB mode

    void reset() { s[0] = s[1] = s[2] = s[3] = 0.0f; zi = 0.0f; y1 = 0.0f; }

    // tanh(x)/x — Padé approximation; well behaved for the signal levels we use.
    static inline float tanhXdX(float x) {
        float a = x * x;
        return ((a + 105.0f) * a + 945.0f) / ((15.0f * a + 420.0f) * a + 945.0f);
    }

    // f = tan(pi*fc/fs); r = feedback gain (0..~4.4; ~4 = self-oscillation).
    inline float process(float in, float f, float r) {
        // half-sample delayed input for evaluating the non-linearities
        float ih = 0.5f * (in + zi);
        zi = in;

        float t0 = tanhXdX(ih - r * s[3]);
        float t1 = tanhXdX(s[0]);
        float t2 = tanhXdX(s[1]);
        float t3 = tanhXdX(s[2]);
        float t4 = tanhXdX(s[3]);

        float g0 = 1.0f / (1.0f + f * t1), g1 = 1.0f / (1.0f + f * t2);
        float g2 = 1.0f / (1.0f + f * t3), g3 = 1.0f / (1.0f + f * t4);

        float f3 = f * t3 * g3, f2 = f * t2 * g2 * f3, f1 = f * t1 * g1 * f2, f0 = f * t0 * g0 * f1;

        float y3 = (g3 * s[3] + f3 * g2 * s[2] + f2 * g1 * s[1] + f1 * g0 * s[0] + f0 * in) / (1.0f + r * f0);

        float xx = t0 * (in - r * y3);
        float y0 = t1 * g0 * (s[0] + f * xx);
        float yb = t2 * g1 * (s[1] + f * y0);
        float y2 = t3 * g2 * (s[2] + f * yb);

        s[0] += 2.0f * f * (xx - y0);
        s[1] += 2.0f * f * (y0 - yb);
        s[2] += 2.0f * f * (yb - y2);
        s[3] += 2.0f * f * (y2 - t4 * y3);

        y1 = yb;
        return y3;
    }
};

// Formant filter: three parallel band-passes tuned to vowel formants. Used for the
// choir and the talk-box style lead. `vowel` morphs U -> O -> A -> E -> I (0..1).
struct FormantFilter {
    SVF bp[3];
    float gain[3] = {1, 0.5f, 0.2f};

    // F1, F2, F3 (Hz) and relative amplitudes, roughly an adult voice.
    static constexpr float kTable[5][6] = {
        {325, 700, 2530, 1.00f, 0.32f, 0.10f},   // U
        {450, 800, 2830, 1.00f, 0.50f, 0.13f},   // O
        {800, 1150, 2900, 1.00f, 0.60f, 0.18f},  // A
        {400, 1900, 2600, 1.00f, 0.42f, 0.20f},  // E
        {290, 2200, 3000, 1.00f, 0.25f, 0.20f},  // I
    };

    void reset() { for (auto& b : bp) b.reset(); }

    void setVowel(float vowel, float fs, float shift = 1.0f) {
        float x = clampf(vowel, 0.0f, 1.0f) * 4.0f;
        int i = std::min((int)x, 3);
        float t = x - (float)i;
        for (int k = 0; k < 3; ++k) {
            float f = lerp(kTable[i][k], kTable[i + 1][k], t) * shift;
            float a = lerp(kTable[i][k + 3], kTable[i + 1][k + 3], t);
            // bandwidths: ~80 Hz on F1 growing to ~150 Hz on F3
            float bw = 60.0f + 0.04f * f;
            bp[k].set(f, f / bw, fs);
            gain[k] = a;
        }
    }
    inline float process(float x) {
        float y = 0.0f;
        // SVF band output peaks at Q; multiply by k (=1/Q) for unity gain at each formant
        for (int k = 0; k < 3; ++k) { bp[k].process(x); y += bp[k].band * bp[k].k * gain[k]; }
        return y * 2.2f;
    }
};

}  // namespace syn
