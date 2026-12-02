import SwiftUI

/// The grid of four layer cards plus their sheets (layer settings, sound editor).
/// Used by both the app and the Audio Unit plug-in.
struct LayersPanel: View {
    @EnvironmentObject var model: SynthModel
    var columns = 2
    @State private var settingsLayer: LayerIndex?
    @State private var editing: EditSession?

    var body: some View {
        ScrollView {
            let grid = Array(repeating: GridItem(.flexible(), spacing: 12), count: max(columns, 1))
            LazyVGrid(columns: grid, spacing: 12) {
                ForEach(model.layers.indices, id: \.self) { i in
                    LayerCard(index: i,
                              onEdit: { settingsLayer = LayerIndex(id: i) },
                              onEditSound: {
                                  // Capture the document and the pre-edit state once, when the editor opens.
                                  editing = EditSession(id: i, doc: model.makeDoc(for: i), original: model.layers[i])
                              })
                }
            }
            .padding(12)
        }
        .sheet(item: $settingsLayer) { item in
            LayerDetailView(index: item.id).environmentObject(model)
        }
        .sheet(item: $editing) { session in
            SoundEditorView(layer: session.id, doc: session.doc, original: session.original)
                .environmentObject(model)
                .environmentObject(model.library)
        }
    }
}

struct LayerIndex: Identifiable { let id: Int }

struct EditSession: Identifiable {
    let id: Int
    let doc: SoundDoc
    let original: LayerState
}

/// Compact card for one layer: on/off, sound picker, volume, and the four macros.
struct LayerCard: View {
    @EnvironmentObject var model: SynthModel
    let index: Int
    let onEdit: () -> Void
    let onEditSound: () -> Void

    private var color: Color { Theme.layerColors[index % Theme.layerColors.count] }

    var body: some View {
        let layer = $model.layers[index]
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Toggle(isOn: layer.enabled) {
                    Text("LAYER \(index + 1)").font(.caption.bold()).foregroundStyle(color)
                }
                .toggleStyle(.switch).tint(color).fixedSize()
                Spacer()
                Text(rangeText).font(.caption2.monospacedDigit()).foregroundStyle(.secondary)
                Button(action: onEditSound) { Image(systemName: "waveform.path") }
                    .buttonStyle(.borderless)
                    .accessibilityLabel("Edit layer \(index + 1) sound")
                Button(action: onEdit) { Image(systemName: "slider.horizontal.3") }
                    .buttonStyle(.borderless)
                    .accessibilityLabel("Layer \(index + 1) settings")
            }
            PresetMenu(index: index, color: color)
            LabeledSlider(title: "Volume", value: layer.volume, range: 0...1, color: color)
            HStack(spacing: 10) {
                LabeledSlider(title: "Tone", value: layer.tone, range: -1...1, color: color, bipolar: true)
                LabeledSlider(title: "Reverb", value: layer.reverb, range: 0...1, color: color)
            }
            HStack(spacing: 10) {
                LabeledSlider(title: "Attack", value: layer.attack, range: -1...1, color: color, bipolar: true)
                LabeledSlider(title: "Release", value: layer.release, range: -1...1, color: color, bipolar: true)
            }
        }
        .padding(14)
        .background(RoundedRectangle(cornerRadius: 14).fill(Theme.panel))
        .overlay(RoundedRectangle(cornerRadius: 14).stroke(color.opacity(model.layers[index].enabled ? 0.7 : 0.15), lineWidth: 1.5))
        .opacity(model.layers[index].enabled ? 1 : 0.55)
    }

    private var rangeText: String {
        let l = model.layers[index]
        var parts: [String] = []
        if l.keyLow > 0 || l.keyHigh < 127 { parts.append("\(l.keyLow.noteName)–\(l.keyHigh.noteName)") }
        if l.octave != 0 { parts.append("oct \(l.octave > 0 ? "+" : "")\(l.octave)") }
        if l.channel > 0 { parts.append("ch \(l.channel)") }
        if let d = l.midiDeviceName, (l.midiDevice ?? 0) != 0 { parts.append(d) }
        if let o = l.output, o > 0 { parts.append("out \(2 * o + 1)-\(2 * o + 2)") }
        if let m = l.arpMode, m != 0 { parts.append("ARP \(ArpChoices.rates[l.arpRate ?? 3])") }
        return parts.joined(separator: " · ")
    }
}

