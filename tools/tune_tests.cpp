// tune_tests.cpp — tests for the pitch corrector (Engine/PitchTune), using synthetic
// voices and an independent autocorrelation pitch meter.
#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstdio>
#include <vector>

#include "../Engine/PitchTune.h"
#include "tune_signals.h"

using namespace sig;

static int failures = 0, checks = 0;
static void check(bool ok, const char* what, double got, double want) {
    ++checks;
    std::printf("  %s %-58s got %9.3f  want %9.3f\n", ok ? "ok  " : "FAIL", what, got, want);
    if (!ok) ++failures;
}

struct Run {
    std::vector<float> out;
    int latency;
};

// Processes mono input in host-sized blocks; output is re-aligned by the latency.
static Run process(PitchTune* p, const std::vector<float>& x, int block = 256) {
    std::vector<float> y(x.size() + 20000, 0.f), xin(x);
    xin.resize(y.size(), 0.f);
    for (size_t i = 0; i < y.size(); i += block) {
        int n = int(std::min<size_t>(block, y.size() - i));
        const float* in[1] = {xin.data() + i};
        float* out[1] = {y.data() + i};
        pt_process(p, in, out, 1, n);
    }
    Run r;
    r.latency = pt_latency(p);
    r.out.assign(y.begin() + r.latency, y.begin() + r.latency + x.size());
    return r;
}

static PitchTune* make(double sr, std::initializer_list<std::pair<int, float>> params) {
    PitchTune* p = pt_create(sr);
    for (auto& kv : params) pt_set_param(p, kv.first, kv.second);
    pt_reset(p);
    return p;
}

static double centsBetween(double f, double ref) { return 1200 * std::log2(f / ref); }

// Average pitch (MIDI) of y over [t0, t1) seconds in short windows.
static double meanNote(const std::vector<float>& y, double sr, double t0, double t1, double fmin = 60, double fmax = 1200) {
    double s = 0; int k = 0;
    for (double t = t0; t + 0.03 < t1; t += 0.01) {
        double f = measurePitch(y, size_t(t * sr), size_t(0.02 * sr), sr, fmin, fmax);
        if (f > 0) { s += hzToMidi(f); ++k; }
    }
    return k ? s / k : 0;
}
static double noteSpreadCents(const std::vector<float>& y, double sr, double t0, double t1) {
    std::vector<double> v;
    for (double t = t0; t + 0.03 < t1; t += 0.005) {
        double f = measurePitch(y, size_t(t * sr), size_t(0.015 * sr), sr);
        if (f > 0) v.push_back(hzToMidi(f));
    }
    double m = 0; for (double a : v) m += a; m /= v.size();
    double s = 0; for (double a : v) s += (a - m) * (a - m);
    return 100 * std::sqrt(s / v.size());
}

