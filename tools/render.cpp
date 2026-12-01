// render.cpp — offline renderer: plays a musical phrase through every preset (and a
// 4-layer combination) using the exact same C API the iOS app uses, and writes WAVs.
//   usage: render <outdir> [sampleRate]
#include <algorithm>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>
#include <vector>

#include "../Engine/SynthEngine.h"

struct Ev { double t; uint8_t s, d1, d2; };

static void note(std::vector<Ev>& ev, double t, double dur, int n, int vel, int ch = 0) {
    ev.push_back({t, (uint8_t)(0x90 | ch), (uint8_t)n, (uint8_t)vel});
    ev.push_back({t + dur, (uint8_t)(0x80 | ch), (uint8_t)n, 0});
}
static void cc(std::vector<Ev>& ev, double t, int c, int v) { ev.push_back({t, 0xB0, (uint8_t)c, (uint8_t)v}); }

static void writeWav(const std::string& path, const std::vector<float>& L, const std::vector<float>& R, int sr) {
    FILE* f = std::fopen(path.c_str(), "wb");
    if (!f) { std::perror(path.c_str()); return; }
    uint32_t n = (uint32_t)L.size(), dataBytes = n * 4, riff = 36 + dataBytes, fmtLen = 16, rate = (uint32_t)sr, br = rate * 4;
    uint16_t pcm = 1, ch = 2, ba = 4, bits = 16;
    std::fwrite("RIFF", 1, 4, f); std::fwrite(&riff, 4, 1, f); std::fwrite("WAVEfmt ", 1, 8, f);
    std::fwrite(&fmtLen, 4, 1, f); std::fwrite(&pcm, 2, 1, f); std::fwrite(&ch, 2, 1, f);
    std::fwrite(&rate, 4, 1, f); std::fwrite(&br, 4, 1, f); std::fwrite(&ba, 2, 1, f); std::fwrite(&bits, 2, 1, f);
    std::fwrite("data", 1, 4, f); std::fwrite(&dataBytes, 4, 1, f);
    for (uint32_t i = 0; i < n; ++i) {
        int16_t a = (int16_t)std::lround(std::fmax(-1.0, std::fmin(1.0, L[i])) * 32767.0);
        int16_t b = (int16_t)std::lround(std::fmax(-1.0, std::fmin(1.0, R[i])) * 32767.0);
        std::fwrite(&a, 2, 1, f); std::fwrite(&b, 2, 1, f);
    }
    std::fclose(f);
}

// ---------------------------------------------------------------- phrases
static const double kBeat = 60.0 / 92.0;  // 92 BPM, a typical R&B pocket

static std::vector<Ev> bassLine() {
    std::vector<Ev> e; double b = kBeat, t = 0.1;
    // Eb minor-ish funk line with ghost notes, an octave jump and two legato slides
    struct N { double at, len; int n, v; } line[] = {
        {0.0, 0.45, 39, 118}, {0.75, 0.2, 39, 70}, {1.0, 0.45, 51, 110}, {1.5, 0.4, 49, 96},
        {2.0, 0.7, 46, 112}, {2.75, 0.2, 44, 80}, {3.0, 1.1, 42, 105}, /* overlap => slide */ {3.95, 0.5, 44, 100},
        {4.5, 0.45, 39, 120}, {5.25, 0.2, 39, 64}, {5.5, 0.45, 37, 108}, {6.0, 0.95, 34, 115},
        {6.9, 0.6, 37, 100}, /* overlap => slide */ {7.4, 0.55, 39, 118},
    };
    for (auto& x : line) note(e, t + x.at * b, x.len * b, x.n, x.v);
    return e;
}