struct PresetMenu: View {
    @EnvironmentObject var model: SynthModel
    @EnvironmentObject var library: SoundLibrary   // observed so the menu updates after saves/imports
    let index: Int
    let color: Color

    var body: some View {
        Menu {
            if !library.sounds.isEmpty {
                Section("My Sounds") {
                    ForEach(library.sounds) { s in
                        Button { model.choose(saved: s, for: index) } label: { Text(s.name) }
                    }
                }
            }
            ForEach(model.categories, id: \.self) { cat in
                Section(cat) {
                    ForEach(model.presets(in: cat)) { p in
                        Button {
                            model.choose(preset: p, for: index)
                        } label: {
                            if p.name == model.layers[index].presetName && model.layers[index].customSound == nil {
                                Label(p.name, systemImage: "checkmark")
                            } else {
                                Text(p.name)
                            }
                        }
                    }
                }
            }
        } label: {
            HStack {
                VStack(alignment: .leading, spacing: 1) {
                    Text(model.category(of: model.layers[index]).uppercased()).font(.caption2).foregroundStyle(.secondary)
                    Text(model.layers[index].presetName).font(.headline).foregroundStyle(.primary).lineLimit(1)
                }
                Spacer()
                Image(systemName: "chevron.up.chevron.down").foregroundStyle(color)
            }
            .padding(.horizontal, 12).padding(.vertical, 8)
            .background(RoundedRectangle(cornerRadius: 10).fill(Color.black.opacity(0.35)))
        }
    }
}

struct LabeledSlider: View {
    let title: String
    @Binding var value: Float
    let range: ClosedRange<Float>
    let color: Color
    var bipolar = false

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack {
                Text(title).font(.caption2).foregroundStyle(.secondary)
                Spacer()
                Text(bipolar ? String(format: "%+.0f", value * 100) : String(format: "%.0f", value * 100))
                    .font(.caption2.monospacedDigit()).foregroundStyle(.secondary)
            }
            Slider(value: $value, in: range).tint(color)
        }
    }
}

/// Full settings for a layer: split range (with learn), octave, transpose, pan, channel.
struct LayerDetailView: View {
    @EnvironmentObject var model: SynthModel
    @Environment(\.dismiss) private var dismiss
    let index: Int
    @State private var learning: LearnTarget?

    enum LearnTarget { case low, high }

