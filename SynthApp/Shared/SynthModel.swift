import Foundation
import SwiftUI

enum AppConfig {
    /// Shared container so the app and the Audio Unit plug-in see the same "My Sounds".
    /// Must match the App Group in both targets' Signing & Capabilities.
    static let appGroup = "group.com.example.SoulSynth"
}

enum Theme {
    static let background = Color(red: 0.07, green: 0.07, blue: 0.09)
    static let panel = Color(red: 0.12, green: 0.12, blue: 0.15)
    static let accent = Color(red: 1.0, green: 0.62, blue: 0.2)
    static let layerColors: [Color] = [
        Color(red: 1.0, green: 0.62, blue: 0.2),
        Color(red: 0.35, green: 0.75, blue: 1.0),
        Color(red: 0.7, green: 0.5, blue: 1.0),
        Color(red: 0.4, green: 0.9, blue: 0.6),
    ]
}

struct PresetInfo: Identifiable, Hashable {
    let id: Int
    let name: String
    let category: String
}

/// Settings of one of the four layers. Every change is pushed to the engine.
struct LayerState: Codable, Equatable, Identifiable {
    var id: Int
    var enabled: Bool
    var presetName: String
    var volume: Float = 0.8
    var pan: Float = 0
    var octave: Int = 0
    var transpose: Int = 0
    var keyLow: Int = 0
    var keyHigh: Int = 127
    var channel: Int = 0      // 0 = omni
    var tone: Float = 0
    var attack: Float = 0
    var release: Float = 0
    var reverb: Float = 0.15
    /// A created / edited / imported sound (.soulsynth JSON). nil = factory preset `presetName`.
    var customSound: String? = nil
    /// MIDI device this layer listens to (nil/0 = any device) and its name for display.
    var midiDevice: Int32? = nil
    var midiDeviceName: String? = nil
    /// Output pair: 0 = main 1-2, 1 = 3-4, 2 = 5-6, 3 = 7-8 (nil = main).
    var output: Int? = nil
    /// Arpeggiator (nil = defaults: off, 1/16, 1 octave, 50% gate, no swing, no latch).
    var arpMode: Int? = nil
    var arpRate: Int? = nil
    var arpOctaves: Int? = nil
    var arpGate: Float? = nil
    var arpSwing: Float? = nil
    var arpLatch: Bool? = nil
}

enum ArpChoices {
    static let modes = ["Off", "Up", "Down", "Up & Down", "Random", "As played", "Chord"]
    static let rates = ["1/4", "1/8", "1/8 T", "1/16", "1/16 T", "1/32"]
}

/// A MIDI input device (app only; the plug-in gets MIDI from its host).
struct MIDIDeviceInfo: Identifiable, Hashable {
    let id: Int32
    let name: String
    var enabled: Bool
}

/// Something a knob, fader, pedal or button can control (MIDI learn).
enum ControlTarget: Codable, Hashable, Identifiable {
    case masterVolume
    case modWheel
    case layerVolume(Int)
    case layerTone(Int)
    case layerReverb(Int)
    case layerEnabled(Int)

    var id: String {
        switch self {
        case .masterVolume: return "master"
        case .modWheel: return "mod"
        case .layerVolume(let i): return "vol\(i)"
        case .layerTone(let i): return "tone\(i)"
        case .layerReverb(let i): return "rev\(i)"
        case .layerEnabled(let i): return "on\(i)"
        }
    }

    var label: String {
        switch self {
        case .masterVolume: return "Master volume"
        case .modWheel: return "Mod wheel / Leslie speed"
        case .layerVolume(let i): return "Layer \(i + 1) volume"
        case .layerTone(let i): return "Layer \(i + 1) tone"
        case .layerReverb(let i): return "Layer \(i + 1) reverb"
        case .layerEnabled(let i): return "Layer \(i + 1) on/off"
        }
    }

