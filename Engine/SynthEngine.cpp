// SynthEngine.cpp — layers ("parts"), voice allocation, MIDI handling, mixing.
#include "SynthEngine.h"

#include <atomic>
#include <chrono>
#include <cstdio>
#include <new>
#include <thread>

#include "DSP.h"
#include "Effects.h"
#include "Preset.h"
#include "Voice.h"

namespace syn {

const Preset* soundPreset(const SynthSound* s);  // SoundFile.cpp

const SineTable& sineTable() {
    static const SineTable table;
    return table;
}

// ------------------------------------------------------------------ SPSC queue
struct Command {
    enum Type : uint8_t { Midi, NoteOn, NoteOff, ModWheel, Bend, AllOff, LayerPreset, LayerParam, MasterVol, Sustain, LayerSource, Tempo };
    Type type;
    uint8_t a, b, c;
    int32_t i;
    float f;
};

template <int N>
struct SpscQueue {
    Command items[N];
    std::atomic<uint32_t> head{0}, tail{0};
    bool push(const Command& c) {
        uint32_t t = tail.load(std::memory_order_relaxed);
        uint32_t h = head.load(std::memory_order_acquire);
        if (t - h >= (uint32_t)N) return false;  // full: drop
        items[t % N] = c;
        tail.store(t + 1, std::memory_order_release);
        return true;
    }
    bool pop(Command& c) {
        uint32_t h = head.load(std::memory_order_relaxed);
        uint32_t t = tail.load(std::memory_order_acquire);
        if (h == t) return false;
        c = items[h % N];
        head.store(h + 1, std::memory_order_release);
        return true;
    }
};

// ------------------------------------------------------------------ Part (layer)
class Part {
public:
    static constexpr int kMaxVoices = 16;
    static constexpr int kMaxBlock = 256;

    // layer settings
    bool enabled = false;
    float volume = 0.8f, pan = 0.0f;
    int octave = 0, transpose = 0, keyLow = 0, keyHigh = 127, channel = 0;
    float reverbSend = 0.15f;

    void init(float hostRate, int index) {
        hostFs = hostRate;
        fs = hostRate * 2.0f;
        for (int v = 0; v < kMaxVoices; ++v) voices[v].init(fs, 0x1234567u * (uint32_t)(v + 1) + 0x9E37u * (uint32_t)(index + 1));
        modfx.init(hostFs);
        leslie.init(hostFs);
        dc.setCutoff(6.0f, fs);
        for (int i = 0; i < 128; ++i) noteMap[i] = -1;
        setPreset(0);
    }

    void setPreset(int index) {
        allSoundOff();
        preset = presetAt(index);
        reverbSend = preset.reverbSend;
        modfx.mode = preset.chorus;
        modfx.mix = preset.chorusMix;
        modfx.reset(); leslie.reset(); decim.reset(); dc.reset();
        satPrev = 0.0f;
    }

    void setParam(int param, float v) {
        switch (param) {
            case SYNTH_LAYER_ENABLED: { bool e = v > 0.5f; if (!e && enabled) allNotesOff(); enabled = e; break; }
            case SYNTH_LAYER_VOLUME: volume = clampf(v, 0.0f, 1.0f); break;
            case SYNTH_LAYER_PAN: pan = clampf(v, -1.0f, 1.0f); break;
            case SYNTH_LAYER_OCTAVE: allNotesOff(); octave = (int)std::lround(clampf(v, -3, 3)); break;
            case SYNTH_LAYER_TRANSPOSE: allNotesOff(); transpose = (int)std::lround(clampf(v, -24, 24)); break;
            case SYNTH_LAYER_KEY_LOW: keyLow = (int)clampf(v, 0, 127); break;
            case SYNTH_LAYER_KEY_HIGH: keyHigh = (int)clampf(v, 0, 127); break;
            case SYNTH_LAYER_CHANNEL: channel = (int)clampf(v, 0, 16); break;
            case SYNTH_LAYER_TONE: state.tone = clampf(v, -1.0f, 1.0f); break;
            case SYNTH_LAYER_ATTACK: state.attackScale = std::pow(4.0f, clampf(v, -1.0f, 1.0f)); break;
            case SYNTH_LAYER_RELEASE: state.releaseScale = std::pow(4.0f, clampf(v, -1.0f, 1.0f)); break;
            case SYNTH_LAYER_REVERB: reverbSend = clampf(v, 0.0f, 1.0f); break;
            case SYNTH_LAYER_OUTPUT: output = (int)clampf(v, 0, SYNTH_MAX_OUTPUT_PAIRS - 1); break;
            case SYNTH_LAYER_ARP_MODE: {
                int m = (int)clampf(v, 0, SYNTH_ARP_MODE_COUNT - 1);
                if (m != arp.mode) { allNotesOff(); arp.mode = m; }
                break;
            }
            case SYNTH_LAYER_ARP_RATE: arp.rate = (int)clampf(v, 0, SYNTH_ARP_RATE_COUNT - 1); break;
            case SYNTH_LAYER_ARP_OCTAVES: arp.octaves = (int)clampf(v, 1, 4); break;
            case SYNTH_LAYER_ARP_GATE: arp.gate = clampf(v, 0.05f, 1.0f); break;
            case SYNTH_LAYER_ARP_SWING: arp.swing = clampf(v, 0.0f, 1.0f); break;
            case SYNTH_LAYER_ARP_LATCH: {
                bool l = v > 0.5f;
                if (!l && arp.latch) { arp.latch = false; arpDropReleasedKeys(); }
                arp.latch = l;
                break;
            }
            default: break;
        }
    }

