// tune.cpp — run the pitch corrector on a WAV file, or render the demo.
//
//   tune in.wav out.wav [--key C] [--scale major] [--retune 20] [--transition 60] [--humanize 0]
//        [--flex 0] [--type alto] [--transpose 0] [--throat 0] [--formant on|off]
//        [--natural-vibrato 0] [--vibrato-depth 0] [--vibrato-rate 5.5] [--mix 100]
//   tune --demo outdir        renders an out-of-tune synthetic vocal, before and after
#include <cmath>
#include <cstdio>
#include <cstring>
#include <string>
#include <vector>

#include "../Engine/PitchTune.h"
#include "tune_signals.h"

static int keyIndex(const std::string& k) {
    static const char* names[] = {"C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"};
    static const char* flats[] = {"C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"};
    for (int i = 0; i < 12; ++i) if (k == names[i] || k == flats[i]) return i;
    return -1;
}
static std::string lower(std::string s) { for (auto& c : s) c = char(std::tolower((unsigned char)c)); return s; }

static int scaleIndex(const std::string& s) {
    for (int i = 0; i < PT_SCALE_COUNT; ++i) {
        std::string n = lower(pt_scale_name(i));
        if (n == lower(s) || n.rfind(lower(s), 0) == 0) return i;
    }
    return -1;
}
static int typeIndex(const std::string& s) {
    for (int i = 0; i < PT_INPUT_TYPE_COUNT; ++i)
        if (lower(pt_input_type_name(i)).find(lower(s)) != std::string::npos) return i;
    return -1;
}

static std::vector<std::vector<float>> run(PitchTune* p, const std::vector<std::vector<float>>& in) {
    const int ch = int(std::min<size_t>(2, in.size()));
    const int lat = pt_latency(p);
    const size_t n = in[0].size();
    std::vector<std::vector<float>> src(ch), out(ch, std::vector<float>(n + lat));
    for (int c = 0; c < ch; ++c) { src[c] = in[c]; src[c].resize(n + lat, 0.f); }
    for (size_t i = 0; i < n + lat; i += 512) {
        const int k = int(std::min<size_t>(512, n + lat - i));
        const float* ip[2]; float* op[2];
        for (int c = 0; c < ch; ++c) { ip[c] = src[c].data() + i; op[c] = out[c].data() + i; }
        pt_process(p, ip, op, ch, k);
    }
    for (auto& o : out) o.erase(o.begin(), o.begin() + lat);  // compensate the latency
    return out;
}

static int demo(const std::string& dir) {
    using namespace sig;
    const int sr = 48000;
    // A short R&B line in Eb major sung a little out of tune: scoops into notes, a flat
    // sustained note with vibrato, a sharp passing note, and breath between phrases.
    struct N { double t, len, note, err; } line[] = {
        {0.00, 0.45, 63, +0.35}, {0.45, 0.45, 65, -0.30}, {0.90, 0.90, 67, -0.40},
        {1.95, 0.40, 70, +0.30}, {2.35, 0.40, 68, -0.35}, {2.75, 1.20, 67, +0.25},
        {4.15, 0.45, 65, -0.40}, {4.60, 0.45, 63, +0.30}, {5.05, 1.40, 62, -0.30}, {6.45, 1.0, 63, +0.35},
    };
    auto contour = [&](double t) {
        for (auto& n : line)
            if (t >= n.t && t < n.t + n.len + 0.02) {
                const double age = t - n.t;
                const double scoop = -0.9 * std::exp(-age / 0.05);            // sing up into the note
                const double vib = 0.35 * std::sin(2 * kPi * 5.2 * age) * std::min(1.0, std::max(0.0, (age - 0.35) / 0.3));
                const double drift = 0.08 * std::sin(2 * kPi * 0.7 * t);
                return n.note - 12 + n.err + scoop + vib + drift;
            }
        return 51.0;
    };
    std::vector<float> dry(size_t(sr * 7.6), 0.f);
    for (auto& n : line) {
        auto seg = voice(sr, n.len, [&](double t) { return contour(n.t + t); }, 0.32, 0.015, uint32_t(n.note));
        for (size_t i = 0; i < seg.size(); ++i) dry[size_t(n.t * sr) + i] += seg[i];
    }
    struct Setting { const char* file; std::initializer_list<std::pair<int, float>> p; } settings[] = {
        {"tune-1-dry.wav", {{PT_MIX, 0}}},
        {"tune-2-natural.wav", {{PT_KEY, 3}, {PT_SCALE, 1}, {PT_INPUT_TYPE, 2}, {PT_RETUNE_MS, 45}, {PT_HUMANIZE, 40}, {PT_FLEX_TUNE, 15}}},
        {"tune-3-hard.wav", {{PT_KEY, 3}, {PT_SCALE, 1}, {PT_INPUT_TYPE, 2}, {PT_RETUNE_MS, 0}}},
        {"tune-4-up-a-fifth-formant-kept.wav", {{PT_KEY, 3}, {PT_SCALE, 1}, {PT_INPUT_TYPE, 2}, {PT_RETUNE_MS, 25}, {PT_TRANSPOSE, 7}}},
    };
    for (auto& s : settings) {
        PitchTune* p = pt_create(sr);
        for (auto& kv : s.p) pt_set_param(p, kv.first, kv.second);
        pt_reset(p);
        auto out = run(p, {dry});
        pt_destroy(p);
        writeWav(dir + "/" + s.file, {out[0], out[0]}, sr);
        std::printf("wrote %s/%s\n", dir.c_str(), s.file);
    }
    return 0;
}

