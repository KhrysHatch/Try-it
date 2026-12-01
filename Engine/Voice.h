// Voice.h — one sounding note. Three engines share the voice slot:
//   Analog : 3 band-limited VCOs + sub + noise -> ladder/SVF/formant -> VCA
//   FM     : 4-operator phase-modulation (DX-style) with per-operator envelopes
//   Organ  : 9 tonewheel drawbars with key click and percussion
// Voices always run at 2x the host sample rate (see HalfbandDecimator).
#pragma once
#include "DSP.h"
#include "Filters.h"
#include "Preset.h"

namespace syn {

// Analog-style ADSR: RC curves. The attack charges toward an over-target (1.3), so
// it is convex and arrives at full level with momentum — the "snap" of a real
// capacitor-based contour generator. Re-triggers start from the current level
// (no reset to zero => no clicks, and legato re-triggers feel analog).
struct Envelope {
    enum Stage : uint8_t { Idle, Attack, Decay, Sustain, Release };
    Stage stage = Idle;
    float level = 0.0f;
    float aC = 1, dC = 1, rC = 1, sus = 1;

    static float coef(float timeConstant, float rate) {
        if (timeConstant <= 1e-6f) return 1.0f;
        return 1.0f - std::exp(-1.0f / (timeConstant * rate));
    }
    // a: time to reach peak. d/r: time to (nearly) settle.
    void set(const EnvParams& p, float rate, float aScale = 1.0f, float rScale = 1.0f) {
        aC = coef(std::max(p.a * aScale, 0.0002f) / 1.466f, rate);
        dC = coef(std::max(p.d, 0.001f) / 4.6f, rate);
        rC = coef(std::max(p.r * rScale, 0.001f) / 6.9f, rate);
        sus = p.s;
    }
    void gateOn() { stage = Attack; }
    void gateOff() { if (stage != Idle) stage = Release; }
    void kill() { stage = Idle; level = 0.0f; }
    bool active() const { return stage != Idle; }

    inline float process() {
        switch (stage) {
            case Attack:
                level += aC * (1.3f - level);
                if (level >= 1.0f) { level = 1.0f; stage = Decay; }
                break;
            case Decay:
                level += dC * (sus - level);
                if (std::fabs(level - sus) < 1e-4f) { level = sus; stage = Sustain; }
                break;
            case Sustain:
                level = sus;
                break;
            case Release:
                level += rC * (0.0f - level);
                if (level < 1e-4f) { level = 0.0f; stage = Idle; }
                break;
            case Idle: break;
        }
        return level;
    }
    // advance n samples at once (for control-rate envelopes)
    inline float processN(int n) { float v = level; for (int i = 0; i < n; ++i) v = process(); return v; }
};

// Shared, per-part state the voices read (written only on the audio thread).
struct PartState {
    float pitchBend = 0.0f;   // -1..1
    float modWheel = 0.0f;    // 0..1
    float tone = 0.0f;        // macro -1..1
    float attackScale = 1.0f;
    float releaseScale = 1.0f;
};

class Voice {
public:
    static constexpr int kCtl = 8;  // control-rate block (oversampled samples)

    int note = -1;          // sounding MIDI note (after transpose)
    bool gate = false;      // key held
    bool sustained = false; // released while sustain pedal down
    uint32_t age = 0;       // allocation order

    void init(float rate, uint32_t seed) {
        fs = rate;
        rng = Rng(seed);
        // component tolerance: each voice is a slightly different "card"
        for (int i = 0; i < 3; ++i) tolCents[i] = rng.bipolar() * 1.2f;
        tolCutoff = 1.0f + rng.bipolar() * 0.04f;
        for (int i = 0; i < 3; ++i) { phase[i] = rng.unipolar(); driftState[i] = 0.0f; driftTarget[i] = 0.0f; }
        subPhase = rng.unipolar();
        lfoPhase = rng.unipolar();
        hpDC.setCutoff(8.0f, fs);
    }

    bool active() const {
        if (p == nullptr) return false;
        if (p->engine == EngineType::FM) {
            for (int i = 0; i < 4; ++i) if (isCarrier(i) && opEnv[i].active()) return true;
            return false;
        }
        return ampEnv.active();
    }

    float ampLevel() const { return ampEnv.level; }

