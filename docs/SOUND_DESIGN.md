# Sound design: why these emulations work

Most "Moog bass" plugins that sound thin fail for the same small set of reasons. This
document goes through each thing that makes a great analog bass sound the way it does,
what goes wrong in a naive digital version, and what this engine does about it. The
numbers come from `tools/tests.cpp`, which you can run yourself.

---

## 1. The ladder filter is the instrument

On a Minimoog the oscillators are almost generic. The sound is the **transistor
ladder filter**: four stages in series, each a pair of transistors, with a feedback
path from the output back to the input for resonance.

What makes it sound the way it does:

| Behaviour of the circuit | What you hear | How the engine models it |
|---|---|---|
| Four 6 dB/oct stages = **24 dB/oct** slope | Round, "creamy" lows. The harmonics are pulled out, not just turned down | Four integrator stages. Measured: −12.0 dB at cutoff and −69 dB three octaves above |
| Every stage is a **differential transistor pair**, so each one is a `tanh()` curve | It thickens and growls as you push level into it instead of clipping harshly | A `tanh` at the input and on **every stage's state**, not one clipper bolted on at the end |
| Resonance feedback **drains passband gain** | Turn the resonance up and the bass gets thinner. That's the hardware, and players use it | Kept as on the hardware (measured −13 dB of bass at resonance 0.8). There's a per-preset `bassComp` control to restore some of it |
| Can **self-oscillate** into a sine at the cutoff pitch | The "singing" rubber bass, and the whistle in resonant sweeps | Stable self-oscillation, measured within 2% of the cutoff pitch, with amplitude limited by the stage non-linearities |

### Why naive digital ladders sound wrong

1. **The unit delay in the feedback loop.** A simple digital ladder feeds back the
   *previous* sample's output. That one-sample delay detunes the resonance, changes
   how much resonance you get at different cutoffs, and makes high resonance
   unstable. To hide this, designers cap the resonance or add fudge factors.
   The engine uses a **zero-delay-feedback (ZDF)** topology that solves the
   feedback loop within each sample. Result: the filter stays exactly tuned, even at
   18 kHz (measured −11.99 dB there, against −12.04 dB theoretical).
2. **Linear models.** Without non-linearities, a ladder is just a clean 24 dB low-pass
   with a resonant peak. It sounds sterile because the level-dependent behaviour is
   missing: the compression, the way loud notes get fatter, and the way resonance
   "fights" the input signal. Solving a fully non-linear ZDF ladder exactly is
   expensive (an iterative solve every sample). The engine uses the
   **"cheap non-linear ZDF" method**: each `tanh` is linearised around the current
   filter state, so the system becomes linear for that one sample and can be solved
   directly. That keeps around 95% of the non-linear character at a fraction of the
   cost.
3. **Aliasing from the non-linearities.** Every `tanh` creates harmonics, and the
   ones above Nyquist fold back as inharmonic grit. The whole voice therefore runs at
   **2× the sample rate**. A 63-tap half-band filter then decimates it, with
   −95 dB rejection of the folded band (measured).

**Gain staging matters as much as the filter.** Minimoog players famously patched
the headphone output back into the external input, or ran the mixer levels hot, to
overdrive the filter input. Every bass preset has a `drive` value that sets how hard
the oscillator mix hits the ladder's first `tanh`. That single number changes the
character more than almost anything else.

## 2. Oscillators: clean edges, unstable pitch

* **Band-limited waveforms.** Saw and pulse use PolyBLEP edge correction. The
  triangle uses PolyBLAMP corner correction (measured aliasing −84 dB, against
  −50 dB for a naive triangle). All of them run oversampled. An aliased saw sounds
  "digital" even in bass, because the filter's envelope sweep exposes the upper
  harmonics on every note.
* **Drift.** Analog VCOs wander by a few cents, slowly and randomly. Each oscillator
  has its own band-limited random walk (`drift`, in cents). Two oscillators that are
  "in tune" therefore slowly phase against each other, and that is the
  "alive / fat" sound.
* **Component tolerance.** No two voice cards on a polysynth are identical. Every
  voice gets a fixed random offset of about ±1 cent per oscillator and ±4% on
  filter cutoff, so chords have the subtle spread of real hardware.
