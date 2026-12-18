# Soul Tune

A real-time pitch correction plug-in for vocals (and monophonic instruments). It's a
standalone Audio Unit for **Logic Pro, MainStage and GarageBand on the Mac**, separate
from Soul Synth, and it runs natively on Intel and Apple Silicon Macs (macOS 13 or later).

## Install it on your Mac

1. Install **Xcode** from the Mac App Store and open it once.
2. Open `SoulTune/SoulTune.xcodeproj`.
3. At the top of the window, check the scheme says **SoulTune** and the destination says
   **My Mac**, then press **⌘R**. Xcode builds the plug-in and opens a small *Soul Tune*
   window. That installs it; you can quit the window.
4. In Logic, click an empty **Audio FX** slot on a vocal track and choose
   **Audio Units › Soul Audio › Soul Tune**. If it isn't there, open
   **Logic Pro › Settings › Plug-in Manager** and click **Reset & Rescan Selection**.

No Apple developer account is needed: the project is set to *Sign to Run Locally*. To
copy the plug-in to another Mac, pick your Team under *Signing & Capabilities* for both
targets (**SoulTune** and **SoulTuneAU**) and use *Product › Archive*.

Xcode puts the built app in its DerivedData folder. To keep the plug-in installed
for good, drag *Soul Tune.app* (Product › Show Build Folder in Finder) into
**Applications** and open it once from there.

## Controls

| Control | What it does |
|---|---|
| **Key / Scale** | Notes it tunes to. 16 scales: Chromatic, Major, Minor, Harmonic & Melodic Minor, Major & Minor Pentatonic, Blues, all modes, Gospel (major plus ♭3 ♭7), Whole Tone, Diminished |
| **Scale notes** | Click a note to cycle **Tune → Bypass** (that note is left alone) **→ Off** (never tuned to) |
| **Input Type** | Soprano, Alto/Tenor, Low Male, Instrument, Bass Instrument. Sets the pitch range tracked and the latency |
| **Retune Speed** | 0–400 ms. 0 gives the hard, stepped effect; 20–50 ms is a natural correction |
| **Note Transition** | 0–500 ms glide between notes. Smooths the jump when the target note changes, while Retune Speed still decides how tightly each held note is locked. 0 = instant step (classic hard tune) |
| **Humanize** | Slows correction on sustained notes so they keep their life, while short notes still snap |
| **Flex-Tune** | Only corrects notes that are close to a target, so deliberate scoops, falls and blue notes survive |
| **Natural Vibrato** | −100 to +100: tame or exaggerate the singer's own vibrato |
| **Create Vibrato** | Adds vibrato (depth, rate, and a delay before it fades in on each note) |
| **Transpose** | ±24 semitones, with formants kept so the voice still sounds like the same person |
| **Throat** | Formant shift: negative values give a bigger, darker voice, positive a smaller, brighter one |
| **Formant Preserve** | Off makes formants follow the pitch (the "chipmunk" or "giant" sound) |
| **Tracking** | Strict for clean, dry vocals; relaxed for breathy or noisy takes |
| **A4 reference** | 420–460 Hz, for bands or recordings not at 440 |
| **MIDI Target Notes** | Notes held on a MIDI keyboard become the targets (use **Soul Tune (MIDI)**) |
| **Mix** | Blend with the uncorrected voice |

The window shows the note being tuned to, a cents meter (grey = the singer, orange =
the output), and a scrolling graph of the input and corrected pitch over the notes in
the scale. There are 10 presets, from *Natural Vocal* and *R&B Smooth* to *Hard Tune
Effect*. Presets never change your key, scale or input type. All parameters can be
automated, and settings are saved with the song.

**Latency:** about 20 ms for Soprano and 33 ms for Alto/Tenor (pitch detection needs a
couple of cycles of the lowest note in the range). The plug-in reports this to the host,
which compensates on playback. To track through it live, pick the highest input type
that covers the singer.

**MIDI version in Logic:** load *Soul Tune (MIDI)* as an instrument (AU MIDI-controlled
Effects), choose the vocal track under *Side Chain* in its header, and play the target
notes on that track.

## How it works

 YIN pitch detection (FFT-based), a target-note stage with hysteresis,
and pitch-synchronous overlap-add (TD-PSOLA) resynthesis, which moves the pitch while
keeping each grain's spectral envelope, so formants stay put. The DSP is in
`../Engine/PitchTune.cpp` and has a plain C API (`../Engine/PitchTune.h`), so a VST3 build for
Windows and Ableton can share it.

Demos (synthetic voice, sung deliberately off-pitch): [`dry`](../docs/demos/tune-1-dry.mp3),
[`natural`](../docs/demos/tune-2-natural.mp3), [`hard tune`](../docs/demos/tune-3-hard.mp3),
[`up a fifth, formants kept`](../docs/demos/tune-4-up-a-fifth-formant-kept.mp3).

### Try it on your own recordings (desktop)

```
cmake -S . -B build && cmake --build build -j
./build/tune_tests                                   # 36 accuracy/quality checks
./build/tune vocal.wav tuned.wav --key Eb --scale major --retune 30 --humanize 40
./build/tune vocal.wav robot.wav --key A --scale minor --retune 0 --type "low male"
```
Options: `--key --scale --type --retune --humanize --flex --transpose --throat
--formant on|off --natural-vibrato --vibrato-depth --vibrato-rate --mix`.

## Project layout

```
SoulTune/
  SoulTune.xcodeproj   generated by ../tools/xcode/gen_soultune_proj.py
  App/                 the small Mac app that installs the plug-in
  SoulTuneAU/          the Audio Unit v3 extension: audio unit, window, controls
../Engine/PitchTune.*  the pitch correction DSP (shared with the command-line tools)
```
