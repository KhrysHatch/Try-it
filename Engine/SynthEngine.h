// SynthEngine.h — plain C interface so Swift (or anything else) can drive the engine.
//
// Threading:
//   * synth_render()                 — audio thread only.
//   * synth_midi()                   — the MIDI thread, or the audio thread itself (plug-in).
//   * every other setter / note call — any non-audio thread (UI, plug-in host).
// Commands reach the audio thread through queues the audio thread drains without
// locking, so nothing here ever blocks audio.
#ifndef SYNTH_ENGINE_H
#define SYNTH_ENGINE_H

#include <stdint.h>

#include "SoundFile.h"

#ifdef __cplusplus
extern "C" {
#endif

#define SYNTH_NUM_LAYERS 4
#define SYNTH_MAX_OUTPUT_PAIRS 4  // up to 8 output channels

typedef struct SynthEngine SynthEngine;

typedef enum {
    SYNTH_LAYER_ENABLED = 0,   // 0 / 1
    SYNTH_LAYER_VOLUME = 1,    // 0..1
    SYNTH_LAYER_PAN = 2,       // -1..1
    SYNTH_LAYER_OCTAVE = 3,    // -3..3
    SYNTH_LAYER_TRANSPOSE = 4, // -12..12 semitones
    SYNTH_LAYER_KEY_LOW = 5,   // 0..127 (split point low)
    SYNTH_LAYER_KEY_HIGH = 6,  // 0..127
    SYNTH_LAYER_CHANNEL = 7,   // 0 = omni, 1..16
    SYNTH_LAYER_TONE = 8,      // -1..1  brightness macro
    SYNTH_LAYER_ATTACK = 9,    // -1..1  attack macro
    SYNTH_LAYER_RELEASE = 10,  // -1..1  release macro
    SYNTH_LAYER_REVERB = 11,   // 0..1   reverb send
    SYNTH_LAYER_OUTPUT = 12,   // 0..3   output pair (0 = main 1-2, 1 = 3-4, 2 = 5-6, 3 = 7-8)
    SYNTH_LAYER_ARP_MODE = 13,    // SynthArpMode
    SYNTH_LAYER_ARP_RATE = 14,    // SynthArpRate
    SYNTH_LAYER_ARP_OCTAVES = 15, // 1..4
    SYNTH_LAYER_ARP_GATE = 16,    // 0.05..1 (fraction of a step)
    SYNTH_LAYER_ARP_SWING = 17,   // 0..1
    SYNTH_LAYER_ARP_LATCH = 18,   // 0 / 1
    SYNTH_LAYER_PARAM_COUNT
} SynthLayerParam;

typedef enum {
    SYNTH_ARP_OFF = 0, SYNTH_ARP_UP = 1, SYNTH_ARP_DOWN = 2, SYNTH_ARP_UP_DOWN = 3,
    SYNTH_ARP_RANDOM = 4, SYNTH_ARP_AS_PLAYED = 5, SYNTH_ARP_CHORD = 6, SYNTH_ARP_MODE_COUNT = 7
} SynthArpMode;

typedef enum {  // note values
    SYNTH_ARP_1_4 = 0, SYNTH_ARP_1_8 = 1, SYNTH_ARP_1_8T = 2, SYNTH_ARP_1_16 = 3,
    SYNTH_ARP_1_16T = 4, SYNTH_ARP_1_32 = 5, SYNTH_ARP_RATE_COUNT = 6
} SynthArpRate;

SynthEngine* synth_create(double sampleRate);
void synth_destroy(SynthEngine* engine);

// Render non-interleaved stereo float audio. Any frame count is fine.
void synth_render(SynthEngine* engine, float* left, float* right, int32_t frames);

// Multi-output render: `channels` holds channelCount non-interleaved buffers; layers go
// to the output pair set with SYNTH_LAYER_OUTPUT (falling back to the main pair 1-2 if
// the device has fewer channels). The reverb plays on the main pair.
void synth_render_multi(SynthEngine* engine, float* const* channels, int32_t channelCount, int32_t frames);

// Raw MIDI 1.0 channel message (status byte includes the channel). Reaches every layer.
void synth_midi(SynthEngine* engine, uint8_t status, uint8_t data1, uint8_t data2);
// Same, tagged with the device it came from (source >= 1). Layers assigned to a device
// (synth_set_layer_midi_source) only respond to that device; source 0 = any device.
void synth_midi_from(SynthEngine* engine, int32_t source, uint8_t status, uint8_t data1, uint8_t data2);
void synth_set_layer_midi_source(SynthEngine* engine, int32_t layer, int32_t source);

// On-screen keyboard (behaves like MIDI channel 1).
void synth_note_on(SynthEngine* engine, int32_t note, int32_t velocity);
void synth_note_off(SynthEngine* engine, int32_t note);
void synth_mod_wheel(SynthEngine* engine, float value);  // 0..1
void synth_pitch_bend(SynthEngine* engine, float value); // -1..1
void synth_all_notes_off(SynthEngine* engine);
void synth_sustain(SynthEngine* engine, int32_t on);       // on-screen / computer-keyboard sustain

void synth_set_layer_preset(SynthEngine* engine, int32_t layer, int32_t presetIndex);
void synth_set_layer_param(SynthEngine* engine, int32_t layer, int32_t param, float value);
void synth_set_master_volume(SynthEngine* engine, float value);  // 0..1

// Tempo for the arpeggiators in the stand-alone app (any non-audio thread).
void synth_set_tempo(SynthEngine* engine, float bpm);
// Plug-in only, called on the audio thread right before rendering: the host's tempo,
// position (in quarter-note beats) and whether its transport is playing.
void synth_set_host_clock(SynthEngine* engine, double bpm, double beatPosition, int32_t playing);

// Load an edited / imported sound into a layer (UI thread). keepVoices = 1 updates the
// sound live while notes keep playing (use while editing); 0 loads it fresh.
void synth_layer_set_sound(SynthEngine* engine, int32_t layer, const SynthSound* sound, int32_t keepVoices);

// Change the sample rate. Only call while audio is NOT rendering (e.g. in an Audio
// Unit's allocateRenderResources). Layer settings and sounds are kept.
void synth_set_sample_rate(SynthEngine* engine, double sampleRate);

// Preset catalogue (static, safe from any thread).
int32_t synth_preset_count(void);
const char* synth_preset_name(int32_t index);
const char* synth_preset_category(int32_t index);
float synth_preset_default_reverb(int32_t index);

// Metering (approximate, safe from any thread).
float synth_output_peak(SynthEngine* engine);
int32_t synth_active_voices(SynthEngine* engine);

#ifdef __cplusplus
}
#endif

#endif