    static var all: [ControlTarget] {
        [.masterVolume, .modWheel] + (0..<4).flatMap { i in
            [ControlTarget.layerVolume(i), .layerTone(i), .layerReverb(i), .layerEnabled(i)]
        }
    }
}

/// A learned assignment: controller number on a channel from a device -> target.
struct MIDIMapping: Codable, Hashable {
    var target: ControlTarget
    var device: Int32      // 0 = any device
    var deviceName: String?
    var channel: Int       // 1-16
    var controller: Int    // CC number

    var summary: String {
        "CC \(controller) · ch \(channel)" + (deviceName.map { " · \($0)" } ?? "")
    }
}

/// A ready-made combination of up to four layers.
struct Combo: Identifiable {
    struct Layer {
        var preset: String
        var volume: Float
        var keyLow = 0
        var keyHigh = 127
        var octave = 0
        var arp: (mode: Int, rate: Int, octaves: Int)? = nil
    }
    let id = UUID()
    let name: String
    let layers: [Layer]
}

private func L(_ preset: String, _ volume: Float, _ keyLow: Int = 0, _ keyHigh: Int = 127, octave: Int = 0,
               arp: (mode: Int, rate: Int, octaves: Int)? = nil) -> Combo.Layer {
    Combo.Layer(preset: preset, volume: volume, keyLow: keyLow, keyHigh: keyHigh, octave: octave, arp: arp)
}

/// Where the 4-layer setup is persisted: UserDefaults in the app, the host's song in the plug-in.
protocol LayerStore: AnyObject {
    func loadLayers() -> [LayerState]?
    func saveLayers(_ layers: [LayerState])
}

final class UserDefaultsLayerStore: LayerStore {
    private let key = "SoulSynth.layers.v1"
    func loadLayers() -> [LayerState]? {
        guard let data = UserDefaults.standard.data(forKey: key),
              let saved = try? JSONDecoder().decode([LayerState].self, from: data), saved.count == 4 else { return nil }
        return saved
    }
    func saveLayers(_ layers: [LayerState]) {
        if let data = try? JSONEncoder().encode(layers) { UserDefaults.standard.set(data, forKey: key) }
    }
}

/// Thread-agnostic helpers for talking to the C engine (used by the model and the plug-in).
enum EngineBridge {
    static func presetIndex(named name: String) -> Int {
        for i in 0..<Int(synth_preset_count()) where String(cString: synth_preset_name(Int32(i))) == name { return i }
        return 0
    }

    static func defaultLayers() -> [LayerState] {
        var layers = (0..<4).map { LayerState(id: $0, enabled: $0 == 0, presetName: "Model D Bass") }
        layers[1].presetName = "FM Tine EP"
        layers[2].presetName = "Warm Juno Pad"
        layers[3].presetName = "Choir Aahs"
        for i in 0..<4 { layers[i].reverb = synth_preset_default_reverb(Int32(presetIndex(named: layers[i].presetName))) }
        return layers
    }

    static func loadSound(_ l: LayerState, into s: OpaquePointer) {
        let i = Int32(l.id)
        if let json = l.customSound, let sound = synth_sound_create_json(json) {
            synth_layer_set_sound(s, i, sound, 0)
            synth_sound_destroy(sound)
        } else {
            synth_set_layer_preset(s, i, Int32(presetIndex(named: l.presetName)))
        }
    }

