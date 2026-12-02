// tests.cpp — DSP + engine behaviour tests. Exit code != 0 on failure.
#include <cmath>
#include <cstdio>
#include <string>
#include <vector>

#include "../Engine/DSP.h"
#include "../Engine/Filters.h"
#include "../Engine/SynthEngine.h"

using namespace syn;

static int failures = 0;
#define CHECK(cond, ...) do { if (!(cond)) { ++failures; std::printf("FAIL: "); std::printf(__VA_ARGS__); std::printf("\n"); } else { std::printf("ok:   "); std::printf(__VA_ARGS__); std::printf("\n"); } } while (0)

static float db(float x) { return 20.0f * std::log10(std::fabs(x) + 1e-12f); }

// steady-state amplitude of the ladder for a sine input
static float ladderGain(float fsig, float fc, float fs, float res, float amp) {
    MoogLadder l;
    float f = std::tan(kPi * fc / fs), r = res * 4.4f;
    int n = (int)(fs * 0.5f);
    float peak = 0.0f;
    for (int i = 0; i < n; ++i) {
        float x = amp * std::sin(kTwoPi * fsig * (float)i / fs);
        float y = l.process(x, f, r);
        if (i > n / 2) peak = std::fmax(peak, std::fabs(y));
    }
    return peak / amp;
}

static float zeroCrossFreq(const std::vector<float>& x, float fs, size_t from, size_t to) {
    int crossings = 0; size_t first = 0, last = 0;
    for (size_t i = from + 1; i < to; ++i) {
        if (x[i - 1] < 0.0f && x[i] >= 0.0f) {
            if (crossings == 0) first = i;
            last = i; ++crossings;
        }
    }
    if (crossings < 2) return 0.0f;
    return (float)(crossings - 1) * fs / (float)(last - first);
}

static std::vector<float> renderEngine(SynthEngine* e, int frames) {
    std::vector<float> L(frames), R(frames);
    for (int p = 0; p < frames; p += 256) synth_render(e, &L[p], &R[p], std::min(256, frames - p));
    return L;
}

static int findPreset(const char* name) {
    for (int i = 0; i < synth_preset_count(); ++i) if (std::string(synth_preset_name(i)) == name) return i;
    return -1;
}

