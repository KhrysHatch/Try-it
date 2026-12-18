// PitchTune.cpp — real-time vocal pitch correction. See PitchTune.h for the API.
//
// How it works
// ------------
// 1. Analysis. The input is summed to mono, high-passed, and every 5 ms the YIN pitch
//    detector (computed with an FFT, so low voices stay cheap) estimates the period of
//    the last 2 * (longest period) samples, with parabolic interpolation for
//    sub-sample accuracy. Voicing uses hysteresis so notes don't flicker on and off.
// 2. Correction. The detected pitch becomes a fractional MIDI note. The nearest allowed
//    note (key/scale minus removed notes, or the held MIDI notes) is the target, with
//    hysteresis. The correction moves toward the target with a one-pole glide whose
//    time constant is the retune speed (slower on sustained notes when Humanize is up;
//    Flex-Tune fades correction out for notes far from the target). The singer's own
//    vibrato can be scaled, and synthetic vibrato added.
// 3. Synthesis. TD-PSOLA: pitch marks are placed one period apart on waveform peaks of
//    the input; two-period Hann-windowed grains around them are overlap-added at the
//    new period. Because each grain keeps its own spectral envelope, formants (the
//    character of the voice) stay put while the pitch moves. Reading grains faster or
//    slower shifts the formants on purpose (Throat, or Formant Preserve off).
//    Unpitched sounds (breaths, consonants) pass through the same machinery unshifted,
//    so there are no switching clicks.
//
// Everything runs on one fixed delay (the latency), sized so every grain is fully
// written before it's played. Buffers are sized at pt_prepare for the lowest input
// type, so changing settings while playing never allocates.
#include "PitchTune.h"

#include <algorithm>
#include <atomic>
#include <cmath>
#include <cstring>
#include <vector>