int main() {
    const double sr = 48000;

    std::printf("Hard tune, chromatic\n");
    {
        PitchTune* p = make(sr, {{PT_SCALE, 0}, {PT_RETUNE_MS, 0}});
        auto x = voice(sr, 1.5, [](double) { return 69.35; });
        auto r = process(p, x);
        double f = measurePitch(r.out, size_t(0.5 * sr), 4096, sr);
        check(std::fabs(centsBetween(f, 440)) < 3, "A4 +35 cents -> A4 (cents error)", centsBetween(f, 440), 0);
        double clar = 0; measurePitch(r.out, size_t(0.7 * sr), 4096, sr, 60, 1200, &clar);
        double hnr = 10 * std::log10(clar / (1 - clar + 1e-9));
        check(hnr > 20, "output harmonic-to-noise ratio (dB)", hnr, 20);
        double gain = 20 * std::log10(rms(r.out, size_t(0.4 * sr), size_t(0.8 * sr)) / rms(x, size_t(0.4 * sr), size_t(0.8 * sr)));
        check(std::fabs(gain) < 1.0, "level unchanged (dB)", gain, 0);
        PTMeter m; pt_get_meter(p, &m);
        pt_destroy(p);

        p = make(sr, {{PT_SCALE, 0}, {PT_RETUNE_MS, 0}});
        x = voice(sr, 1.5, [](double) { return 68.62; });
        r = process(p, x);
        f = measurePitch(r.out, size_t(0.5 * sr), 4096, sr);
        check(std::fabs(centsBetween(f, 440)) < 3, "A4 -38 cents -> A4 (cents error)", centsBetween(f, 440), 0);
        pt_destroy(p);
    }

    std::printf("Key and scale\n");
    {
        PitchTune* p = make(sr, {{PT_KEY, 0}, {PT_SCALE, 1}, {PT_RETUNE_MS, 0}});
        auto x = voice(sr, 1.2, [](double) { return 61.3; });  // C# +30 in C major
        auto r = process(p, x);
        double m = meanNote(r.out, sr, 0.4, 1.0);
        check(std::fabs(m - 62) < 0.05, "C major: C#+30c -> D", m, 62);
        pt_destroy(p);

        p = make(sr, {{PT_KEY, 0}, {PT_SCALE, 1}, {PT_RETUNE_MS, 0}, {PT_NOTE_0 + 2, 2}});
        r = process(p, x);
        m = meanNote(r.out, sr, 0.4, 1.0);
        check(std::fabs(m - 60) < 0.05, "D removed: C#+30c -> C", m, 60);
        pt_destroy(p);

        p = make(sr, {{PT_KEY, 0}, {PT_SCALE, 1}, {PT_RETUNE_MS, 0}, {PT_NOTE_0 + 2, 1}});
        r = process(p, x);
        m = meanNote(r.out, sr, 0.4, 1.0);
        check(std::fabs(m - 61.3) < 0.05, "D bypassed: left alone", m, 61.3);
        pt_destroy(p);

        p = make(sr, {{PT_KEY, 7}, {PT_SCALE, 2}, {PT_RETUNE_MS, 0}});  // G minor: G A Bb C D Eb F
        x = voice(sr, 1.2, [](double) { return 64.4; });                // E +40 -> Eb(63) or F(65)? F is nearer
        r = process(p, x);
        m = meanNote(r.out, sr, 0.4, 1.0);
        check(std::fabs(m - 65) < 0.05, "G minor: E+40c -> F", m, 65);
        pt_destroy(p);
    }

    std::printf("MIDI target notes\n");
    {
        PitchTune* p = make(sr, {{PT_SCALE, 0}, {PT_RETUNE_MS, 0}, {PT_MIDI_MODE, 1}});
        pt_note_on(p, 64);
        auto x = voice(sr, 1.2, [](double) { return 62.6; });
        auto r = process(p, x);
        double m = meanNote(r.out, sr, 0.4, 1.0);
        check(std::fabs(m - 64) < 0.05, "held E4: D+60c -> E", m, 64);
        pt_destroy(p);
    }

    std::printf("Transpose, formants\n");
    {
        PitchTune* p = make(sr, {{PT_SCALE, 0}, {PT_RETUNE_MS, 0}, {PT_TRANSPOSE, 12}});
        auto x = voice(sr, 1.2, [](double) { return 57.0; });
        auto r = process(p, x);
        double m = meanNote(r.out, sr, 0.4, 1.0);
        check(std::fabs(m - 69) < 0.05, "A3 +12 -> A4", m, 69);
        pt_destroy(p);

        p = make(sr, {{PT_SCALE, 0}, {PT_RETUNE_MS, 0}, {PT_TRANSPOSE, -7}});
        r = process(p, x);
        m = meanNote(r.out, sr, 0.4, 1.0);
        check(std::fabs(m - 50) < 0.05, "A3 -7 -> D3", m, 50);
        pt_destroy(p);

        const double cIn = centroid(x, size_t(0.5 * sr), 4096, sr);
        p = make(sr, {{PT_SCALE, 0}, {PT_RETUNE_MS, 0}, {PT_TRANSPOSE, 5}});
        r = process(p, x);
        const double cKeep = centroid(r.out, size_t(0.5 * sr), 4096, sr);
        check(std::fabs(cKeep / cIn - 1) < 0.12, "+5 st, formants preserved: centroid ratio", cKeep / cIn, 1.0);
        pt_destroy(p);

        p = make(sr, {{PT_SCALE, 0}, {PT_RETUNE_MS, 0}, {PT_TRANSPOSE, 5}, {PT_FORMANT_PRESERVE, 0}});
        r = process(p, x);
        const double cMove = centroid(r.out, size_t(0.5 * sr), 4096, sr);
        check(cMove / cIn > 1.2, "+5 st, formants follow: centroid ratio", cMove / cIn, 1.335);
        pt_destroy(p);

        p = make(sr, {{PT_SCALE, 0}, {PT_RETUNE_MS, 0}, {PT_THROAT, 4}});
        r = process(p, x);
        const double cThroat = centroid(r.out, size_t(0.5 * sr), 4096, sr);
        m = meanNote(r.out, sr, 0.4, 1.0);
        check(cThroat / cIn > 1.12, "throat +4: formants up (centroid ratio)", cThroat / cIn, 1.26);
        check(std::fabs(m - 57) < 0.05, "throat +4: pitch unchanged", m, 57);
        pt_destroy(p);
    }

    std::printf("Retune speed, humanize, flex-tune, vibrato\n");
    {
        // Note starts 50 cents flat of A4 and holds.
        auto x = voice(sr, 1.5, [](double) { return 68.5; });
        PitchTune* p = make(sr, {{PT_SCALE, 0}, {PT_RETUNE_MS, 200}});
        auto r = process(p, x);
        double early = meanNote(r.out, sr, 0.05, 0.12);
        double late = meanNote(r.out, sr, 1.1, 1.4);
        check(early < 68.8, "retune 200 ms: still mostly uncorrected at 0.1 s", early, 68.6);
        check(std::fabs(late - 69) < 0.05, "retune 200 ms: on pitch by 1.2 s", late, 69);
        pt_destroy(p);

        auto vib = voice(sr, 2.0, [](double t) { return 69 + 0.45 * std::sin(2 * kPi * 5.5 * t); });
        const double inSpread = noteSpreadCents(vib, sr, 0.5, 1.8);
        p = make(sr, {{PT_SCALE, 0}, {PT_RETUNE_MS, 0}});
        r = process(p, vib);
        double hard = noteSpreadCents(r.out, sr, 0.5, 1.8);
        check(hard < 0.25 * inSpread, "hard tune flattens vibrato (cents spread)", hard, 0);
        pt_destroy(p);

        p = make(sr, {{PT_SCALE, 0}, {PT_RETUNE_MS, 60}, {PT_HUMANIZE, 100}});
        r = process(p, vib);
        double human = noteSpreadCents(r.out, sr, 0.8, 1.8);
        check(human > 0.5 * inSpread, "humanize keeps sustained vibrato (cents spread)", human, inSpread);
        pt_destroy(p);

        p = make(sr, {{PT_SCALE, 0}, {PT_RETUNE_MS, 400}, {PT_NATURAL_VIBRATO, -100}});
        r = process(p, vib);
        double nat = noteSpreadCents(r.out, sr, 0.8, 1.8);
        check(nat < 0.5 * inSpread, "natural vibrato -100% reduces vibrato", nat, 0);
        pt_destroy(p);

        p = make(sr, {{PT_SCALE, 0}, {PT_RETUNE_MS, 400}, {PT_NATURAL_VIBRATO, 100}});
        r = process(p, vib);
        nat = noteSpreadCents(r.out, sr, 0.8, 1.8);
        check(nat > 1.4 * inSpread, "natural vibrato +100% deepens vibrato", nat, 2 * inSpread);
        pt_destroy(p);

        auto flat = voice(sr, 2.0, [](double) { return 69.0; });
        p = make(sr, {{PT_SCALE, 0}, {PT_RETUNE_MS, 0}, {PT_VIBRATO_DEPTH, 40}, {PT_VIBRATO_RATE, 5}, {PT_VIBRATO_DELAY, 200}});
        r = process(p, flat);
        double added = noteSpreadCents(r.out, sr, 0.8, 1.8);
        double before = noteSpreadCents(r.out, sr, 0.05, 0.15);
        check(added > 20, "added vibrato 40 c (cents spread)", added, 28);
        check(before < 8, "added vibrato waits for its delay", before, 0);
        pt_destroy(p);

        auto near = voice(sr, 1.2, [](double) { return 69.08; });
        auto far = voice(sr, 1.2, [](double) { return 69.4; });
        p = make(sr, {{PT_SCALE, 0}, {PT_RETUNE_MS, 0}, {PT_FLEX_TUNE, 100}});
        r = process(p, near);
        double mn = meanNote(r.out, sr, 0.4, 1.0);
        pt_destroy(p);
        p = make(sr, {{PT_SCALE, 0}, {PT_RETUNE_MS, 0}, {PT_FLEX_TUNE, 100}});
        r = process(p, far);
        double mf = meanNote(r.out, sr, 0.4, 1.0);
        check(std::fabs(mn - 69) < 0.03, "flex-tune: close note corrected", mn, 69);
        check(std::fabs(mf - 69.4) < 0.05, "flex-tune: deliberate +40c left alone", mf, 69.4);
        pt_destroy(p);
    }

    std::printf("Note transition (glide)\n");
    {
        // The singer slides from just above C4 up to just above D4 in 300 ms, then holds.
        // Fast retune makes the output step through C#; Note Transition smooths the steps
        // into glides but still locks the held notes.
        auto slide = voice(sr, 1.6, [](double t) {
            const double x = std::clamp((t - 0.5) / 0.3, 0.0, 1.0);
            return 60.2 + 2.0 * x;
        });
        auto maxStep = [&](const std::vector<float>& y) {
            double prev = -1, worst = 0;
            for (double t = 0.4; t < 1.1; t += 0.005) {
                const double f = measurePitch(y, size_t(t * sr), size_t(0.012 * sr), sr, 150, 600);
                if (f <= 0) { prev = -1; continue; }
                const double m = hzToMidi(f);
                if (prev > 0) worst = std::max(worst, std::fabs(m - prev));
                prev = m;
            }
            return worst;
        };
        PitchTune* p = make(sr, {{PT_SCALE, 0}, {PT_RETUNE_MS, 15}, {PT_TRANSITION, 0}});
        const double stepped = maxStep(process(p, slide).out);
        pt_destroy(p);
        p = make(sr, {{PT_SCALE, 0}, {PT_RETUNE_MS, 15}, {PT_TRANSITION, 120}});
        auto r = process(p, slide);
        const double glided = maxStep(r.out);
        check(glided < 0.6 * stepped, "transition 120 ms: largest 5 ms pitch step (st)", glided, 0.5 * stepped);
        check(std::fabs(meanNote(r.out, sr, 0.15, 0.45) - 60) < 0.05, "transition 120 ms: first note still locked", meanNote(r.out, sr, 0.15, 0.45), 60);
        check(std::fabs(meanNote(r.out, sr, 1.15, 1.5) - 62) < 0.05, "transition 120 ms: held note still locked", meanNote(r.out, sr, 1.15, 1.5), 62);
        pt_destroy(p);
    }

    std::printf("Input types, sample rates, stereo, mix\n");
    {
        struct Case { int type; double note; double sr; const char* name; } cases[] = {
            {0, 76.3, 48000, "soprano E5 +30c"}, {1, 57.3, 44100, "alto/tenor A3 +30c @44.1k"},
            {2, 43.3, 48000, "low male G2 +30c"}, {4, 33.3, 48000, "bass A1 +30c"},
            {1, 62.3, 96000, "alto/tenor D4 +30c @96k"},
        };
        for (auto& c : cases) {
            PitchTune* p = make(c.sr, {{PT_SCALE, 0}, {PT_RETUNE_MS, 0}, {PT_INPUT_TYPE, float(c.type)}});
            auto x = voice(c.sr, 1.5, [&](double) { return c.note; });
            auto r = process(p, x);
            double m = meanNote(r.out, c.sr, 0.5, 1.2, 30, 1200);
            char label[96]; std::snprintf(label, sizeof label, "%s (latency %.1f ms)", c.name, 1000.0 * r.latency / c.sr);
            check(std::fabs(m - std::round(c.note)) < 0.05, label, m, std::round(c.note));
            pt_destroy(p);
        }

        // Stereo: both channels corrected identically when identical.
        PitchTune* p = make(sr, {{PT_SCALE, 0}, {PT_RETUNE_MS, 0}});
        auto x = voice(sr, 1.0, [](double) { return 69.3; });
        std::vector<float> L(x.size() + 8000), R(x.size() + 8000);
        std::vector<float> xl(x), xr(x); xl.resize(L.size()); xr.resize(L.size());
        for (size_t i = 0; i < L.size(); i += 512) {
            int n = int(std::min<size_t>(512, L.size() - i));
            const float* in[2] = {xl.data() + i, xr.data() + i};
            float* out[2] = {L.data() + i, R.data() + i};
            pt_process(p, in, out, 2, n);
        }
        double diff = 0; for (size_t i = 0; i < L.size(); ++i) diff = std::max(diff, double(std::fabs(L[i] - R[i])));
        check(diff < 1e-6, "stereo channels match", diff, 0);
        pt_destroy(p);

        // Mix 0 is the input delayed by exactly the reported latency.
        p = make(sr, {{PT_MIX, 0}});
        auto r = process(p, x);
        double err = 0; for (size_t i = 0; i < x.size(); ++i) err = std::max(err, double(std::fabs(r.out[i] - x[i])));
        check(err < 1e-6, "mix 0% = dry, latency-aligned", err, 0);
        pt_destroy(p);

        // Breath / consonant noise passes at the same level and isn't treated as pitched.
        std::mt19937 rng(3); std::normal_distribution<float> g(0, 0.1f);
        std::vector<float> noise(static_cast<size_t>(sr));
        for (auto& v : noise) v = g(rng);
        p = make(sr, {{PT_SCALE, 0}, {PT_RETUNE_MS, 0}});
        r = process(p, noise);
        double ng = 20 * std::log10(rms(r.out, 4800, 38400) / rms(noise, 4800, 38400));
        check(std::fabs(ng) < 1.5, "noise passes at the same level (dB)", ng, 0);
        PTMeter m; pt_get_meter(p, &m);
        check(m.voiced == 0, "noise is unvoiced", m.voiced, 0);
        pt_destroy(p);

        // Silence in, silence out; no NaNs with extreme settings.
        p = make(sr, {{PT_TRANSPOSE, -24}, {PT_THROAT, 12}, {PT_FORMANT_PRESERVE, 0}});
        auto low = voice(sr, 1.0, [](double t) { return 50 + 20 * t; });
        r = process(p, low);
        bool finite = true; double peak = 0;
        for (float v : r.out) { finite &= std::isfinite(v); peak = std::max(peak, double(std::fabs(v))); }
        check(finite && peak < 2.0, "extreme settings stay finite and bounded (peak)", peak, 1);
        pt_destroy(p);
    }

    std::printf("Performance\n");
    {
        PitchTune* p = make(48000, {{PT_INPUT_TYPE, 2}, {PT_SCALE, 1}, {PT_RETUNE_MS, 20}});
        auto x = voice(48000, 10, [](double t) { return 50 + 0.3 * std::sin(t * 3) + std::floor(t) ; });
        std::vector<float> L(x), R(x), oL(x.size()), oR(x.size());
        auto t0 = std::chrono::steady_clock::now();
        for (size_t i = 0; i + 128 <= x.size(); i += 128) {
            const float* in[2] = {L.data() + i, R.data() + i};
            float* out[2] = {oL.data() + i, oR.data() + i};
            pt_process(p, in, out, 2, 128);
        }
        double secs = std::chrono::duration<double>(std::chrono::steady_clock::now() - t0).count();
        double load = 100 * secs / 10.0;
        check(load < 5, "CPU for 10 s stereo low-male (% of one core)", load, 1);
        pt_destroy(p);
    }

    std::printf("\n%d/%d checks passed\n", checks - failures, checks);
    return failures ? 1 : 0;
}
