import Foundation
import SwiftUI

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
}

/// A ready-made combination of up to four layers.
struct Combo: Identifiable {
    let id = UUID()
    let name: String
    let layers: [(preset: String, volume: Float, keyLow: Int, keyHigh: Int, octave: Int)]
}

@MainActor
final class SynthModel: ObservableObject {
    let audio: AudioEngine
    let midi: MIDIManager
    let presets: [PresetInfo]
    let categories: [String]

    @Published var layers: [LayerState] {
        didSet { sync(from: oldValue); save() }
    }
    @Published var masterVolume: Float = 0.7 {
        didSet { if let s = audio.synth { synth_set_master_volume(s, masterVolume) } }
    }
    @Published var keyboardOctave: Int = 4
    /// Musical Typing (⌘K): play from a computer / iPad keyboard, GarageBand layout.
    @Published var musicalTyping = false
    @Published var typingVelocity: Int = 100
    @Published var modWheel: Float = 0 {
        didSet { if let s = audio.synth { synth_mod_wheel(s, modWheel) } }
    }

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

    private static let storageKey = "SoulSynth.layers.v1"

    init() {
        audio = AudioEngine()
        midi = MIDIManager(synth: audio.synth)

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

        if let data = UserDefaults.standard.data(forKey: Self.storageKey),
           let saved = try? JSONDecoder().decode([LayerState].self, from: data), saved.count == 4 {
            layers = saved
        } else {
            layers = (0..<4).map { i in
                LayerState(id: i, enabled: i == 0, presetName: list.first?.name ?? "")
            }
            layers[1].presetName = "FM Tine EP"
            layers[2].presetName = "Warm Juno Pad"
            layers[3].presetName = "Choir Aahs"
        }
        // didSet doesn't fire inside init: push the full state once.
        for layer in layers { pushAll(layer) }
        if let s = audio.synth { synth_set_master_volume(s, masterVolume) }
    }

    func presetIndex(named name: String) -> Int {
        presets.first(where: { $0.name == name })?.id ?? 0
    }

    func presets(in category: String) -> [PresetInfo] {
        presets.filter { $0.category == category }
    }

    /// Choosing a sound also resets the reverb send to that sound's designed amount.
    func choose(preset: PresetInfo, for layer: Int) {
        var l = layers[layer]
        l.presetName = preset.name
        l.reverb = synth_preset_default_reverb(Int32(preset.id))
        l.tone = 0; l.attack = 0; l.release = 0
        l.enabled = true
        layers[layer] = l
    }

    func apply(_ combo: Combo) {
        var new = layers
        for i in 0..<4 {
            if i < combo.layers.count {
                let c = combo.layers[i]
                let idx = presetIndex(named: c.preset)
                new[i] = LayerState(id: i, enabled: true, presetName: c.preset, volume: c.volume,
                                    octave: c.octave, keyLow: c.keyLow, keyHigh: c.keyHigh,
                                    reverb: synth_preset_default_reverb(Int32(idx)))
            } else {
                new[i].enabled = false
            }
        }
        layers = new
    }

    func panic() {
        if let s = audio.synth { synth_all_notes_off(s) }
    }

    func noteOn(_ note: Int, velocity: Int) {
        if let s = audio.synth { synth_note_on(s, Int32(note), Int32(velocity)) }
    }

    func noteOff(_ note: Int) {
        if let s = audio.synth { synth_note_off(s, Int32(note)) }
    }

    func sustain(_ on: Bool) {
        if let s = audio.synth { synth_sustain(s, on ? 1 : 0) }
    }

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

    func pitchBend(_ v: Float) {
        if let s = audio.synth { synth_pitch_bend(s, v) }
    }

    var activeVoices: Int { audio.synth.map { Int(synth_active_voices($0)) } ?? 0 }
    var outputPeak: Float { audio.synth.map { synth_output_peak($0) } ?? 0 }

    // MARK: - engine sync

    private func pushAll(_ l: LayerState) {
        guard let s = audio.synth else { return }
        let i = Int32(l.id)
        synth_set_layer_preset(s, i, Int32(presetIndex(named: l.presetName)))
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

    private func set(_ s: OpaquePointer, _ layer: Int32, _ p: SynthLayerParam, _ v: Float) {
        synth_set_layer_param(s, layer, Int32(p.rawValue), v)
    }

    private func sync(from old: [LayerState]) {
        guard let s = audio.synth else { return }
        for (n, o) in zip(layers, old) where n != o {
            let i = Int32(n.id)
            if n.presetName != o.presetName { pushAll(n); continue }
            if n.enabled != o.enabled { set(s, i, SYNTH_LAYER_ENABLED, n.enabled ? 1 : 0) }
            if n.volume != o.volume { set(s, i, SYNTH_LAYER_VOLUME, n.volume) }
            if n.pan != o.pan { set(s, i, SYNTH_LAYER_PAN, n.pan) }
            if n.octave != o.octave { set(s, i, SYNTH_LAYER_OCTAVE, Float(n.octave)) }
            if n.transpose != o.transpose { set(s, i, SYNTH_LAYER_TRANSPOSE, Float(n.transpose)) }
            if n.keyLow != o.keyLow { set(s, i, SYNTH_LAYER_KEY_LOW, Float(n.keyLow)) }
            if n.keyHigh != o.keyHigh { set(s, i, SYNTH_LAYER_KEY_HIGH, Float(n.keyHigh)) }
            if n.channel != o.channel { set(s, i, SYNTH_LAYER_CHANNEL, Float(n.channel)) }
            if n.tone != o.tone { set(s, i, SYNTH_LAYER_TONE, n.tone) }
            if n.attack != o.attack { set(s, i, SYNTH_LAYER_ATTACK, n.attack) }
            if n.release != o.release { set(s, i, SYNTH_LAYER_RELEASE, n.release) }
            if n.reverb != o.reverb { set(s, i, SYNTH_LAYER_REVERB, n.reverb) }
        }
    }

    private func save() {
        if let data = try? JSONEncoder().encode(layers) {
            UserDefaults.standard.set(data, forKey: Self.storageKey)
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