namespace {

constexpr double kPi = 3.14159265358979323846;
constexpr int kMaxCh = 2;
constexpr int kFrameRing = 256;   // pitch frames kept (5 ms each)
constexpr int kMarkRing = 2048;   // pitch marks kept

struct ParamInfo { const char* name; float min, max, def; };
const ParamInfo kParams[PT_PARAM_COUNT] = {
    {"Key", 0, 11, 0},
    {"Scale", 0, PT_SCALE_COUNT - 1, 1},
    {"Input Type", 0, PT_INPUT_TYPE_COUNT - 1, 1},
    {"Retune Speed", 0, 400, 20},
    {"Humanize", 0, 100, 0},
    {"Flex-Tune", 0, 100, 0},
    {"Natural Vibrato", -100, 100, 0},
    {"Vibrato Depth", 0, 100, 0},
    {"Vibrato Rate", 1, 10, 5.5f},
    {"Vibrato Delay", 0, 1000, 300},
    {"Transpose", -24, 24, 0},
    {"Reference A4", 420, 460, 440},
    {"Formant Preserve", 0, 1, 1},
    {"Throat", -12, 12, 0},
    {"Tracking", 0, 100, 50},
    {"Mix", 0, 100, 100},
    {"MIDI Target Notes", 0, 1, 0},
    {"Note C", 0, 2, 0}, {"Note C#", 0, 2, 0}, {"Note D", 0, 2, 0}, {"Note D#", 0, 2, 0},
    {"Note E", 0, 2, 0}, {"Note F", 0, 2, 0}, {"Note F#", 0, 2, 0}, {"Note G", 0, 2, 0},
    {"Note G#", 0, 2, 0}, {"Note A", 0, 2, 0}, {"Note A#", 0, 2, 0}, {"Note B", 0, 2, 0},
    {"Note Transition", 0, 500, 60},
};

struct ScaleInfo { const char* name; uint16_t mask; };
constexpr uint16_t M(std::initializer_list<int> s) { uint16_t m = 0; for (int d : s) m |= uint16_t(1u << d); return m; }
const ScaleInfo kScales[PT_SCALE_COUNT] = {
    {"Chromatic", 0x0FFF},
    {"Major", M({0, 2, 4, 5, 7, 9, 11})},
    {"Minor", M({0, 2, 3, 5, 7, 8, 10})},
    {"Harmonic Minor", M({0, 2, 3, 5, 7, 8, 11})},
    {"Melodic Minor", M({0, 2, 3, 5, 7, 9, 11})},
    {"Major Pentatonic", M({0, 2, 4, 7, 9})},
    {"Minor Pentatonic", M({0, 3, 5, 7, 10})},
    {"Blues", M({0, 3, 5, 6, 7, 10})},
    {"Dorian", M({0, 2, 3, 5, 7, 9, 10})},
    {"Phrygian", M({0, 1, 3, 5, 7, 8, 10})},
    {"Lydian", M({0, 2, 4, 6, 7, 9, 11})},
    {"Mixolydian", M({0, 2, 4, 5, 7, 9, 10})},
    {"Locrian", M({0, 1, 3, 5, 6, 8, 10})},
    {"Gospel (Major + b3 b7)", M({0, 2, 3, 4, 5, 7, 9, 10})},
    {"Whole Tone", M({0, 2, 4, 6, 8, 10})},
    {"Diminished", M({0, 1, 3, 4, 6, 7, 9, 10})},
};

struct InputType { const char* name; double fmin, fmax; };
const InputType kTypes[PT_INPUT_TYPE_COUNT] = {
    {"Soprano", 130, 1100},
    {"Alto/Tenor", 80, 900},
    {"Low Male", 55, 500},
    {"Instrument", 50, 1500},
    {"Bass Instrument", 28, 400},
};
constexpr double kLowestF = 28;

// ---------------------------------------------------------------- FFT
// Iterative radix-2, split real/imag. Twiddles are computed once for the largest size;
// smaller sizes stride through the same table.
struct FFT {
    int maxN = 0;
    std::vector<float> cosT, sinT;
    void prepare(int n) {
        maxN = n;
        cosT.resize(n / 2); sinT.resize(n / 2);
        for (int i = 0; i < n / 2; ++i) { cosT[i] = (float)std::cos(2 * kPi * i / n); sinT[i] = (float)std::sin(2 * kPi * i / n); }
    }
    void run(float* re, float* im, int n, bool inverse) const {
        for (int i = 1, j = 0; i < n; ++i) {
            int bit = n >> 1;
            for (; j & bit; bit >>= 1) j ^= bit;
            j ^= bit;
            if (i < j) { std::swap(re[i], re[j]); std::swap(im[i], im[j]); }
        }
        const float sgn = inverse ? 1.f : -1.f;
        for (int len = 2; len <= n; len <<= 1) {
            const int half = len >> 1, stride = maxN / len;
            for (int i = 0; i < n; i += len) {
                for (int k = 0; k < half; ++k) {
                    const float wr = cosT[k * stride], wi = sgn * sinT[k * stride];
                    const int a = i + k, b = a + half;
                    const float xr = re[b] * wr - im[b] * wi, xi = re[b] * wi + im[b] * wr;
                    re[b] = re[a] - xr; im[b] = im[a] - xi;
                    re[a] += xr; im[a] += xi;
                }
            }
        }
    }
};

struct Biquad {
    float b0 = 1, b1 = 0, b2 = 0, a1 = 0, a2 = 0, z1 = 0, z2 = 0;
    void highpass(double fc, double fs) {
        const double w = 2 * kPi * fc / fs, c = std::cos(w), al = std::sin(w) / (2 * 0.7071), a0 = 1 + al;
        b0 = float((1 + c) / 2 / a0); b1 = float(-(1 + c) / a0); b2 = b0; a1 = float(-2 * c / a0); a2 = float((1 - al) / a0);
    }
    void lowpass(double fc, double fs) {
        const double w = 2 * kPi * fc / fs, c = std::cos(w), al = std::sin(w) / (2 * 0.7071), a0 = 1 + al;
        b0 = float((1 - c) / 2 / a0); b1 = float((1 - c) / a0); b2 = b0; a1 = float(-2 * c / a0); a2 = float((1 - al) / a0);
    }
    float tick(float x) {
        const float y = b0 * x + z1;
        z1 = b1 * x - a1 * y + z2;
        z2 = b2 * x - a2 * y;
        return y;
    }
    void clear() { z1 = z2 = 0; }
};

struct Frame { double center = 0; float f0 = 0, shift = 0; bool voiced = false; };
struct Mark { double pos = 0; float period = 0; };  // pos has sub-sample precision

inline int nextPow2(int v) { int n = 1; while (n < v) n <<= 1; return n; }

// Grains reach at most one longest-period around their centre, and are centred up to half
// a period from their synthesis time, which itself runs one longest-period ahead of the
// output: 2.5 longest periods (plus a little slack) is enough for every grain.
inline int latencyFor(double fs, int type) {
    const int pmax = (int)std::ceil(fs / kTypes[std::clamp(type, 0, PT_INPUT_TYPE_COUNT - 1)].fmin);
    return (int)std::ceil(2.5 * pmax) + 64;
}

}  // namespace

struct PitchTune {
    std::atomic<float> params[PT_PARAM_COUNT];

    // configuration
    double fs = 48000;
    int ringSize = 0, ringMask = 0;
    int type = -1;         // active input type
    int maxLag = 0, minLag = 0, win = 0, frameLen = 0, fftN = 0, hop = 0;
    int pmax = 0;          // longest period of the active type (samples)
    int delay = 0;         // latency in samples
    int unvoicedHop = 0;
    std::atomic<int> latencyOut{0};
    std::atomic<bool> bypassed{false};
    float mixSmooth = 1;