    // Start (or re-target) a note. retrigger=false => legato: glide, no new envelopes.
    void start(const Preset* preset, const PartState* ps, int n, float velocity, float fromPitch,
               bool retrigger, bool doGlide, uint32_t ageStamp) {
        bool wasIdle = !active() || p != preset;
        p = preset; part = ps;
        note = n; gate = true; sustained = false; age = ageStamp;
        targetPitch = (float)n;
        if (wasIdle) {
            curPitch = doGlide ? fromPitch : targetPitch;
            ladder.reset(); svf.reset(); formant.reset();
            for (int i = 0; i < 4; ++i) { opEnv[i].kill(); opPhase[i] = 0.0f; }
            fbHist[0] = fbHist[1] = 0.0f;
            ampEnv.kill(); filtEnv.kill();
            lastCutoffF = -1.0f;
            hpDC.reset();
        } else if (!doGlide) {
            curPitch = targetPitch;
        }
        if (!retrigger && !wasIdle) {
            // legato: keep envelopes running, just glide to the new pitch
            vel = lerp(vel, velocity, 0.3f);
            return;
        }
        vel = velocity;
        setupEnvelopes();
        ampEnv.gateOn(); filtEnv.gateOn();
        pitchEnv = 1.0f;
        lfoDelayCounter = 0.0f;
        if (p->oscReset || wasIdle) {
            if (p->oscReset) { for (int i = 0; i < 3; ++i) phase[i] = 0.0f; subPhase = 0.0f; }
        }
        if (p->engine == EngineType::FM) {
            for (int i = 0; i < 4; ++i) { opEnv[i].gateOn(); }
            if (wasIdle) for (int i = 0; i < 4; ++i) opPhase[i] = 0.0f;
        }
        if (p->engine == EngineType::Organ) {
            clickEnv = 1.0f; percEnv = 1.0f; percPhase = 0.0f;
            if (wasIdle) for (int i = 0; i < 9; ++i) orgPhase[i] = rng.unipolar();  // free-running tonewheels
        }
        for (int i = 0; i < 3; ++i) uniCents[i] = rng.bipolar() * p->unisonSpread;
    }

    void release() {
        gate = false;
        ampEnv.gateOff(); filtEnv.gateOff();
        for (int i = 0; i < 4; ++i) opEnv[i].gateOff();
    }

    void kill() { ampEnv.kill(); filtEnv.kill(); for (int i = 0; i < 4; ++i) opEnv[i].kill(); note = -1; gate = false; }

    // Adds n oversampled samples into out.
    void render(float* out, int n) {
        if (!active()) return;
        switch (p->engine) {
            case EngineType::Analog: renderAnalog(out, n); break;
            case EngineType::FM: renderFM(out, n); break;
            case EngineType::Organ: renderOrgan(out, n); break;
        }
    }

private:
    const Preset* p = nullptr;
    const PartState* part = nullptr;
    float fs = 96000.0f;
    Rng rng;

    float vel = 1.0f;
    float curPitch = 60.0f, targetPitch = 60.0f;
    float pitchEnv = 0.0f;
    float lfoPhase = 0.0f, lfoDelayCounter = 0.0f;

    // analog
    float phase[3] = {0, 0, 0};
    float subPhase = 0.0f;
    float tolCents[3] = {0, 0, 0};
    float uniCents[3] = {0, 0, 0};
    float tolCutoff = 1.0f;
    float driftState[3], driftTarget[3];
    int driftCounter = 0;
    Envelope ampEnv, filtEnv;
    MoogLadder ladder;
    SVF svf;
    FormantFilter formant;
    float lastCutoffF = -1.0f;
    DCBlocker hpDC;

    // fm
    Envelope opEnv[4];
    float opPhase[4] = {0, 0, 0, 0};
    float fbHist[2] = {0, 0};

    // organ
    float orgPhase[9] = {0};
    float clickEnv = 0.0f, percEnv = 0.0f, percPhase = 0.0f, lastNoise = 0.0f;

    bool isCarrier(int i) const {
        switch (p->algorithm) {
            case kAlgPairs: return i == 0 || i == 2;
            default: return i == 0;
        }
    }

    float velCurve(float sens) const {
        // gentle exponential feel, `sens` 0 => ignores velocity
        float v = vel * vel * 0.6f + vel * 0.4f;
        return 1.0f - sens + sens * v;
    }

