// SoundFile.h — portable sounds (.soulsynth files) and the parameter table.
// Plain C so Swift (and any future plug-in wrapper) can use it.
// None of these functions are real-time safe: call them from the UI thread.
#ifndef SYNTH_SOUND_FILE_H
#define SYNTH_SOUND_FILE_H

#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

typedef struct SynthSound SynthSound;

typedef enum { SYNTH_PARAM_FLOAT = 0, SYNTH_PARAM_INT = 1, SYNTH_PARAM_BOOL = 2, SYNTH_PARAM_ENUM = 3 } SynthParamKind;
enum { SYNTH_ENGINE_MASK_ANALOG = 1, SYNTH_ENGINE_MASK_FM = 2, SYNTH_ENGINE_MASK_ORGAN = 4 };

typedef struct {
    const char* key;      // stable id used in files, e.g. "filter.cutoff"
    const char* label;    // human label
    const char* group;    // editor section
    int32_t engines;      // bitmask of engines this parameter applies to
    int32_t kind;         // SynthParamKind
    float min, max;
    int32_t logScale;     // 1 = show on a logarithmic slider
    int32_t optionCount;  // enums only
    const char* const* options;
} SynthParamInfo;

int32_t synth_param_count(void);
SynthParamInfo synth_param_info(int32_t index);
int32_t synth_param_index(const char* key);

SynthSound* synth_sound_create_factory(int32_t presetIndex);
SynthSound* synth_sound_create_json(const char* json);  // NULL if not a valid sound file
SynthSound* synth_sound_copy(const SynthSound* sound);
void synth_sound_destroy(SynthSound* sound);

char* synth_sound_to_json(const SynthSound* sound);  // free with synth_string_free
void synth_string_free(char* string);

const char* synth_sound_name(const SynthSound* sound);
const char* synth_sound_category(const SynthSound* sound);
void synth_sound_set_name(SynthSound* sound, const char* name);
void synth_sound_set_category(SynthSound* sound, const char* category);
int32_t synth_sound_engine(const SynthSound* sound);  // 0 analog, 1 fm, 2 organ
float synth_sound_get(const SynthSound* sound, int32_t param);
void synth_sound_set(SynthSound* sound, int32_t param, float value);

#ifdef __cplusplus
}
#endif

#endif
