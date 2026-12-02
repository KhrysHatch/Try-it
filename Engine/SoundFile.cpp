// SoundFile.cpp — the portable sound format and the parameter table.
//
// One table describes every editable parameter of a Preset: its stable key (used in
// the .soulsynth JSON file), label, editor group, range and type. The file reader,
// the file writer, the in-app editor and any future plug-in parameter list (AU/VST3)
// are all driven from this one table, so a sound edited on an iPad loads
// identically on a Mac, inside Logic, or anywhere else this engine runs.
//
// File format (UTF-8 JSON):
//   { "format": "soulsynth.sound", "version": 1, "name": "...", "category": "...",
//     "params": { "filter.cutoff": 190, "osc1.wave": "saw", ... } }
// Readers ignore unknown keys and use defaults for missing ones, so newer and older
// versions of the app can exchange sounds.
#include "SoundFile.h"

#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>
#include <type_traits>
#include <vector>

#include "Preset.h"

namespace syn {

namespace {

enum Kind { kFloat = 0, kInt = 1, kBool = 2, kEnum = 3 };
enum EngineMask { A = 1, F = 2, O = 4, ALL = 7 };

const char* const kEngineOpts[] = {"analog", "fm", "organ"};
const char* const kWaveOpts[] = {"sine", "triangle", "saw", "pulse"};
const char* const kFilterOpts[] = {"off", "ladder24", "ladder12", "svf-low", "svf-band", "formant"};
const char* const kVoiceOpts[] = {"poly", "mono", "legato"};
const char* const kChorusOpts[] = {"off", "chorus-1", "chorus-2", "chorus-1+2", "ensemble", "leslie"};
const char* const kAlgOpts[] = {"pairs", "stack", "branch"};
const char* const kSubOctOpts[] = {"-2", "-1"};          // stored as -2 / -1
const char* const kPercOpts[] = {"2nd", "3rd"};          // stored as 2 / 3

struct ParamDef {
    const char* key;
    const char* label;
    const char* group;
    int engines;
    int kind;
    float min, max;
    int logScale;
    int optionCount;
    const char* const* options;
    float (*get)(const Preset&);
    void (*set)(Preset&, float);
};

template <typename T>
inline T fromFloat(float v) {
    if constexpr (std::is_same_v<T, float>) return v;
    else return static_cast<T>((int)std::lround(v));
}
template <typename T>
inline float toFloat(T v) {
    if constexpr (std::is_enum_v<T>) return static_cast<float>(static_cast<int>(v));
    else return static_cast<float>(v);
}

#define FIELD_GET(field) [](const Preset& p) -> float { return toFloat(p.field); }
#define FIELD_SET(field) [](Preset& p, float v) { p.field = fromFloat<std::remove_reference_t<decltype(p.field)>>(v); }
#define PF(key, label, group, eng, mn, mx, lg, field) {key, label, group, eng, kFloat, mn, mx, lg, 0, nullptr, FIELD_GET(field), FIELD_SET(field)}
#define PI(key, label, group, eng, mn, mx, field) {key, label, group, eng, kInt, mn, mx, 0, 0, nullptr, FIELD_GET(field), FIELD_SET(field)}
#define PB(key, label, group, eng, field) {key, label, group, eng, kBool, 0, 1, 0, 0, nullptr, FIELD_GET(field), FIELD_SET(field)}
#define PE(key, label, group, eng, opts, field) {key, label, group, eng, kEnum, 0, (float)(sizeof(opts) / sizeof(opts[0]) - 1), 0, (int)(sizeof(opts) / sizeof(opts[0])), opts, FIELD_GET(field), FIELD_SET(field)}

#define OSC(n, i)                                                                                           \
    PE("osc" #n ".wave", "Osc " #n " wave", "Oscillators", A, kWaveOpts, osc[i].wave),                      \
    PF("osc" #n ".level", "Osc " #n " level", "Oscillators", A, 0, 1, 0, osc[i].level),                     \
    PI("osc" #n ".semis", "Osc " #n " tune (semitones)", "Oscillators", A, -24, 24, osc[i].semis),          \
    PF("osc" #n ".cents", "Osc " #n " fine (cents)", "Oscillators", A, -50, 50, 0, osc[i].cents),           \
    PF("osc" #n ".pw", "Osc " #n " pulse width", "Oscillators", A, 0.05f, 0.95f, 0, osc[i].pw)

#define ENV(prefix, label, group, eng, field)                                                     \
    PF(prefix ".attack", label " attack (s)", group, eng, 0.0005f, 10, 1, field.a),              \
    PF(prefix ".decay", label " decay (s)", group, eng, 0.001f, 15, 1, field.d),                 \
    PF(prefix ".sustain", label " sustain", group, eng, 0, 1, 0, field.s),                        \
    PF(prefix ".release", label " release (s)", group, eng, 0.001f, 15, 1, field.r)

#define OP(n, i)                                                                                                \
    PF("op" #n ".ratio", "Ratio", "FM operator " #n, F, 0.25f, 16, 1, op[i].ratio),                             \
    PF("op" #n ".detune", "Detune (Hz)", "FM operator " #n, F, -10, 10, 0, op[i].detuneHz),                     \
    PF("op" #n ".level", "Level / mod index", "FM operator " #n, F, 0, 4, 0, op[i].level),                      \
    ENV("op" #n ".env", "Env", "FM operator " #n, F, op[i].env),                                               \
    PF("op" #n ".velocity", "Velocity sensitivity", "FM operator " #n, F, 0, 1, 0, op[i].velSens),              \
    PF("op" #n ".keyscale", "Key scaling", "FM operator " #n, F, 0, 1, 0, op[i].keyScale)

#define DRAWBAR(n, label) PF("organ.drawbar" #n, label, "Organ", O, 0, 8, 0, drawbars[n - 1])

const ParamDef kParams[] = {
    PE("engine", "Engine", "Sound", ALL, kEngineOpts, engine),
    PF("level", "Output level", "Sound", ALL, 0, 3, 0, level),
    PF("gain", "Voice gain (into saturation)", "Sound", ALL, 0, 3, 0, gain),
    PF("postsat", "Output saturation", "Sound", ALL, 0, 1, 0, postSat),

    OSC(1, 0), OSC(2, 1), OSC(3, 2),
    PF("sub.level", "Sub oscillator level", "Oscillators", A, 0, 1, 0, subLevel),
    PE("sub.octave", "Sub octave", "Oscillators", A, kSubOctOpts, subOctave),
    PF("noise", "Noise", "Oscillators", A, 0, 1, 0, noise),
    PB("osc.reset", "Phase reset (punch)", "Oscillators", A, oscReset),
    PF("osc.drift", "Analog drift (cents)", "Oscillators", A, 0, 10, 0, drift),
    PF("osc.unison", "Voice detune spread (cents)", "Oscillators", A, 0, 20, 0, unisonSpread),
    PF("osc.pwm", "LFO → pulse width", "Oscillators", A, 0, 1, 0, pwm),

    PE("filter.type", "Filter type", "Filter", A, kFilterOpts, filter),
    PF("filter.cutoff", "Cutoff (Hz)", "Filter", A, 20, 12000, 1, cutoff),
    PF("filter.resonance", "Resonance", "Filter", A, 0, 1, 0, reso),
    PF("filter.drive", "Drive", "Filter", A, 0.1f, 3, 0, drive),
    PF("filter.basscomp", "Bass compensation", "Filter", A, 0, 1, 0, bassComp),
    PF("filter.envamount", "Envelope amount (octaves)", "Filter", A, -4, 7, 0, envAmt),
    PF("filter.keytrack", "Key tracking", "Filter", A, 0, 1, 0, keyTrack),
    PF("filter.velocity", "Velocity → cutoff (octaves)", "Filter", A, 0, 3, 0, velToFilter),
    PF("filter.lfo", "LFO → cutoff (octaves)", "Filter", A, 0, 3, 0, lfoToFilter),
    PF("formant.vowel", "Vowel (U-O-A-E-I)", "Filter", A, 0, 1, 0, vowel),
    PF("formant.env", "Envelope → vowel", "Filter", A, -1, 1, 0, vowelEnv),
    PF("formant.lfo", "LFO → vowel", "Filter", A, 0, 0.5f, 0, vowelLfo),
    ENV("filterenv", "Filter env", "Filter envelope", A, filterEnv),
    ENV("ampenv", "Amp", "Amp envelope", A | O, ampEnv),
    PF("amp.velocity", "Velocity → volume", "Amp envelope", A | O, 0, 1, 0, velToAmp),

    PF("pitchenv.amount", "Pitch envelope (semitones)", "Pitch & modulation", A | F, -24, 24, 0, pitchEnvAmt),
    PF("pitchenv.time", "Pitch envelope time (s)", "Pitch & modulation", A | F, 0.005f, 1, 1, pitchEnvTime),
    PF("lfo.rate", "LFO rate (Hz)", "Pitch & modulation", ALL, 0.05f, 20, 1, lfoRate),
    PF("lfo.delay", "Vibrato delay (s)", "Pitch & modulation", ALL, 0, 3, 0, lfoDelay),
    PF("vibrato", "Vibrato (semitones)", "Pitch & modulation", ALL, 0, 1, 0, vibrato),
    PF("vibrato.wheel", "Mod wheel → vibrato", "Pitch & modulation", ALL, 0, 1, 0, wheelVibrato),
    PI("bend.range", "Pitch bend range", "Pitch & modulation", ALL, 0, 24, bendRange),

    PE("voice.mode", "Voice mode", "Voice", ALL, kVoiceOpts, voiceMode),
    PI("voice.polyphony", "Polyphony", "Voice", ALL, 1, 12, polyphony),
    PF("glide.time", "Glide (s)", "Voice", ALL, 0, 1, 0, glide),
    PB("glide.legato", "Glide only when legato", "Voice", ALL, glideLegatoOnly),

    PE("fm.algorithm", "Algorithm", "FM", F, kAlgOpts, algorithm),
    PF("fm.feedback", "Operator 4 feedback", "FM", F, 0, 3, 0, fmFeedback),
    OP(1, 0), OP(2, 1), OP(3, 2), OP(4, 3),

    DRAWBAR(1, "16'"), DRAWBAR(2, "5⅓'"), DRAWBAR(3, "8'"), DRAWBAR(4, "4'"), DRAWBAR(5, "2⅔'"),
    DRAWBAR(6, "2'"), DRAWBAR(7, "1⅗'"), DRAWBAR(8, "1⅓'"), DRAWBAR(9, "1'"),
    PF("organ.percussion", "Percussion", "Organ", O, 0, 1, 0, percussion),
    {"organ.percharmonic", "Percussion harmonic", "Organ", O, kEnum, 0, 1, 0, 2, kPercOpts,
     [](const Preset& p) -> float { return p.percHarmonic >= 2.5f ? 1.0f : 0.0f; },
     [](Preset& p, float v) { p.percHarmonic = v >= 0.5f ? 3.0f : 2.0f; }},
    PF("organ.percdecay", "Percussion decay (s)", "Organ", O, 0.05f, 2, 1, percDecay),
    PF("organ.keyclick", "Key click", "Organ", O, 0, 1, 0, keyClick),

    PE("fx.mode", "Chorus / ensemble / Leslie", "Effects", ALL, kChorusOpts, chorus),
    PF("fx.mix", "Chorus mix", "Effects", ALL, 0, 1, 0, chorusMix),
    PF("fx.reverb", "Reverb send", "Effects", ALL, 0, 1, 0, reverbSend),
};

constexpr int kParamCount = (int)(sizeof(kParams) / sizeof(kParams[0]));

// The sub-octave enum stores -2/-1 but the menu index is 0/1.
inline float paramGet(int i, const Preset& p) {
    if (std::strcmp(kParams[i].key, "sub.octave") == 0) return p.subOctave <= -2 ? 0.0f : 1.0f;
    return kParams[i].get(p);
}
inline void paramSet(int i, Preset& p, float v) {
    const ParamDef& d = kParams[i];
    if (d.kind != kFloat) v = std::round(v);
    if (v < d.min) v = d.min;
    if (v > d.max) v = d.max;
    if (std::strcmp(d.key, "sub.octave") == 0) { p.subOctave = v < 0.5f ? -2 : -1; return; }
    d.set(p, v);
}

// ------------------------------------------------------------------ JSON
void appendEscaped(std::string& out, const std::string& s) {
    out += '"';
    for (unsigned char c : s) {
        switch (c) {
            case '"': out += "\\\""; break;
            case '\\': out += "\\\\"; break;
            case '\n': out += "\\n"; break;
            case '\r': out += "\\r"; break;
            case '\t': out += "\\t"; break;
            default:
                if (c < 0x20) { char b[8]; std::snprintf(b, sizeof b, "\\u%04x", c); out += b; }
                else out += (char)c;
        }
    }
    out += '"';
}

struct JsonValue {
    enum Type { Null, Bool, Number, String, Object, Array } type = Null;
    double num = 0;
    bool b = false;
    std::string str;
    std::vector<std::pair<std::string, JsonValue>> obj;
    const JsonValue* find(const char* k) const {
        for (auto& kv : obj) if (kv.first == k) return &kv.second;
        return nullptr;
    }
};

struct JsonParser {
    const char* p;
    const char* end;
    int depth = 0;
    void ws() { while (p < end && (*p == ' ' || *p == '\n' || *p == '\r' || *p == '\t')) ++p; }
    bool lit(const char* s) { size_t n = std::strlen(s); if ((size_t)(end - p) >= n && std::strncmp(p, s, n) == 0) { p += n; return true; } return false; }
    static void putUtf8(std::string& o, unsigned cp) {
        if (cp < 0x80) o += (char)cp;
        else if (cp < 0x800) { o += (char)(0xC0 | (cp >> 6)); o += (char)(0x80 | (cp & 0x3F)); }
        else { o += (char)(0xE0 | (cp >> 12)); o += (char)(0x80 | ((cp >> 6) & 0x3F)); o += (char)(0x80 | (cp & 0x3F)); }
    }
    bool string(std::string& o) {
        if (p >= end || *p != '"') return false;
        ++p;
        while (p < end && *p != '"') {
            char c = *p++;
            if (c == '\\') {
                if (p >= end) return false;
                char e = *p++;
                switch (e) {
                    case 'n': o += '\n'; break; case 't': o += '\t'; break; case 'r': o += '\r'; break;
                    case 'b': o += '\b'; break; case 'f': o += '\f'; break;
                    case 'u': {
                        if (end - p < 4) return false;
                        char hex[5] = {p[0], p[1], p[2], p[3], 0}; p += 4;
                        putUtf8(o, (unsigned)std::strtoul(hex, nullptr, 16));
                        break;
                    }
                    default: o += e;
                }
            } else o += c;
        }
        if (p >= end) return false;
        ++p;
        return true;
    }
    bool value(JsonValue& v) {
        if (++depth > 32) return false;
        ws();
        if (p >= end) return false;
        bool ok = true;
        if (*p == '{') {
            v.type = JsonValue::Object; ++p; ws();
            if (p < end && *p == '}') { ++p; }
            else for (;;) {
                ws(); std::string k;
                if (!string(k)) { ok = false; break; }
                ws(); if (p >= end || *p != ':') { ok = false; break; } ++p;
                JsonValue child; if (!value(child)) { ok = false; break; }
                v.obj.emplace_back(std::move(k), std::move(child));
                ws(); if (p < end && *p == ',') { ++p; continue; }
                if (p < end && *p == '}') { ++p; break; }
                ok = false; break;
            }
        } else if (*p == '[') {
            v.type = JsonValue::Array; ++p; ws();
            if (p < end && *p == ']') { ++p; }
            else for (;;) {
                JsonValue child; if (!value(child)) { ok = false; break; }
                ws(); if (p < end && *p == ',') { ++p; continue; }
                if (p < end && *p == ']') { ++p; break; }
                ok = false; break;
            }
        } else if (*p == '"') {
            v.type = JsonValue::String; ok = string(v.str);
        } else if (lit("true")) { v.type = JsonValue::Bool; v.b = true; }
        else if (lit("false")) { v.type = JsonValue::Bool; v.b = false; }
        else if (lit("null")) { v.type = JsonValue::Null; }
        else {
            char* e = nullptr;
            std::string tmp(p, (size_t)std::min<ptrdiff_t>(end - p, 64));
            v.num = std::strtod(tmp.c_str(), &e);
            if (e == tmp.c_str()) ok = false;
            else { v.type = JsonValue::Number; p += (e - tmp.c_str()); }
        }
        --depth;
        return ok;
    }
};

}  // namespace

// ------------------------------------------------------------------ Sound
struct Sound {
    Preset preset;
    std::string name = "New Sound";
    std::string category = "My Sounds";
};

}  // namespace syn

using namespace syn;

struct SynthSound { Sound s; };

extern "C" {

int32_t synth_param_count(void) { return kParamCount; }

SynthParamInfo synth_param_info(int32_t i) {
    SynthParamInfo info{};
    if (i < 0 || i >= kParamCount) return info;
    const ParamDef& d = kParams[i];
    info.key = d.key; info.label = d.label; info.group = d.group;
    info.engines = d.engines; info.kind = d.kind; info.min = d.min; info.max = d.max;
    info.logScale = d.logScale; info.optionCount = d.optionCount; info.options = d.options;
    return info;
}

int32_t synth_param_index(const char* key) {
    if (!key) return -1;
    for (int i = 0; i < kParamCount; ++i) if (std::strcmp(kParams[i].key, key) == 0) return i;
    return -1;
}

SynthSound* synth_sound_create_factory(int32_t index) {
    auto* s = new SynthSound();
    s->s.preset = presetAt(index);
    s->s.name = s->s.preset.name ? s->s.preset.name : "";
    s->s.category = s->s.preset.category ? s->s.preset.category : "";
    return s;
}

SynthSound* synth_sound_copy(const SynthSound* src) { return src ? new SynthSound(*src) : nullptr; }

SynthSound* synth_sound_create_json(const char* json) {
    if (!json) return nullptr;
    JsonParser parser{json, json + std::strlen(json)};
    JsonValue root;
    if (!parser.value(root) || root.type != JsonValue::Object) return nullptr;
    const JsonValue* fmt = root.find("format");
    if (!fmt || fmt->type != JsonValue::String || fmt->str != "soulsynth.sound") return nullptr;
    const JsonValue* params = root.find("params");
    if (!params || params->type != JsonValue::Object) return nullptr;

    auto* s = new SynthSound();
    if (auto* n = root.find("name"); n && n->type == JsonValue::String) s->s.name = n->str.substr(0, 63);
    if (auto* c = root.find("category"); c && c->type == JsonValue::String) s->s.category = c->str.substr(0, 31);
    for (auto& kv : params->obj) {
        int i = synth_param_index(kv.first.c_str());
        if (i < 0) continue;  // unknown key from a newer version: ignore
        const ParamDef& d = kParams[i];
        const JsonValue& v = kv.second;
        if (d.kind == kEnum && v.type == JsonValue::String) {
            for (int o = 0; o < d.optionCount; ++o)
                if (v.str == d.options[o]) { paramSet(i, s->s.preset, (float)o); break; }
        } else if (v.type == JsonValue::Number && std::isfinite(v.num)) {
            paramSet(i, s->s.preset, (float)v.num);
        } else if (v.type == JsonValue::Bool) {
            paramSet(i, s->s.preset, v.b ? 1.0f : 0.0f);
        }
    }
    return s;
}

void synth_sound_destroy(SynthSound* s) { delete s; }

char* synth_sound_to_json(const SynthSound* s) {
    if (!s) return nullptr;
    std::string out = "{\n  \"format\": \"soulsynth.sound\",\n  \"version\": 1,\n  \"name\": ";
    appendEscaped(out, s->s.name);
    out += ",\n  \"category\": ";
    appendEscaped(out, s->s.category);
    out += ",\n  \"params\": {\n";
    for (int i = 0; i < kParamCount; ++i) {
        const ParamDef& d = kParams[i];
        float v = paramGet(i, s->s.preset);
        out += "    \""; out += d.key; out += "\": ";
        char buf[48];
        if (d.kind == kEnum) {
            int o = (int)std::lround(v);
            if (o < 0) o = 0;
            if (o >= d.optionCount) o = d.optionCount - 1;
            out += '"'; out += d.options[o]; out += '"';
        } else if (d.kind == kBool) {
            out += v > 0.5f ? "true" : "false";
        } else if (d.kind == kInt) {
            std::snprintf(buf, sizeof buf, "%d", (int)std::lround(v)); out += buf;
        } else {
            std::snprintf(buf, sizeof buf, "%.7g", (double)v); out += buf;
        }
        out += (i + 1 < kParamCount) ? ",\n" : "\n";
    }
    out += "  }\n}\n";
    char* r = (char*)std::malloc(out.size() + 1);
    if (r) std::memcpy(r, out.c_str(), out.size() + 1);
    return r;
}

void synth_string_free(char* s) { std::free(s); }

const char* synth_sound_name(const SynthSound* s) { return s ? s->s.name.c_str() : ""; }
const char* synth_sound_category(const SynthSound* s) { return s ? s->s.category.c_str() : ""; }
void synth_sound_set_name(SynthSound* s, const char* n) { if (s && n) s->s.name = std::string(n).substr(0, 63); }
void synth_sound_set_category(SynthSound* s, const char* c) { if (s && c) s->s.category = std::string(c).substr(0, 31); }
float synth_sound_get(const SynthSound* s, int32_t i) { return (s && i >= 0 && i < kParamCount) ? paramGet(i, s->s.preset) : 0.0f; }
void synth_sound_set(SynthSound* s, int32_t i, float v) { if (s && i >= 0 && i < kParamCount && std::isfinite(v)) paramSet(i, s->s.preset, v); }
int32_t synth_sound_engine(const SynthSound* s) { return s ? (int32_t)s->s.preset.engine : 0; }

}  // extern "C"

namespace syn {
const Preset* soundPreset(const SynthSound* s) { return s ? &s->s.preset : nullptr; }
}