    void setupEnvelopes() {
        float aS = part->attackScale, rS = part->releaseScale;
        ampEnv.set(p->ampEnv, fs, aS, rS);
        filtEnv.set(p->filterEnv, fs / (float)kCtl, aS, rS);
        for (int i = 0; i < 4; ++i) opEnv[i].set(p->op[i].env, fs, aS, rS);
    }

    // Common control-rate pitch computation (glide, bend, vibrato, pitch env).
    float controlPitch(float& lfoOut) {
        const float ctlRate = fs / (float)kCtl;
        // glide: exponential (RC) approach in the pitch domain, like an analog lag
        if (p->glide > 0.0005f) {
            float c = 1.0f - std::exp(-1.0f / (p->glide * 0.33f * ctlRate));
            curPitch += (targetPitch - curPitch) * c;
        } else {
            curPitch = targetPitch;
        }
        // LFO (triangle-ish sine) with delayed fade-in for natural vibrato
        lfoPhase += p->lfoRate / ctlRate;
        if (lfoPhase >= 1.0f) lfoPhase -= 1.0f;
        float lfo = sineTable()(lfoPhase);
        lfoDelayCounter += 1.0f / ctlRate;
        float fade = p->lfoDelay > 0.0f ? clampf((lfoDelayCounter - p->lfoDelay) / (p->lfoDelay + 0.2f), 0.0f, 1.0f) : 1.0f;
        lfoOut = lfo;
        float vib = (p->vibrato * fade + p->wheelVibrato * part->modWheel) * lfo;
        // pitch envelope (808-style drop, or a "blip" on FM basses)
        float pe = 0.0f;
        if (p->pitchEnvAmt != 0.0f) {
            pitchEnv *= std::exp(-1.0f / (std::max(p->pitchEnvTime, 0.001f) * 0.25f * ctlRate));
            pe = p->pitchEnvAmt * pitchEnv;
        }
        return curPitch + part->pitchBend * p->bendRange + vib + pe;
    }

    void updateDrift() {
        // slow random wander per oscillator (band-limited random walk, ~0.3-2 Hz)
        if (--driftCounter <= 0) {
            driftCounter = 64;
            for (int i = 0; i < 3; ++i) driftTarget[i] = rng.bipolar();
        }
        const float a = 0.004f;
        for (int i = 0; i < 3; ++i) driftState[i] += a * (driftTarget[i] - driftState[i]);
    }