    // buffers (allocated in prepare)
    std::vector<float> in[kMaxCh];   // dry input ring
    std::vector<float> ana;          // analysis signal (mono, high-passed)
    std::vector<float> peak;         // smoothed signal for pitch-mark placement
    std::vector<float> acc[kMaxCh];  // overlap-add accumulators
    std::vector<float> wacc;         // window sum
    std::vector<float> fre, fim, cmnd;
    std::vector<double> prefix;
    FFT fft;
    Biquad hpf, lpf;

    int64_t n = 0;  // samples written

    // pitch frames and marks
    Frame frames[kFrameRing];
    int64_t frameCount = 0;
    Mark marks[kMarkRing];
    int64_t markCount = 0, markSearch = 0;
    double markCursor = 0;
    double lastMark = 0;
    bool markRun = false;
    double nextTs = -1;

    // correction state
    bool wasVoiced = false;
    float lastF0 = 0;
    float mSlow = 0, corr = 0, noteAge = 0, vibPhase = 0;
    int target = -1;
    // Note Transition: the note the output aims for glides from where the output was to the
    // new target along an S-curve, so note changes are smooth while Retune Speed still
    // decides how tightly a held note is locked.
    float glideFrom = 0, glideTo = 0, glideT = 0, glideDur = 0;
    int held[128] = {};
    uint16_t heldMask = 0;

    // meter
    std::atomic<float> mIn{0}, mOut{0}, mConf{0}, mLevel{0};
    std::atomic<int> mTarget{-1}, mVoiced{0};

    PitchTune() { for (int i = 0; i < PT_PARAM_COUNT; ++i) params[i].store(kParams[i].def); }

    float P(int id) const { return params[id].load(std::memory_order_relaxed); }

    void prepare(double sampleRate) {
        fs = sampleRate > 0 ? sampleRate : 48000;
        const int pmaxAll = (int)std::ceil(fs / kLowestF);
        hop = std::max(32, (int)std::lround(fs * 0.005));
        ringSize = nextPow2(5 * pmaxAll + 4 * hop + 4096);
        ringMask = ringSize - 1;
        for (int c = 0; c < kMaxCh; ++c) { in[c].assign(ringSize, 0); acc[c].assign(ringSize, 0); }
        ana.assign(ringSize, 0); peak.assign(ringSize, 0); wacc.assign(ringSize, 0);
        const int fftMax = nextPow2(2 * pmaxAll + 2);
        fft.prepare(fftMax);
        fre.assign(fftMax, 0); fim.assign(fftMax, 0);
        prefix.assign(fftMax + 1, 0); cmnd.assign(fftMax, 0);
        hpf.highpass(40, fs);
        lpf.lowpass(900, fs);
        type = -1;
        configure((int)P(PT_INPUT_TYPE));
    }

    void configure(int t) {
        type = std::clamp(t, 0, PT_INPUT_TYPE_COUNT - 1);
        maxLag = (int)std::ceil(fs / kTypes[type].fmin);
        minLag = std::max(2, (int)std::floor(fs / kTypes[type].fmax));
        win = maxLag;
        frameLen = win + maxLag;
        fftN = nextPow2(frameLen);
        pmax = maxLag;
        delay = latencyFor(fs, type);
        unvoicedHop = std::max(16, std::min((int)std::lround(fs * 0.004), pmax / 2));
        latencyOut.store(delay);
        reset();
    }

    void reset() {
        for (int c = 0; c < kMaxCh; ++c) { std::fill(in[c].begin(), in[c].end(), 0.f); std::fill(acc[c].begin(), acc[c].end(), 0.f); }
        std::fill(ana.begin(), ana.end(), 0.f); std::fill(peak.begin(), peak.end(), 0.f); std::fill(wacc.begin(), wacc.end(), 0.f);
        hpf.clear(); lpf.clear();
        n = 0; frameCount = 0; markCount = 0; markSearch = 0; markCursor = 0; lastMark = 0; markRun = false; nextTs = -1;
        mixSmooth = bypassed.load() ? 0.f : std::clamp(P(PT_MIX) / 100.f, 0.f, 1.f);
        wasVoiced = false; lastF0 = 0; mSlow = 0; corr = 0; noteAge = 0; vibPhase = 0; target = -1;
        glideFrom = glideTo = glideT = glideDur = 0;
        mIn = 0; mOut = 0; mConf = 0; mLevel = 0; mTarget = -1; mVoiced = 0;
    }

