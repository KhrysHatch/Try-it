// PitchTune.h — real-time vocal pitch correction ("Soul Tune").
//
// Plain C API shared by the Audio Unit and the desktop tools. Everything except
// pt_create / pt_destroy / pt_prepare is real-time safe: no locks, no allocation.
//
// Signal path: pitch detection (YIN, FFT-based) -> target note (key/scale, MIDI or
// chromatic) -> retune speed / humanize / flex-tune / vibrato -> formant-preserving
// pitch shift (pitch-synchronous overlap-add, TD-PSOLA) -> dry/wet mix.
#pragma once
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

typedef struct PitchTune PitchTune;

/// Parameter ids. Ranges are the values pt_set_param accepts (clamped).
typedef enum {
    PT_KEY = 0,          ///< 0–11, C = 0
    PT_SCALE,            ///< 0..PT_SCALE_COUNT-1, see pt_scale_name
    PT_INPUT_TYPE,       ///< 0 Soprano, 1 Alto/Tenor, 2 Low Male, 3 Instrument, 4 Bass Instrument
    PT_RETUNE_MS,        ///< 0–400 ms. 0 = hard, robotic tuning
    PT_HUMANIZE,         ///< 0–100 %: slows retune on sustained notes
    PT_FLEX_TUNE,        ///< 0–100 %: only correct notes close to the target
    PT_NATURAL_VIBRATO,  ///< -100–+100 %: reduce/increase the singer's own vibrato
    PT_VIBRATO_DEPTH,    ///< 0–100 cents of added vibrato
    PT_VIBRATO_RATE,     ///< 1–10 Hz
    PT_VIBRATO_DELAY,    ///< 0–1000 ms before added vibrato fades in on a note
    PT_TRANSPOSE,        ///< -24–+24 semitones
    PT_REFERENCE,        ///< 420–460 Hz (A4)
    PT_FORMANT_PRESERVE, ///< 0/1: keep the voice's character when shifting
    PT_THROAT,           ///< -12–+12 semitones of formant shift (throat length)
    PT_TRACKING,         ///< 0–100: 0 = strict (clean vocals), 100 = relaxed (breathy/noisy)
    PT_MIX,              ///< 0–100 %
    PT_MIDI_MODE,        ///< 0/1: held MIDI notes become the target notes
    PT_NOTE_0,           ///< PT_NOTE_0 + pitch class (C..B): 0 correct, 1 bypass, 2 remove
    PT_NOTE_11 = PT_NOTE_0 + 11,
    PT_TRANSITION,       ///< 0–500 ms: glide time between target notes (0 = instant step)
    PT_PARAM_COUNT
} PTParam;

enum { PT_SCALE_COUNT = 16, PT_INPUT_TYPE_COUNT = 5 };

typedef struct {
    float inputNote;   ///< detected pitch as a fractional MIDI note (0 when silent/unvoiced)
    float outputNote;  ///< pitch after correction (fractional MIDI note)
    int32_t targetNote;///< note being corrected to, -1 when none
    float confidence;  ///< 0–1 periodicity of the input
    float level;       ///< input RMS, linear
    int32_t voiced;    ///< 1 when a pitched sound is being tracked
} PTMeter;

PitchTune* pt_create(double sampleRate);
void pt_destroy(PitchTune* p);
/// Not real-time safe: (re)allocates for a new sample rate and clears all audio state.
void pt_prepare(PitchTune* p, double sampleRate);
/// Clears the audio history (transport jumps).
void pt_reset(PitchTune* p);

void pt_set_param(PitchTune* p, int id, float value);
float pt_get_param(const PitchTune* p, int id);
float pt_param_min(int id);
float pt_param_max(int id);
float pt_param_default(int id);
const char* pt_param_name(int id);
const char* pt_scale_name(int scale);
const char* pt_input_type_name(int type);
/// 12-bit mask of pitch classes in a scale built on C (bit 0 = C).
uint16_t pt_scale_mask(int scale);

void pt_note_on(PitchTune* p, int note);
void pt_note_off(PitchTune* p, int note);
void pt_all_notes_off(PitchTune* p);

/// Processes 1 or 2 channels. In and out may be the same buffers.
void pt_process(PitchTune* p, const float* const* in, float* const* out, int channels, int frames);

/// Processing delay in samples for the current input type (report it to the host).
int pt_latency(const PitchTune* p);
/// The delay a given input type will have at a sample rate (for hosts, before processing).
int pt_latency_for_type(double sampleRate, int inputType);
/// Bypass: passes the input through on the same delay (so the host's compensation holds).
void pt_set_bypass(PitchTune* p, int bypassed);
int pt_param_count(void);
void pt_get_meter(const PitchTune* p, PTMeter* m);

#ifdef __cplusplus
}
#endif
