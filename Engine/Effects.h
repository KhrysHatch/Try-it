// Effects.h — per-layer modulation effects and the shared reverb. Host rate.
#pragma once
#include "DSP.h"
#include "Preset.h"

namespace syn {

// Juno-60/106 style BBD chorus: one delay line, triangle LFO, the two outputs read
// it with opposite LFO polarity => wide stereo from a mono voice bus. The wet path
// is low-passed like a bucket-brigade line. Mode I ~0.5 Hz, II ~0.83 Hz, I+II fast
// shallow "vibrato-ish" mode.
// Ensemble mode: string-machine triple chorus (three taps, 120° apart, each with a
// slow + fast LFO sum) — the classic "Solina" shimmer.
struct ModFX {
    DelayLine<4096> dl;
    OnePoleLP wetLP;
    float fs = 48000.0f;
    float ph1 = 0.0f, ph2 = 0.0f;
    ChorusMode mode = kChorusOff;
    float mix = 0.5f;

    void init(float rate) { fs = rate; wetLP.setCutoff(9000.0f, fs); dl.reset(); }
    void reset() { dl.reset(); wetLP.reset(); }

    static inline float tri(float ph) { return 4.0f * std::fabs(ph - 0.5f) - 1.0f; }

    void process(const float* in, float* L, float* R, int n) {
        if (mode == kChorusOff || mode == kLeslie) {
            for (int i = 0; i < n; ++i) { L[i] = in[i]; R[i] = in[i]; }
            return;
        }
        const float ms = fs * 0.001f;
        if (mode == kEnsemble) {
            const float r1 = 0.62f / fs, r2 = 5.9f / fs;
            for (int i = 0; i < n; ++i) {
                dl.push(in[i]);
                ph1 += r1; if (ph1 >= 1.0f) ph1 -= 1.0f;
                ph2 += r2; if (ph2 >= 1.0f) ph2 -= 1.0f;
                float t[3];
                for (int k = 0; k < 3; ++k) {
                    float o = (float)k / 3.0f;
                    float a = ph1 + o; if (a >= 1.0f) a -= 1.0f;
                    float b = ph2 + o; if (b >= 1.0f) b -= 1.0f;
                    float d = (6.0f + 2.2f * sineTable()(a) + 0.35f * sineTable()(b)) * ms;
                    t[k] = dl.read(d);
                }
                float wetL = (t[0] + 0.6f * t[1] + 0.3f * t[2]) * 0.55f;
                float wetR = (t[2] + 0.6f * t[1] + 0.3f * t[0]) * 0.55f;
                L[i] = in[i] * (1.0f - mix) + wetL * mix * 1.4f;
                R[i] = in[i] * (1.0f - mix) + wetR * mix * 1.4f;
            }
            return;
        }
        float rate = mode == kChorusI ? 0.513f : (mode == kChorusII ? 0.863f : 9.75f);
        float depth = mode == kChorusI_II ? 0.35f : 1.85f;
        float center = mode == kChorusI_II ? 3.3f : 3.5f;
        for (int i = 0; i < n; ++i) {
            dl.push(in[i]);
            ph1 += rate / fs; if (ph1 >= 1.0f) ph1 -= 1.0f;
            float m = tri(ph1);
            float a = dl.read((center + depth * m) * ms);
            float b = dl.read((center - depth * m) * ms);
            // BBD darkening is applied to the difference so L/R stay balanced
            float w = wetLP.process(0.5f * (a + b));
            float side = 0.5f * (a - b);
            float wetL = w + side, wetR = w - side;
            L[i] = in[i] * (1.0f - 0.5f * mix) + wetL * mix;
            R[i] = in[i] * (1.0f - 0.5f * mix) + wetR * mix;
        }
    }
};

// Leslie 122/147 rotary speaker. The mono organ is split at 800 Hz:
//   horn (treble): rotating => Doppler pitch shift (modulated delay) + amplitude
//                  change from its directivity, two virtual mics for stereo.
//   drum (bass):   rotating baffle => mostly amplitude/timbre modulation.
// The two rotors have different inertia: the horn spins up in ~1 s, the heavy drum
// takes several seconds — that lag when you flip slow<->fast is what makes it sound
// real. Mod wheel > 50% = fast ("tremolo"), otherwise slow ("chorale").
struct Leslie {
    DelayLine<2048> hornL, hornR;
    SVF xover;
    float fs = 48000.0f;
    float hornPh = 0.0f, drumPh = 0.0f;
    float hornHz = 0.8f, drumHz = 0.66f;
    bool fast = false;

    void init(float rate) { fs = rate; xover.set(800.0f, 0.707f, fs); }
    void reset() { hornL.reset(); hornR.reset(); xover.reset(); }