    // ---- sound hand-off from the UI thread (lock-free, one pending sound per layer)
    struct SoundSlot {
        Preset preset;
        char name[64] = {0}, category[32] = {0};
        bool keepVoices = false;
        std::atomic<int> state{0};  // 0 = free, 1 = written by UI, waiting for audio
    } slot;

    // UI thread. Returns false if the audio thread hasn't picked up the previous one yet.
    bool offerSound(const Preset& p, const char* name, const char* cat, bool keep) {
        if (slot.state.load(std::memory_order_acquire) != 0) return false;
        slot.preset = p;
        std::snprintf(slot.name, sizeof slot.name, "%s", name ? name : "");
        std::snprintf(slot.category, sizeof slot.category, "%s", cat ? cat : "");
        slot.keepVoices = keep;
        slot.state.store(1, std::memory_order_release);
        return true;
    }

    // Audio thread, start of each render.
    void collectSound() {
        if (slot.state.load(std::memory_order_acquire) != 1) return;
        std::memcpy(nameBuf, slot.name, sizeof nameBuf);
        std::memcpy(catBuf, slot.category, sizeof catBuf);
        if (slot.keepVoices) {
            ChorusMode oldMode = preset.chorus;
            preset = slot.preset;  // voices point at `preset`: they pick the change up live
            if (preset.chorus != oldMode) { modfx.reset(); leslie.reset(); }
        } else {
            allSoundOff();
            preset = slot.preset;
            modfx.reset(); leslie.reset(); decim.reset(); dc.reset();
        }
        preset.name = nameBuf; preset.category = catBuf;
        modfx.mode = preset.chorus;
        modfx.mix = preset.chorusMix;
        reverbSend = preset.reverbSend;
        slot.state.store(0, std::memory_order_release);
    }

    // Non-realtime: re-initialise for a new sample rate, keeping sound and settings.
    void setSampleRate(float hostRate, int index) {
        hostFs = hostRate;
        fs = hostRate * 2.0f;
        for (int v = 0; v < kMaxVoices; ++v) voices[v].init(fs, 0x1234567u * (uint32_t)(v + 1) + 0x9E37u * (uint32_t)(index + 1));
        modfx.init(hostFs); leslie.init(hostFs);
        dc.setCutoff(6.0f, fs);
        decim.reset(); dc.reset();
        for (int i = 0; i < 128; ++i) noteMap[i] = -1;
        stackSize = 0; sustain = false; tailSamples = 0;
    }

    // MIDI routing: a layer listens to one channel (0 = omni) from one device
    // (midiSource 0 = any device). Source 0 on a message means the on-screen keyboard
    // or a plug-in host: those always reach every layer.
    int midiSource = 0;
    int output = 0;  // output pair: 0 = main (1-2), 1 = 3-4, 2 = 5-6, 3 = 7-8
    bool listens(int ch, int src) const {
        return (channel == 0 || channel == ch + 1) && (midiSource == 0 || src == 0 || midiSource == src);
    }
    bool accepts(int ch, int src) const { return enabled && listens(ch, src); }

    void noteOn(int ch, int src, int key, int velocity) {
        if (!accepts(ch, src) || key < keyLow || key > keyHigh) return;
        int n = key + octave * 12 + transpose;
        if (n < 0 || n > 127) return;
        if (noteMap[key] >= 0) noteOff(ch, src, key);  // same key re-struck without off
        noteMap[key] = n;
        float vel = clampf((float)velocity / 127.0f, 0.0f, 1.0f);
        if (arp.mode != SYNTH_ARP_OFF) { arpKeyDown(n, vel); return; }
        startNote(n, vel);
    }