    /// Pushes a layer's complete state (sound first, then settings — order matters).
    static func push(_ l: LayerState, to s: OpaquePointer) {
        loadSound(l, into: s)
        let i = Int32(l.id)
        set(s, i, SYNTH_LAYER_VOLUME, l.volume)
        set(s, i, SYNTH_LAYER_PAN, l.pan)
        set(s, i, SYNTH_LAYER_OCTAVE, Float(l.octave))
        set(s, i, SYNTH_LAYER_TRANSPOSE, Float(l.transpose))
        set(s, i, SYNTH_LAYER_KEY_LOW, Float(l.keyLow))
        set(s, i, SYNTH_LAYER_KEY_HIGH, Float(l.keyHigh))
        set(s, i, SYNTH_LAYER_CHANNEL, Float(l.channel))
        set(s, i, SYNTH_LAYER_TONE, l.tone)
        set(s, i, SYNTH_LAYER_ATTACK, l.attack)
        set(s, i, SYNTH_LAYER_RELEASE, l.release)
        set(s, i, SYNTH_LAYER_REVERB, l.reverb)
        set(s, i, SYNTH_LAYER_OUTPUT, Float(l.output ?? 0))
        pushArp(l, to: s)
        synth_set_layer_midi_source(s, i, l.midiDevice ?? 0)
        set(s, i, SYNTH_LAYER_ENABLED, l.enabled ? 1 : 0)
    }

    static func pushArp(_ l: LayerState, to s: OpaquePointer) {
        let i = Int32(l.id)
        set(s, i, SYNTH_LAYER_ARP_RATE, Float(l.arpRate ?? 3))
        set(s, i, SYNTH_LAYER_ARP_OCTAVES, Float(l.arpOctaves ?? 1))
        set(s, i, SYNTH_LAYER_ARP_GATE, l.arpGate ?? 0.5)
        set(s, i, SYNTH_LAYER_ARP_SWING, l.arpSwing ?? 0)
        set(s, i, SYNTH_LAYER_ARP_LATCH, (l.arpLatch ?? false) ? 1 : 0)
        set(s, i, SYNTH_LAYER_ARP_MODE, Float(l.arpMode ?? 0))
    }

    static func set(_ s: OpaquePointer, _ layer: Int32, _ p: SynthLayerParam, _ v: Float) {
        synth_set_layer_param(s, layer, Int32(p.rawValue), v)
    }
}

@MainActor
final class SynthModel: ObservableObject {
    let synth: OpaquePointer?
    let isPlugin: Bool
    let presets: [PresetInfo]
    let categories: [String]
    let library: SoundLibrary
    private let store: LayerStore

    @Published var layers: [LayerState] {
        didSet {
            if !suppressSync { sync(from: oldValue) }
            scheduleSave()
        }
    }
    @Published var masterVolume: Float = 0.7 {
        didSet { if let s = synth { synth_set_master_volume(s, masterVolume) } }
    }
    @Published var keyboardOctave: Int = 4
    /// Musical Typing (⌘K): play from a computer / iPad keyboard, GarageBand layout.
    @Published var musicalTyping = false
    @Published var typingVelocity: Int = 100
    /// Tempo for the arpeggiators (app; the plug-in follows the host).
    @Published var tempo: Double = 100 {
        didSet {
            if let s = synth { synth_set_tempo(s, Float(tempo)) }
            if !isPlugin { UserDefaults.standard.set(tempo, forKey: "SoulSynth.tempo") }
        }
    }
    private var tapTimes: [Date] = []
    @Published var modWheel: Float = 0 {
        didSet { if let s = synth { synth_mod_wheel(s, modWheel) } }
    }
    /// Last MIDI note-on (for "learn split point"); fed by the app's MIDI manager.
    @Published var lastNote: Int = -1
    /// App only: MIDI input devices and the number of audio output channels available.
    @Published var midiDevices: [MIDIDeviceInfo] = []
    @Published var outputChannels: Int = 2
    /// MIDI learn assignments (app only) and the control currently waiting to be learned.
    @Published var mappings: [MIDIMapping] = [] {
        didSet { if !isPlugin, let d = try? JSONEncoder().encode(mappings) { UserDefaults.standard.set(d, forKey: Self.mappingsKey) } }
    }
    @Published var learningTarget: ControlTarget?
    private static let mappingsKey = "SoulSynth.midi.mappings.v1"

    private var suppressSync = false
    private var editingLayer: Int?
    private var saveTask: Task<Void, Never>?

