# Soul Synth

An iPad and iPhone synthesizer, focused on R&B and gospel, that you play from a
MIDI keyboard. It has:

* **48 sounds:** 15 analog-modelled and FM basses (Moog-style ladder filter, DX-style FM
  bass, 808 and more) and 33 synths for R&B, gospel and neo-soul: FM electric pianos,
  organs with Leslie, strings, choirs, pads, brass, leads, plucks and bells.
* **An arpeggiator on every layer:** Up, Down, Up & Down, Random, As played and Chord;
  1/4 to 1/32 including triplets; 1–4 octaves; gate; swing; latch. It locks to the
  host's tempo in Logic and MainStage, and has its own tempo (with tap tempo) in the app.
* **Up to 4 layers at once**, each with its own sound, volume, key range (for
  splits), octave, transpose, MIDI channel, and Tone/Attack/Release/Reverb macros.
* **Ready-made combos**, such as *Sunday Service* (organ + strings + choir + split
  sub bass) and *90s R&B Ballad*.
* MIDI from **USB keyboards, Bluetooth LE MIDI** (pairing screen built in), network
  MIDI and other apps. Sustain pedal, mod wheel (Leslie speed and vibrato) and pitch
  bend all work.

The reasoning behind the sound, meaning why the emulations work, is in
[`docs/SOUND_DESIGN.md`](docs/SOUND_DESIGN.md).

The app also installs **Soul Tune**, a real-time vocal pitch correction plug-in (see below).

## Soul Tune: pitch correction plug-in

An Audio Unit effect for vocals (and monophonic instruments), installed alongside Soul
Synth. Put it on a vocal track in Logic Pro, GarageBand, MainStage, AUM or Cubasis.

| Control | What it does |
|---|---|
| **Key / Scale** | Notes it tunes to. 16 scales: Chromatic, Major, Minor, Harmonic & Melodic Minor, Major & Minor Pentatonic, Blues, all modes, Gospel (major plus ♭3 ♭7), Whole Tone, Diminished |
| **Scale notes** | Tap a note to cycle **Tune → Bypass** (that note is left alone) **→ Off** (never tuned to) |
| **Input Type** | Soprano, Alto/Tenor, Low Male, Instrument, Bass Instrument. Sets the pitch range tracked and the latency |
| **Retune Speed** | 0–400 ms. 0 gives the hard, stepped effect; 20–50 ms is a natural correction |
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

**How it works:** YIN pitch detection (FFT-based), a target-note stage with hysteresis,
and pitch-synchronous overlap-add (TD-PSOLA) resynthesis, which moves the pitch while
keeping each grain's spectral envelope, so formants stay put. The DSP is in
`Engine/PitchTune.cpp` and has a plain C API (`Engine/PitchTune.h`), so a VST3 build for
Windows and Ableton can share it.

Demos (synthetic voice, sung deliberately off-pitch): [`dry`](docs/demos/tune-1-dry.mp3),
[`natural`](docs/demos/tune-2-natural.mp3), [`hard tune`](docs/demos/tune-3-hard.mp3),
[`up a fifth, formants kept`](docs/demos/tune-4-up-a-fifth-formant-kept.mp3).

### Try it on your own recordings (desktop)

```
cmake -S . -B build && cmake --build build -j
./build/tune_tests                                   # 36 accuracy/quality checks
./build/tune vocal.wav tuned.wav --key Eb --scale major --retune 30 --humanize 40
./build/tune vocal.wav robot.wav --key A --scale minor --retune 0 --type "low male"
```
Options: `--key --scale --type --retune --humanize --flex --transpose --throat
--formant on|off --natural-vibrato --vibrato-depth --vibrato-rate --mix`.

## Play from your computer keyboard (Musical Typing)

Press **⌘K** (or tap the keyboard button) to toggle Musical Typing. It uses the same
layout as GarageBand, and it works with an iPad keyboard, a Bluetooth keyboard,
or a Mac running the app.

```
  W E   T Y U   O P          black keys
 A S D F G H J K L ; '       white keys (A = C)
```

| Key | Action |
|---|---|
| Z / X | octave down / up |
| C / V | velocity down / up |
| Tab (hold) | sustain |
| 1 / 2 (hold) | pitch bend down / up |
| 3–8 | modulation (3 = off, 8 = full; 6–8 switch the Leslie to fast) |