    // ------------------------------------------------------------ pitch detection (YIN)
    // Returns f0 in Hz, or 0 when unvoiced.
    float detect(float& confidence, float& level) {
        const int N = fftN;
        const int64_t start = n - frameLen;
        // Pack a = first `win` samples (real) and b = whole frame (imag) into one FFT.
        double energy = 0;
        prefix[0] = 0;
        for (int i = 0; i < N; ++i) {
            float b = 0, a = 0;
            if (i < frameLen) b = ana[(start + i) & ringMask];
            if (i < win) { a = b; energy += double(a) * a; }
            fre[i] = a; fim[i] = b;
            if (i < frameLen) prefix[i + 1] = prefix[i] + double(b) * b;
        }
        level = (float)std::sqrt(energy / win);
        confidence = 0;
        if (level < 0.0008f) return 0;  // about -62 dBFS: silence

        fft.run(fre.data(), fim.data(), N, false);
        // Separate A and B, then form conj(A) * B (cross-correlation spectrum).
        for (int k = 0; k <= N / 2; ++k) {
            const int j = (N - k) & (N - 1);
            const float zr = fre[k], zi = fim[k], wr = fre[j], wi = -fim[j];  // conj(Z[N-k])
            const float ar = 0.5f * (zr + wr), ai = 0.5f * (zi + wi);          // A = (Z + conj Z')/2
            const float br = 0.5f * (zi - wi), bi = -0.5f * (zr - wr);         // B = (Z - conj Z')/(2i)
            const float rr = ar * br + ai * bi, ri = ar * bi - ai * br;        // conj(A) * B
            fre[k] = rr; fim[k] = ri;
            if (k != j) { fre[j] = rr; fim[j] = -ri; }
        }
        fft.run(fre.data(), fim.data(), N, true);
        const float invN = 1.f / N;

        // Cumulative mean normalised difference.
        const double e0 = prefix[win];
        cmnd[0] = 1;
        double running = 0;
        for (int tau = 1; tau <= maxLag; ++tau) {
            const double r = double(fre[tau]) * invN;
            const double et = prefix[tau + win] - prefix[tau];
            const double d = std::max(0.0, e0 + et - 2 * r);
            running += d;
            cmnd[tau] = running > 0 ? float(d * tau / running) : 1.f;
        }

        const float tracking = P(PT_TRACKING) / 100.f;
        float thresh = 0.04f + 0.26f * tracking;
        if (wasVoiced) thresh *= 1.4f;  // hysteresis: easier to stay voiced than to start
        int tau = -1;
        for (int t = minLag; t < maxLag; ++t) {
            if (cmnd[t] < thresh) {
                while (t + 1 < maxLag && cmnd[t + 1] < cmnd[t]) ++t;
                tau = t;
                break;
            }
        }
        if (tau < 0) {
            float best = 1;
            for (int t = minLag; t < maxLag; ++t) best = std::min(best, cmnd[t]);
            confidence = std::max(0.f, 1 - best);
            return 0;
        }
        confidence = std::max(0.f, 1 - cmnd[tau]);
        double t = tau;
        if (tau > 1 && tau < maxLag) {
            const double a = cmnd[tau - 1], b = cmnd[tau], c = cmnd[tau + 1], den = a - 2 * b + c;
            if (den > 1e-9) t += std::clamp(0.5 * (a - c) / den, -0.5, 0.5);
        }
        return float(fs / t);
    }

    uint16_t allowedMask() const {
        if (P(PT_MIDI_MODE) >= 0.5f && heldMask) return heldMask;
        const int key = (int)std::lround(P(PT_KEY));
        const uint16_t s = kScales[std::clamp((int)std::lround(P(PT_SCALE)), 0, PT_SCALE_COUNT - 1)].mask;
        uint16_t m = uint16_t(((s << key) | (s >> (12 - key))) & 0x0FFF);
        for (int pc = 0; pc < 12; ++pc)
            if (std::lround(P(PT_NOTE_0 + pc)) == 2) m &= uint16_t(~(1u << pc));
        return m;
    }

