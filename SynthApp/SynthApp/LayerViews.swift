import SwiftUI

/// Compact card for one layer: on/off, sound picker, volume, and the four macros.
struct LayerCard: View {
    @EnvironmentObject var model: SynthModel
    let index: Int
    let onEdit: () -> Void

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
        return parts.joined(separator: " · ")
    }
}

struct PresetMenu: View {
    @EnvironmentObject var model: SynthModel
    let index: Int
    let color: Color

    var body: some View {
        Menu {
            ForEach(model.categories, id: \.self) { cat in
                Section(cat) {
                    ForEach(model.presets(in: cat)) { p in
                        Button {
                            model.choose(preset: p, for: index)
                        } label: {
                            if p.name == model.layers[index].presetName {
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
                    Text(currentCategory.uppercased()).font(.caption2).foregroundStyle(.secondary)
                    Text(model.layers[index].presetName).font(.headline).foregroundStyle(.primary)
                }
                Spacer()
                Image(systemName: "chevron.up.chevron.down").foregroundStyle(color)
            }
            .padding(.horizontal, 12).padding(.vertical, 8)
            .background(RoundedRectangle(cornerRadius: 10).fill(Color.black.opacity(0.35)))
        }
    }

    private var currentCategory: String {
        model.presets.first(where: { $0.name == model.layers[index].presetName })?.category ?? ""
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
    @EnvironmentObject var midi: MIDIManager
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
                    Text("Tap Learn, then press a key on your MIDI keyboard.")
                }
                Section("MIDI") {
                    Picker("Channel", selection: layer.channel) {
                        Text("Omni (all)").tag(0)
                        ForEach(1...16, id: \.self) { Text("Channel \($0)").tag($0) }
                    }
                }
            }
            .navigationTitle("Layer \(index + 1)")
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
            .onChange(of: midi.lastNote) { note in
                guard let t = learning, note >= 0 else { return }
                if t == .low { model.layers[index].keyLow = min(note, model.layers[index].keyHigh) }
                else { model.layers[index].keyHigh = max(note, model.layers[index].keyLow) }
                learning = nil
            }
        }
    }

    private func keyRow(title: String, value: Binding<Int>, target: LearnTarget) -> some View {
        HStack {
            Stepper("\(title): \(value.wrappedValue.noteName)", value: value, in: 0...127)
            Button(learning == target ? "Press a key…" : "Learn") {
                learning = learning == target ? nil : target
            }
            .buttonStyle(.borderedProminent)
            .tint(learning == target ? .orange : .accentColor)
        }
    }
}