    static let combos: [Combo] = [
        Combo(name: "Sunday Service", layers: [
            L("Gospel Organ 888", 0.85), L("String Ensemble", 0.45, 48), L("Choir Aahs", 0.45, 55),
            L("Gospel Round Sub", 0.8, 0, 47)]),
        Combo(name: "Praise Break", layers: [
            L("Jazz Organ 838", 0.85), L("80s Poly Stab", 0.5, 55), L("Pulse Funk Bass", 0.85, 0, 47)]),
        Combo(name: "Worship Swell", layers: [
            L("Shimmer Pad", 0.6), L("Dark Analog Strings", 0.5), L("Choir Oohs", 0.45, 52),
            L("Ballad Organ", 0.45)]),
        Combo(name: "90s R&B Ballad", layers: [
            L("Ballad FM Piano", 0.8, 48), L("Warm Juno Pad", 0.45, 48), L("FM Solid Bass", 0.8, 0, 47)]),
        Combo(name: "Quiet Storm", layers: [
            L("Ballad FM Piano", 0.75, 48), L("Shimmer Pad", 0.4, 48), L("FM Wood Bass", 0.85, 0, 47)]),
        Combo(name: "Neo-Soul Keys + Bass", layers: [
            L("Neo-Soul Poly Keys", 0.75, 48), L("Airy Halo Pad", 0.35, 48), L("Neo-Soul Finger Bass", 0.85, 0, 47)]),
        Combo(name: "Neo-Soul Arp Bed", layers: [
            L("Neo-Soul Poly Keys", 0.7, 48), L("Glass Arp Pluck", 0.45, 48, arp: (Int(SYNTH_ARP_UP_DOWN.rawValue), Int(SYNTH_ARP_1_16.rawValue), 2)),
            L("Choir Oohs", 0.35, 55), L("Modern R&B Sub", 0.85, 0, 47)]),
        Combo(name: "Kalimba Groove", layers: [
            L("Kalimba", 0.6, 48, arp: (Int(SYNTH_ARP_AS_PLAYED.rawValue), Int(SYNTH_ARP_1_8.rawValue), 1)),
            L("Warm Juno Pad", 0.4, 48), L("808 Sub", 0.8, 0, 47)]),
        Combo(name: "Shout Stack", layers: [
            L("Shout Organ", 0.8), L("Brass Stab", 0.5, 55), L("Taurus Pedal", 0.7, 0, 47)]),
        Combo(name: "Funk Lead Stack", layers: [
            L("Funk Saw Lead", 0.7, 60), L("Funk Clav Synth", 0.6, 48, 59), L("Thick Square Bass", 0.85, 0, 47)]),
        Combo(name: "Fat Moog Bass Stack", layers: [L("Model D Bass", 0.8), L("808 Sub", 0.55)]),
        Combo(name: "Tine EP + Bells", layers: [L("FM Tine EP", 0.8), L("FM Crystal Bells", 0.3, 60)]),
    ]

    static let soundCategories = ["Bass", "Keys", "Pads", "Brass", "Leads", "Plucks", "My Sounds"]

    init(synth: OpaquePointer?, store: LayerStore, isPlugin: Bool = false) {
        self.synth = synth
        self.store = store
        self.isPlugin = isPlugin
        self.library = SoundLibrary()

        var list: [PresetInfo] = []
        for i in 0..<Int(synth_preset_count()) {
            list.append(PresetInfo(id: i,
                                   name: String(cString: synth_preset_name(Int32(i))),
                                   category: String(cString: synth_preset_category(Int32(i)))))
        }
        presets = list
        var cats: [String] = []
        for p in list where !cats.contains(p.category) { cats.append(p.category) }
        categories = cats

        layers = store.loadLayers() ?? EngineBridge.defaultLayers()
        if isPlugin { outputChannels = 2 * 4 }  // the plug-in always offers 4 stereo outputs
        if !isPlugin, UserDefaults.standard.object(forKey: "SoulSynth.tempo") != nil {
            tempo = UserDefaults.standard.double(forKey: "SoulSynth.tempo")
        }
        if !isPlugin, let d = UserDefaults.standard.data(forKey: Self.mappingsKey),
           let m = try? JSONDecoder().decode([MIDIMapping].self, from: d) {
            mappings = m
        }
        // didSet doesn't fire inside init: push the full state once.
        if let s = synth {
            for layer in layers { EngineBridge.push(layer, to: s) }
            synth_set_master_volume(s, masterVolume)
            if !isPlugin { synth_set_tempo(s, Float(tempo)) }
        }
    }