    void process(const float* in, float* L, float* R, int n) {
        const float hornTarget = fast ? 6.75f : 0.83f;
        const float drumTarget = fast ? 5.9f : 0.67f;
        const float hornA = 1.0f - std::exp(-1.0f / (0.55f * fs));
        const float drumA = 1.0f - std::exp(-1.0f / (2.8f * fs));
        const float ms = fs * 0.001f;
        const SineTable& sn = sineTable();
        for (int i = 0; i < n; ++i) {
            hornHz += (hornTarget - hornHz) * hornA;
            drumHz += (drumTarget - drumHz) * drumA;
            hornPh += hornHz / fs; if (hornPh >= 1.0f) hornPh -= 1.0f;
            drumPh += drumHz / fs; if (drumPh >= 1.0f) drumPh -= 1.0f;

            xover.process(in[i]);
            float lo = xover.low, hi = in[i] - xover.low;

            hornL.push(hi); hornR.push(hi);
            float sL = sn(hornPh), sR = sn(hornPh + 0.25f);
            float cL = sn(hornPh + 0.25f), cR = sn(hornPh + 0.5f);
            // ~0.4 ms of Doppler swing (horn radius / speed of sound)
            float hl = hornL.read((1.2f + 0.42f * sL) * ms) * (0.62f + 0.38f * cL);
            float hr = hornR.read((1.2f + 0.42f * sR) * ms) * (0.62f + 0.38f * cR);

            float dL = lo * (0.78f + 0.22f * sn(drumPh));
            float dR = lo * (0.78f + 0.22f * sn(drumPh + 0.3f));
            L[i] = (hl + dL) * 1.1f;
            R[i] = (hr + dR) * 1.1f;
        }
    }
};

// Shared reverb: 8-line feedback delay network with a Householder mix matrix,
// per-line damping, input diffusion and a 180 Hz high-pass on the send so bass
// layers never turn the room to mud (standard mixing practice for gospel/R&B).
struct Reverb {
    static constexpr int kLines = 8;
    DelayLine<8192> line[kLines];
    DelayLine<4096> pre;
    DelayLine<1024> ap[4];
    float apLen[4];
    float len[kLines], g[kLines];
    OnePoleLP damp[kLines];
    float hpZ = 0.0f, hpA = 0.0f;
    float fs = 48000.0f;
    float lfo = 0.0f;
    float decay = 2.4f;

    void init(float rate) {
        fs = rate;
        const float ms[kLines] = {31.7f, 37.9f, 41.3f, 47.9f, 53.1f, 59.3f, 67.1f, 73.7f};
        for (int i = 0; i < kLines; ++i) {
            len[i] = ms[i] * 0.001f * fs * 1.15f;
            damp[i].setCutoff(6500.0f, fs);
        }
        const float apms[4] = {4.77f, 3.59f, 2.73f, 1.73f};
        for (int i = 0; i < 4; ++i) apLen[i] = apms[i] * 0.001f * fs;
        hpA = 1.0f - std::exp(-kTwoPi * 180.0f / fs);
        setDecay(decay);
    }
    void clear() {
        for (auto& l : line) l.reset();
        pre.reset();
        for (auto& a : ap) a.reset();
        for (auto& d : damp) d.reset();
        hpZ = 0.0f; lfo = 0.0f;
    }
    void setDecay(float rt60) {
        decay = rt60;
        for (int i = 0; i < kLines; ++i) g[i] = std::pow(10.0f, -3.0f * len[i] / (rt60 * fs));
    }

    void process(const float* inL, const float* inR, float* outL, float* outR, int n) {
        for (int s = 0; s < n; ++s) {
            float x = 0.5f * (inL[s] + inR[s]);
            hpZ += hpA * (x - hpZ);
            x -= hpZ;
            pre.push(x);
            x = pre.tap((int)(0.018f * fs));
            for (int k = 0; k < 4; ++k) {  // Schroeder allpass diffusers
                float d = ap[k].tap((int)apLen[k]);
                float v = x + 0.62f * d;
                ap[k].push(v);
                x = d - 0.62f * v;
            }
            lfo += 0.37f / fs; if (lfo >= 1.0f) lfo -= 1.0f;
            float mod = sineTable()(lfo) * 0.0012f * fs;  // gentle chorus in the tail
            float y[kLines], sum = 0.0f;
            for (int i = 0; i < kLines; ++i) {
                float d = len[i] + ((i & 1) ? mod : -mod) * (i < 2 ? 1.0f : 0.0f);
                y[i] = damp[i].process(line[i].read(d)) * g[i];
                sum += y[i];
            }
            sum *= 2.0f / kLines;
            float l = 0.0f, r = 0.0f;
            for (int i = 0; i < kLines; ++i) {
                float fbv = y[i] - sum + ((i & 1) ? -x : x) * 0.5f;
                line[i].push(fbv);
                if (i & 1) r += y[i]; else l += y[i];
            }
            outL[s] += l * 0.42f;
            outR[s] += r * 0.42f;
        }
    }
};

}  // namespace syn