    // A note starts sounding (from a key, or from the arpeggiator).
    void startNote(int n, float vel) {
        if (preset.voiceMode == kPoly) {
            Voice* v = allocate(n);
            bool glide = preset.glide > 0.0f && (!preset.glideLegatoOnly || heldCount() > 0);
            v->start(&preset, &state, n, vel, lastPitch, true, glide, ++ageCounter);
            lastPitch = (float)n;
        } else {
            pushStack(n, vel);
            Voice& v = voices[0];
            bool othersHeld = stackSize > 1;
            bool legato = preset.voiceMode == kLegato && othersHeld && v.active() && v.gate;
            bool glide = preset.glide > 0.0f && (!preset.glideLegatoOnly || othersHeld);
            v.start(&preset, &state, n, vel, lastPitch, !legato, glide, ++ageCounter);
            lastPitch = (float)n;
        }
    }

    void noteOff(int ch, int src, int key) {
        if (key < 0 || key > 127) return;
        if (!listens(ch, src)) return;
        int n = noteMap[key];
        if (n < 0) return;
        noteMap[key] = -1;
        if (arp.mode != SYNTH_ARP_OFF) { arpKeyUp(n); return; }
        stopNote(n, true);
    }

    // A note stops sounding. Arpeggiator notes ignore the sustain pedal (the pedal holds
    // the arpeggiated chord instead).
    void stopNote(int n, bool honourSustain) {
        if (preset.voiceMode == kPoly) {
            for (auto& v : voices) {
                if (v.note == n && v.gate) {
                    if (sustain && honourSustain) { v.gate = false; v.sustained = true; }
                    else v.release();
                }
            }
        } else {
            removeStack(n);
            Voice& v = voices[0];
            if (stackSize > 0) {
                // fall back to the most recent key still held (legato, glides if set)
                int back = stack[stackSize - 1];
                if (v.note != back) v.start(&preset, &state, back, stackVel[stackSize - 1], lastPitch, preset.voiceMode == kMono, preset.glide > 0.0f, ++ageCounter);
                lastPitch = (float)back;
            } else if (v.note == n) {
                if (sustain && honourSustain) { v.gate = false; v.sustained = true; }
                else v.release();
            }
        }
    }

    void setSustain(int ch, int src, bool on) {
        if (!listens(ch, src)) return;
        sustain = on;
        if (!on) for (auto& v : voices) if (v.sustained) { v.sustained = false; v.release(); }
        if (!on && arp.mode != SYNTH_ARP_OFF) arpPedalUp();
    }
    void setModWheel(int ch, int src, float v) {
        if (!listens(ch, src)) return;
        state.modWheel = v;
        leslie.fast = v > 0.5f;
    }
    void setBend(int ch, int src, float v) {
        if (!listens(ch, src)) return;
        state.pitchBend = v;
    }

    void allNotesOff() {
        for (int i = 0; i < 128; ++i) noteMap[i] = -1;
        stackSize = 0; sustain = false;
        arpHeldCount = 0; arpSoundingCount = 0; arpRunning = false; arpPhysicalDown = 0;
        for (auto& v : voices) { v.sustained = false; if (v.gate) v.release(); }
    }
    void allSoundOff() {
        allNotesOff();
        for (auto& v : voices) v.kill();
    }

    int activeVoices() const { int c = 0; for (auto& v : voices) if (v.active()) ++c; return c; }

