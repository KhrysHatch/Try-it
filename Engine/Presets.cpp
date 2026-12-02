// Presets.cpp — the factory sound set.
//
// Every preset is built from a neutral starting point and then shaped. The comments
// describe WHAT hardware behaviour each one is reproducing; the full reasoning lives
// in docs/SOUND_DESIGN.md.
#include "Preset.h"

namespace syn {

namespace {

OscParams osc(Wave w, float level, float semis = 0.0f, float cents = 0.0f, float pw = 0.5f) {
    OscParams o; o.wave = w; o.level = level; o.semis = semis; o.cents = cents; o.pw = pw; return o;
}
EnvParams env(float a, float d, float s, float r) { EnvParams e; e.a = a; e.d = d; e.s = s; e.r = r; return e; }
FMOpParams op(float ratio, float level, EnvParams e, float velSens = 0.5f, float keyScale = 0.0f, float detuneHz = 0.0f) {
    FMOpParams o; o.ratio = ratio; o.level = level; o.env = e; o.velSens = velSens; o.keyScale = keyScale; o.detuneHz = detuneHz; return o;
}

Preset analog(const char* name, const char* cat) { Preset p; p.name = name; p.category = cat; p.engine = EngineType::Analog; return p; }
Preset fm(const char* name, const char* cat) {
    Preset p; p.name = name; p.category = cat; p.engine = EngineType::FM; p.filter = kFilterOff; return p;
}

// ============================================================== BASS
// Common "Model D" traits: legato single-trigger, free-running VCOs that drift a few
// cents, 1/3 filter keyboard tracking, contour with a snappy exponential decay, and
// the mixer pushed hot into the ladder.
void buildBass(Preset* out, int& n) {
    {   // The Minimoog bass: saw + square + saw an octave down, ladder at ~200 Hz,
        // big contour amount with a quick decay. Free-running oscillators: no two
        // notes have the identical attack, which is a big part of why it feels alive.
        Preset p = analog("Model D Bass", "Bass");
        p.osc[0] = osc(kSaw, 0.75f);
        p.osc[1] = osc(kPulse, 0.55f, 0.0f, 4.0f);
        p.osc[2] = osc(kSaw, 0.5f, -12.0f, -3.0f);
        p.drift = 2.5f;
        p.filter = kLadder24; p.cutoff = 190.0f; p.reso = 0.22f; p.drive = 1.15f; p.bassComp = 0.5f;
        p.envAmt = 3.3f; p.keyTrack = 0.33f; p.velToFilter = 0.6f;
        p.filterEnv = env(0.001f, 0.38f, 0.22f, 0.15f);
        p.ampEnv = env(0.0015f, 1.4f, 0.85f, 0.07f);
        p.velToAmp = 0.35f;
        p.voiceMode = kLegato; p.polyphony = 1;
        p.postSat = 0.15f; p.reverbSend = 0.03f; p.wheelVibrato = 0.2f;
        p.level = 0.617f;  // loudness-matched
        out[n++] = p;
    }
    {   // Funk pluck: phase-reset oscillators so every note hits identically hard,
        // narrow pulse for nasal bite, resonance near 0.45 and a contour that
        // closes fully in ~180 ms. Velocity opens the filter (slap dynamics).
        Preset p = analog("Funk Pluck Bass", "Bass");
        p.osc[0] = osc(kSaw, 0.8f);
        p.osc[1] = osc(kPulse, 0.5f, 0.0f, -5.0f, 0.32f);
        p.oscReset = true; p.drift = 1.5f;
        p.filter = kLadder24; p.cutoff = 130.0f; p.reso = 0.45f; p.drive = 1.2f; p.bassComp = 0.6f;
        p.envAmt = 4.2f; p.keyTrack = 0.33f; p.velToFilter = 1.2f;
        p.filterEnv = env(0.001f, 0.2f, 0.0f, 0.1f);
        p.ampEnv = env(0.001f, 0.6f, 0.55f, 0.06f);
        p.velToAmp = 0.5f;
        p.voiceMode = kLegato; p.polyphony = 1;
        p.postSat = 0.12f; p.reverbSend = 0.03f;
        p.level = 1.995f;  // loudness-matched
        out[n++] = p;
    }
    {   // Taurus pedal bass: two saws wide apart + a sub square, filter mostly open
        // in the low end, hot drive and output saturation — it's about weight, not bite.
        Preset p = analog("Taurus Pedal", "Bass");
        p.osc[0] = osc(kSaw, 0.7f, 0.0f, -7.0f);
        p.osc[1] = osc(kSaw, 0.7f, 0.0f, 7.0f);
        p.subLevel = 0.55f; p.subOctave = -1;
        p.drift = 3.0f;
        p.filter = kLadder24; p.cutoff = 125.0f; p.reso = 0.18f; p.drive = 1.45f; p.bassComp = 0.5f;
        p.envAmt = 2.2f; p.keyTrack = 0.2f;
        p.filterEnv = env(0.004f, 0.9f, 0.35f, 0.4f);
        p.ampEnv = env(0.004f, 2.0f, 1.0f, 0.35f);
        p.velToAmp = 0.3f;
        p.voiceMode = kLegato; p.polyphony = 1;
        p.postSat = 0.28f; p.reverbSend = 0.04f;
        p.level = 0.638f;  // loudness-matched
        out[n++] = p;
    }
    {   // Round gospel sub: triangle + a quiet square an octave down, pushed into the
        // ladder so the tanh stages add warm upper harmonics that keep it audible
        // on small speakers while staying round. Short legato glide for slides.
        Preset p = analog("Gospel Round Sub", "Bass");
        p.osc[0] = osc(kTriangle, 1.0f);
        p.osc[1] = osc(kPulse, 0.28f, -12.0f);
        p.drift = 1.5f;
        p.filter = kLadder24; p.cutoff = 230.0f; p.reso = 0.08f; p.drive = 1.9f; p.bassComp = 0.4f;
        p.envAmt = 1.1f; p.keyTrack = 0.5f;
        p.filterEnv = env(0.002f, 0.5f, 0.3f, 0.2f);
        p.ampEnv = env(0.003f, 2.2f, 0.9f, 0.11f);
        p.velToAmp = 0.4f;
        p.voiceMode = kLegato; p.polyphony = 1; p.glide = 0.045f; p.glideLegatoOnly = true;
        p.postSat = 0.3f; p.reverbSend = 0.02f;
        p.level = 0.759f;  // loudness-matched
        out[n++] = p;
    }
    {   // Rubber glide bass: resonance high enough to "sing" the cutoff pitch, a
        // contour that dips quickly, and legato portamento — the elastic West-coast
        // / P-funk bass.
        Preset p = analog("Rubber Glide Bass", "Bass");
        p.osc[0] = osc(kSaw, 0.9f);
        p.osc[1] = osc(kSaw, 0.35f, -12.0f, 3.0f);
        p.drift = 2.0f;
        p.filter = kLadder24; p.cutoff = 250.0f; p.reso = 0.62f; p.drive = 1.1f; p.bassComp = 0.7f;
        p.envAmt = 2.4f; p.keyTrack = 0.66f; p.velToFilter = 0.6f;
        p.filterEnv = env(0.002f, 0.28f, 0.15f, 0.15f);
        p.ampEnv = env(0.002f, 1.0f, 1.0f, 0.08f);
        p.voiceMode = kLegato; p.polyphony = 1; p.glide = 0.09f; p.glideLegatoOnly = true;
        p.postSat = 0.15f; p.reverbSend = 0.03f;
        p.level = 0.55f;  // loudness-matched
        out[n++] = p;
    }
    {   // FM "solid" bass in the DX tradition (the 80s/90s R&B slap-synth bass):
        // a 1:1 modulator with a fast-decaying index gives the bark, a 7:1 blip on
        // the modulator gives the plucked "thwack", and a self-feedback operator
        // (saw-like) underneath adds growl. Pitch is rock-solid — no drift — which
        // is exactly the DX character.
        Preset p = fm("FM Solid Bass", "Bass");
        p.algorithm = kAlgBranch;
        p.op[0] = op(1.0f, 0.95f, env(0.001f, 2.6f, 0.45f, 0.07f), 0.35f);
        p.op[1] = op(1.0f, 2.4f, env(0.001f, 0.55f, 0.28f, 0.1f), 0.8f);
        p.op[2] = op(7.0f, 1.6f, env(0.001f, 0.06f, 0.0f, 0.05f), 0.9f);
        p.op[3] = op(1.0f, 0.7f, env(0.001f, 1.2f, 0.25f, 0.08f), 0.6f);
        p.fmFeedback = 1.7f;
        p.voiceMode = kPoly; p.polyphony = 4;
        p.reverbSend = 0.03f; p.wheelVibrato = 0.2f;
        p.level = 0.759f;  // loudness-matched
        out[n++] = p;
    }
    {   // Juno-style sub bass: pulse + square sub-oscillator through a clean,
        // barely-driven 4-pole filter. Polyphonic like the original.
        Preset p = analog("Juno Sub Bass", "Bass");
        p.osc[0] = osc(kPulse, 0.6f, 0.0f, 0.0f, 0.5f);
        p.subLevel = 0.75f; p.subOctave = -1;
        p.drift = 0.8f;
        p.filter = kLadder24; p.cutoff = 300.0f; p.reso = 0.15f; p.drive = 0.55f; p.bassComp = 0.3f;
        p.envAmt = 1.6f; p.keyTrack = 0.5f;
        p.filterEnv = env(0.001f, 0.3f, 0.3f, 0.12f);
        p.ampEnv = env(0.002f, 1.0f, 0.8f, 0.1f);
        p.voiceMode = kPoly; p.polyphony = 4;
        p.reverbSend = 0.02f;
        p.level = 0.881f;  // loudness-matched
        out[n++] = p;
    }
    {   // 808 sub: a pure sine with a fast downward pitch "knock", long natural
        // decay, and output saturation for harmonics. Slides on overlapping notes.
        Preset p = analog("808 Sub", "Bass");
        p.osc[0] = osc(kSine, 1.0f);
        p.oscReset = true;
        p.filter = kFilterOff; p.drive = 1.0f;
        p.pitchEnvAmt = 5.0f; p.pitchEnvTime = 0.07f;
        p.ampEnv = env(0.001f, 3.6f, 0.0f, 0.25f);
        p.velToAmp = 0.3f;
        p.voiceMode = kMono; p.polyphony = 1; p.glide = 0.06f; p.glideLegatoOnly = true;
        p.postSat = 0.45f; p.reverbSend = 0.0f; p.wheelVibrato = 0.0f;
        p.level = 0.427f;  // loudness-matched
        out[n++] = p;
    }
    {   // Reese: detuned saws beating against each other, slow filter movement.
        Preset p = analog("Reese Bass", "Bass");
        p.osc[0] = osc(kSaw, 0.65f, 0.0f, -12.0f);
        p.osc[1] = osc(kSaw, 0.65f, 0.0f, 12.0f);
        p.osc[2] = osc(kSaw, 0.4f, -12.0f);
        p.drift = 2.0f;
        p.filter = kLadder24; p.cutoff = 420.0f; p.reso = 0.15f; p.drive = 1.3f; p.bassComp = 0.4f;
        p.envAmt = 0.8f; p.keyTrack = 0.3f; p.lfoToFilter = 0.35f; p.lfoRate = 0.25f;
        p.filterEnv = env(0.01f, 0.8f, 0.5f, 0.3f);
        p.ampEnv = env(0.004f, 1.0f, 1.0f, 0.12f);
        p.voiceMode = kLegato; p.polyphony = 1; p.wheelVibrato = 0.0f;
        p.postSat = 0.22f; p.reverbSend = 0.03f;
        p.level = 0.668f;  // loudness-matched
        out[n++] = p;
    }
    {   // SEM-style bass: a 2-pole state-variable (OTA) filter — less steep than the
        // ladder, so more of the saw's harmonics survive: rounder but "throatier".
        Preset p = analog("SEM Bass", "Bass");
        p.osc[0] = osc(kSaw, 0.75f);
        p.osc[1] = osc(kPulse, 0.5f, -12.0f, 2.0f, 0.45f);
        p.drift = 2.0f;
        p.filter = kSVFLow; p.cutoff = 230.0f; p.reso = 0.38f; p.drive = 1.0f;
        p.envAmt = 2.8f; p.keyTrack = 0.4f; p.velToFilter = 0.7f;
        p.filterEnv = env(0.001f, 0.32f, 0.2f, 0.12f);
        p.ampEnv = env(0.002f, 1.2f, 0.8f, 0.08f);
        p.voiceMode = kLegato; p.polyphony = 1;
        p.postSat = 0.1f; p.reverbSend = 0.03f;
        p.level = 0.75f;  // loudness-matched
        out[n++] = p;
    }
    {   // Neo-soul finger bass: triangle-led, low resonance, velocity-sensitive
        // filter so soft notes are dark and thumb-like and hard notes speak.
        Preset p = analog("Neo-Soul Finger Bass", "Bass");
        p.osc[0] = osc(kTriangle, 0.9f);
        p.osc[1] = osc(kSaw, 0.3f, 0.0f, 3.0f);
        p.drift = 1.8f;
        p.filter = kLadder24; p.cutoff = 260.0f; p.reso = 0.1f; p.drive = 1.4f; p.bassComp = 0.3f;
        p.envAmt = 1.8f; p.keyTrack = 0.5f; p.velToFilter = 1.3f;
        p.filterEnv = env(0.001f, 0.14f, 0.3f, 0.1f);
        p.ampEnv = env(0.002f, 1.6f, 0.5f, 0.07f);
        p.velToAmp = 0.6f;
        p.voiceMode = kLegato; p.polyphony = 1; p.glide = 0.03f; p.glideLegatoOnly = true;
        p.postSat = 0.15f; p.reverbSend = 0.03f;
        p.level = 0.977f;  // loudness-matched
        out[n++] = p;
    }
    {   // Thick square bass: two squares an octave apart into a driven ladder —
        // hollow, woody and huge (the 80s funk/R&B square bass).
        Preset p = analog("Thick Square Bass", "Bass");
        p.osc[0] = osc(kPulse, 0.8f, 0.0f, 0.0f, 0.5f);
        p.osc[1] = osc(kPulse, 0.5f, -12.0f, 5.0f, 0.5f);
        p.drift = 2.0f;
        p.filter = kLadder24; p.cutoff = 210.0f; p.reso = 0.3f; p.drive = 1.35f; p.bassComp = 0.5f;
        p.envAmt = 2.3f; p.keyTrack = 0.33f; p.velToFilter = 0.6f;
        p.filterEnv = env(0.001f, 0.42f, 0.25f, 0.12f);
        p.ampEnv = env(0.002f, 1.2f, 0.85f, 0.08f);
        p.voiceMode = kLegato; p.polyphony = 1;
        p.postSat = 0.2f; p.reverbSend = 0.03f;
        p.level = 0.55f;  // loudness-matched
        out[n++] = p;
    }
}

// ============================================================== SYNTHS (R&B / gospel top 20)
void buildSynths(Preset* out, int& n) {
    // ---------------- Keys
    {   // DX-style tine electric piano: two operator pairs. Pair 1 (1:1) is the
        // body, velocity-sensitive so harder playing barks. Pair 2 pairs a 14:1
        // modulator with a very fast decay: that's the metallic "tine" strike.
        // The pairs are detuned by a fraction of a Hz for the signature shimmer.
        Preset p = fm("FM Tine EP", "Keys");
        p.algorithm = kAlgPairs;
        p.op[0] = op(1.0f, 0.55f, env(0.001f, 5.5f, 0.0f, 0.4f), 0.45f);
        p.op[1] = op(1.0f, 1.25f, env(0.001f, 2.4f, 0.12f, 0.4f), 0.95f, 0.25f);
        p.op[2] = op(1.0f, 0.32f, env(0.001f, 1.4f, 0.0f, 0.35f), 0.5f, 0.0f, 0.55f);
        p.op[3] = op(14.0f, 1.7f, env(0.001f, 0.13f, 0.0f, 0.1f), 0.95f, 0.35f);
        p.polyphony = 16;
        p.chorus = kChorusI; p.chorusMix = 0.35f; p.reverbSend = 0.2f;
        p.level = 0.596f;  // loudness-matched
        out[n++] = p;
    }
    {   // Ballad FM piano: same architecture, the tine pair replaced by a slightly
        // detuned 1:1 pair => warmer, rounder, "Rhodes through a chorus" ballad tone.
        Preset p = fm("Ballad FM Piano", "Keys");
        p.algorithm = kAlgPairs;
        p.op[0] = op(1.0f, 0.5f, env(0.001f, 6.0f, 0.0f, 0.5f), 0.45f);
        p.op[1] = op(1.0f, 0.9f, env(0.001f, 2.8f, 0.15f, 0.5f), 0.95f, 0.3f);
        p.op[2] = op(1.0f, 0.38f, env(0.001f, 3.5f, 0.0f, 0.5f), 0.5f, 0.0f, -0.8f);
        p.op[3] = op(1.0f, 1.4f, env(0.001f, 0.6f, 0.05f, 0.3f), 0.9f, 0.3f, 1.1f);
        p.polyphony = 16;
        p.chorus = kChorusII; p.chorusMix = 0.45f; p.reverbSend = 0.28f;
        p.level = 0.603f;  // loudness-matched
        out[n++] = p;
    }
    {   // Gospel organ: drawbars 88 8000 000, third-harmonic fast percussion, key
        // click, tube overdrive and a Leslie (mod wheel toggles chorale/tremolo).
        Preset p; p.name = "Gospel Organ 888"; p.category = "Keys"; p.engine = EngineType::Organ;
        float d[9] = {8, 8, 8, 0, 0, 0, 0, 0, 0};
        for (int i = 0; i < 9; ++i) p.drawbars[i] = d[i];
        p.percussion = 0.6f; p.percHarmonic = 3.0f; p.percDecay = 0.28f; p.keyClick = 0.45f;
        p.ampEnv = env(0.002f, 0.1f, 1.0f, 0.03f);
        p.polyphony = 16; p.wheelVibrato = 0.0f; p.filter = kFilterOff;
        p.chorus = kLeslie; p.postSat = 0.35f; p.reverbSend = 0.12f;
        p.level = 0.385f;  // loudness-matched
        out[n++] = p;
    }
    {   // Shout organ: every drawbar out, no percussion, driven hard — the full
        // "shout music" sound. Kick the mod wheel up for the fast Leslie.
        Preset p; p.name = "Shout Organ"; p.category = "Keys"; p.engine = EngineType::Organ;
        float d[9] = {8, 8, 8, 8, 6, 8, 4, 6, 8};
        for (int i = 0; i < 9; ++i) p.drawbars[i] = d[i];
        p.percussion = 0.0f; p.keyClick = 0.55f;
        p.ampEnv = env(0.002f, 0.1f, 1.0f, 0.03f);
        p.polyphony = 16; p.wheelVibrato = 0.0f; p.filter = kFilterOff;
        p.chorus = kLeslie; p.postSat = 0.6f; p.reverbSend = 0.12f;
        p.level = 0.292f;  // loudness-matched
        out[n++] = p;
    }
    {   // Neo-soul poly keys: Juno-ish saw + pulse, plucky 4-pole contour and the
        // chorus — the chordal synth of neo-soul and 90s R&B.
        Preset p = analog("Neo-Soul Poly Keys", "Keys");
        p.osc[0] = osc(kSaw, 0.55f);
        p.osc[1] = osc(kPulse, 0.45f, 0.0f, 6.0f, 0.4f);
        p.drift = 1.5f;
        p.filter = kLadder24; p.cutoff = 800.0f; p.reso = 0.18f; p.drive = 0.7f;
        p.envAmt = 1.9f; p.keyTrack = 0.6f; p.velToFilter = 0.8f;
        p.filterEnv = env(0.002f, 0.75f, 0.25f, 0.4f);
        p.ampEnv = env(0.003f, 1.6f, 0.55f, 0.45f);
        p.polyphony = 16;
        p.chorus = kChorusI; p.chorusMix = 0.55f; p.reverbSend = 0.22f;
        p.level = 0.676f;  // loudness-matched
        out[n++] = p;
    }
    {   // Funk clav synth: narrow pulse, resonant snap, very short — percussive comping.
        Preset p = analog("Funk Clav Synth", "Keys");
        p.osc[0] = osc(kPulse, 0.85f, 0.0f, 0.0f, 0.22f);
        p.oscReset = true;
        p.filter = kLadder24; p.cutoff = 650.0f; p.reso = 0.48f; p.drive = 0.9f;
        p.envAmt = 3.0f; p.keyTrack = 0.8f; p.velToFilter = 1.0f;
        p.filterEnv = env(0.001f, 0.12f, 0.05f, 0.05f);
        p.ampEnv = env(0.001f, 0.35f, 0.3f, 0.05f);
        p.polyphony = 16;
        p.chorus = kChorusOff; p.reverbSend = 0.06f;
        p.level = 0.841f;  // loudness-matched
        out[n++] = p;
    }
    // ---------------- Pads
    {   // Warm Juno pad: saw + PWM pulse + sub, slow attack, chorus I. The PWM and
        // chorus together make the endless, gentle movement.
        Preset p = analog("Warm Juno Pad", "Pads");
        p.osc[0] = osc(kSaw, 0.55f);
        p.osc[1] = osc(kPulse, 0.5f, 0.0f, 0.0f, 0.5f);
        p.subLevel = 0.25f; p.pwm = 0.6f; p.lfoRate = 0.6f;
        p.drift = 1.5f;
        p.filter = kLadder24; p.cutoff = 1300.0f; p.reso = 0.12f; p.drive = 0.6f;
        p.envAmt = 0.6f; p.keyTrack = 0.6f;
        p.filterEnv = env(0.9f, 2.0f, 0.7f, 1.5f);
        p.ampEnv = env(0.7f, 1.0f, 1.0f, 1.6f);
        p.velToAmp = 0.3f; p.polyphony = 16; p.wheelVibrato = 0.15f;
        p.chorus = kChorusI; p.chorusMix = 0.7f; p.reverbSend = 0.35f;
        p.level = 0.417f;  // loudness-matched
        out[n++] = p;
    }
    {   // String ensemble: octave-divided saws (8' + 4') with a gentle 2-pole filter
        // and the triple-delay ensemble — string-machine strings.
        Preset p = analog("String Ensemble", "Pads");
        p.osc[0] = osc(kSaw, 0.6f);
        p.osc[1] = osc(kSaw, 0.32f, 12.0f, 2.0f);
        p.drift = 1.0f;
        p.filter = kSVFLow; p.cutoff = 3800.0f; p.reso = 0.05f; p.drive = 0.6f; p.keyTrack = 0.5f;
        p.ampEnv = env(0.32f, 1.0f, 1.0f, 0.9f);
        p.velToAmp = 0.25f; p.polyphony = 16; p.wheelVibrato = 0.15f;
        p.chorus = kEnsemble; p.chorusMix = 0.8f; p.reverbSend = 0.35f;
        p.level = 0.531f;  // loudness-matched
        out[n++] = p;
    }
    {   // Choir "aah": detuned saws + breath noise through a three-formant vocal
        // filter, delayed vibrato, ensemble. Mod wheel opens the vowel.
        Preset p = analog("Choir Aahs", "Pads");
        p.osc[0] = osc(kSaw, 0.55f, 0.0f, -6.0f);
        p.osc[1] = osc(kSaw, 0.55f, 0.0f, 6.0f);
        p.osc[2] = osc(kPulse, 0.25f, 0.0f, 0.0f, 0.3f);
        p.noise = 0.06f; p.unisonSpread = 5.0f; p.drift = 3.0f;
        p.filter = kFormant; p.vowel = 0.42f; p.vowelLfo = 0.03f; p.drive = 1.0f;
        p.lfoRate = 4.8f; p.vibrato = 0.1f; p.lfoDelay = 0.35f; p.wheelVibrato = 0.0f;
        p.ampEnv = env(0.45f, 1.0f, 1.0f, 1.1f);
        p.velToAmp = 0.3f; p.polyphony = 16;
        p.chorus = kEnsemble; p.chorusMix = 0.55f; p.reverbSend = 0.45f;
        p.level = 0.684f;  // loudness-matched
        out[n++] = p;
    }
    {   // Glass bell pad: a slow, swelling FM pad underneath an inharmonic (3.5:1)
        // bell strike on top.
        Preset p = fm("Glass Bell Pad", "Pads");
        p.algorithm = kAlgPairs;
        p.op[0] = op(1.0f, 0.38f, env(0.35f, 4.0f, 0.6f, 2.0f), 0.3f);
        p.op[1] = op(1.0f, 0.7f, env(0.8f, 3.0f, 0.5f, 2.0f), 0.4f, 0.2f);
        p.op[2] = op(1.0f, 0.26f, env(0.001f, 2.6f, 0.0f, 1.5f), 0.6f, 0.0f, 0.4f);
        p.op[3] = op(3.5f, 1.9f, env(0.001f, 1.8f, 0.0f, 1.0f), 0.8f, 0.3f);
        p.polyphony = 16;
        p.chorus = kChorusII; p.chorusMix = 0.5f; p.reverbSend = 0.45f;
        p.level = 0.653f;  // loudness-matched
        out[n++] = p;
    }
    {   // Sweep pad: resonant ladder slowly swept by the LFO, Prophet-style.
        Preset p = analog("Sweep Pad", "Pads");
        p.osc[0] = osc(kSaw, 0.55f, 0.0f, -5.0f);
        p.osc[1] = osc(kSaw, 0.55f, 0.0f, 5.0f);
        p.drift = 2.0f;
        p.filter = kLadder24; p.cutoff = 520.0f; p.reso = 0.55f; p.drive = 0.7f; p.bassComp = 0.6f;
        p.envAmt = 1.0f; p.keyTrack = 0.5f; p.lfoToFilter = 1.5f; p.lfoRate = 0.12f;
        p.filterEnv = env(2.0f, 3.0f, 0.5f, 1.5f);
        p.ampEnv = env(0.6f, 1.0f, 1.0f, 1.8f);
        p.velToAmp = 0.25f; p.polyphony = 16; p.wheelVibrato = 0.08f;
        p.chorus = kChorusII; p.chorusMix = 0.6f; p.reverbSend = 0.4f;
        p.level = 0.403f;  // loudness-matched
        out[n++] = p;
    }
    {   // Airy halo pad: triangle + octave saw + air noise, open 2-pole filter,
        // long release, lots of space.
        Preset p = analog("Airy Halo Pad", "Pads");
        p.osc[0] = osc(kTriangle, 0.6f);
        p.osc[1] = osc(kSaw, 0.22f, 12.0f, 8.0f);
        p.osc[2] = osc(kSaw, 0.18f, 0.0f, -9.0f);
        p.noise = 0.05f; p.drift = 2.0f;
        p.filter = kSVFLow; p.cutoff = 2100.0f; p.reso = 0.15f; p.drive = 0.6f; p.keyTrack = 0.4f;
        p.ampEnv = env(1.1f, 1.0f, 1.0f, 2.5f);
        p.velToAmp = 0.2f; p.polyphony = 16;
        p.chorus = kChorusI; p.chorusMix = 0.7f; p.reverbSend = 0.55f;
        p.level = 0.473f;  // loudness-matched
        out[n++] = p;
    }
    // ---------------- Brass
    {   // Analog brass swell: the filter contour attacks SLOWER than the amp, so the
        // note starts dark and blooms ("bwaah") — the defining brass trick. Delayed
        // vibrato on sustained notes.
        Preset p = analog("Analog Brass Swell", "Brass");
        p.osc[0] = osc(kSaw, 0.6f, 0.0f, -6.0f);
        p.osc[1] = osc(kSaw, 0.6f, 0.0f, 6.0f);
        p.drift = 2.0f;
        p.filter = kLadder24; p.cutoff = 420.0f; p.reso = 0.1f; p.drive = 0.9f;
        p.envAmt = 2.7f; p.keyTrack = 0.7f; p.velToFilter = 0.9f;
        p.filterEnv = env(0.12f, 1.0f, 0.55f, 0.3f);
        p.ampEnv = env(0.03f, 0.5f, 0.9f, 0.25f);
        p.vibrato = 0.1f; p.lfoDelay = 0.5f; p.lfoRate = 5.2f;
        p.polyphony = 16;
        p.chorus = kChorusI; p.chorusMix = 0.3f; p.reverbSend = 0.25f;
        p.level = 0.537f;  // loudness-matched
        out[n++] = p;
    }
    {   // Brass stab: same idea, fast — for gospel shout hits and R&B horn lines.
        Preset p = analog("Brass Stab", "Brass");
        p.osc[0] = osc(kSaw, 0.6f, 0.0f, -7.0f);
        p.osc[1] = osc(kSaw, 0.6f, 0.0f, 7.0f);
        p.osc[2] = osc(kPulse, 0.3f, -12.0f);
        p.drift = 2.0f;
        p.filter = kLadder24; p.cutoff = 480.0f; p.reso = 0.12f; p.drive = 1.2f;
        p.envAmt = 3.0f; p.keyTrack = 0.7f; p.velToFilter = 1.0f;
        p.filterEnv = env(0.02f, 0.35f, 0.25f, 0.15f);
        p.ampEnv = env(0.006f, 0.45f, 0.5f, 0.12f);
        p.polyphony = 16;
        p.chorus = kChorusI; p.chorusMix = 0.3f; p.reverbSend = 0.22f;
        p.level = 0.861f;  // loudness-matched
        out[n++] = p;
    }
    // ---------------- Leads
    {   // West-coast whistle lead: near-sine tone, ALWAYS-on portamento, delayed
        // vibrato. Simple, but the glide and vibrato timing are everything.
        Preset p = analog("G-Funk Whistle", "Leads");
        p.osc[0] = osc(kSine, 0.9f);
        p.osc[1] = osc(kTriangle, 0.15f, 12.0f);
        p.filter = kFilterOff; p.drive = 0.9f;
        p.ampEnv = env(0.01f, 1.0f, 1.0f, 0.2f);
        p.voiceMode = kLegato; p.polyphony = 1; p.glide = 0.11f; p.glideLegatoOnly = false;
        p.vibrato = 0.28f; p.lfoDelay = 0.25f; p.lfoRate = 5.6f; p.wheelVibrato = 0.4f;
        p.postSat = 0.08f; p.reverbSend = 0.3f;
        p.level = 0.407f;  // loudness-matched
        out[n++] = p;
    }
    {   // Mini lead: detuned saws into a driven ladder, legato glide, delayed vibrato.
        Preset p = analog("Mini Lead", "Leads");
        p.osc[0] = osc(kSaw, 0.7f);
        p.osc[1] = osc(kSaw, 0.6f, 0.0f, 7.0f);
        p.osc[2] = osc(kPulse, 0.3f, 12.0f, -4.0f);
        p.drift = 2.5f;
        p.filter = kLadder24; p.cutoff = 1100.0f; p.reso = 0.25f; p.drive = 1.4f; p.bassComp = 0.5f;
        p.envAmt = 1.5f; p.keyTrack = 0.5f; p.velToFilter = 0.6f;
        p.filterEnv = env(0.003f, 0.6f, 0.5f, 0.3f);
        p.ampEnv = env(0.003f, 1.0f, 1.0f, 0.18f);
        p.voiceMode = kLegato; p.polyphony = 1; p.glide = 0.05f; p.glideLegatoOnly = true;
        p.vibrato = 0.15f; p.lfoDelay = 0.35f; p.lfoRate = 5.4f;
        p.postSat = 0.1f; p.reverbSend = 0.22f;
        p.level = 0.473f;  // loudness-matched
        out[n++] = p;
    }
    {   // Talk-box lead: buzzy saw+pulse through the formant filter; each note
        // opens from "oo" to "ah" (the "wow" of a talk box). Mod wheel opens it more.
        Preset p = analog("Talkbox Lead", "Leads");
        p.osc[0] = osc(kSaw, 0.75f);
        p.osc[1] = osc(kPulse, 0.45f, 0.0f, 4.0f, 0.4f);
        p.noise = 0.02f; p.drift = 1.5f;
        p.filter = kFormant; p.vowel = 0.05f; p.vowelEnv = 0.5f; p.drive = 1.0f;
        p.filterEnv = env(0.05f, 0.35f, 0.4f, 0.2f);
        p.ampEnv = env(0.005f, 1.0f, 1.0f, 0.12f);
        p.voiceMode = kLegato; p.polyphony = 1; p.glide = 0.04f; p.glideLegatoOnly = true;
        p.vibrato = 0.12f; p.lfoDelay = 0.3f; p.lfoRate = 5.5f; p.wheelVibrato = 0.0f;
        p.postSat = 0.1f; p.reverbSend = 0.2f;
        p.level = 0.468f;  // loudness-matched
        out[n++] = p;
    }
    {   // Soft square lead: mellow, hollow, slightly chorused — the 70s soul lead.
        Preset p = analog("Soft Square Lead", "Leads");
        p.osc[0] = osc(kPulse, 0.8f, 0.0f, 0.0f, 0.5f);
        p.osc[1] = osc(kPulse, 0.25f, 12.0f, 5.0f, 0.5f);
        p.drift = 2.0f;
        p.filter = kLadder24; p.cutoff = 1400.0f; p.reso = 0.12f; p.drive = 0.9f;
        p.envAmt = 0.8f; p.keyTrack = 0.6f;
        p.filterEnv = env(0.01f, 0.8f, 0.6f, 0.3f);
        p.ampEnv = env(0.008f, 1.0f, 1.0f, 0.2f);
        p.voiceMode = kLegato; p.polyphony = 1; p.glide = 0.03f;
        p.vibrato = 0.2f; p.lfoDelay = 0.4f; p.lfoRate = 5.3f;
        p.chorus = kChorusI; p.chorusMix = 0.25f; p.reverbSend = 0.25f;
        p.level = 0.537f;  // loudness-matched
        out[n++] = p;
    }
    // ---------------- Plucks & bells
    {   // Synth pluck: deep, fast filter contour that closes completely — a bright
        // "tick" that falls into a round tail.
        Preset p = analog("Synth Pluck", "Plucks");
        p.osc[0] = osc(kSaw, 0.6f);
        p.osc[1] = osc(kPulse, 0.45f, 0.0f, 7.0f, 0.45f);
        p.drift = 1.5f;
        p.filter = kLadder24; p.cutoff = 280.0f; p.reso = 0.3f; p.drive = 0.8f;
        p.envAmt = 4.2f; p.keyTrack = 0.7f; p.velToFilter = 0.8f;
        p.filterEnv = env(0.001f, 0.24f, 0.0f, 0.2f);
        p.ampEnv = env(0.001f, 0.9f, 0.0f, 0.35f);
        p.polyphony = 16;
        p.chorus = kChorusII; p.chorusMix = 0.4f; p.reverbSend = 0.3f;
        p.level = 1.862f;  // loudness-matched
        out[n++] = p;
    }
    {   // FM crystal bells: two inharmonic pairs (3.5:1 and 7:1 over a 2:1
        // carrier) — the classic sparkling DX bell/celesta for intros and turnarounds.
        Preset p = fm("FM Crystal Bells", "Plucks");
        p.algorithm = kAlgPairs;
        p.op[0] = op(1.0f, 0.45f, env(0.001f, 3.2f, 0.0f, 1.2f), 0.5f);
        p.op[1] = op(3.5f, 1.8f, env(0.001f, 1.6f, 0.0f, 1.0f), 0.8f, 0.3f);
        p.op[2] = op(2.0f, 0.22f, env(0.001f, 1.3f, 0.0f, 0.8f), 0.6f, 0.0f, 0.3f);
        p.op[3] = op(7.0f, 1.0f, env(0.001f, 0.45f, 0.0f, 0.3f), 0.9f, 0.3f);
        p.polyphony = 16;
        p.chorus = kChorusII; p.chorusMix = 0.3f; p.reverbSend = 0.45f;
        p.level = 1.059f;  // loudness-matched
        out[n++] = p;
    }
}

// ============================================================== EXPANSION 1 (16 sounds)
// Designed around what the first set was missing for gospel / R&B / neo-soul, and to
// sit well under the arpeggiator. p.level values are loudness-matched (LUFS).
void buildExpansion1(Preset* out, int& n) {
    // ---------------- Bass
    {   // Modern R&B sub: a sine with a little filtered saw on top and warm output
        // saturation — the harmonics make it audible on phones while staying deep.
        Preset p = analog("Modern R&B Sub", "Bass");
        p.osc[0] = osc(kSine, 1.0f);
        p.osc[1] = osc(kSaw, 0.25f, 0.0f, 2.0f);
        p.drift = 1.0f;
        p.filter = kLadder24; p.cutoff = 340.0f; p.reso = 0.05f; p.drive = 1.2f;
        p.envAmt = 1.2f; p.keyTrack = 0.5f; p.velToFilter = 0.5f;
        p.filterEnv = env(0.001f, 0.25f, 0.2f, 0.12f);
        p.ampEnv = env(0.002f, 2.0f, 0.85f, 0.12f);
        p.voiceMode = kLegato; p.polyphony = 1; p.glide = 0.05f; p.glideLegatoOnly = true;
        p.postSat = 0.35f; p.reverbSend = 0.02f; p.wheelVibrato = 0.15f;
        p.level = 0.495f;  // loudness-matched
        out[n++] = p;
    }
    {   // FM wood bass: plucked, decaying "upright-ish" FM — the 90s quiet-storm bass.
        Preset p = fm("FM Wood Bass", "Bass");
        p.algorithm = kAlgBranch;
        p.op[0] = op(1.0f, 0.95f, env(0.002f, 1.8f, 0.0f, 0.12f), 0.4f);
        p.op[1] = op(1.0f, 1.4f, env(0.001f, 0.3f, 0.1f, 0.1f), 0.8f);
        p.op[2] = op(3.0f, 0.6f, env(0.001f, 0.08f, 0.0f, 0.05f), 0.9f);
        p.op[3] = op(1.0f, 0.4f, env(0.001f, 0.4f, 0.0f, 0.1f), 0.6f);
        p.fmFeedback = 0.8f;
        p.voiceMode = kPoly; p.polyphony = 4;
        p.reverbSend = 0.04f; p.wheelVibrato = 0.15f;
        p.level = 0.902f;  // loudness-matched
        out[n++] = p;
    }
    {   // Pulse funk bass: narrow pulse + sub, resonant snap, punchy phase-reset.
        Preset p = analog("Pulse Funk Bass", "Bass");
        p.osc[0] = osc(kPulse, 0.85f, 0.0f, 0.0f, 0.25f);
        p.subLevel = 0.4f;
        p.oscReset = true; p.drift = 1.5f;
        p.filter = kLadder24; p.cutoff = 160.0f; p.reso = 0.4f; p.drive = 1.2f; p.bassComp = 0.6f;
        p.envAmt = 3.6f; p.keyTrack = 0.33f; p.velToFilter = 1.0f;
        p.filterEnv = env(0.001f, 0.16f, 0.05f, 0.1f);
        p.ampEnv = env(0.001f, 0.8f, 0.6f, 0.06f);
        p.velToAmp = 0.5f;
        p.voiceMode = kLegato; p.polyphony = 1;
        p.postSat = 0.15f; p.reverbSend = 0.03f;
        p.level = 0.832f;  // loudness-matched
        out[n++] = p;
    }
    // ---------------- Keys
    {   // Reed EP: FM pairs voiced for the reedy, barking electric piano of 70s soul.
        Preset p = fm("Reed EP", "Keys");
        p.algorithm = kAlgPairs;
        p.op[0] = op(1.0f, 0.6f, env(0.001f, 3.0f, 0.0f, 0.25f), 0.5f);
        p.op[1] = op(1.0f, 2.2f, env(0.001f, 0.9f, 0.15f, 0.25f), 0.95f, 0.3f);
        p.op[2] = op(1.0f, 0.2f, env(0.001f, 1.5f, 0.0f, 0.25f), 0.5f, 0.0f, 0.3f);
        p.op[3] = op(3.0f, 1.2f, env(0.001f, 0.25f, 0.0f, 0.15f), 0.9f, 0.3f);
        p.polyphony = 16;
        p.chorus = kChorusOff; p.reverbSend = 0.18f;
        p.level = 0.708f;  // loudness-matched
        out[n++] = p;
    }
    {   // Bright DX piano: the brighter, glassier cousin of the tine EP — cuts through a band.
        Preset p = fm("Bright DX Piano", "Keys");
        p.algorithm = kAlgPairs;
        p.op[0] = op(1.0f, 0.5f, env(0.001f, 4.5f, 0.0f, 0.4f), 0.45f);
        p.op[1] = op(1.0f, 1.6f, env(0.001f, 2.0f, 0.2f, 0.4f), 0.9f, 0.25f);
        p.op[2] = op(1.0f, 0.3f, env(0.001f, 2.0f, 0.0f, 0.35f), 0.5f, 0.0f, -0.6f);
        p.op[3] = op(14.0f, 2.4f, env(0.001f, 0.2f, 0.0f, 0.1f), 0.95f, 0.3f);
        p.polyphony = 16;
        p.chorus = kChorusI; p.chorusMix = 0.45f; p.reverbSend = 0.22f;
        p.level = 0.684f;  // loudness-matched
        out[n++] = p;
    }
    {   // Jazz organ 838: the classic "83 8000 000" with third-harmonic percussion — the
        // churchy, talking registration for comping and runs.
        Preset p; p.name = "Jazz Organ 838"; p.category = "Keys"; p.engine = EngineType::Organ;
        float d[9] = {8, 3, 8, 0, 0, 0, 0, 0, 0};
        for (int i = 0; i < 9; ++i) p.drawbars[i] = d[i];
        p.percussion = 0.65f; p.percHarmonic = 3.0f; p.percDecay = 0.22f; p.keyClick = 0.5f;
        p.ampEnv = env(0.002f, 0.1f, 1.0f, 0.03f);
        p.polyphony = 16; p.wheelVibrato = 0.0f; p.filter = kFilterOff;
        p.chorus = kLeslie; p.postSat = 0.4f; p.reverbSend = 0.1f;
        p.level = 0.403f;  // loudness-matched
        out[n++] = p;
    }
    {   // Ballad organ: soft "00 8400 000" flutes on a slow Leslie — under a singer.
        Preset p; p.name = "Ballad Organ"; p.category = "Keys"; p.engine = EngineType::Organ;
        float d[9] = {0, 0, 8, 4, 0, 0, 0, 0, 0};
        for (int i = 0; i < 9; ++i) p.drawbars[i] = d[i];
        p.percussion = 0.0f; p.keyClick = 0.2f;
        p.ampEnv = env(0.01f, 0.1f, 1.0f, 0.06f);
        p.polyphony = 16; p.wheelVibrato = 0.0f; p.filter = kFilterOff;
        p.chorus = kLeslie; p.postSat = 0.15f; p.reverbSend = 0.25f;
        p.level = 0.624f;  // loudness-matched
        out[n++] = p;
    }
    // ---------------- Pads
    {   // Dark analog strings: detuned saws through a gentle 2-pole filter + ensemble.
        Preset p = analog("Dark Analog Strings", "Pads");
        p.osc[0] = osc(kSaw, 0.55f, 0.0f, -8.0f);
        p.osc[1] = osc(kSaw, 0.55f, 0.0f, 8.0f);
        p.drift = 1.5f;
        p.filter = kSVFLow; p.cutoff = 1400.0f; p.reso = 0.1f; p.drive = 0.6f; p.keyTrack = 0.5f;
        p.ampEnv = env(0.45f, 1.0f, 1.0f, 1.2f);
        p.velToAmp = 0.25f; p.polyphony = 16; p.wheelVibrato = 0.15f;
        p.chorus = kEnsemble; p.chorusMix = 0.75f; p.reverbSend = 0.4f;
        p.level = 0.525f;  // loudness-matched
        out[n++] = p;
    }
    {   // Choir oohs: the formant filter parked on "oo/oh" — softer and darker than the aahs.
        Preset p = analog("Choir Oohs", "Pads");
        p.osc[0] = osc(kSaw, 0.55f, 0.0f, -5.0f);
        p.osc[1] = osc(kSaw, 0.55f, 0.0f, 5.0f);
        p.osc[2] = osc(kTriangle, 0.3f);
        p.noise = 0.04f; p.unisonSpread = 5.0f; p.drift = 3.0f;
        p.filter = kFormant; p.vowel = 0.18f; p.vowelLfo = 0.03f; p.drive = 1.0f;
        p.lfoRate = 4.6f; p.vibrato = 0.1f; p.lfoDelay = 0.4f; p.wheelVibrato = 0.0f;
        p.ampEnv = env(0.5f, 1.0f, 1.0f, 1.3f);
        p.velToAmp = 0.3f; p.polyphony = 16;
        p.chorus = kEnsemble; p.chorusMix = 0.55f; p.reverbSend = 0.5f;
        p.level = 0.501f;  // loudness-matched
        out[n++] = p;
    }
    {   // Shimmer pad: root + octave + octave-and-a-fifth saws, slow swell, long tail —
        // the worship pad.
        Preset p = analog("Shimmer Pad", "Pads");
        p.osc[0] = osc(kSaw, 0.45f);
        p.osc[1] = osc(kSaw, 0.3f, 12.0f, 7.0f);
        p.osc[2] = osc(kSaw, 0.15f, 19.0f, -6.0f);
        p.drift = 2.0f;
        p.filter = kSVFLow; p.cutoff = 3000.0f; p.reso = 0.1f; p.drive = 0.6f; p.keyTrack = 0.4f;
        p.ampEnv = env(1.2f, 1.0f, 1.0f, 3.0f);
        p.velToAmp = 0.2f; p.polyphony = 16;
        p.chorus = kChorusII; p.chorusMix = 0.7f; p.reverbSend = 0.6f;
        p.level = 0.55f;  // loudness-matched
        out[n++] = p;
    }
    // ---------------- Brass
    {   // 80s poly stab: bright detuned saws with a fast filter "blat".
        Preset p = analog("80s Poly Stab", "Brass");
        p.osc[0] = osc(kSaw, 0.6f, 0.0f, -9.0f);
        p.osc[1] = osc(kSaw, 0.6f, 0.0f, 9.0f);
        p.osc[2] = osc(kPulse, 0.3f, -12.0f);
        p.drift = 2.0f;
        p.filter = kLadder24; p.cutoff = 700.0f; p.reso = 0.15f; p.drive = 1.1f;
        p.envAmt = 2.6f; p.keyTrack = 0.7f; p.velToFilter = 0.9f;
        p.filterEnv = env(0.002f, 0.25f, 0.3f, 0.2f);
        p.ampEnv = env(0.003f, 0.35f, 0.4f, 0.15f);
        p.polyphony = 16;
        p.chorus = kChorusI; p.chorusMix = 0.4f; p.reverbSend = 0.25f;
        p.level = 1.012f;  // loudness-matched
        out[n++] = p;
    }
    // ---------------- Leads
    {   // Funk saw lead: bright, driven saw with octave sparkle and a quick legato glide.
        Preset p = analog("Funk Saw Lead", "Leads");
        p.osc[0] = osc(kSaw, 0.9f);
        p.osc[1] = osc(kSaw, 0.2f, 12.0f, 3.0f);
        p.drift = 2.0f;
        p.filter = kLadder24; p.cutoff = 1800.0f; p.reso = 0.3f; p.drive = 1.6f; p.bassComp = 0.5f;
        p.envAmt = 1.2f; p.keyTrack = 0.5f; p.velToFilter = 0.6f;
        p.filterEnv = env(0.002f, 0.3f, 0.6f, 0.2f);
        p.ampEnv = env(0.003f, 1.0f, 1.0f, 0.15f);
        p.voiceMode = kLegato; p.polyphony = 1; p.glide = 0.04f; p.glideLegatoOnly = true;
        p.vibrato = 0.15f; p.lfoDelay = 0.3f; p.lfoRate = 5.5f;
        p.postSat = 0.12f; p.reverbSend = 0.2f;
        p.level = 0.495f;  // loudness-matched
        out[n++] = p;
    }
    {   // FM bell lead: a singing FM tone with a bell-like edge for melodies and hooks.
        Preset p = fm("FM Bell Lead", "Leads");
        p.algorithm = kAlgStack;
        p.op[0] = op(1.0f, 0.9f, env(0.002f, 2.0f, 0.7f, 0.3f), 0.4f);
        p.op[1] = op(2.0f, 1.2f, env(0.001f, 0.8f, 0.4f, 0.3f), 0.8f, 0.2f);
        p.op[2] = op(3.5f, 0.8f, env(0.001f, 0.3f, 0.0f, 0.2f), 0.9f, 0.2f);
        p.op[3] = op(1.0f, 0.2f, env(0.001f, 1.0f, 0.3f, 0.3f), 0.5f);
        p.fmFeedback = 0.5f;
        p.voiceMode = kLegato; p.polyphony = 1; p.glide = 0.03f; p.glideLegatoOnly = true;
        p.vibrato = 0.15f; p.lfoDelay = 0.35f; p.lfoRate = 5.4f;
        p.chorus = kChorusI; p.chorusMix = 0.3f; p.reverbSend = 0.3f;
        p.level = 0.537f;  // loudness-matched
        out[n++] = p;
    }
    // ---------------- Plucks & bells (arpeggiator-friendly)
    {   // Kalimba: an inharmonic FM "tine" (5.4:1) over a warm body — great arpeggiated.
        Preset p = fm("Kalimba", "Plucks");
        p.algorithm = kAlgPairs;
        p.op[0] = op(1.0f, 0.6f, env(0.001f, 0.9f, 0.0f, 0.4f), 0.5f);
        p.op[1] = op(5.4f, 0.8f, env(0.001f, 0.08f, 0.0f, 0.05f), 0.9f, 0.3f);
        p.op[2] = op(1.0f, 0.25f, env(0.001f, 0.6f, 0.0f, 0.3f), 0.5f, 0.0f, 0.4f);
        p.op[3] = op(1.0f, 0.5f, env(0.001f, 0.3f, 0.0f, 0.2f), 0.7f);
        p.polyphony = 16;
        p.chorus = kChorusOff; p.reverbSend = 0.3f;
        p.level = 1.0f;  // loudness-matched
        out[n++] = p;
    }
    {   // Marimba: a mallet click (4:1, very short) over a woody body with a quiet 4th partial.
        Preset p = fm("Marimba", "Plucks");
        p.algorithm = kAlgPairs;
        p.op[0] = op(1.0f, 0.7f, env(0.001f, 0.7f, 0.0f, 0.2f), 0.5f);
        p.op[1] = op(4.0f, 0.9f, env(0.001f, 0.04f, 0.0f, 0.03f), 0.9f, 0.3f);
        p.op[2] = op(4.0f, 0.12f, env(0.001f, 0.25f, 0.0f, 0.1f), 0.6f);
        p.op[3] = op(1.0f, 0.0f, env(0.001f, 0.1f, 0.0f, 0.1f), 0.5f);
        p.polyphony = 16;
        p.chorus = kChorusOff; p.reverbSend = 0.25f;
        p.level = 1.23f;  // loudness-matched
        out[n++] = p;
    }
    {   // Glass arp pluck: bright triangle + octave pulse with a snappy resonant filter —
        // made to be arpeggiated in 1/16ths.
        Preset p = analog("Glass Arp Pluck", "Plucks");
        p.osc[0] = osc(kTriangle, 0.55f);
        p.osc[1] = osc(kPulse, 0.25f, 12.0f, 4.0f, 0.3f);
        p.drift = 1.0f;
        p.filter = kLadder24; p.cutoff = 900.0f; p.reso = 0.35f; p.drive = 0.8f;
        p.envAmt = 3.0f; p.keyTrack = 0.7f; p.velToFilter = 0.7f;
        p.filterEnv = env(0.001f, 0.15f, 0.0f, 0.15f);
        p.ampEnv = env(0.001f, 0.5f, 0.0f, 0.35f);
        p.polyphony = 16;
        p.chorus = kChorusII; p.chorusMix = 0.5f; p.reverbSend = 0.4f;
        p.level = 3.055f;  // loudness-matched
        out[n++] = p;
    }
}

struct Bank {
    Preset presets[128];
    int count = 0;
    Bank() {
        buildBass(presets, count);
        buildSynths(presets, count);
        buildExpansion1(presets, count);
    }
};

const Bank& bank() { static const Bank b; return b; }

}  // namespace

int presetCount() { return bank().count; }
const Preset& presetAt(int index) {
    const Bank& b = bank();
    if (index < 0 || index >= b.count) index = 0;
    return b.presets[index];
}

}  // namespace syn
