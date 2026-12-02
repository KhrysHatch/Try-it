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
SynthApp/
  SoulSynth.xcodeproj
  SynthApp/        stand-alone app: audio output, CoreMIDI, keyboard
  Shared/          used by app AND plug-in: model, layer views, sound editor, My Sounds
  SoulSynthAU/     Audio Unit v3 plug-in (GarageBand, Logic, MainStage)
tools/             desktop test suite + offline renderer for audio demos
docs/              sound design notes
```

## Build the app and the plug-in

1. Open `SynthApp/SoulSynth.xcodeproj` in Xcode 15 or later. It has two targets:
   - **SoulSynth**: the app.
   - **SoulSynthAU**: the Audio Unit plug-in. It's embedded in the app automatically.
2. For **both** targets, go to *Signing & Capabilities* and pick your Team.
3. Replace `com.example` with your own reverse domain in four places:
   - the bundle ids of both targets (`com.example.SoulSynth` and `com.example.SoulSynth.AU`);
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