    // Render n host frames (n <= kMaxBlock), mix into L/R and the reverb send bus.
    // beat0 = musical position (in beats) at the first frame; bps = beats per frame.
    void render(float* L, float* R, float* sendL, float* sendR, int n, double beat0, double bps, bool hostPlaying) {
        if (!enabled && activeVoices() == 0) return;
        const int n2 = n * 2;
        std::memset(os, 0, sizeof(float) * (size_t)n2);
        int pos = 0;
        if (arp.mode != SYNTH_ARP_OFF && (arpHeldCount > 0 || arpSoundingCount > 0)) {
            // Split the block at arpeggiator events so every step lands on its exact sample.
            for (int guard = 0; pos < n && guard < 64; ++guard) {
                double now = beat0 + pos * bps;
                if (arpHeldCount > 0 && !arpRunning) arpStart(now, hostPlaying);
                double next = 1e300;
                if (arpRunning && arpHeldCount > 0) next = arpNextBeat;
                if (arpSoundingCount > 0) next = std::min(next, arpOffBeat);
                int ev = next >= 1e299 ? n : (int)std::ceil((next - beat0) / bps - 1e-9);
                ev = std::max(pos, std::min(ev, n));
                if (ev > pos) { renderVoices(pos, ev - pos); pos = ev; }
                if (pos >= n) break;
                double at = beat0 + pos * bps + 1e-9;
                if (arpSoundingCount > 0 && arpOffBeat <= at) arpNotesOff();
                if (arpRunning && arpHeldCount > 0 && arpNextBeat <= at) arpStep();
                else if (arpHeldCount == 0 && arpSoundingCount == 0) break;
            }
            if (arpHeldCount == 0) arpRunning = false;
        }
        if (pos < n) renderVoices(pos, n - pos);
        bool any = activeVoices() > 0;
        if (!any && tailSamples <= 0) return;
        tailSamples = any ? (int)(hostFs * 3.0f) : tailSamples - n;

        // output stage saturation + DC block (still oversampled)
        if (preset.postSat > 0.0f) {
            for (int i = 0; i < n2; ++i) os[i] = dc.process(warmSat(os[i], preset.postSat));
        }
        decim.process(os, mono, n);

        if (preset.chorus == kLeslie) leslie.process(mono, wl, wr, n);
        else modfx.process(mono, wl, wr, n);

        // equal-power pan, layer volume (squared for a natural fader law)
        float p = (pan + 1.0f) * 0.25f * kPi;
        float vol = volume * volume * 1.4f * preset.level;
        float gl = std::cos(p) * vol * 1.41421f, gr = std::sin(p) * vol * 1.41421f;
        for (int i = 0; i < n; ++i) {
            float l = wl[i] * gl, r = wr[i] * gr;
            L[i] += l; R[i] += r;
            sendL[i] += l * reverbSend; sendR[i] += r * reverbSend;
        }
    }

private:
    // ================================================================ arpeggiator
    struct ArpSettings {
        int mode = SYNTH_ARP_OFF;
        int rate = 3;        // index into kArpRates (1/16)
        int octaves = 1;
        float gate = 0.5f;   // fraction of a step the note sounds
        float swing = 0.0f;  // 0..1 (delays every second step by up to half a step)
        bool latch = false;
    } arp;
    static constexpr double kArpRates[SYNTH_ARP_RATE_COUNT] = {1.0, 0.5, 1.0 / 3.0, 0.25, 1.0 / 6.0, 0.125};

    int arpHeld[32]; float arpHeldVel[32]; bool arpHeldPhysical[32]; int arpHeldCount = 0;
    int arpSounding[32]; int arpSoundingCount = 0;
    bool arpRunning = false;
    double arpGridBeat = 0;   // un-swung position of the next step
    double arpNextBeat = 0;   // actual (swung) position of the next step
    double arpOffBeat = 0;
    long arpStepIndex = 0;
    int arpPhysicalDown = 0;  // keys physically held (for latch)
    Rng arpRng{0xA5A5F00Du};

    void renderVoices(int start, int len) {
        for (auto& v : voices) if (v.active()) v.render(os + 2 * start, 2 * len);
    }

    void arpKeyDown(int n, float vel) {
        // Latch: the first key after all keys were lifted starts a new chord.
        if (arp.latch && arpPhysicalDown == 0) { arpHeldCount = 0; }
        arpPhysicalDown++;
        for (int i = 0; i < arpHeldCount; ++i) if (arpHeld[i] == n) { arpHeldPhysical[i] = true; arpHeldVel[i] = vel; return; }
        if (arpHeldCount >= 32) return;
        arpHeld[arpHeldCount] = n; arpHeldVel[arpHeldCount] = vel; arpHeldPhysical[arpHeldCount] = true;
        arpHeldCount++;
    }

    void arpKeyUp(int n) {
        if (arpPhysicalDown > 0) arpPhysicalDown--;
        for (int i = 0; i < arpHeldCount; ++i) {
            if (arpHeld[i] != n) continue;
            arpHeldPhysical[i] = false;
            if (!arp.latch && !sustain) arpRemoveAt(i);
            return;
        }
    }

    void arpRemoveAt(int i) {
        for (int j = i + 1; j < arpHeldCount; ++j) { arpHeld[j - 1] = arpHeld[j]; arpHeldVel[j - 1] = arpHeldVel[j]; arpHeldPhysical[j - 1] = arpHeldPhysical[j]; }
        arpHeldCount--;
    }

    void arpDropReleasedKeys() {
        for (int i = arpHeldCount - 1; i >= 0; --i) if (!arpHeldPhysical[i]) arpRemoveAt(i);
    }

    void arpPedalUp() { if (!arp.latch) arpDropReleasedKeys(); }