    var body: some View {
        let layer = $model.layers[index]
        NavigationStack {
            Form {
                Section("Sound") {
                    Text(model.layers[index].presetName).font(.headline)
                    HStack {
                        Text("Pan")
                        Slider(value: layer.pan, in: -1...1)
                        Text(String(format: "%+.0f", model.layers[index].pan * 100)).monospacedDigit().frame(width: 40)
                    }
                }
                Section {
                    Stepper("Octave: \(model.layers[index].octave > 0 ? "+" : "")\(model.layers[index].octave)",
                            value: layer.octave, in: -3...3)
                    Stepper("Transpose: \(model.layers[index].transpose > 0 ? "+" : "")\(model.layers[index].transpose) st",
                            value: layer.transpose, in: -12...12)
                } header: { Text("Pitch") }
                Section {
                    keyRow(title: "Lowest key", value: layer.keyLow, target: .low)
                    keyRow(title: "Highest key", value: layer.keyHigh, target: .high)
                    HStack {
                        Button("Bass split (below C3)") { model.layers[index].keyLow = 0; model.layers[index].keyHigh = 47 }
                        Spacer()
                        Button("Upper (C3 and up)") { model.layers[index].keyLow = 48; model.layers[index].keyHigh = 127 }
                    }
                    .buttonStyle(.bordered)
                    Button("Full keyboard") { model.layers[index].keyLow = 0; model.layers[index].keyHigh = 127 }
                } header: { Text("Key range (split)") } footer: {
                    Text(model.isPlugin ? "Use the steppers to set the split." : "Tap Learn, then press a key on your MIDI keyboard.")
                }
                Section {
                    if !model.isPlugin {
                        Picker("Device", selection: Binding(
                            get: { model.layers[index].midiDevice ?? 0 },
                            set: { id in model.setMIDIDevice(model.midiDevices.first(where: { $0.id == id }), for: index) })) {
                            Text("Any device").tag(Int32(0))
                            ForEach(model.midiDevices) { d in Text(d.name).tag(d.id) }
                            if let id = model.layers[index].midiDevice, id != 0,
                               !model.midiDevices.contains(where: { $0.id == id }) {
                                Text("\(model.layers[index].midiDeviceName ?? "Device") (not connected)").tag(id)
                            }
                        }
                    }
                    Picker("Channel", selection: layer.channel) {
                        Text("Omni (all)").tag(0)
                        ForEach(1...16, id: \.self) { Text("Channel \($0)").tag($0) }
                    }
                } header: { Text("MIDI input") } footer: {
                    Text(model.isPlugin ? "The host decides which MIDI reaches this plug-in."
                                        : "e.g. bass layer on your pedal board, keys layer on the main keyboard. The on-screen keyboard always plays every layer.")
                }
                Section {
                    Picker("Output", selection: Binding(get: { model.layers[index].output ?? 0 },
                                                        set: { model.layers[index].output = $0 })) {
                        ForEach(0..<4, id: \.self) { k in
                            Text(k == 0 ? "Main (1–2)" : "Outputs \(2 * k + 1)–\(2 * k + 2)"
                                 + (!model.isPlugin && 2 * k + 2 > model.outputChannels ? " — not on this device" : "")).tag(k)
                        }
                    }
                } header: { Text("Audio output") } footer: {
                    Text(model.isPlugin
                         ? "In Logic or MainStage, load Soul Synth as Multi-Output, then add aux channels (the + on the instrument's channel strip). Outputs that aren't connected play on Main. Reverb always plays on Main."
                         : "Outputs your interface doesn't have play on Main. Reverb always plays on Main.")
                }
                Section {
                    Picker("Mode", selection: arpBinding(\.arpMode, 0)) {
                        ForEach(ArpChoices.modes.indices, id: \.self) { Text(ArpChoices.modes[$0]).tag($0) }
                    }
                    if (model.layers[index].arpMode ?? 0) != 0 {
                        Picker("Rate", selection: arpBinding(\.arpRate, 3)) {
                            ForEach(ArpChoices.rates.indices, id: \.self) { Text(ArpChoices.rates[$0]).tag($0) }
                        }
                        Stepper("Octaves: \(model.layers[index].arpOctaves ?? 1)", value: arpBinding(\.arpOctaves, 1), in: 1...4)
                        HStack {
                            Text("Gate")
                            Slider(value: arpFloat(\.arpGate, 0.5), in: 0.05...1)
                            Text("\(Int((model.layers[index].arpGate ?? 0.5) * 100))%").monospacedDigit().frame(width: 44)
                        }
                        HStack {
                            Text("Swing")
                            Slider(value: arpFloat(\.arpSwing, 0), in: 0...1)
                            Text("\(Int((model.layers[index].arpSwing ?? 0) * 100))%").monospacedDigit().frame(width: 44)
                        }
                        Toggle("Latch (keeps playing after you lift your hands)", isOn: Binding(
                            get: { model.layers[index].arpLatch ?? false },
                            set: { model.layers[index].arpLatch = $0 }))
                    }
                } header: { Text("Arpeggiator") } footer: {
                    Text(model.isPlugin ? "Follows the host's tempo and locks to its grid while playing."
                                        : "Tempo is set in the bar above the keyboard. The sustain pedal holds the pattern.")
                }
            }
            .navigationTitle("Layer \(index + 1)")
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
            .onChange(of: model.lastNote) { note in
                guard let t = learning, note >= 0 else { return }
                if t == .low { model.layers[index].keyLow = min(note, model.layers[index].keyHigh) }
                else { model.layers[index].keyHigh = max(note, model.layers[index].keyLow) }
                learning = nil
            }
        }
    }

    private func arpBinding(_ key: WritableKeyPath<LayerState, Int?>, _ fallback: Int) -> Binding<Int> {
        Binding(get: { model.layers[index][keyPath: key] ?? fallback },
                set: { model.layers[index][keyPath: key] = $0 })
    }

    private func arpFloat(_ key: WritableKeyPath<LayerState, Float?>, _ fallback: Float) -> Binding<Float> {
        Binding(get: { model.layers[index][keyPath: key] ?? fallback },
                set: { model.layers[index][keyPath: key] = $0 })
    }

    @ViewBuilder
    private func keyRow(title: String, value: Binding<Int>, target: LearnTarget) -> some View {
        HStack {
            Stepper("\(title): \(value.wrappedValue.noteName)", value: value, in: 0...127)
            if !model.isPlugin {
                Button(learning == target ? "Press a key…" : "Learn") {
                    learning = learning == target ? nil : target
                }
                .buttonStyle(.borderedProminent)
                .tint(learning == target ? .orange : .accentColor)
            }
        }
    }
}
