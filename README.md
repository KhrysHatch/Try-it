# Soul Synth

An iPad and iPhone synthesizer, focused on R&B and gospel, that you play from a
MIDI keyboard. It has:

* **12 analog-modelled and FM basses**: Moog-style ladder filter, DX-style FM bass, 808 and more.
* **20 synths** for R&B and gospel: FM electric pianos, gospel organ with Leslie,
  strings, choir, pads, brass, leads, plucks and bells.
* **Up to 4 layers at once**, each with its own sound, volume, key range (for
  splits), octave, transpose, MIDI channel, and Tone/Attack/Release/Reverb macros.
* **Ready-made combos**, such as *Sunday Service* (organ + strings + choir + split
  sub bass) and *90s R&B Ballad*.
* MIDI from **USB keyboards, Bluetooth LE MIDI** (pairing screen built in), network
  MIDI and other apps. Sustain pedal, mod wheel (Leslie speed and vibrato) and pitch
  bend all work.

The reasoning behind the sound, meaning why the emulations work, is in
[`docs/SOUND_DESIGN.md`](docs/SOUND_DESIGN.md).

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
| 3–8 | modulation (3 = off, 8 = full; above 5 switches the Leslie to fast) |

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
SynthApp/          iOS app (SwiftUI + AVAudioEngine + CoreMIDI)
  SoulSynth.xcodeproj
tools/             desktop test suite + offline renderer for audio demos
docs/              sound design notes
```

## Build the iOS app

1. Open `SynthApp/SoulSynth.xcodeproj` in Xcode 15 or later.
2. Select the **SoulSynth** target, then go to *Signing & Capabilities* and choose
   your Team. Change the bundle id from `com.example.SoulSynth` if Xcode asks you to.
3. Plug in your iPad or iPhone, select it as the run destination, and press Run.
   It requires iOS 16 or later.

Connecting a keyboard:

* **USB:** use a USB-C cable or Apple's camera adapter. The keyboard appears in the
  header automatically.
* **Bluetooth:** tap the wireless icon in the header and pair the keyboard there.

If the Xcode project ever gives you trouble, you can regenerate it with
[XcodeGen](https://github.com/yonaskolb/XcodeGen): `cd SynthApp && xcodegen`.

## Test the engine and render demos on a computer

```
cmake -S . -B build && cmake --build build -j
./build/engine_tests          # filter, decimator, voice and layering tests
./build/render out/           # renders every preset + a 4-layer demo to WAV
```