    void arpStart(double now, bool hostPlaying) {
        const double step = kArpRates[arp.rate];
        // With the host's transport running, lock to its grid; otherwise start on the key press.
        arpGridBeat = hostPlaying ? std::ceil(now / step - 1e-9) * step : now;
        arpNextBeat = arpGridBeat;
        arpStepIndex = 0;
        arpRunning = true;
    }

    void arpNotesOff() {
        for (int i = 0; i < arpSoundingCount; ++i) stopNote(arpSounding[i], false);
        arpSoundingCount = 0;
    }

    // Builds the note order for the current mode into seq; returns its length.
    int arpSequence(int* seq, float* vel) {
        int base[32]; float bv[32]; int nb = arpHeldCount;
        for (int i = 0; i < nb; ++i) { base[i] = arpHeld[i]; bv[i] = arpHeldVel[i]; }
        if (arp.mode != SYNTH_ARP_AS_PLAYED) {  // sort low -> high
            for (int i = 1; i < nb; ++i)
                for (int j = i; j > 0 && base[j] < base[j - 1]; --j) { std::swap(base[j], base[j - 1]); std::swap(bv[j], bv[j - 1]); }
        }
        int len = 0;
        for (int o = 0; o < arp.octaves; ++o)
            for (int i = 0; i < nb && len < 128; ++i) {
                int note = base[i] + 12 * o;
                if (note > 127) continue;
                seq[len] = note; vel[len] = bv[i]; len++;
            }
        if (arp.mode == SYNTH_ARP_DOWN) {
            for (int i = 0; i < len / 2; ++i) { std::swap(seq[i], seq[len - 1 - i]); std::swap(vel[i], vel[len - 1 - i]); }
        } else if (arp.mode == SYNTH_ARP_UP_DOWN && len > 2) {
            int up = len;
            for (int i = up - 2; i >= 1 && len < 256; --i) { seq[len] = seq[i]; vel[len] = vel[i]; len++; }
        }
        return len;
    }

    void arpStep() {
        const double step = kArpRates[arp.rate];
        arpNotesOff();
        if (arp.mode == SYNTH_ARP_CHORD) {
            for (int i = 0; i < arpHeldCount && arpSoundingCount < 32; ++i)
                for (int o = 0; o < arp.octaves && arpSoundingCount < 32; ++o) {
                    int note = arpHeld[i] + 12 * o;
                    if (note > 127) continue;
                    startNote(note, arpHeldVel[i]);
                    arpSounding[arpSoundingCount++] = note;
                }
        } else {
            int seq[256]; float vel[256];
            int len = arpSequence(seq, vel);
            if (len > 0) {
                int idx = arp.mode == SYNTH_ARP_RANDOM ? (int)(arpRng.next() % (uint32_t)len) : (int)(arpStepIndex % len);
                startNote(seq[idx], vel[idx]);
                arpSounding[arpSoundingCount++] = seq[idx];
            }
        }
        arpOffBeat = arpNextBeat + step * arp.gate * (arp.gate >= 0.999f ? 0.98 : 1.0);
        arpStepIndex++;
        arpGridBeat += step;
        // swing: every second step is pushed late by up to half a step
        arpNextBeat = arpGridBeat + ((arpStepIndex & 1) ? arp.swing * 0.5 * step : 0.0);
    }

    float hostFs = 48000.0f, fs = 96000.0f;
    Preset preset;
    PartState state;
    Voice voices[kMaxVoices];
    HalfbandDecimator decim;
    DCBlocker dc;
    ModFX modfx;
    Leslie leslie;
    float satPrev = 0.0f;
    int tailSamples = 0;
    char nameBuf[64] = {0}, catBuf[32] = {0};

    int noteMap[128];
    bool sustain = false;
    uint32_t ageCounter = 0;
    float lastPitch = 48.0f;

    int stack[16], stackSize = 0;
    float stackVel[16];

    float os[kMaxBlock * 2];
    float mono[kMaxBlock], wl[kMaxBlock], wr[kMaxBlock];

    int heldCount() const { int c = 0; for (auto& v : voices) if (v.gate && v.active()) ++c; return c; }

    void pushStack(int n, float vel) {
        removeStack(n);
        if (stackSize == 16) { for (int i = 1; i < 16; ++i) { stack[i - 1] = stack[i]; stackVel[i - 1] = stackVel[i]; } stackSize--; }
        stack[stackSize] = n; stackVel[stackSize] = vel; stackSize++;
    }
    void removeStack(int n) {
        for (int i = 0; i < stackSize; ++i) {
            if (stack[i] == n) {
                for (int j = i + 1; j < stackSize; ++j) { stack[j - 1] = stack[j]; stackVel[j - 1] = stackVel[j]; }
                stackSize--; return;
            }
        }
    }

