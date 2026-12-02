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
}

/// A ready-made combination of up to four layers.
struct Combo: Identifiable {
    let id = UUID()
    let name: String
    let layers: [(preset: String, volume: Float, keyLow: Int, keyHigh: Int, octave: Int)]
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
        set(s, i, SYNTH_LAYER_ENABLED, l.enabled ? 1 : 0)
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
    @Published var modWheel: Float = 0 {
        didSet { if let s = synth { synth_mod_wheel(s, modWheel) } }
    }
    /// Last MIDI note-on (for "learn split point"); fed by the app's MIDI manager.
    @Published var lastNote: Int = -1

    private var suppressSync = false
    private var editingLayer: Int?
    private var saveTask: Task<Void, Never>?

    static let combos: [Combo] = [
        Combo(name: "Sunday Service", layers: [
            ("Gospel Organ 888", 0.85, 0, 127, 0), ("String Ensemble", 0.45, 48, 127, 0),
            ("Choir Aahs", 0.45, 55, 127, 0), ("Gospel Round Sub", 0.8, 0, 47, 0)]),
        Combo(name: "90s R&B Ballad", layers: [
            ("Ballad FM Piano", 0.8, 48, 127, 0), ("Warm Juno Pad", 0.45, 48, 127, 0),
            ("FM Solid Bass", 0.8, 0, 47, 0)]),
        Combo(name: "Neo-Soul Keys + Bass", layers: [
            ("Neo-Soul Poly Keys", 0.75, 48, 127, 0), ("Airy Halo Pad", 0.35, 48, 127, 0),
            ("Neo-Soul Finger Bass", 0.85, 0, 47, 0)]),
        Combo(name: "Shout Stack", layers: [
            ("Shout Organ", 0.8, 0, 127, 0), ("Brass Stab", 0.5, 55, 127, 0),
            ("Taurus Pedal", 0.7, 0, 47, 0)]),
        Combo(name: "Fat Moog Bass Stack", layers: [
            ("Model D Bass", 0.8, 0, 127, 0), ("808 Sub", 0.55, 0, 127, 0)]),
        Combo(name: "Tine EP + Bells", layers: [
            ("FM Tine EP", 0.8, 0, 127, 0), ("FM Crystal Bells", 0.3, 60, 127, 0)]),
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
        // didSet doesn't fire inside init: push the full state once.
        if let s = synth {
            for layer in layers { EngineBridge.push(layer, to: s) }
            synth_set_master_volume(s, masterVolume)
        }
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
                new[i] = LayerState(id: i, enabled: true, presetName: c.preset, volume: c.volume,
                                    octave: c.octave, keyLow: c.keyLow, keyHigh: c.keyHigh,
                                    reverb: synth_preset_default_reverb(Int32(idx)))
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