    /// Tap tempo: average of the last few taps.
    func tapTempo() {
        let now = Date()
        tapTimes = tapTimes.filter { now.timeIntervalSince($0) < 3 } + [now]
        guard tapTimes.count >= 2 else { return }
        let gaps = zip(tapTimes.dropFirst(), tapTimes).map { $0.timeIntervalSince($1) }
        let bpm = 60 / (gaps.reduce(0, +) / Double(gaps.count))
        tempo = min(240, max(40, bpm.rounded()))
    }

    func presets(in category: String) -> [PresetInfo] {
        presets.filter { $0.category == category }
    }

    func category(of layer: LayerState) -> String {
        if layer.customSound != nil { return "My Sounds" }
        return presets.first(where: { $0.name == layer.presetName })?.category ?? ""
    }

    /// Choosing a factory sound also resets the reverb send to that sound's designed amount.
    func choose(preset: PresetInfo, for layer: Int) {
        var l = layers[layer]
        l.presetName = preset.name
        l.customSound = nil
        l.reverb = synth_preset_default_reverb(Int32(preset.id))
        l.tone = 0; l.attack = 0; l.release = 0
        l.enabled = true
        layers[layer] = l
    }

    /// Load a sound from "My Sounds" into a layer.
    func choose(saved: SavedSound, for layer: Int) {
        guard let json = library.json(for: saved), let doc = SoundDoc(json: json) else { return }
        var l = layers[layer]
        l.presetName = doc.name
        l.customSound = json
        l.reverb = doc.value(doc.reverbParam)
        l.tone = 0; l.attack = 0; l.release = 0
        l.enabled = true
        layers[layer] = l
    }

    func apply(_ combo: Combo) {
        var new = layers
        for i in 0..<4 {
            if i < combo.layers.count {
                let c = combo.layers[i]
                let idx = EngineBridge.presetIndex(named: c.preset)
                var l = LayerState(id: i, enabled: true, presetName: c.preset, volume: c.volume,
                                   octave: c.octave, keyLow: c.keyLow, keyHigh: c.keyHigh,
                                   reverb: synth_preset_default_reverb(Int32(idx)))
                l.output = new[i].output          // keep the layer's routing
                l.midiDevice = new[i].midiDevice
                l.midiDeviceName = new[i].midiDeviceName
                if let a = c.arp { l.arpMode = Int(a.mode); l.arpRate = Int(a.rate); l.arpOctaves = a.octaves }
                new[i] = l
            } else {
                new[i].enabled = false
            }
        }
        layers = new
    }

    /// The host restored a song: adopt its layers (the plug-in already pushed them to the engine).
    func adoptExternal(_ newLayers: [LayerState]) {
        suppressSync = true
        layers = newLayers
        suppressSync = false
    }

    // MARK: editing

    /// A document for editing the sound currently on `layer`.
    func makeDoc(for layer: Int) -> SoundDoc {
        let l = layers[layer]
        if let json = l.customSound, let doc = SoundDoc(json: json) { return doc }
        return SoundDoc(factoryIndex: EngineBridge.presetIndex(named: l.presetName))
    }