    Voice* allocate(int n) {
        const int limit = std::min(std::max(preset.polyphony, 1), kMaxVoices);
        // 1. same note already sounding (re-strike) — reuse it, like a real key
        for (int i = 0; i < limit; ++i) if (voices[i].note == n && voices[i].active()) return &voices[i];
        // 2. a free voice
        for (int i = 0; i < limit; ++i) if (!voices[i].active()) return &voices[i];
        // 3. the quietest released voice, 4. otherwise the oldest held one
        Voice* best = nullptr; float bestLevel = 1e9f;
        for (int i = 0; i < limit; ++i) {
            if (!voices[i].gate && !voices[i].sustained && voices[i].ampLevel() < bestLevel) { bestLevel = voices[i].ampLevel(); best = &voices[i]; }
        }
        if (best) return best;
        for (int i = 0; i < limit; ++i) if (!voices[i].gate && voices[i].ampLevel() < bestLevel) { bestLevel = voices[i].ampLevel(); best = &voices[i]; }
        if (best) return best;
        best = &voices[0];
        for (int i = 1; i < limit; ++i) if (voices[i].age < best->age) best = &voices[i];
        return best;
    }
};

}  // namespace syn

using namespace syn;

// ------------------------------------------------------------------ Engine
struct SynthEngine {
    float fs = 48000.0f;
    Part parts[SYNTH_NUM_LAYERS];
    Reverb reverb;
    SpscQueue<1024> midiQ;
    SpscQueue<512> uiQ;
    std::atomic_flag uiLock = ATOMIC_FLAG_INIT;
    float master = 0.7f;
    float limGain[SYNTH_MAX_OUTPUT_PAIRS] = {1.0f, 1.0f, 1.0f, 1.0f};
    std::atomic<float> peak{0.0f};
    std::atomic<int32_t> voices{0};
    float busL[SYNTH_MAX_OUTPUT_PAIRS][Part::kMaxBlock], busR[SYNTH_MAX_OUTPUT_PAIRS][Part::kMaxBlock];
    float sL[Part::kMaxBlock], sR[Part::kMaxBlock];
    // musical clock (arpeggiators): free-running in the app, locked to the host in a plug-in
    double tempo = 120.0;
    double beatPos = 0.0;
    bool hostPlaying = false;

    void handleMidi(int src, uint8_t status, uint8_t d1, uint8_t d2) {
        const int type = status & 0xF0, ch = status & 0x0F;
        switch (type) {
            case 0x90:
                if (d2 > 0) { for (auto& p : parts) p.noteOn(ch, src, d1, d2); break; }
                [[fallthrough]];
            case 0x80: for (auto& p : parts) p.noteOff(ch, src, d1); break;
            case 0xB0:
                if (d1 == 1) for (auto& p : parts) p.setModWheel(ch, src, d2 / 127.0f);
                else if (d1 == 64) for (auto& p : parts) p.setSustain(ch, src, d2 >= 64);
                else if (d1 == 120) for (auto& p : parts) p.allSoundOff();
                else if (d1 == 123 || d1 == 121) for (auto& p : parts) p.allNotesOff();
                break;
            case 0xE0: {
                int v = ((int)d2 << 7) | d1;
                float b = (float)(v - 8192) / 8192.0f;
                for (auto& p : parts) p.setBend(ch, src, clampf(b, -1.0f, 1.0f));
                break;
            }
            default: break;
        }
    }

    void apply(const Command& c) {
        switch (c.type) {
            case Command::Midi: handleMidi(c.i, c.a, c.b, c.c); break;
            case Command::NoteOn: handleMidi(0, 0x90, c.a, c.b); break;
            case Command::NoteOff: handleMidi(0, 0x80, c.a, 0); break;
            case Command::ModWheel: for (auto& p : parts) p.setModWheel(0, 0, c.f); break;
            case Command::Bend: for (auto& p : parts) p.setBend(0, 0, c.f); break;
            case Command::AllOff: for (auto& p : parts) p.allSoundOff(); break;
            case Command::Sustain: for (auto& p : parts) p.setSustain(0, 0, c.a != 0); break;
            case Command::LayerPreset: if (c.a < SYNTH_NUM_LAYERS) parts[c.a].setPreset(c.i); break;
            case Command::LayerParam: if (c.a < SYNTH_NUM_LAYERS) parts[c.a].setParam(c.i, c.f); break;
            case Command::LayerSource:
                if (c.a < SYNTH_NUM_LAYERS) { parts[c.a].allNotesOff(); parts[c.a].midiSource = c.i; }
                break;
            case Command::MasterVol: master = clampf(c.f, 0.0f, 1.0f); break;
            case Command::Tempo: tempo = clampf(c.f, 30.0f, 300.0f); break;
        }
    }