    // ------------------------------------------------------------ correction (per frame)
    void analyze() {
        float conf = 0, level = 0;
        const float f0 = detect(conf, level);
        const bool voiced = f0 > 0;
        const float dt = float(hop / fs);
        Frame fr;
        // YIN compares the first `win` samples with the same span one period later, so the
        // estimate describes [start, start + win + period): label the frame with its middle.
        fr.center = double(n - frameLen) + 0.5 * (win + (voiced ? fs / f0 : maxLag * 0.5));
        fr.voiced = voiced;
        fr.f0 = f0;
        float mInNote = 0, mOutNote = 0;

        if (voiced) {
            const float ref = P(PT_REFERENCE);
            const float m = 69.f + 12.f * std::log2(f0 / ref);
            if (!wasVoiced) { mSlow = m; corr = 0; noteAge = 0; target = -1; }
            // Slow pitch (≈1 Hz low-pass) separates the melody from the singer's vibrato. It
            // restarts on big jumps so note changes aren't mistaken for vibrato.
            if (std::fabs(m - mSlow) > 1.2f) mSlow = m;
            mSlow += (m - mSlow) * float(1 - std::exp(-2 * kPi * 1.0 * dt));
            const float natural = P(PT_NATURAL_VIBRATO) / 100.f;
            const float mMod = m + natural * (m - mSlow);

            // Target note: nearest allowed note, with hysteresis so it doesn't flip.
            const uint16_t mask = allowedMask();
            int best = -1;
            float bestDist = 1e9f;
            if (mask) {
                const int centre = (int)std::lround(mMod);
                for (int k = centre - 12; k <= centre + 12; ++k) {
                    if (k < 0 || k > 127 || !(mask & (1u << (k % 12)))) continue;
                    const float d = std::fabs(mMod - k);
                    if (d < bestDist) { bestDist = d; best = k; }
                }
            }
            if (best >= 0 && target >= 0 && (mask & (1u << (target % 12))) && target != best &&
                std::fabs(mMod - target) <= bestDist + 0.18f && std::fabs(mMod - target) < 1.5f)
                best = target;
            if (best != target) {
                const float transition = P(PT_TRANSITION) / 1000.f;
                if (target >= 0 && best >= 0 && transition > 0) {
                    // Start from the pitch the output is aiming at right now (which may be
                    // part-way through an earlier glide).
                    glideFrom = mMod + corr;
                    glideDur = transition;
                } else {
                    glideFrom = float(best);
                    glideDur = 0;
                }
                glideTo = float(best);
                glideT = 0;
                target = best;
                noteAge = 0;
            }
            noteAge += dt;
            float aim = float(target);
            if (glideDur > 0 && glideT < glideDur) {
                glideT += dt;
                const float x = std::min(1.f, glideT / glideDur);
                aim = glideFrom + (glideTo - glideFrom) * x * x * (3 - 2 * x);  // smoothstep
            }

            float desired = 0;
            if (target >= 0 && std::lround(P(PT_NOTE_0 + target % 12)) != 1) {
                const float d = aim - mMod;
                // Flex-Tune: full correction within a window around the note, fading out
                // beyond it, so deliberate scoops and blue notes survive.
                float g = 1;
                const float flex = P(PT_FLEX_TUNE) / 100.f;
                if (flex > 0) {
                    const float w = 1.5f * (1 - flex) + 0.12f * flex;
                    const float ad = std::fabs(d);
                    if (ad > w) g = std::max(0.f, 1 - (ad - w) / (0.5f * w + 0.05f));
                }
                desired = g * d;
            }
            // Retune speed, slower on sustained notes with Humanize.
            const float retune = P(PT_RETUNE_MS) / 1000.f;
            const float sustain = std::clamp((noteAge - 0.12f) / 0.4f, 0.f, 1.f);
            const float tau = retune + P(PT_HUMANIZE) / 100.f * (3 * retune + 0.08f) * sustain;
            const float alpha = tau <= 1e-4f ? 1.f : float(1 - std::exp(-dt / tau));
            corr += (desired - corr) * alpha;

            // Added vibrato fades in after the delay on each note.
            float vib = 0;
            const float depth = P(PT_VIBRATO_DEPTH) / 100.f;
            vibPhase += float(2 * kPi * P(PT_VIBRATO_RATE) * dt);
            if (vibPhase > 2 * kPi) vibPhase -= float(2 * kPi);
            if (depth > 0) {
                const float delay = P(PT_VIBRATO_DELAY) / 1000.f;
                const float ramp = std::clamp((noteAge - delay) / 0.25f, 0.f, 1.f);
                vib = depth * ramp * std::sin(vibPhase);
            }
            const float out = mMod + corr + P(PT_TRANSPOSE) + vib;
            fr.shift = std::clamp(out - m, -36.f, 36.f);
            mInNote = m;
            mOutNote = out;
            lastF0 = f0;
        } else {
            fr.shift = 0;
            target = -1;
            corr = 0;
        }
        wasVoiced = voiced;
        frames[frameCount % kFrameRing] = fr;
        ++frameCount;

        mIn.store(mInNote, std::memory_order_relaxed);
        mOut.store(mOutNote, std::memory_order_relaxed);
        mTarget.store(voiced ? target : -1, std::memory_order_relaxed);
        mConf.store(conf, std::memory_order_relaxed);
        mLevel.store(level, std::memory_order_relaxed);
        mVoiced.store(voiced ? 1 : 0, std::memory_order_relaxed);
    }