    /// Applies an edit live (notes keep playing) and records the edited sound on the layer.
    func applyEdit(_ doc: SoundDoc, to layer: Int) {
        if let s = synth { synth_layer_set_sound(s, Int32(layer), doc.handle, 1) }
        var l = layers[layer]
        l.customSound = doc.json
        l.presetName = doc.name
        l.reverb = doc.value(doc.reverbParam)
        editingLayer = layer
        layers[layer] = l
        editingLayer = nil
    }

    /// Restore a layer to the sound it had before editing started.
    func revert(layer: Int, to original: LayerState) {
        layers[layer] = original
    }

    @discardableResult
    func importSound(from url: URL) -> SavedSound? {
        try? library.importFile(at: url)
    }

    // MARK: performance

    // MARK: MIDI learn

    func mapping(for target: ControlTarget) -> MIDIMapping? { mappings.first(where: { $0.target == target }) }

    func clearMapping(_ target: ControlTarget) { mappings.removeAll { $0.target == target } }

    /// A control change arrived from a device (main thread). Learns it if a control is
    /// waiting, otherwise drives every control assigned to it.
    func handleControl(device: Int32, channel: Int, controller: Int, value: Int) {
        if let target = learningTarget {
            let name = midiDevices.first(where: { $0.id == device })?.name
            mappings.removeAll { $0.target == target ||
                ($0.controller == controller && $0.channel == channel && $0.device == device) }
            mappings.append(MIDIMapping(target: target, device: device, deviceName: name, channel: channel, controller: controller))
            learningTarget = nil
            return
        }
        let v = Float(value) / 127
        for m in mappings where m.controller == controller && m.channel == channel && (m.device == 0 || m.device == device) {
            switch m.target {
            case .masterVolume: masterVolume = v
            case .modWheel: modWheel = v
            case .layerVolume(let i): layers[i].volume = v
            case .layerTone(let i): layers[i].tone = v * 2 - 1
            case .layerReverb(let i): layers[i].reverb = v
            case .layerEnabled(let i): layers[i].enabled = value >= 64
            }
        }
    }

    /// Assign a layer to one MIDI device (nil = any device).
    func setMIDIDevice(_ device: MIDIDeviceInfo?, for layer: Int) {
        layers[layer].midiDevice = device?.id
        layers[layer].midiDeviceName = device?.name
    }

    func panic() { if let s = synth { synth_all_notes_off(s) } }
    func noteOn(_ note: Int, velocity: Int) { if let s = synth { synth_note_on(s, Int32(note), Int32(velocity)) } }
    func noteOff(_ note: Int) { if let s = synth { synth_note_off(s, Int32(note)) } }
    func pitchBend(_ v: Float) { if let s = synth { synth_pitch_bend(s, v) } }
    func sustain(_ on: Bool) { if let s = synth { synth_sustain(s, on ? 1 : 0) } }

    /// Handles the non-note keys of Musical Typing (same as GarageBand):
    /// Z/X octave, C/V velocity, Tab sustain, 1/2 pitch bend, 3–8 modulation.
    func handle(_ command: TypingCommand) {
        switch command {
        case .octave(let d): keyboardOctave = min(7, max(0, keyboardOctave + d))
        case .velocity(let d): typingVelocity = min(127, max(1, typingVelocity + d))
        case .sustain(let on): sustain(on)
        case .bend(let v): pitchBend(v)
        case .modulation(let v): modWheel = v
        }
    }

    var activeVoices: Int { synth.map { Int(synth_active_voices($0)) } ?? 0 }
    var outputPeak: Float { synth.map { synth_output_peak($0) } ?? 0 }

    // MARK: - engine sync

