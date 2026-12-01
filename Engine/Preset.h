// Preset.h — the complete description of one sound.
#pragma once
#include <cstdint>

namespace syn {

enum class EngineType : uint8_t { Analog = 0, FM = 1, Organ = 2 };
enum Wave : uint8_t { kSine = 0, kTriangle = 1, kSaw = 2, kPulse = 3 };
enum FilterType : uint8_t { kFilterOff = 0, kLadder24 = 1, kLadder12 = 2, kSVFLow = 3, kSVFBand = 4, kFormant = 5 };
enum VoiceMode : uint8_t { kPoly = 0, kMono = 1, kLegato = 2 };
enum ChorusMode : uint8_t { kChorusOff = 0, kChorusI = 1, kChorusII = 2, kChorusI_II = 3, kEnsemble = 4, kLeslie = 5 };
enum FMAlgorithm : uint8_t {
    kAlgPairs = 0,   // (2->1) + (4->3)        : electric pianos, bells
    kAlgStack = 1,   // 4->3->2->1             : brass, leads, growl basses
    kAlgBranch = 2,  // (3->2->1) + (4->1)     : punchy FM basses
};

struct OscParams {
    Wave wave = kSaw;
    float semis = 0.0f;   // coarse tune
    float cents = 0.0f;   // fine tune
    float level = 0.0f;   // 0..1
    float pw = 0.5f;      // pulse width
};

struct EnvParams {
    float a = 0.002f, d = 0.3f, s = 1.0f, r = 0.15f;  // seconds / level
};

struct FMOpParams {
    float ratio = 1.0f;
    float detuneHz = 0.0f;
    float level = 0.0f;     // carrier: output gain. modulator: index (radians)
    EnvParams env{0.001f, 1.0f, 1.0f, 0.3f};
    float velSens = 0.5f;   // 0..1 how much velocity scales this op
    float keyScale = 0.0f;  // level change per octave above C4 (0.3 = -30% per oct)
};

struct Preset {
    const char* name = "Init";
    const char* category = "Synth";
    EngineType engine = EngineType::Analog;
    float gain = 1.0f;         // voice gain (pre output-saturation)
    float level = 1.0f;        // final output level (post effects) — loudness matching

    // --- analog engine ---
    OscParams osc[3];
    float subLevel = 0.0f;    // square sub oscillator
    int subOctave = -1;       // -1 or -2
    float noise = 0.0f;
    bool oscReset = false;    // phase-reset on note start (punch) vs. free-running
    float drift = 0.0f;       // slow analog pitch wander, cents
    float pwm = 0.0f;         // LFO -> pulse width
    float unisonSpread = 0.0f;  // extra per-voice random detune (cents)

    FilterType filter = kLadder24;
    float cutoff = 1000.0f;   // Hz at middle C
    float reso = 0.0f;        // 0..1 (≈0.9+ self-oscillates on the ladder)
    float drive = 1.0f;       // level into filter (ladder saturation)
    float bassComp = 0.3f;    // restores ladder passband loss at high resonance
    float envAmt = 0.0f;      // octaves of filter-envelope sweep
    float keyTrack = 0.5f;    // 0..1 (1 = filter follows pitch)
    float velToFilter = 0.0f; // octaves at full velocity
    float lfoToFilter = 0.0f; // octaves
    float vowel = 0.4f;       // formant position (0..1)
    float vowelEnv = 0.0f;    // filter env -> vowel
    float vowelLfo = 0.0f;    // lfo -> vowel

    EnvParams filterEnv{0.001f, 0.4f, 0.0f, 0.2f};
    EnvParams ampEnv{0.002f, 0.5f, 1.0f, 0.12f};
    float velToAmp = 0.5f;

    float pitchEnvAmt = 0.0f;   // semitones at note start
    float pitchEnvTime = 0.05f; // decay seconds

    // --- shared ---
    VoiceMode voiceMode = kPoly;
    float glide = 0.0f;        // seconds
    bool glideLegatoOnly = true;
    int polyphony = 8;
    float lfoRate = 5.0f;      // Hz
    float lfoDelay = 0.0f;     // seconds before vibrato fades in
    float vibrato = 0.0f;      // semitones (always on)
    float wheelVibrato = 0.35f;// semitones at full mod wheel
    float bendRange = 2.0f;    // semitones
    float postSat = 0.0f;      // output stage saturation (0..1)

    // --- FM engine ---
    FMOpParams op[4];
    FMAlgorithm algorithm = kAlgPairs;
    float fmFeedback = 0.0f;   // on op 4

    // --- organ engine ---
    float drawbars[9] = {8, 8, 8, 0, 0, 0, 0, 0, 0};  // 16' 5⅓' 8' 4' 2⅔' 2' 1⅗' 1⅓' 1'
    float percussion = 0.0f;   // 0..1
    float percHarmonic = 3.0f; // 2 = second, 3 = third
    float percDecay = 0.35f;
    float keyClick = 0.3f;

    // --- effects ---
    ChorusMode chorus = kChorusOff;
    float chorusMix = 0.5f;
    float reverbSend = 0.15f;
    float pan = 0.0f;
};

int presetCount();
const Preset& presetAt(int index);

}  // namespace syn
