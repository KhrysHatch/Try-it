import SwiftUI

struct ContentView: View {
    @EnvironmentObject var model: SynthModel
    @EnvironmentObject var midi: MIDIManager
    @EnvironmentObject var audio: AudioEngine
    @Environment(\.horizontalSizeClass) private var sizeClass
    @State private var showBluetooth = false
    @State private var voices = 0
    @State private var peak: Float = 0
    @State private var showLibrary = false
    @State private var showSettings = false

    private let meterTimer = Timer.publish(every: 0.1, on: .main, in: .common).autoconnect()

    var body: some View {
        VStack(spacing: 0) {
            header
            LayersPanel(columns: sizeClass == .regular ? 2 : 1)
            PerformanceBar()
            KeyboardView(lowestNote: model.keyboardOctave * 12 + 12,
                         octaves: sizeClass == .regular ? 3 : 2,
                         typingEnabled: model.musicalTyping,
                         typingVelocity: model.typingVelocity,
                         onNoteOn: { n, v in model.noteOn(n, velocity: v) },
                         onNoteOff: { n in model.noteOff(n) },
                         onTyping: { cmd in model.handle(cmd) })
                .frame(height: sizeClass == .regular ? 190 : 150)
        }
        .background(Theme.background.ignoresSafeArea())
        .onReceive(meterTimer) { _ in
            voices = model.activeVoices
            peak = model.outputPeak
        }
        .sheet(isPresented: $showBluetooth) { BluetoothMIDIView() }
        .sheet(isPresented: $showSettings) {
            AudioMIDISettingsView()
                .environmentObject(model)
                .environmentObject(midi)
                .environmentObject(audio)
        }
        .sheet(isPresented: $showLibrary) {
            LibraryView().environmentObject(model).environmentObject(model.library)
        }
    }

    private var header: some View {
        HStack(spacing: 12) {
            VStack(alignment: .leading, spacing: 2) {
                Text("SOUL SYNTH").font(.system(size: 18, weight: .heavy, design: .rounded))
                    .foregroundStyle(Theme.accent)
                Text(midi.deviceNames.isEmpty ? "No MIDI device — plug in or pair one"
                                              : "MIDI: " + midi.deviceNames.joined(separator: ", "))
                    .font(.caption).foregroundStyle(.secondary).lineLimit(1)
            }
            Spacer()
            Menu {
                ForEach(SynthModel.combos) { combo in
                    Button(combo.name) { model.apply(combo) }
                }
            } label: {
                if sizeClass == .regular {
                    Label("Combos", systemImage: "square.stack.3d.up.fill")
                } else {
                    Image(systemName: "square.stack.3d.up.fill")
                }
            }
            .buttonStyle(.bordered)
            .accessibilityLabel("Layer combos")
            Button { showLibrary = true } label: {
                if sizeClass == .regular {
                    Label("My Sounds", systemImage: "folder")
                } else {
                    Image(systemName: "folder")
                }
            }
            .buttonStyle(.bordered)
            .accessibilityLabel("My Sounds")
            Button { showSettings = true } label: {
                if sizeClass == .regular {
                    Label("Audio & MIDI", systemImage: "gearshape")
                } else {
                    Image(systemName: "gearshape")
                }
            }
            .buttonStyle(.bordered)
            .accessibilityLabel("Audio and MIDI settings")
            Button { showBluetooth = true } label: {
                Image(systemName: "dot.radiowaves.left.and.right")
            }
            .buttonStyle(.bordered)
            .accessibilityLabel("Bluetooth MIDI")
            Button(role: .destructive) { model.panic() } label: {
                Text("Panic").font(.caption.bold())
            }
            .buttonStyle(.bordered)
            Meter(level: peak, voices: voices)
        }
        .padding(.horizontal, 16).padding(.vertical, 10)
        .background(Theme.panel)
    }
}


struct Meter: View {
    let level: Float
    let voices: Int
    var body: some View {
        VStack(alignment: .trailing, spacing: 3) {
            GeometryReader { g in
                ZStack(alignment: .leading) {
                    Capsule().fill(Color.white.opacity(0.1))
                    Capsule().fill(level > 0.9 ? Color.red : Theme.accent)
                        .frame(width: g.size.width * CGFloat(min(level, 1)))
                }
            }
            .frame(width: 56, height: 6)
            Text("\(voices) v").font(.caption2.monospacedDigit()).foregroundStyle(.secondary)
        }
    }
}

/// Octave shift, mod wheel and pitch bend for playing without a hardware controller.
struct PerformanceBar: View {
    @EnvironmentObject var model: SynthModel
    @Environment(\.horizontalSizeClass) private var sizeClass
    @State private var bend: Float = 0

    var body: some View {
        HStack(spacing: 14) {
            Button { model.musicalTyping.toggle() } label: {
                HStack(spacing: 4) {
                    Image(systemName: "keyboard")
                    if model.musicalTyping {
                        Text("Vel \(model.typingVelocity)").font(.caption.monospacedDigit())
                    } else if sizeClass == .regular {
                        Text("⌘K").font(.caption)
                    }
                }
            }
            .buttonStyle(.bordered)
            .tint(model.musicalTyping ? Theme.accent : nil)
            .keyboardShortcut("k", modifiers: .command)
            .accessibilityLabel("Musical Typing")
            .help("Musical Typing — play with your computer keyboard (⌘K)")
            HStack(spacing: 4) {
                Button { model.keyboardOctave = max(0, model.keyboardOctave - 1) } label: { Image(systemName: "minus") }
                Text("C\(model.keyboardOctave)").font(.caption.monospacedDigit()).frame(width: 30)
                Button { model.keyboardOctave = min(7, model.keyboardOctave + 1) } label: { Image(systemName: "plus") }
            }
            .buttonStyle(.bordered)
            // Arpeggiator tempo: −/+ to nudge, tap the number repeatedly for tap tempo.
            HStack(spacing: 4) {
                Button { model.tempo = max(40, model.tempo - 1) } label: { Image(systemName: "minus") }
                Button { model.tapTempo() } label: {
                    Text("\(Int(model.tempo))\(sizeClass == .regular ? " BPM" : "")")
                        .font(.caption.monospacedDigit()).frame(minWidth: 30)
                }
                .accessibilityLabel("Tempo \(Int(model.tempo)) BPM, tap repeatedly to set")
                Button { model.tempo = min(240, model.tempo + 1) } label: { Image(systemName: "plus") }
            }
            .buttonStyle(.bordered)
            VStack(alignment: .leading, spacing: 0) {
                Text(sizeClass == .regular ? "Mod (Leslie / vibrato)" : "Mod").font(.caption2).foregroundStyle(.secondary)
                Slider(value: $model.modWheel, in: 0...1)
            }
            VStack(alignment: .leading, spacing: 0) {
                Text("Bend").font(.caption2).foregroundStyle(.secondary)
                Slider(value: $bend, in: -1...1, onEditingChanged: { editing in
                    if !editing { bend = 0; model.pitchBend(0) }
                })
                .onChange(of: bend) { v in model.pitchBend(v) }
            }
            if sizeClass == .regular {
                VStack(alignment: .leading, spacing: 0) {
                    Text("Master").font(.caption2).foregroundStyle(.secondary)
                    Slider(value: $model.masterVolume, in: 0...1)
                }
                .frame(maxWidth: 160)
            }
        }
        .padding(.horizontal, 16).padding(.vertical, 8)
        .background(Theme.panel)
    }
}