static std::vector<Ev> chordProgression(bool shortHits) {
    std::vector<Ev> e; double b = kBeat, t = 0.1;
    // gospel/R&B ii-V-I with extensions: Fm9 -> Bb13 -> Ebmaj9 -> Cm11
    int ch[4][5] = {{41, 56, 60, 63, 67}, {46, 56, 62, 67, 72}, {39, 55, 58, 62, 65}, {36, 55, 58, 63, 65}};
    for (int c = 0; c < 4; ++c) {
        if (shortHits) {
            for (int h = 0; h < 3; ++h) {
                double at = t + (c * 2.0 + (h == 0 ? 0.0 : (h == 1 ? 0.75 : 1.5))) * b;
                for (int k = 1; k < 5; ++k) note(e, at, 0.3 * b, ch[c][k], h == 0 ? 112 : 92);
            }
        } else {
            for (int k = 1; k < 5; ++k) note(e, t + c * 2.0 * b + k * 0.012, 1.9 * b, ch[c][k], 80 + 8 * k);
        }
    }
    return e;
}

static std::vector<Ev> leadMelody() {
    std::vector<Ev> e; double b = kBeat, t = 0.1;
    struct N { double at, len; int n, v; } m[] = {
        {0.0, 0.55, 70, 100}, {0.5, 0.55, 72, 96}, {1.0, 1.55, 75, 110}, {2.5, 0.55, 74, 96},
        {3.0, 0.55, 72, 100}, {3.5, 2.0, 70, 105}, {5.5, 0.5, 67, 90}, {6.0, 0.55, 70, 100}, {6.5, 1.5, 63, 110},
    };
    for (auto& x : m) note(e, t + x.at * b, x.len * b, x.n, x.v);
    return e;
}

static std::vector<Ev> arpeggio() {
    std::vector<Ev> e; double b = kBeat, t = 0.1;
    int notes[] = {63, 67, 70, 74, 75, 74, 70, 67, 62, 65, 70, 72, 74, 72, 70, 65};
    for (int i = 0; i < 16; ++i) note(e, t + i * 0.5 * b, 0.4 * b, notes[i], 90 + (i % 4 == 0 ? 25 : 0));
    return e;
}

static std::vector<Ev> organPhrase() {
    std::vector<Ev> e = chordProgression(false);
    // flip the Leslie to fast halfway through, then back (hear the rotor inertia)
    cc(e, 0.1 + 3.0 * kBeat, 1, 127);
    cc(e, 0.1 + 6.0 * kBeat, 1, 0);
    return e;
}

static void render(SynthEngine* eng, std::vector<Ev> ev, double seconds, int sr, const std::string& path, float* peakOut, float* rmsOut) {
    std::sort(ev.begin(), ev.end(), [](const Ev& a, const Ev& b) { return a.t < b.t; });
    const int block = 128;
    size_t total = (size_t)(seconds * sr);
    std::vector<float> L(total), R(total);
    size_t idx = 0, pos = 0;
    double sum = 0; float pk = 0;
    while (pos < total) {
        double now = (double)pos / sr;
        while (idx < ev.size() && ev[idx].t <= now) { synth_midi(eng, ev[idx].s, ev[idx].d1, ev[idx].d2); ++idx; }
        int n = (int)std::min<size_t>(block, total - pos);
        synth_render(eng, &L[pos], &R[pos], n);
        for (int i = 0; i < n; ++i) {
            float a = L[pos + i], b = R[pos + i];
            if (!std::isfinite(a) || !std::isfinite(b)) { std::fprintf(stderr, "NaN/Inf in %s\n", path.c_str()); std::exit(1); }
            pk = std::fmax(pk, std::fmax(std::fabs(a), std::fabs(b)));
            sum += 0.5 * (a * a + b * b);
        }
        pos += n;
    }
    *peakOut = pk; *rmsOut = (float)std::sqrt(sum / (double)total);
    writeWav(path, L, R, sr);
}

static std::string slug(const char* s) {
    std::string o;
    for (const char* p = s; *p; ++p) {
        char c = *p;
        if ((c >= 'a' && c <= 'z') || (c >= '0' && c <= '9')) o += c;
        else if (c >= 'A' && c <= 'Z') o += (char)(c - 'A' + 'a');
        else if (!o.empty() && o.back() != '-') o += '-';
    }
    while (!o.empty() && o.back() == '-') o.pop_back();
    return o;
}

