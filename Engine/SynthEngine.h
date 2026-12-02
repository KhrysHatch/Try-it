// SynthEngine.h — plain C interface so Swift (or anything else) can drive the engine.
//
// Threading:
//   * synth_render()                 — audio thread only.
//   * synth_midi()                   — MIDI thread (one producer).
//   * every other setter / note call — UI/main thread (one producer).
// Commands are passed through lock-free single-producer queues, so nothing here
// ever blocks the audio thread.
#ifndef SYNTH_ENGINE_H
#define SYNTH_ENGINE_H

#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

#define SYNTH_NUM_LAYERS 4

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
    SYNTH_LAYER_PARAM_COUNT
} SynthLayerParam;

SynthEngine* synth_create(double sampleRate);
void synth_destroy(SynthEngine* engine);

// Render non-interleaved stereo float audio. Any frame count is fine.
void synth_render(SynthEngine* engine, float* left, float* right, int32_t frames);

// Raw MIDI 1.0 channel message (status byte includes the channel).
void synth_midi(SynthEngine* engine, uint8_t status, uint8_t data1, uint8_t data2);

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