    // ---------------------------------------------------------------- ANALOG
    void renderAnalog(float* out, int n) {
        for (int base = 0; base < n; base += kCtl) {
            int m = std::min(kCtl, n - base);
            float lfo;
            float pitch = controlPitch(lfo);
            updateDrift();
            float tone = part->tone;

            float inc[3];
            for (int i = 0; i < 3; ++i) {
                float cents = p->osc[i].cents + tolCents[i] * (p->drift > 0 ? 1.0f : 0.25f) + p->drift * driftState[i] + uniCents[i];
                float hz = midiToHz(pitch + p->osc[i].semis + cents * 0.01f);
                inc[i] = clampf(hz / fs, 0.0f, 0.45f);
            }
            float subInc = clampf(midiToHz(pitch + 12.0f * (float)p->subOctave) / fs, 0.0f, 0.45f);

            // filter control
            float fe = filtEnv.process();  // filter env runs at control rate (set up with fs/kCtl)
            float oct = p->envAmt * fe * (0.55f + 0.45f * vel)
                      + p->velToFilter * (vel - 0.6f)
                      + p->keyTrack * (pitch - 60.0f) / 12.0f
                      + p->lfoToFilter * lfo
                      + tone * 2.5f;
            float cutoffHz = clampf(p->cutoff * tolCutoff * std::exp2(oct), 12.0f, fs * 0.42f);
            float fTarget = std::tan(kPi * cutoffHz / fs);
            if (lastCutoffF < 0.0f) lastCutoffF = fTarget;
            float fStart = lastCutoffF;
            lastCutoffF = fTarget;

            float r = p->reso * 4.4f;
            if (p->filter == kSVFLow || p->filter == kSVFBand) {
                svf.setG(fTarget, 2.0f - 1.97f * p->reso);
            } else if (p->filter == kFormant) {
                float v = p->vowel + p->vowelEnv * fe + p->vowelLfo * lfo + tone * 0.25f + part->modWheel * 0.5f;
                formant.setVowel(v, fs);
            }

            float pw[3];
            for (int i = 0; i < 3; ++i) pw[i] = clampf(p->osc[i].pw + p->pwm * lfo * 0.4f, 0.05f, 0.95f);

            const float drive = p->drive;
            const float comp = 1.0f + p->bassComp * r;
            float velAmp = velCurve(p->velToAmp);

            for (int j = 0; j < m; ++j) {
                float mix = 0.0f;
                for (int i = 0; i < 3; ++i) {
                    const OscParams& o = p->osc[i];
                    if (o.level <= 0.0f) continue;
                    float t = phase[i], dt = inc[i], v;
                    switch (o.wave) {
                        case kSaw: v = 2.0f * t - 1.0f - polyBlep(t, dt); break;
                        case kPulse: {
                            float t2 = t - pw[i]; if (t2 < 0.0f) t2 += 1.0f;
                            v = (t < pw[i] ? 1.0f : -1.0f) + polyBlep(t, dt) - polyBlep(t2, dt);
                            v += 2.0f * pw[i] - 1.0f;  // remove DC so width changes don't thump
                            break;
                        }
                        case kTriangle: {
                            float t2 = t + 0.5f; if (t2 >= 1.0f) t2 -= 1.0f;
                            v = 1.0f - 4.0f * std::fabs(t - 0.5f);
                            v += 4.0f * dt * (polyBlamp(t, dt) - polyBlamp(t2, dt));
                            break;
                        }
                        default: v = sineTable()(t); break;
                    }
                    mix += v * o.level;
                    t += dt; if (t >= 1.0f) t -= 1.0f;
                    phase[i] = t;
                }
                if (p->subLevel > 0.0f) {
                    float t = subPhase;
                    float t2 = t - 0.5f; if (t2 < 0.0f) t2 += 1.0f;
                    float v = (t < 0.5f ? 1.0f : -1.0f) + polyBlep(t, subInc) - polyBlep(t2, subInc);
                    mix += v * p->subLevel;
                    subPhase = t + subInc; if (subPhase >= 1.0f) subPhase -= 1.0f;
                }
                if (p->noise > 0.0f) mix += rng.bipolar() * p->noise;

                float x = mix * drive;
                float y;
                float f = fStart + (fTarget - fStart) * ((float)(j + 1) / (float)m);
                switch (p->filter) {
                    case kLadder24: y = ladder.process(x, f, r) * comp; break;
                    case kLadder12: ladder.process(x, f, r); y = ladder.y1 * comp; break;
                    case kSVFLow: svf.process(softClip(x * 0.7f) * 1.4f); y = svf.low; break;
                    case kSVFBand: svf.process(softClip(x * 0.7f) * 1.4f); y = svf.band * svf.k; break;
                    case kFormant: y = formant.process(x); break;
                    default: y = softClip(x * 0.5f) * 2.0f; break;
                }
                if (p->filter != kFilterOff && p->filter != kFormant) y /= std::max(drive, 0.35f) * 0.85f + 0.15f;
                float a = ampEnv.process();
                out[base + j] += y * a * velAmp * p->gain;
            }
        }
    }