* **Free-running versus phase reset.** A Minimoog's oscillators are always running,
  so each note starts at a random point in the waveform and no two attacks are
  identical (natural). Phase-reset (`oscReset`) makes every note hit with exactly
  the same transient (maximum punch, consistent slap). The classic Model D presets
  run free. The funk pluck, 808 and clav reset.

## 3. Envelopes: why "snappy" really is snappy

* **RC curves, not straight lines.** Analog contour generators charge and discharge
  capacitors. The attack charges toward a target *above* full scale (1.3), so it
  arrives at the peak with momentum: a convex attack. Decay and release are
  exponential.
* **The filter sweep happens in octaves.** The hardware's exponential converter means
  an exponentially decaying envelope sweeps cutoff *in pitch*. A 4-octave contour
  spends most of its time in the low, musical range and flicks through the top very
  fast. That's the "pluck" or "thump". The engine computes the cutoff as
  `cutoff × 2^(env × amount + keytrack + velocity + LFO)`, just like the volts-per-octave
  hardware.
* **Re-triggers start where the envelope is.** A new note continues from the current
  envelope level instead of snapping to zero, so you get no click. Combined with
  **legato single-trigger** (Model D behaviour), notes played smoothly connected
  don't re-strike the envelope. Only the pitch moves, which is how the classic
  bass lines "talk".
* **Velocity is mapped to filter as well as volume.** On the bass presets a harder
  hit opens the filter (`velToFilter`) and deepens the contour. That's the dynamic
  range that makes a synth bass feel played rather than triggered.

## 4. Glide and note priority

Glide is an **exponential lag in the pitch domain**, the way an RC portamento circuit
behaves: it moves fast at first and settles gently into the note. Most bass presets
glide **only when notes overlap (legato)**, so you choose per note whether to slide.
The mono voice keeps a note stack. Releasing a key falls back to the most recent key
still held, so trills and hammer-ons work.

## 5. Output stage, saturation and small speakers