    // Frame data at time t (interpolated shift, nearest voicing).
    Frame frameAt(double t) const {
        Frame r;
        if (frameCount == 0) return r;
        const int64_t last = frameCount - 1;
        const int64_t oldest = std::max<int64_t>(0, frameCount - kFrameRing + 2);
        auto C = [&](int64_t k) { return frames[k % kFrameRing].center; };
        if (t >= C(last)) return frames[last % kFrameRing];
        if (t <= C(oldest)) return frames[oldest % kFrameRing];
        // Frames are ~hop apart (centres wobble slightly with the period): estimate, then settle.
        int64_t i = last - (int64_t)std::ceil((C(last) - t) / hop);
        i = std::clamp<int64_t>(i, oldest, last - 1);
        while (i > oldest && C(i) > t) --i;
        while (i + 1 < last && C(i + 1) <= t) ++i;
        const Frame& a = frames[i % kFrameRing];
        const Frame& b = frames[(i + 1) % kFrameRing];
        const double span = b.center - a.center;
        const float frac = span > 1e-9 ? float(std::clamp((t - a.center) / span, 0.0, 1.0)) : 0.f;
        r = frac < 0.5f ? a : b;
        if (a.voiced && b.voiced) {
            r.shift = a.shift + (b.shift - a.shift) * frac;
            r.f0 = a.f0 + (b.f0 - a.f0) * frac;
        }
        return r;
    }

    // ------------------------------------------------------------ pitch marks
    // Pitch marks must sit at the same point of every period. Peak-picking alone jumps
    // between competing peaks on real voices (and much more on distorted or bright ones),
    // and that period-to-period jitter is heard as a rough, choppy, "bad phone line" sound.
    // So the first mark of a voiced run goes on the strongest low-passed peak, and each
    // following mark is placed where the waveform best matches the previous period
    // (normalised cross-correlation), refined to a fraction of a sample.
    void extendMarks() {
        for (int guard = 0; guard < 4096; ++guard) {
            const Frame fr = frameAt(markCursor);
            if (!fr.voiced || fr.f0 <= 0) {
                const double next = markCursor + hop * 0.5;
                if (next >= double(n - 1)) return;
                markCursor = next;
                markRun = false;
                continue;
            }
            const double period = fs / fr.f0;
            double pos = -1;
            if (markRun) {
                const double pred = lastMark + period;
                const int W = std::max(2, (int)std::lround(0.5 * period));
                int64_t lo = (int64_t)std::ceil(pred - 0.2 * period);
                const int64_t hi = (int64_t)std::floor(pred + 0.2 * period);
                lo = std::max<int64_t>(lo, (int64_t)std::ceil(lastMark + 0.5 * period));
                if (hi + W + 1 >= n) return;
                const int64_t ref = (int64_t)std::lround(lastMark);
                const double refFrac = lastMark - double(ref);
                double eRef = 0;
                for (int i = -W; i <= W; ++i) { const float v = peak[(ref + i) & ringMask]; eRef += double(v) * v; }
                double best = -2, sPrev = -2, sBestPrev = -2, sBestNext = -2;
                int64_t bestC = -1;
                for (int64_t c = lo; c <= hi; ++c) {
                    double num = 0, e = 0;
                    for (int i = -W; i <= W; ++i) {
                        const float v = peak[(c + i) & ringMask];
                        num += double(peak[(ref + i) & ringMask]) * v;
                        e += double(v) * v;
                    }
                    const double sc = num / std::sqrt(eRef * e + 1e-20)
                                    - 0.05 * std::fabs(double(c) - pred) / (0.2 * period);
                    if (c == bestC + 1 && bestC >= 0) sBestNext = sc;
                    if (sc > best) { best = sc; bestC = c; sBestPrev = sPrev; sBestNext = -2; }
                    sPrev = sc;
                }
                if (bestC >= 0 && best > 0.5) {
                    double frac = 0;
                    if (bestC > lo && bestC < hi && sBestPrev > -2 && sBestNext > -2) {
                        const double den = sBestPrev - 2 * best + sBestNext;
                        if (den < -1e-12) frac = std::clamp(0.5 * (sBestPrev - sBestNext) / den, -0.5, 0.5);
                    }
                    pos = double(bestC) + frac + refFrac;
                }
                // Poor match (e.g. a consonant inside a voiced run): start a fresh run.
            }
            if (pos < 0) {
                const int64_t lo = (int64_t)std::ceil(markRun ? lastMark + 0.5 * period : markCursor);
                const int64_t hi = lo + (int64_t)period;
                if (hi + 1 >= n) return;
                int64_t bestPos = lo;
                float best = -1e30f;
                for (int64_t i = lo; i <= hi; ++i) {
                    const float v = peak[i & ringMask];
                    if (v > best) { best = v; bestPos = i; }
                }
                double frac = 0;
                const float a = peak[(bestPos - 1) & ringMask], c = peak[(bestPos + 1) & ringMask];
                const float den = a - 2 * best + c;
                if (bestPos > lo && bestPos < hi && den < -1e-12f) frac = std::clamp(0.5 * (a - c) / den, -0.5, 0.5);
                pos = double(bestPos) + frac;
            }
            Mark& mk = marks[markCount % kMarkRing];
            mk.pos = pos;
            mk.period = float(period);
            ++markCount;
            lastMark = pos;
            markRun = true;
            markCursor = pos + period;
        }
    }