    // Renders into `pairs` stereo outputs (channels[2k], channels[2k+1]). A layer whose
    // output pair doesn't exist on this device plays on the main pair instead.
    void render(float* const* channels, int pairs, int frames) {
        for (auto& p : parts) p.collectSound();
        Command c;
        while (uiQ.pop(c)) apply(c);
        while (midiQ.pop(c)) apply(c);

        pairs = std::max(1, std::min(pairs, (int)SYNTH_MAX_OUTPUT_PAIRS));
        float pk = 0.0f;
        int done = 0;
        const float rel = std::exp(-1.0f / (0.12f * fs));
        while (done < frames) {
            int n = std::min(frames - done, (int)Part::kMaxBlock);
            for (int b = 0; b < pairs; ++b) {
                std::memset(busL[b], 0, sizeof(float) * (size_t)n); std::memset(busR[b], 0, sizeof(float) * (size_t)n);
            }
            std::memset(sL, 0, sizeof(float) * (size_t)n); std::memset(sR, 0, sizeof(float) * (size_t)n);
            const double bps = tempo / 60.0 / (double)fs;
            for (auto& p : parts) {
                int b = p.output < pairs ? p.output : 0;
                p.render(busL[b], busR[b], sL, sR, n, beatPos, bps, hostPlaying);
            }
            beatPos += n * bps;
            reverb.process(sL, sR, busL[0], busR[0], n);  // the room lives on the main outputs
            // per output pair: master gain + transparent peak limiter
            for (int b = 0; b < pairs; ++b) {
                float* outL = channels[2 * b] + done;
                float* outR = channels[2 * b + 1] + done;
                float& g = limGain[b];
                for (int i = 0; i < n; ++i) {
                    float l = busL[b][i] * master, r = busR[b][i] * master;
                    float a = std::max(std::fabs(l), std::fabs(r));
                    float target = a > 0.92f ? 0.92f / a : 1.0f;
                    if (target < g) g = target; else g = target + (g - target) * rel;
                    l = clampf(l * g, -0.98f, 0.98f); r = clampf(r * g, -0.98f, 0.98f);
                    outL[i] = l; outR[i] = r;
                    pk = std::max(pk, std::max(std::fabs(l), std::fabs(r)));
                }
            }
            done += n;
        }
        peak.store(pk, std::memory_order_relaxed);
        int v = 0; for (auto& p : parts) v += p.activeVoices();
        voices.store(v, std::memory_order_relaxed);
    }
};

