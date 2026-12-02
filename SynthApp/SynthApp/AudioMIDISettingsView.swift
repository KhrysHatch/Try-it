import AVKit
import SwiftUI

/// Audio output, latency, MIDI input devices and MIDI learn.
struct AudioMIDISettingsView: View {
    @EnvironmentObject var model: SynthModel
    @EnvironmentObject var audio: AudioEngine
    @EnvironmentObject var midi: MIDIManager
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            Form {
                audioSection
                Section {
                    Picker("Buffer size", selection: Binding(get: { audio.bufferFrames }, set: { audio.setBufferFrames($0) })) {
                        ForEach(AudioEngine.bufferChoices, id: \.self) { f in
                            Text("\(f) samples (\(String(format: "%.1f", Double(f) / 48.0)) ms)").tag(f)
                        }
                    }
                } header: { Text("Latency") } footer: {
                    Text("Smaller feels tighter when you play; raise it if you hear crackles.")
                }
                Section {
                    if midi.devices.isEmpty {
                        Text("No MIDI devices found. Plug in a USB keyboard or pair a Bluetooth one.").foregroundStyle(.secondary)
                    }
                    ForEach(midi.devices) { d in
                        Toggle(d.name, isOn: Binding(get: { d.enabled }, set: { midi.setEnabled($0, device: d.id) }))
                    }
                } header: { Text("MIDI inputs") } footer: {
                    Text("Choose which device each layer listens to in the layer's settings (the sliders button).")
                }
                learnSection
            }
            .navigationTitle("Audio & MIDI")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { model.learningTarget = nil; dismiss() } } }
        }
    }

    @ViewBuilder
    private var audioSection: some View {
        Section {
            #if targetEnvironment(macCatalyst)
            Picker("Output device", selection: Binding(
                get: { audio.devices.first(where: { $0.name == audio.selectedDeviceName })?.id ?? 0 },
                set: { id in if let d = audio.devices.first(where: { $0.id == id }) { audio.selectMacDevice(d) } })) {
                Text("System default").tag(UInt32(0))
                ForEach(audio.devices) { d in Text("\(d.name) (\(d.channels) ch)").tag(d.id) }
            }
            Button("Refresh devices") { audio.refreshMacDevices() }
            #else
            HStack {
                Text("Output")
                Spacer()
                Text(audio.outputName).foregroundStyle(.secondary)
                RoutePicker().frame(width: 36, height: 36)
            }
            #endif
            LabeledContent("Output channels", value: "\(audio.outputChannels)")
        } header: { Text("Audio output") } footer: {
            Text(audio.outputChannels > 2
                 ? "Your interface has \(audio.outputChannels) outputs: send layers to separate outputs in each layer's settings."
                 : "With a multi-output audio interface you can send each layer to its own outputs.")
        }
    }

    private var learnSection: some View {
        Section {
            ForEach(ControlTarget.all) { t in
                HStack {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(t.label)
                        if model.learningTarget == t {
                            Text("Move a knob, fader or pedal…").font(.caption).foregroundStyle(Theme.accent)
                        } else if let m = model.mapping(for: t) {
                            Text(m.summary).font(.caption).foregroundStyle(.secondary)
                        }
                    }
                    Spacer()
                    if model.mapping(for: t) != nil && model.learningTarget != t {
                        Button("Clear") { model.clearMapping(t) }.buttonStyle(.borderless)
                    }
                    Button(model.learningTarget == t ? "Cancel" : "Learn") {
                        model.learningTarget = model.learningTarget == t ? nil : t
                    }
                    .buttonStyle(.borderedProminent)
                    .tint(model.learningTarget == t ? .orange : .accentColor)
                }
            }
        } header: { Text("MIDI learn") } footer: {
            Text("Tap Learn, then move a control on your MIDI controller. Sustain pedal (CC 64), mod wheel (CC 1) and pitch bend already work without learning.")
        }
    }
}

#if !targetEnvironment(macCatalyst)
/// Apple's output picker (AirPlay, Bluetooth, USB interfaces, headphones).
private struct RoutePicker: UIViewRepresentable {
    func makeUIView(context: Context) -> AVRoutePickerView {
        let v = AVRoutePickerView()
        v.tintColor = .orange
        return v
    }
    func updateUIView(_ uiView: AVRoutePickerView, context: Context) {}
}
#endif