    // Nearest voiced pitch mark to time t, or nullptr.
    const Mark* nearestMark(double t, double period) {
        const int64_t oldest = std::max<int64_t>(0, markCount - kMarkRing + 1);
        if (markSearch < oldest) markSearch = oldest;
        while (markSearch + 1 < markCount && marks[(markSearch + 1) % kMarkRing].pos <= t) ++markSearch;
        const Mark* best = nullptr;
        double bestD = 0.6 * period;
        for (int64_t k = markSearch; k < std::min(markCount, markSearch + 2); ++k) {
            const Mark& m = marks[k % kMarkRing];
            const double d = std::fabs(m.pos - t);
            if (d <= bestD) { bestD = d; best = &m; }
        }
        return best;
    }

    // ------------------------------------------------------------ grain synthesis
    inline float readCubic(const std::vector<float>& buf, double pos) const {
        const int64_t i = (int64_t)std::floor(pos);
        const float f = float(pos - i);
        const float y0 = buf[(i - 1) & ringMask], y1 = buf[i & ringMask], y2 = buf[(i + 1) & ringMask], y3 = buf[(i + 2) & ringMask];
        const float c1 = 0.5f * (y2 - y0), c2 = y0 - 2.5f * y1 + 2 * y2 - 0.5f * y3, c3 = 0.5f * (y3 - y0) + 1.5f * (y1 - y2);
        return ((c3 * f + c2) * f + c1) * f + y1;
    }

    void placeGrain(double ts, int channels) {
        const Frame fr = frameAt(ts);
        const float throat = std::exp2(P(PT_THROAT) / 12.f);
        double ta = ts, L, hs, phi;
        const Mark* mk = nullptr;
        if (fr.voiced && fr.f0 > 0) mk = nearestMark(ts, fs / fr.f0);
        if (mk) {
            // Period from the pitch track at this exact time, so the new period is exact.
            const double pa = fs / fr.f0;
            const double r = std::exp2(fr.shift / 12.0);
            phi = (P(PT_FORMANT_PRESERVE) >= 0.5f ? 1.0 : r) * throat;
            hs = pa / r;
            L = std::max(pa / phi, hs);
            ta = mk->pos;
        } else {
            phi = throat;
            hs = unvoicedHop;
            L = unvoicedHop;
        }
        L = std::min(L, double(pmax));
        if (L * phi > pmax) L = pmax / phi;
        L = std::max(L, 4.0);
        // Never read samples that haven't arrived yet (or were overwritten).
        const double reach = L * phi + 3;
        ta = std::min(ta, double(n) - reach);
        ta = std::max(ta, double(n - ringSize) + reach);

        const int64_t j0 = (int64_t)std::ceil(ts - L), j1 = (int64_t)std::floor(ts + L);
        const double invL = kPi / L;
        for (int64_t j = j0; j <= j1; ++j) {
            const double u = double(j) - ts;
            const float w = float(0.5 + 0.5 * std::cos(u * invL));
            const double src = ta + u * phi;
            const int idx = int(j & ringMask);
            for (int c = 0; c < channels; ++c) acc[c][idx] += w * readCubic(in[c], src);
            wacc[idx] += w;
        }
        nextTs = ts + std::max(hs, 2.0);
    }

    void process(const float* const* inp, float* const* out, int channels, int frames) {
        channels = std::clamp(channels, 1, kMaxCh);
        const int wantType = std::clamp((int)std::lround(P(PT_INPUT_TYPE)), 0, PT_INPUT_TYPE_COUNT - 1);
        if (wantType != type) configure(wantType);
        const float mixTarget = bypassed.load(std::memory_order_relaxed) ? 0.f : std::clamp(P(PT_MIX) / 100.f, 0.f, 1.f);
        const float mixCoef = float(1 - std::exp(-1.0 / (0.01 * fs)));  // 10 ms, no zipper noise
        const float monoGain = 1.f / channels;

        for (int s = 0; s < frames; ++s) {
            const int wi = int(n & ringMask);
            float mono = 0;
            for (int c = 0; c < channels; ++c) { in[c][wi] = inp[c][s]; mono += inp[c][s]; }
            mono *= monoGain;
            const float h = hpf.tick(mono);
            ana[wi] = h;
            peak[wi] = lpf.tick(h);
            ++n;

            if (n >= frameLen && n % hop == 0) {
                analyze();
                extendMarks();
            }

            const int64_t o = n - 1 - delay;  // the sample just written, `delay` samples ago
            float y[kMaxCh] = {0, 0};
            if (o >= 0) {
                if (nextTs < double(o) - pmax) nextTs = double(o);
                while (nextTs <= double(o + pmax)) placeGrain(nextTs, channels);
                const int oi = int(o & ringMask);
                const float norm = 1.f / std::max(wacc[oi], 0.2f);
                mixSmooth += (mixTarget - mixSmooth) * mixCoef;
                const float mix = mixSmooth;
                for (int c = 0; c < channels; ++c) {
                    const float wet = acc[c][oi] * norm;
                    y[c] = in[c][oi] + (wet - in[c][oi]) * mix;
                    acc[c][oi] = 0;
                }
                wacc[oi] = 0;
            }
            for (int c = 0; c < channels; ++c) out[c][s] = y[c];
        }
    }
};