    private func sync(from old: [LayerState]) {
        guard let s = synth else { return }
        for (n, o) in zip(layers, old) where n != o {
            let i = Int32(n.id)
            let soundChanged = n.presetName != o.presetName || n.customSound != o.customSound
            // While editing, the sound was already sent live (keepVoices); don't reload it.
            if soundChanged && editingLayer != n.id { EngineBridge.loadSound(n, into: s) }
            if n.enabled != o.enabled || soundChanged { EngineBridge.set(s, i, SYNTH_LAYER_ENABLED, n.enabled ? 1 : 0) }
            if n.volume != o.volume { EngineBridge.set(s, i, SYNTH_LAYER_VOLUME, n.volume) }
            if n.pan != o.pan { EngineBridge.set(s, i, SYNTH_LAYER_PAN, n.pan) }
            if n.octave != o.octave { EngineBridge.set(s, i, SYNTH_LAYER_OCTAVE, Float(n.octave)) }
            if n.transpose != o.transpose { EngineBridge.set(s, i, SYNTH_LAYER_TRANSPOSE, Float(n.transpose)) }
            if n.keyLow != o.keyLow { EngineBridge.set(s, i, SYNTH_LAYER_KEY_LOW, Float(n.keyLow)) }
            if n.keyHigh != o.keyHigh { EngineBridge.set(s, i, SYNTH_LAYER_KEY_HIGH, Float(n.keyHigh)) }
            if n.channel != o.channel { EngineBridge.set(s, i, SYNTH_LAYER_CHANNEL, Float(n.channel)) }
            if n.tone != o.tone { EngineBridge.set(s, i, SYNTH_LAYER_TONE, n.tone) }
            if n.attack != o.attack { EngineBridge.set(s, i, SYNTH_LAYER_ATTACK, n.attack) }
            if n.release != o.release { EngineBridge.set(s, i, SYNTH_LAYER_RELEASE, n.release) }
            // A freshly loaded sound sets its own reverb on the audio thread; re-apply the layer's.
            if n.reverb != o.reverb || soundChanged { EngineBridge.set(s, i, SYNTH_LAYER_REVERB, n.reverb) }
            if n.output != o.output { EngineBridge.set(s, i, SYNTH_LAYER_OUTPUT, Float(n.output ?? 0)) }
            if n.midiDevice != o.midiDevice { synth_set_layer_midi_source(s, i, n.midiDevice ?? 0) }
            if n.arpMode != o.arpMode || n.arpRate != o.arpRate || n.arpOctaves != o.arpOctaves ||
                n.arpGate != o.arpGate || n.arpSwing != o.arpSwing || n.arpLatch != o.arpLatch {
                if n.arpMode == o.arpMode {  // tweak without restarting the pattern
                    EngineBridge.set(s, i, SYNTH_LAYER_ARP_RATE, Float(n.arpRate ?? 3))
                    EngineBridge.set(s, i, SYNTH_LAYER_ARP_OCTAVES, Float(n.arpOctaves ?? 1))
                    EngineBridge.set(s, i, SYNTH_LAYER_ARP_GATE, n.arpGate ?? 0.5)
                    EngineBridge.set(s, i, SYNTH_LAYER_ARP_SWING, n.arpSwing ?? 0)
                    EngineBridge.set(s, i, SYNTH_LAYER_ARP_LATCH, (n.arpLatch ?? false) ? 1 : 0)
                } else {
                    EngineBridge.pushArp(n, to: s)
                }
            }
        }
    }

    /// Saving is debounced: dragging an editor slider shouldn't write to disk 60x a second.
    private func scheduleSave() {
        // In a plug-in the "store" is in memory and the host may save the song at any moment.
        if isPlugin { store.saveLayers(layers); return }
        saveTask?.cancel()
        let snapshot = layers
        let store = self.store
        saveTask = Task { @MainActor in
            try? await Task.sleep(nanoseconds: 400_000_000)
            if Task.isCancelled { return }
            store.saveLayers(snapshot)
        }
    }
}

enum TypingCommand {
    case octave(Int), velocity(Int), sustain(Bool), bend(Float), modulation(Float)
}

extension Int {
    /// MIDI note number -> "C4" style name (middle C = 60 = C4).
    var noteName: String {
        let names = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
        guard self >= 0 && self <= 127 else { return "–" }
        return "\(names[self % 12])\(self / 12 - 1)"
    }
}