int main(int argc, char** argv) {
    std::string dir = argc > 1 ? argv[1] : ".";
    int sr = argc > 2 ? std::atoi(argv[2]) : 48000;
    const char* only = argc > 3 ? argv[3] : nullptr;
    int count = synth_preset_count();
    std::printf("%-24s %-7s %8s %8s\n", "preset", "cat", "peak", "rms(dB)");
    for (int i = 0; i < count; ++i) {
        std::string name = synth_preset_name(i), cat = synth_preset_category(i);
        if (only && name.find(only) == std::string::npos) continue;
        SynthEngine* eng = synth_create(sr);
        if (std::getenv("MASTER")) synth_set_master_volume(eng, (float)std::atof(std::getenv("MASTER")));
        synth_set_layer_preset(eng, 0, i);
        std::vector<Ev> ev; double secs = 7.0;
        if (cat == "Bass") { ev = bassLine(); secs = 6.2; }
        else if (cat == "Leads") { ev = leadMelody(); secs = 6.5; }
        else if (cat == "Plucks") { ev = arpeggio(); secs = 7.0; }
        else if (name.find("Organ") != std::string::npos) { ev = organPhrase(); secs = 6.4; }
        else if (name == "Brass Stab" || name == "Funk Clav Synth") { ev = chordProgression(true); secs = 6.2; }
        else { ev = chordProgression(false); secs = 7.5; }
        float pk, rms;
        char fn[256]; std::snprintf(fn, sizeof fn, "%s/%02d-%s.wav", dir.c_str(), i + 1, slug(name.c_str()).c_str());
        render(eng, ev, secs, sr, fn, &pk, &rms);
        std::printf("%-24s %-7s %8.3f %8.1f\n", name.c_str(), cat.c_str(), pk, 20.0 * std::log10(rms + 1e-9));
        synth_destroy(eng);
    }
    if (!only) {
        // 4-layer demo: bass split below C3 + EP + strings + choir across the top
        SynthEngine* eng = synth_create(sr);
        auto find = [&](const char* n) { for (int i = 0; i < count; ++i) if (std::string(synth_preset_name(i)) == n) return i; return 0; };
        synth_set_layer_preset(eng, 0, find("Model D Bass"));
        synth_set_layer_param(eng, 0, SYNTH_LAYER_KEY_HIGH, 47);
        synth_set_layer_preset(eng, 1, find("Ballad FM Piano"));
        synth_set_layer_param(eng, 1, SYNTH_LAYER_ENABLED, 1);
        synth_set_layer_param(eng, 1, SYNTH_LAYER_KEY_LOW, 48);
        synth_set_layer_preset(eng, 2, find("String Ensemble"));
        synth_set_layer_param(eng, 2, SYNTH_LAYER_ENABLED, 1);
        synth_set_layer_param(eng, 2, SYNTH_LAYER_KEY_LOW, 48);
        synth_set_layer_param(eng, 2, SYNTH_LAYER_VOLUME, 0.55f);
        synth_set_layer_preset(eng, 3, find("Choir Aahs"));
        synth_set_layer_param(eng, 3, SYNTH_LAYER_ENABLED, 1);
        synth_set_layer_param(eng, 3, SYNTH_LAYER_KEY_LOW, 48);
        synth_set_layer_param(eng, 3, SYNTH_LAYER_VOLUME, 0.5f);
        std::vector<Ev> ev = chordProgression(false);
        // root notes in the bass below the split
        int roots[4] = {29, 34, 27, 36};
        for (int c = 0; c < 4; ++c) note(ev, 0.1 + c * 2.0 * kBeat, 1.4 * kBeat, roots[c], 115);
        for (int c = 0; c < 4; ++c) note(ev, 0.1 + (c * 2.0 + 1.5) * kBeat, 0.4 * kBeat, roots[c] + 12, 90);
        float pk, rms;
        render(eng, ev, 7.5, sr, dir + "/00-layer-demo-bass-ep-strings-choir.wav", &pk, &rms);
        std::printf("%-24s %-7s %8.3f %8.1f\n", "4-LAYER DEMO", "-", pk, 20.0 * std::log10(rms + 1e-9));
        synth_destroy(eng);
    }
    return 0;
}