// ---------------------------------------------------------------- C API
extern "C" {

PitchTune* pt_create(double sampleRate) {
    auto* p = new PitchTune();
    p->prepare(sampleRate);
    return p;
}
void pt_destroy(PitchTune* p) { delete p; }
void pt_prepare(PitchTune* p, double sampleRate) { p->prepare(sampleRate); }
void pt_reset(PitchTune* p) { p->reset(); }

void pt_set_param(PitchTune* p, int id, float v) {
    if (id < 0 || id >= PT_PARAM_COUNT || !std::isfinite(v)) return;
    p->params[id].store(std::clamp(v, kParams[id].min, kParams[id].max), std::memory_order_relaxed);
}
float pt_get_param(const PitchTune* p, int id) {
    return id >= 0 && id < PT_PARAM_COUNT ? p->params[id].load(std::memory_order_relaxed) : 0.f;
}
float pt_param_min(int id) { return id >= 0 && id < PT_PARAM_COUNT ? kParams[id].min : 0.f; }
float pt_param_max(int id) { return id >= 0 && id < PT_PARAM_COUNT ? kParams[id].max : 0.f; }
float pt_param_default(int id) { return id >= 0 && id < PT_PARAM_COUNT ? kParams[id].def : 0.f; }
const char* pt_param_name(int id) { return id >= 0 && id < PT_PARAM_COUNT ? kParams[id].name : ""; }
const char* pt_scale_name(int s) { return s >= 0 && s < PT_SCALE_COUNT ? kScales[s].name : ""; }
const char* pt_input_type_name(int t) { return t >= 0 && t < PT_INPUT_TYPE_COUNT ? kTypes[t].name : ""; }
uint16_t pt_scale_mask(int s) { return s >= 0 && s < PT_SCALE_COUNT ? kScales[s].mask : 0; }

static void updateHeld(PitchTune* p) {
    uint16_t m = 0;
    for (int k = 0; k < 128; ++k) if (p->held[k] > 0) m |= uint16_t(1u << (k % 12));
    p->heldMask = m;
}
void pt_note_on(PitchTune* p, int note) { if (note >= 0 && note < 128) { ++p->held[note]; updateHeld(p); } }
void pt_note_off(PitchTune* p, int note) { if (note >= 0 && note < 128 && p->held[note] > 0) { --p->held[note]; updateHeld(p); } }
void pt_all_notes_off(PitchTune* p) { std::memset(p->held, 0, sizeof p->held); p->heldMask = 0; }

void pt_process(PitchTune* p, const float* const* in, float* const* out, int channels, int frames) {
    p->process(in, out, channels, frames);
}

// The delay process() will use: it follows the Input Type parameter even before the next
// process() call applies it, so a caller that sets the type and then asks gets the right value.
int pt_latency(const PitchTune* p) {
    return latencyFor(p->fs, std::clamp((int)std::lround(p->P(PT_INPUT_TYPE)), 0, PT_INPUT_TYPE_COUNT - 1));
}
int pt_latency_for_type(double sampleRate, int type) { return latencyFor(sampleRate > 0 ? sampleRate : 48000, type); }
void pt_set_bypass(PitchTune* p, int b) { p->bypassed.store(b != 0); }
int pt_param_count(void) { return PT_PARAM_COUNT; }

void pt_get_meter(const PitchTune* p, PTMeter* m) {
    m->inputNote = p->mIn.load(std::memory_order_relaxed);
    m->outputNote = p->mOut.load(std::memory_order_relaxed);
    m->targetNote = p->mTarget.load(std::memory_order_relaxed);
    m->confidence = p->mConf.load(std::memory_order_relaxed);
    m->level = p->mLevel.load(std::memory_order_relaxed);
    m->voiced = p->mVoiced.load(std::memory_order_relaxed);
}

}  // extern "C"