extern "C" {

SynthEngine* synth_create(double sampleRate) {
    (void)sineTable();
    SynthEngine* e = new (std::nothrow) SynthEngine();
    if (!e) return nullptr;
    e->fs = (float)sampleRate;
    for (int i = 0; i < SYNTH_NUM_LAYERS; ++i) e->parts[i].init(e->fs, i);
    e->parts[0].enabled = true;
    e->reverb.init(e->fs);
    return e;
}

void synth_destroy(SynthEngine* e) { delete e; }

void synth_render(SynthEngine* e, float* l, float* r, int32_t frames) {
    if (!e) { std::memset(l, 0, sizeof(float) * (size_t)frames); std::memset(r, 0, sizeof(float) * (size_t)frames); return; }
    float* ch[2] = {l, r};
    e->render(ch, 1, frames);
}

static inline void pushUI(SynthEngine* e, Command c) {
    if (!e) return;
    // Several non-audio threads may send commands (UI, plug-in host): serialise the
    // producers. The audio thread (consumer) never touches this lock.
    while (e->uiLock.test_and_set(std::memory_order_acquire)) {}
    e->uiQ.push(c);
    e->uiLock.clear(std::memory_order_release);
}

void synth_render_multi(SynthEngine* e, float* const* channels, int32_t channelCount, int32_t frames) {
    if (!e || !channels || channelCount < 2) return;
    int pairs = std::min((int)channelCount / 2, (int)SYNTH_MAX_OUTPUT_PAIRS);
    e->render(channels, pairs, frames);
    for (int c = pairs * 2; c < channelCount; ++c)  // extra channels (odd count, > 8): silence
        if (channels[c]) std::memset(channels[c], 0, sizeof(float) * (size_t)frames);
}

void synth_midi_from(SynthEngine* e, int32_t source, uint8_t status, uint8_t d1, uint8_t d2) {
    if (!e) return;
    Command c{Command::Midi, status, d1, d2, source, 0.0f};
    e->midiQ.push(c);
}

void synth_set_tempo(SynthEngine* e, float bpm) { pushUI(e, {Command::Tempo, 0, 0, 0, 0, bpm}); }

void synth_set_host_clock(SynthEngine* e, double bpm, double beatPosition, int32_t playing) {
    if (!e) return;
    if (bpm > 1.0) e->tempo = std::min(300.0, std::max(30.0, bpm));
    e->hostPlaying = playing != 0;
    // Follow the host's position while its transport runs; otherwise keep our own clock
    // running so the arpeggiator still works for live playing with the transport stopped.
    if (e->hostPlaying) e->beatPos = beatPosition;
}

void synth_set_layer_midi_source(SynthEngine* e, int32_t layer, int32_t source) {
    pushUI(e, {Command::LayerSource, (uint8_t)layer, 0, 0, source, 0});
}

void synth_midi(SynthEngine* e, uint8_t status, uint8_t d1, uint8_t d2) {
    if (!e) return;
    Command c{Command::Midi, status, d1, d2, 0, 0.0f};
    e->midiQ.push(c);
}
void synth_note_on(SynthEngine* e, int32_t note, int32_t vel) { pushUI(e, {Command::NoteOn, (uint8_t)note, (uint8_t)vel, 0, 0, 0}); }
void synth_note_off(SynthEngine* e, int32_t note) { pushUI(e, {Command::NoteOff, (uint8_t)note, 0, 0, 0, 0}); }
void synth_mod_wheel(SynthEngine* e, float v) { pushUI(e, {Command::ModWheel, 0, 0, 0, 0, v}); }
void synth_pitch_bend(SynthEngine* e, float v) { pushUI(e, {Command::Bend, 0, 0, 0, 0, v}); }
void synth_all_notes_off(SynthEngine* e) { pushUI(e, {Command::AllOff, 0, 0, 0, 0, 0}); }
void synth_sustain(SynthEngine* e, int32_t on) { pushUI(e, {Command::Sustain, (uint8_t)(on ? 1 : 0), 0, 0, 0, 0}); }
void synth_set_layer_preset(SynthEngine* e, int32_t layer, int32_t idx) {
    pushUI(e, {Command::LayerPreset, (uint8_t)layer, 0, 0, idx, 0});
}
void synth_set_layer_param(SynthEngine* e, int32_t layer, int32_t param, float v) {
    pushUI(e, {Command::LayerParam, (uint8_t)layer, 0, 0, param, v});
}
void synth_set_master_volume(SynthEngine* e, float v) { pushUI(e, {Command::MasterVol, 0, 0, 0, 0, v}); }

void synth_layer_set_sound(SynthEngine* e, int32_t layer, const SynthSound* sound, int32_t keepVoices) {
    const Preset* p = soundPreset(sound);
    if (!e || !p || layer < 0 || layer >= SYNTH_NUM_LAYERS) return;
    // If the audio thread hasn't collected the previous sound yet (e.g. a slider moving
    // fast), wait briefly; if audio isn't running at all, give up after ~50 ms.
    for (int tries = 0; tries < 50; ++tries) {
        if (e->parts[layer].offerSound(*p, synth_sound_name(sound), synth_sound_category(sound), keepVoices != 0)) return;
        std::this_thread::sleep_for(std::chrono::milliseconds(1));
    }
}

void synth_set_sample_rate(SynthEngine* e, double sampleRate) {
    if (!e || sampleRate < 8000.0 || (float)sampleRate == e->fs) return;
    e->fs = (float)sampleRate;
    for (int i = 0; i < SYNTH_NUM_LAYERS; ++i) e->parts[i].setSampleRate(e->fs, i);
    e->reverb.clear();
    e->reverb.init(e->fs);
    for (auto& g : e->limGain) g = 1.0f;
}

int32_t synth_preset_count(void) { return presetCount(); }
const char* synth_preset_name(int32_t i) { return (i >= 0 && i < presetCount()) ? presetAt(i).name : ""; }
const char* synth_preset_category(int32_t i) { return (i >= 0 && i < presetCount()) ? presetAt(i).category : ""; }
float synth_preset_default_reverb(int32_t i) { return (i >= 0 && i < presetCount()) ? presetAt(i).reverbSend : 0.0f; }
float synth_output_peak(SynthEngine* e) { return e ? e->peak.load(std::memory_order_relaxed) : 0.0f; }
int32_t synth_active_voices(SynthEngine* e) { return e ? e->voices.load(std::memory_order_relaxed) : 0; }

}  // extern "C"