    // ---------------------------------------------------------------- FM
    void renderFM(float* out, int n) {
        const SineTable& sn = sineTable();
        const float inv2pi = 1.0f / kTwoPi;
        float tone = part->tone;
        for (int base = 0; base < n; base += kCtl) {
            int m = std::min(kCtl, n - base);
            float lfo;
            float pitch = controlPitch(lfo);
            float baseHz = midiToHz(pitch);
            float inc[4], lvl[4];
            float octAbove = (pitch - 60.0f) / 12.0f;
            for (int i = 0; i < 4; ++i) {
                const FMOpParams& o = p->op[i];
                inc[i] = clampf((baseHz * o.ratio + o.detuneHz) / fs, 0.0f, 0.49f);
                float ks = std::max(0.0f, 1.0f - o.keyScale * std::max(0.0f, octAbove));
                float l = o.level * velCurve(o.velSens) * ks;
                if (!isCarrier(i)) l *= std::exp2(tone * 1.5f) * inv2pi;  // index -> phase cycles
                lvl[i] = l;
            }
            float fb = p->fmFeedback * inv2pi;
            for (int j = 0; j < m; ++j) {
                float e0 = opEnv[0].process(), e1 = opEnv[1].process();
                float e2 = opEnv[2].process(), e3 = opEnv[3].process();
                // op 4 with DX-style self-feedback (average of last two outputs)
                float raw3 = sn(opPhase[3] + fb * (fbHist[0] + fbHist[1]) * 0.5f) * e3;
                fbHist[1] = fbHist[0]; fbHist[0] = raw3;
                float o3 = raw3 * lvl[3];
                float y = 0.0f;
                switch (p->algorithm) {
                    case kAlgPairs: {
                        float o2 = sn(opPhase[2] + o3) * e2 * lvl[2];
                        float o1 = sn(opPhase[1]) * e1 * lvl[1];
                        float o0 = sn(opPhase[0] + o1) * e0 * lvl[0];
                        y = o0 + o2;
                        break;
                    }
                    case kAlgStack: {
                        float o2 = sn(opPhase[2] + o3) * e2 * lvl[2];
                        float o1 = sn(opPhase[1] + o2) * e1 * lvl[1];
                        y = sn(opPhase[0] + o1) * e0 * lvl[0];
                        break;
                    }
                    case kAlgBranch: {
                        float o2 = sn(opPhase[2]) * e2 * lvl[2];
                        float o1 = sn(opPhase[1] + o2) * e1 * lvl[1];
                        y = sn(opPhase[0] + o1 + o3) * e0 * lvl[0];
                        break;
                    }
                }
                for (int i = 0; i < 4; ++i) { opPhase[i] += inc[i]; if (opPhase[i] >= 1.0f) opPhase[i] -= 1.0f; }
                out[base + j] += y * p->gain;
            }
        }
        if (!active()) note = -1;
    }

    // ---------------------------------------------------------------- ORGAN
    void renderOrgan(float* out, int n) {
        static const float kRatio[9] = {0.5f, 1.5f, 1.0f, 2.0f, 3.0f, 4.0f, 5.0f, 6.0f, 8.0f};
        const SineTable& sn = sineTable();
        float tone = part->tone;
        for (int base = 0; base < n; base += kCtl) {
            int m = std::min(kCtl, n - base);
            float lfo;
            float pitch = controlPitch(lfo);
            float baseHz = midiToHz(pitch);
            float inc[9], amp[9];
            for (int i = 0; i < 9; ++i) {
                float hz = baseHz * kRatio[i];
                // tonewheel foldback: the highest wheels stop at ~5.9 kHz
                while (hz > 5920.0f) hz *= 0.5f;
                while (hz < 32.0f) hz *= 2.0f;  // lowest wheel
                inc[i] = hz / fs;
                float d = p->drawbars[i];
                float a = d <= 0.0f ? 0.0f : std::pow(10.0f, -3.0f * (8.0f - d) / 20.0f);
                if (i >= 3) a *= clampf(std::exp2(tone * 1.2f), 0.0f, 2.5f);
                amp[i] = a * 0.16f;
            }
            float percInc = clampf(baseHz * p->percHarmonic / fs, 0.0f, 0.45f);
            float percCoef = std::exp(-1.0f / (p->percDecay * 0.25f * fs));
            float clickCoef = std::exp(-1.0f / (0.0025f * fs));
            for (int j = 0; j < m; ++j) {
                float y = 0.0f;
                for (int i = 0; i < 9; ++i) {
                    if (amp[i] <= 0.0f) { orgPhase[i] += inc[i]; continue; }
                    y += sn(orgPhase[i]) * amp[i];
                    orgPhase[i] += inc[i]; if (orgPhase[i] >= 1.0f) orgPhase[i] -= 1.0f;
                }
                // percussion: harmonic sine with fast decay
                if (p->percussion > 0.0f && percEnv > 1e-4f) {
                    y += sn(percPhase) * percEnv * p->percussion * 0.35f;
                    percPhase += percInc; if (percPhase >= 1.0f) percPhase -= 1.0f;
                    percEnv *= percCoef;
                }
                // key click: contact bounce burst, high-passed noise
                if (clickEnv > 1e-4f) {
                    float nz = rng.bipolar();
                    y += (nz - lastNoise) * clickEnv * p->keyClick * 0.12f;  // differentiated = bright
                    lastNoise = nz;
                    clickEnv *= clickCoef;
                }
                float a = ampEnv.process();
                out[base + j] += y * a * p->gain;
            }
        }
    }
};

}  // namespace syn