`postSat` is an **asymmetric** saturator, so it generates **even harmonics** (2nd,
4th) as well as odd ones. That's the transformer and tube warmth. It also matters a
lot on phones and iPads: their speakers can't reproduce 40–60 Hz at all. The 2nd and
3rd harmonics let your ear reconstruct the missing fundamental (the "missing
fundamental" effect), so the 808 and sub basses still read on small speakers. A DC
blocker follows the saturator.

## 6. FM: the other great R&B bass and EP sound

The DX-style FM engine (4 operators, 3 algorithms) gets its character from:

* **Index envelopes.** Brightness comes from how hard the modulator drives the
  carrier, and it decays over the note. "Bark then settle" is the FM bass and EP
  signature.
* **Velocity scales modulation index, not just volume.** Harder notes get *brighter*
  (more sidebands), which is why FM electric pianos feel expressive.
* **Key scaling.** Modulation is reduced as you go up the keyboard, so high notes
  don't become harsh.
* **Detuned operator pairs.** The tine EP layers a body pair (1:1) with a fast
  14:1 "tine" pair, detuned by a fraction of a Hz. That's the shimmer.
* **Rock-solid pitch.** No drift on purpose. The stability *is* the FM character.
* **Operator feedback.** Self-feedback on operator 4 turns a sine into a saw-like
  wave, which adds the growl under the FM Solid Bass.

## 7. Gospel organ

* **Drawbars** follow the real footages (16′ 5⅓′ 8′ 4′ 2⅔′ 2′ 1⅗′ 1⅓′ 1′), with
  each step at −3 dB. Upper harmonics **fold back** an octave above the highest
  tonewheel (about 5.9 kHz), like the real generator.
* **Key click** is a short burst of differentiated noise, from the contacts bouncing.
* **Percussion** is a decaying 2nd- or 3rd-harmonic sine.
* **Leslie.** The signal is split at 800 Hz:
  * The *horn* uses Doppler (a modulated delay) plus directional amplitude, with two
    virtual mics for stereo.
  * The *drum* uses amplitude and timbre modulation.
  * The two rotors have **different inertia**: the horn reaches speed in about
    0.5 s, the drum takes about 3 s. That lag when you switch between slow and fast
    is the most recognisable part of the sound.
  * **Mod wheel above 50% = fast.**
* **Tube overdrive** (`postSat`) before the Leslie, as in a real 122 amplifier.

## 8. Space and mixing

* **Chorus.** A Juno-style BBD chorus, with I, II and I+II modes: one delay line read
  with opposite LFO polarity for left and right, and a darkened wet signal.
* **Ensemble.** A string-machine triple chorus: three taps 120° apart, each with a
  slow and a fast LFO.
* **Reverb.** An 8-line feedback delay network with input diffusion and damping.
  The reverb send is **high-passed at 180 Hz**, so bass layers never muddy the room,
  and bass presets ship with almost no send. That's standard practice for mixing
  gospel and R&B.
* **Loudness.** Every preset was loudness-matched with a BS.1770 (LUFS) measurement,
  so switching sounds doesn't jump in level. The master uses a transparent
  instant-attack peak limiter, so stacking 4 layers can't clip.

---

## The sound set

### Bass (12)
| Preset | What it captures | Play it |
|---|---|---|
| Model D Bass | The classic 3-VCO Minimoog bass: saw + square + sub-octave saw into a driven ladder | Legato for smooth lines, detached for re-struck notes |
| Funk Pluck Bass | Phase-reset VCOs, resonance 0.45, contour closing in about 180 ms, velocity opens the filter | Dig in: velocity is the slap |
| Taurus Pedal | Huge detuned saws + sub, hot drive | Long root notes |
| Gospel Round Sub | Triangle into a heavily driven ladder: round but audible on small speakers | Short legato glides between notes |
| Rubber Glide Bass | Singing resonance, legato portamento | Overlap notes to slide |
| FM Solid Bass | DX-style bark + "thwack" + feedback growl | 80s/90s R&B lines |
| Juno Sub Bass | Pulse + square sub, clean filter | Pop/R&B sub-heavy parts |
| 808 Sub | Sine with a pitch knock, long decay, saturated | Overlap notes for 808 slides |
| Reese Bass | Beating detuned saws with filter movement | Sustained notes |
| SEM Bass | 2-pole state-variable filter: throatier, more harmonics | Funk |
| Neo-Soul Finger Bass | Triangle-led, velocity-dark, thumb-like | Soft = thumb, hard = pop |
| Thick Square Bass | Octave squares into the ladder, hollow and woody | 80s funk |

### Synths: top 20 for R&B and gospel
**Keys:** FM Tine EP, Ballad FM Piano, Gospel Organ 888, Shout Organ, Neo-Soul Poly Keys, Funk Clav Synth.
**Pads:** Warm Juno Pad, String Ensemble, Choir Aahs (formant filter; the mod wheel opens the vowel), Glass Bell Pad, Sweep Pad, Airy Halo Pad.
**Brass:** Analog Brass Swell (filter attack slower than the amp = "bwaah"), Brass Stab.
**Leads:** G-Funk Whistle (always-on glide + delayed vibrato), Mini Lead, Talkbox Lead (each note opens "oo"→"ah"), Soft Square Lead.
**Plucks/Bells:** Synth Pluck, FM Crystal Bells.

---

## Known limits and next steps

* **Note priority.** The mono voice uses last-note priority. A real Model D uses
  low-note priority; it's worth adding as an option.
* **303-style diode ladder.** Not included yet. It isn't core to R&B or gospel, but
  it's a natural addition.
* **Sound editor and user presets.** The engine already exposes every parameter
  internally; the UI currently gives four macros per layer (Tone, Attack, Release,
  Reverb).
* **Sound and latency on real devices.** Everything here was verified by
  measurement, not by ear on an iPad. Tuning by ear on real hardware is the next
  pass.
* **AUv3 plug-in version.** This would let the engine run inside GarageBand,
  Logic Pro for iPad and AUM.
* **Trademarked names.** Several preset names reference hardware (Model D, Taurus,
  Juno, SEM). They describe the sound fine for personal use. Rename them before
  any App Store release.