int main(int argc, char** argv) {
    if (argc >= 3 && std::strcmp(argv[1], "--demo") == 0) return demo(argv[2]);
    if (argc < 3) {
        std::fprintf(stderr, "usage: tune in.wav out.wav [--key C] [--scale major] [--retune 20] ...\n"
                             "       tune --demo outdir\n");
        return 2;
    }
    std::vector<std::vector<float>> in;
    int sr = 0;
    if (!sig::readWav(argv[1], in, sr)) { std::fprintf(stderr, "can't read %s (PCM or float WAV)\n", argv[1]); return 1; }
    PitchTune* p = pt_create(sr);
    for (int i = 3; i + 1 < argc; i += 2) {
        const std::string k = argv[i], v = argv[i + 1];
        const float f = float(std::atof(v.c_str()));
        if (k == "--key") { int x = keyIndex(v); if (x < 0) { std::fprintf(stderr, "bad key %s\n", v.c_str()); return 2; } pt_set_param(p, PT_KEY, float(x)); }
        else if (k == "--scale") { int x = scaleIndex(v); if (x < 0) { std::fprintf(stderr, "bad scale %s\n", v.c_str()); return 2; } pt_set_param(p, PT_SCALE, float(x)); }
        else if (k == "--type") { int x = typeIndex(v); if (x < 0) { std::fprintf(stderr, "bad type %s\n", v.c_str()); return 2; } pt_set_param(p, PT_INPUT_TYPE, float(x)); }
        else if (k == "--retune") pt_set_param(p, PT_RETUNE_MS, f);
        else if (k == "--transition") pt_set_param(p, PT_TRANSITION, f);
        else if (k == "--humanize") pt_set_param(p, PT_HUMANIZE, f);
        else if (k == "--flex") pt_set_param(p, PT_FLEX_TUNE, f);
        else if (k == "--transpose") pt_set_param(p, PT_TRANSPOSE, f);
        else if (k == "--throat") pt_set_param(p, PT_THROAT, f);
        else if (k == "--formant") pt_set_param(p, PT_FORMANT_PRESERVE, v == "off" ? 0.f : 1.f);
        else if (k == "--natural-vibrato") pt_set_param(p, PT_NATURAL_VIBRATO, f);
        else if (k == "--vibrato-depth") pt_set_param(p, PT_VIBRATO_DEPTH, f);
        else if (k == "--vibrato-rate") pt_set_param(p, PT_VIBRATO_RATE, f);
        else if (k == "--mix") pt_set_param(p, PT_MIX, f);
        else { std::fprintf(stderr, "unknown option %s\n", k.c_str()); return 2; }
    }
    pt_reset(p);
    auto out = run(p, in);
    pt_destroy(p);
    if (out.size() == 1) out.push_back(out[0]);
    sig::writeWav(argv[2], out, sr);
    std::printf("wrote %s (%d Hz)\n", argv[2], sr);
    return 0;
}