Keys are matched by their physical position, so the layout works on any keyboard
language. The on-screen keys show their letters while Musical Typing is on.

## Layout

```
Engine/            C++ synth engine (portable, real-time safe, no allocations)
  SynthEngine.h    C API used by the app
  Voice.h          analog / FM / organ voices
  Filters.h        ZDF non-linear Moog ladder, formant filter
  Effects.h        chorus/ensemble, Leslie, reverb
  Presets.cpp      the sound set
  SoundFile.cpp    .soulsynth file format + parameter table (shared by every platform)
  PitchTune.h/.cpp Soul Tune pitch correction DSP (C API)
SynthApp/
  SoulSynth.xcodeproj
  SynthApp/        stand-alone app: audio output, CoreMIDI, keyboard
  Shared/          used by app AND plug-in: model, layer views, sound editor, My Sounds
  SoulSynthAU/     Audio Unit v3 plug-in (GarageBand, Logic, MainStage)
  SoulTuneAU/      Soul Tune pitch correction Audio Unit (effect + MIDI-controlled effect)
tools/             desktop test suite + offline renderer for audio demos
docs/              sound design notes
```

## Build the app and the plug-in

1. Open `SynthApp/SoulSynth.xcodeproj` in Xcode 15 or later. It has three targets:
   - **SoulSynth**: the app.
   - **SoulSynthAU**: the Audio Unit plug-in. It's embedded in the app automatically.
   - **SoulTuneAU**: the Soul Tune pitch correction plug-in, also embedded automatically.
2. For **all three** targets, go to *Signing & Capabilities* and pick your Team.
3. Replace `com.example` with your own reverse domain in four places:
   - the bundle ids of the targets (`com.example.SoulSynth`, `com.example.SoulSynth.AU` and
     `com.example.SoulSynth.Tune`);
   - the App Group in both targets, `group.com.example.SoulSynth`. The app and the plug-in share
     My Sounds through it, so it must be identical in both and in `AppConfig.appGroup`
     (`Shared/SynthModel.swift`);
   - the sound file type `com.example.soulsynth.sound` in `SynthApp/Info.plist` and
     `Shared/SoundLibrary.swift`.
4. Choose the **SoulSynth** scheme and your iPad, iPhone or **My Mac (Designed for iPad)**,
   then press Run. It requires iOS 16 or later.

### Using it as a plug-in (GarageBand, Logic Pro, MainStage)
Once the app has been installed and opened once, the plug-in appears in your host's
instrument list as **Soul Synth**, under Audio Units › Soul Synth (SoSy):

- **iPad:** GarageBand, Logic Pro for iPad, AUM, Cubasis.
- **Apple Silicon Mac:** run the app once as *My Mac (Designed for iPad)*. The
  plug-in then shows up in Logic Pro, MainStage and GarageBand. Intel Macs aren't
  supported by this route.

The full 4-layer setup, including any edited sounds, is saved inside your song or
project.

**Separate outputs in Logic / MainStage:** load **Soul Synth (Multi-Output)**, then
click the **+** on the instrument's channel strip to add aux channels for outputs
3-4, 5-6 and 7-8. In each layer's settings (the sliders button), set *Audio output*.
Any output that isn't connected plays on Main, and the reverb always plays on Main.

## Creating and sharing sounds

- Tap the **waveform button** on a layer to open the sound editor. Every parameter is
  there, organised by section, and changes play live while you hold notes.
- **Save to My Sounds** writes a `.soulsynth` file. The app and the plug-in share the
  same library.
- **Share** sends the file by AirDrop, Messages, Mail or Files. Opening a `.soulsynth`
  file on another device imports it, and **My Sounds › Import** does the same from Files.
- The format is plain JSON with stable parameter names, defined once in
  `Engine/SoundFile.cpp`. It's the same file on iPad, iPhone and Mac, in the plug-in,
  and in future builds such as a VST3 version for Ableton. Files from newer versions
  still open in older ones: unknown settings are ignored.

## Test the engine and render demos on a computer

```
cmake -S . -B build && cmake --build build -j
./build/engine_tests          # filter, decimator, voice and layering tests
./build/render out/           # renders every preset + a 4-layer demo to WAV
```