int main() {
    const float fs = 96000.0f;

    // ---- Ladder: small-signal response is a true 4-pole low-pass (-12 dB at fc).
    {
        float g = ladderGain(1000.0f, 1000.0f, fs, 0.0f, 0.01f);
        CHECK(std::fabs(db(g) - (-12.04f)) < 1.0f, "ladder -12 dB at cutoff (got %.2f dB)", db(g));
        float pass = ladderGain(100.0f, 1000.0f, fs, 0.0f, 0.01f);
        CHECK(std::fabs(db(pass)) < 0.5f, "ladder passband flat (got %.2f dB)", db(pass));
        float stop = ladderGain(8000.0f, 1000.0f, fs, 0.0f, 0.01f);
        CHECK(db(stop) < -66.0f, "ladder 24 dB/oct slope: 3 oct above = %.1f dB (expect ~ -72)", db(stop));
        float tuned = ladderGain(18000.0f, 18000.0f, fs, 0.0f, 0.01f);
        CHECK(std::fabs(db(tuned) - (-12.04f)) < 1.5f, "ladder stays tuned near Nyquist via ZDF/prewarp (%.2f dB at 18k)", db(tuned));
    }
    // ---- Ladder: resonance causes the characteristic passband (bass) loss.
    {
        float g0 = ladderGain(60.0f, 1000.0f, fs, 0.0f, 0.01f);
        float g1 = ladderGain(60.0f, 1000.0f, fs, 0.8f, 0.01f);
        CHECK(db(g1) - db(g0) < -8.0f, "resonance thins the bass like the hardware (%.1f dB)", db(g1) - db(g0));
    }
    // ---- Ladder: self-oscillates at the cutoff frequency, bounded amplitude.
    {
        MoogLadder l;
        float fc = 440.0f, f = std::tan(kPi * fc / fs);
        std::vector<float> y((size_t)fs);
        for (size_t i = 0; i < y.size(); ++i) y[i] = l.process(i == 0 ? 0.5f : 0.0f, f, 1.0f * 4.4f);
        float hz = zeroCrossFreq(y, fs, y.size() / 2, y.size());
        float pk = 0.0f; for (size_t i = y.size() / 2; i < y.size(); ++i) pk = std::fmax(pk, std::fabs(y[i]));
        CHECK(std::fabs(hz - fc) / fc < 0.03f, "self-oscillation pitch %.1f Hz (target %.0f)", hz, fc);
        CHECK(pk > 0.1f && pk < 3.0f, "self-oscillation amplitude bounded by tanh stages (%.2f)", pk);
    }
    // ---- Ladder: stays finite when abused.
    {
        MoogLadder l; bool ok = true; Rng r;
        for (int i = 0; i < 200000; ++i) {
            float fc = 20.0f + 40000.0f * r.unipolar();
            float y = l.process(r.bipolar() * 50.0f, std::tan(kPi * std::fmin(fc, fs * 0.45f) / fs), 4.4f * r.unipolar() * 1.2f);
            if (!std::isfinite(y)) { ok = false; break; }
        }
        CHECK(ok, "ladder stable under random huge input / modulation");
    }
    // ---- Half-band decimator.
    {
        auto through = [&](float hz) {
            HalfbandDecimator d;
            int n = 48000;
            std::vector<float> in(n * 2), out(n);
            for (int i = 0; i < n * 2; ++i) in[i] = (float)std::sin(2.0 * M_PI * std::fmod(hz * (double)i / 96000.0, 1.0));
            d.process(in.data(), out.data(), n);
            double ss = 0; for (int i = n / 2; i < n; ++i) ss += (double)out[i] * out[i];
            return (float)(std::sqrt(ss / (n / 2)) * std::sqrt(2.0));  // RMS -> sine amplitude
        };
        CHECK(std::fabs(db(through(1000.0f))) < 0.1f, "decimator passband 1 kHz (%.2f dB)", db(through(1000.0f)));
        CHECK(std::fabs(db(through(16000.0f))) < 0.5f, "decimator passband 16 kHz (%.2f dB)", db(through(16000.0f)));
        CHECK(db(through(31000.0f)) < -70.0f, "decimator rejects 31 kHz image (%.1f dB)", db(through(31000.0f)));
        CHECK(db(through(40000.0f)) < -70.0f, "decimator rejects 40 kHz image (%.1f dB)", db(through(40000.0f)));
    }
    // ---- Engine: every preset renders finite, bounded audio and goes silent after release.
    {
        bool allOk = true;
        for (int i = 0; i < synth_preset_count(); ++i) {
            SynthEngine* e = synth_create(48000.0);
            synth_set_layer_preset(e, 0, i);
            synth_midi(e, 0x90, 36, 127); synth_midi(e, 0x90, 60, 100); synth_midi(e, 0x90, 64, 100); synth_midi(e, 0x90, 67, 100);
            auto a = renderEngine(e, 48000);
            synth_midi(e, 0x80, 36, 0); synth_midi(e, 0x80, 60, 0); synth_midi(e, 0x80, 64, 0); synth_midi(e, 0x80, 67, 0);
            renderEngine(e, 48000 * 8);
            int voicesLeft = synth_active_voices(e);
            float pk = 0, mx = 0; bool fin = true;
            for (float v : a) { if (!std::isfinite(v)) fin = false; pk = std::fmax(pk, std::fabs(v)); }
            auto tail = renderEngine(e, 4800);
            for (float v : tail) mx = std::fmax(mx, std::fabs(v));
            if (!fin || pk < 0.01f || pk > 1.0f || voicesLeft != 0 || mx > 1e-3f) {
                allOk = false;
                std::printf("   preset %s: finite=%d peak=%.3f voicesLeft=%d tail=%.5f\n", synth_preset_name(i), fin, pk, voicesLeft, mx);
            }
            synth_destroy(e);
        }
        CHECK(allOk, "all %d presets: finite, audible, bounded, release to silence", synth_preset_count());
    }
    // ---- Mono legato note stack: hold C1, press C2, release C2 -> back to C1.
    {
        SynthEngine* e = synth_create(48000.0);
        synth_set_layer_preset(e, 0, findPreset("808 Sub"));
        synth_set_layer_param(e, 0, SYNTH_LAYER_REVERB, 0.0f);
        synth_midi(e, 0x90, 36, 100);
        renderEngine(e, 24000);
        synth_midi(e, 0x90, 48, 100);
        auto hi = renderEngine(e, 24000);
        synth_midi(e, 0x80, 48, 0);
        auto lo = renderEngine(e, 24000);
        float fHi = zeroCrossFreq(hi, 48000, 12000, 24000), fLo = zeroCrossFreq(lo, 48000, 12000, 24000);
        CHECK(std::fabs(fHi - 130.8f) < 3.0f, "mono: second key sounds (%.1f Hz, want 130.8)", fHi);
        CHECK(std::fabs(fLo - 65.4f) < 2.0f, "mono: releasing returns to held key (%.1f Hz, want 65.4)", fLo);
        synth_destroy(e);
    }
    // ---- Layers + key split: a note above the split must not sound the bass layer.
    {
        SynthEngine* e = synth_create(48000.0);
        synth_set_layer_preset(e, 0, findPreset("808 Sub"));
        synth_set_layer_param(e, 0, SYNTH_LAYER_KEY_HIGH, 47);
        synth_set_layer_preset(e, 1, findPreset("FM Tine EP"));
        synth_set_layer_param(e, 1, SYNTH_LAYER_ENABLED, 1);
        synth_set_layer_param(e, 1, SYNTH_LAYER_KEY_LOW, 48);
        synth_midi(e, 0x90, 60, 100);
        renderEngine(e, 2400);
        CHECK(synth_active_voices(e) == 1, "split: key 60 sounds only the upper layer (%d voices)", synth_active_voices(e));
        synth_midi(e, 0x90, 36, 100);
        renderEngine(e, 2400);
        CHECK(synth_active_voices(e) == 2, "split: key 36 adds the bass layer (%d voices)", synth_active_voices(e));
        // 4 layers stacked
        synth_set_layer_preset(e, 2, findPreset("String Ensemble"));
        synth_set_layer_param(e, 2, SYNTH_LAYER_ENABLED, 1);
        synth_set_layer_preset(e, 3, findPreset("Choir Aahs"));
        synth_set_layer_param(e, 3, SYNTH_LAYER_ENABLED, 1);
        synth_midi(e, 0x90, 72, 100);
        renderEngine(e, 2400);
        CHECK(synth_active_voices(e) == 5, "4 layers: key 72 stacks EP+strings+choir (%d voices total)", synth_active_voices(e));
        synth_destroy(e);
    }
    // ---- Sustain pedal holds, release on pedal up.
    {
        SynthEngine* e = synth_create(48000.0);
        synth_set_layer_preset(e, 0, findPreset("Warm Juno Pad"));
        synth_midi(e, 0xB0, 64, 127);
        synth_midi(e, 0x90, 60, 100);
        renderEngine(e, 4800);
        synth_midi(e, 0x80, 60, 0);
        renderEngine(e, 48000 * 2);
        CHECK(synth_active_voices(e) == 1, "sustain pedal holds the note after key up");
        synth_midi(e, 0xB0, 64, 0);
        renderEngine(e, 48000 * 6);
        CHECK(synth_active_voices(e) == 0, "pedal up releases it");
        synth_destroy(e);
    }
    // ---- Voice stealing / heavy load does not crash and stays bounded.
    {
        SynthEngine* e = synth_create(48000.0);
        for (int l = 0; l < 4; ++l) { synth_set_layer_preset(e, l, findPreset(l % 2 ? "Glass Bell Pad" : "Warm Juno Pad")); synth_set_layer_param(e, l, SYNTH_LAYER_ENABLED, 1); }
        float pk = 0; bool fin = true;
        for (int k = 0; k < 200; ++k) {
            synth_midi(e, 0x90, (uint8_t)(30 + (k * 7) % 70), 127);
            auto a = renderEngine(e, 256);
            for (float v : a) { if (!std::isfinite(v)) fin = false; pk = std::fmax(pk, std::fabs(v)); }
        }
        CHECK(fin && pk <= 1.0f, "200 overlapping notes x 4 layers: finite, peak %.2f <= 1 (limiter)", pk);
        synth_destroy(e);
    }

    // ---- Sound files: every factory preset survives JSON round trip bit-for-bit (audio).
    {
        bool paramsOk = true, audioOk = true;
        for (int i = 0; i < synth_preset_count(); ++i) {
            SynthSound* a = synth_sound_create_factory(i);
            char* json = synth_sound_to_json(a);
            SynthSound* b = synth_sound_create_json(json);
            if (!b) { paramsOk = false; std::printf("   %s: failed to parse\n", synth_preset_name(i)); synth_string_free(json); synth_sound_destroy(a); continue; }
            for (int k = 0; k < synth_param_count(); ++k) {
                float x = synth_sound_get(a, k), y = synth_sound_get(b, k);
                if (std::fabs(x - y) > 1e-5f * std::fmax(1.0f, std::fabs(x))) {
                    paramsOk = false;
                    std::printf("   %s: %s %g != %g\n", synth_preset_name(i), synth_param_info(k).key, x, y);
                }
            }
            // factory preset vs. the same sound loaded from its file: identical audio
            SynthEngine* e1 = synth_create(48000.0); SynthEngine* e2 = synth_create(48000.0);
            synth_set_layer_preset(e1, 0, i);
            synth_layer_set_sound(e2, 0, b, 0);
            for (SynthEngine* e : {e1, e2}) { synth_midi(e, 0x90, 48, 110); synth_midi(e, 0x90, 55, 90); }
            auto x1 = renderEngine(e1, 9600), x2 = renderEngine(e2, 9600);
            double diff = 0; for (size_t n = 0; n < x1.size(); ++n) diff = std::fmax(diff, std::fabs(x1[n] - x2[n]));
            if (diff > 1e-4) { audioOk = false; std::printf("   %s: audio differs by %g\n", synth_preset_name(i), diff); }
            synth_destroy(e1); synth_destroy(e2);
            synth_string_free(json); synth_sound_destroy(a); synth_sound_destroy(b);
        }
        CHECK(paramsOk, "sound files: all %d presets round-trip every parameter", synth_preset_count());
        CHECK(audioOk, "sound files: a preset loaded from its file sounds identical to the factory one");
    }
    {
        CHECK(synth_sound_create_json("not json") == nullptr, "sound files: garbage is rejected");
        CHECK(synth_sound_create_json("{\"format\":\"other\",\"params\":{}}") == nullptr, "sound files: wrong format is rejected");
        SynthSound* s = synth_sound_create_json(
            "{\"format\":\"soulsynth.sound\",\"version\":7,\"name\":\"Caf\\u00e9 \\\"Bass\\\"\",\"params\":"
            "{\"filter.cutoff\":99999,\"osc1.wave\":\"pulse\",\"some.future.param\":3,\"voice.mode\":\"legato\"}}");
        CHECK(s != nullptr, "sound files: newer version with unknown keys still loads");
        if (s) {
            CHECK(synth_sound_get(s, synth_param_index("filter.cutoff")) == 12000.0f, "sound files: out-of-range values are clamped");
            CHECK(synth_sound_get(s, synth_param_index("osc1.wave")) == 3.0f, "sound files: enum names parsed");
            CHECK(std::string(synth_sound_name(s)) == "Caf\xC3\xA9 \"Bass\"", "sound files: unicode + escaped name (%s)", synth_sound_name(s));
            char* j = synth_sound_to_json(s); SynthSound* r = synth_sound_create_json(j);
            CHECK(r && std::string(synth_sound_name(r)) == synth_sound_name(s), "sound files: name survives re-save");
            synth_sound_destroy(r); synth_string_free(j); synth_sound_destroy(s);
        }
    }
    // ---- Live editing: changing the cutoff while a note holds changes the sound, no restart.
    {
        SynthEngine* e = synth_create(48000.0);
        SynthSound* s = synth_sound_create_factory(findPreset("Model D Bass"));
        synth_layer_set_sound(e, 0, s, 0);
        synth_midi(e, 0x90, 36, 100);
        renderEngine(e, 24000);
        auto before = renderEngine(e, 4800);
        synth_sound_set(s, synth_param_index("filter.cutoff"), 3000.0f);
        synth_layer_set_sound(e, 0, s, 1);
        auto after = renderEngine(e, 4800);
        auto hf = [](const std::vector<float>& x) { double h = 0; for (size_t n = 1; n < x.size(); ++n) h += std::fabs(x[n] - x[n - 1]); return h; };
        CHECK(synth_active_voices(e) == 1 && hf(after) > hf(before) * 1.3, "live edit: brighter while the note keeps sounding (voices=%d, x%.1f)", synth_active_voices(e), hf(after) / hf(before));
        synth_sound_destroy(s); synth_destroy(e);
    }
    // ---- Sample-rate change keeps layer setup and tuning.
    {
        SynthEngine* e = synth_create(48000.0);
        synth_set_layer_preset(e, 0, findPreset("808 Sub"));
        renderEngine(e, 256);
        synth_set_sample_rate(e, 44100.0);
        synth_midi(e, 0x90, 45, 100);
        std::vector<float> L(22050), R(22050);
        for (int p = 0; p < 22050; p += 256) synth_render(e, &L[p], &R[p], std::min(256, 22050 - p));
        float hz = zeroCrossFreq(L, 44100.0f, 11025, 22050);
        CHECK(std::fabs(hz - 110.0f) < 2.0f, "sample-rate change: still in tune at 44.1 kHz (%.1f Hz)", hz);
        synth_destroy(e);
    }

    // ---- MIDI device routing: layer 1 listens only to device 7, layer 2 to any device.
    {
        SynthEngine* e = synth_create(48000.0);
        synth_set_layer_preset(e, 0, findPreset("808 Sub"));
        synth_set_layer_midi_source(e, 0, 7);
        synth_set_layer_preset(e, 1, findPreset("FM Tine EP"));
        synth_set_layer_param(e, 1, SYNTH_LAYER_ENABLED, 1);
        synth_midi_from(e, 3, 0x90, 60, 100);  // device 3: only the "any device" layer plays
        renderEngine(e, 960);
        CHECK(synth_active_voices(e) == 1, "MIDI routing: other device reaches only the unassigned layer (%d voices)", synth_active_voices(e));
        synth_midi_from(e, 7, 0x90, 64, 100);  // device 7: both layers
        renderEngine(e, 960);
        CHECK(synth_active_voices(e) == 3, "MIDI routing: assigned device reaches its layer too (%d voices)", synth_active_voices(e));
        synth_midi_from(e, 3, 0x80, 64, 0);    // note-off from the wrong device must not release layer 1
        renderEngine(e, 960);
        synth_note_on(e, 67, 100);             // on-screen keyboard reaches every layer
        renderEngine(e, 960);
        CHECK(synth_active_voices(e) >= 4, "MIDI routing: on-screen keyboard plays every layer (%d voices)", synth_active_voices(e));
        synth_destroy(e);
    }
    // ---- Separate outputs: a layer on outputs 3-4 is silent on 1-2 (and vice versa).
    {
        SynthEngine* e = synth_create(48000.0);
        synth_set_layer_preset(e, 0, findPreset("808 Sub"));
        synth_set_layer_param(e, 0, SYNTH_LAYER_REVERB, 0.0f);
        synth_set_layer_param(e, 0, SYNTH_LAYER_OUTPUT, 1);
        synth_midi(e, 0x90, 45, 110);
        std::vector<float> ch[4];
        float* ptr[4];
        for (int k = 0; k < 4; ++k) { ch[k].assign(4800, 0.0f); ptr[k] = ch[k].data(); }
        for (int pos = 0; pos < 4800; pos += 256) {
            float* off[4]; for (int k = 0; k < 4; ++k) off[k] = ptr[k] + pos;
            synth_render_multi(e, off, 4, std::min(256, 4800 - pos));
        }
        float main = 0, aux = 0;
        for (int i = 0; i < 4800; ++i) { main = std::fmax(main, std::fabs(ch[0][i])); aux = std::fmax(aux, std::fabs(ch[2][i])); }
        CHECK(main < 1e-6f && aux > 0.05f, "separate outputs: layer plays on 3-4 only (main %.4f, 3-4 %.3f)", main, aux);
        // only 2 channels available -> folds back onto the main pair
        std::vector<float> L(4800), R(4800);
        for (int pos = 0; pos < 4800; pos += 256) synth_render(e, &L[pos], &R[pos], std::min(256, 4800 - pos));
        float m2 = 0; for (float v : L) m2 = std::fmax(m2, std::fabs(v));
        CHECK(m2 > 0.05f, "separate outputs: falls back to main when the device has 2 channels (%.3f)", m2);
        synth_destroy(e);
    }

    // ---- Arpeggiator: Up, 1/8 notes at 120 BPM over C2-E2-G2 = 0.25 s per step.
    {
        SynthEngine* e = synth_create(48000.0);
        synth_set_layer_preset(e, 0, findPreset("808 Sub"));
        synth_set_layer_param(e, 0, SYNTH_LAYER_REVERB, 0.0f);
        synth_set_layer_param(e, 0, SYNTH_LAYER_ARP_MODE, SYNTH_ARP_UP);
        synth_set_layer_param(e, 0, SYNTH_LAYER_ARP_RATE, SYNTH_ARP_1_8);
        synth_set_layer_param(e, 0, SYNTH_LAYER_ARP_GATE, 0.9f);
        synth_set_tempo(e, 120.0f);
        renderEngine(e, 256);
        synth_midi(e, 0x90, 43, 100); synth_midi(e, 0x90, 36, 100); synth_midi(e, 0x90, 40, 100);  // played out of order
        auto x = renderEngine(e, 48000 * 2);
        const float want[] = {65.41f, 82.41f, 98.0f, 65.41f, 82.41f, 98.0f};
        bool ok = true; char got[200] = {0}; int len = 0;
        for (int k = 0; k < 6; ++k) {
            size_t a = (size_t)(k * 12000 + 3000), b = (size_t)(k * 12000 + 10000);
            float hz = zeroCrossFreq(x, 48000.0f, a, b);
            len += std::snprintf(got + len, sizeof(got) - (size_t)len, "%.0f ", hz);
            if (std::fabs(hz - want[k]) > want[k] * 0.03f) ok = false;
        }
        CHECK(ok, "arpeggiator Up plays C-E-G-C-E-G on the beat grid (%s)", got);
        // step timing: the energy of each step starts right at its boundary
        auto rmsAt = [&](size_t from, size_t n) { double s2 = 0; for (size_t i = from; i < from + n; ++i) s2 += x[i] * x[i]; return std::sqrt(s2 / (double)n); };
        // gate 0.9: silence (release tail only) just before each boundary is lower than just after
        CHECK(rmsAt(12000, 480) > rmsAt(12000 - 480, 480), "arpeggiator: each step starts on its boundary");
        synth_destroy(e);
    }
    {   // latch: lift the keys, the pattern keeps going; a new chord replaces it
        SynthEngine* e = synth_create(48000.0);
        synth_set_layer_preset(e, 0, findPreset("Synth Pluck"));
        synth_set_layer_param(e, 0, SYNTH_LAYER_ARP_MODE, SYNTH_ARP_UP_DOWN);
        synth_set_layer_param(e, 0, SYNTH_LAYER_ARP_LATCH, 1);
        synth_midi(e, 0x90, 60, 100); synth_midi(e, 0x90, 64, 100);
        renderEngine(e, 9600);
        synth_midi(e, 0x80, 60, 0); synth_midi(e, 0x80, 64, 0);
        auto after = renderEngine(e, 48000);
        float pk = 0; for (size_t i = 24000; i < after.size(); ++i) pk = std::fmax(pk, std::fabs(after[i]));
        CHECK(pk > 0.02f, "arpeggiator latch: keeps playing after the keys are lifted (%.3f)", pk);
        synth_set_layer_param(e, 0, SYNTH_LAYER_ARP_MODE, SYNTH_ARP_OFF);
        renderEngine(e, 48000 * 3);
        CHECK(synth_active_voices(e) == 0, "arpeggiator off: everything stops");
        synth_destroy(e);
    }
    {   // host sync: with the transport running, steps lock to the host's beat grid
        SynthEngine* e = synth_create(48000.0);
        synth_set_layer_preset(e, 0, findPreset("808 Sub"));
        synth_set_layer_param(e, 0, SYNTH_LAYER_ARP_MODE, SYNTH_ARP_UP);
        synth_set_layer_param(e, 0, SYNTH_LAYER_ARP_RATE, SYNTH_ARP_1_4);
        renderEngine(e, 256);
        synth_set_host_clock(e, 120.0, 10.5, 1);  // half-way through a beat
        synth_midi(e, 0x90, 36, 100);
        std::vector<float> L(24000), R(24000);
        double beat = 10.5;
        for (int p = 0; p < 24000; p += 256) {
            int n = std::min(256, 24000 - p);
            synth_set_host_clock(e, 120.0, beat, 1);
            synth_render(e, &L[p], &R[p], n);
            beat += n * 120.0 / 60.0 / 48000.0;
        }
        float early = 0, late = 0;
        for (int i = 0; i < 11000; ++i) early = std::fmax(early, std::fabs(L[i]));       // before beat 11
        for (int i = 12000; i < 20000; ++i) late = std::fmax(late, std::fabs(L[i]));      // after beat 11
        CHECK(early < 0.01f && late > 0.05f, "arpeggiator host sync: first note waits for the next beat (%.3f / %.3f)", early, late);
        synth_destroy(e);
    }

    std::printf("\n%s (%d failure%s)\n", failures ? "FAILED" : "ALL PASSED", failures, failures == 1 ? "" : "s");
    return failures ? 1 : 0;
}
