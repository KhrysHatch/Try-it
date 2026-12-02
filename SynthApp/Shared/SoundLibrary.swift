import Foundation
import SwiftUI
import UniformTypeIdentifiers

extension UTType {
    /// .soulsynth sound files (declared in the app's Info.plist).
    static let soulSynthSound = UTType(exportedAs: "com.example.soulsynth.sound", conformingTo: .json)
}

/// Description of one editable parameter, read once from the engine's parameter table.
struct ParamInfo: Identifiable {
    enum Kind: Int32 { case float = 0, int = 1, bool = 2, choice = 3 }
    let id: Int32
    let key: String
    let label: String
    let group: String
    let engines: Int32
    let kind: Kind
    let min: Float
    let max: Float
    let logScale: Bool
    let options: [String]

    static let all: [ParamInfo] = (0..<synth_param_count()).map { i in
        let p = synth_param_info(i)
        var opts: [String] = []
        if let o = p.options {
            for k in 0..<Int(p.optionCount) { if let c = o[k] { opts.append(String(cString: c)) } }
        }
        return ParamInfo(id: i, key: String(cString: p.key), label: String(cString: p.label),
                         group: String(cString: p.group), engines: p.engines,
                         kind: Kind(rawValue: p.kind) ?? .float, min: p.min, max: p.max,
                         logScale: p.logScale != 0, options: opts)
    }

    static func index(of key: String) -> Int32 { synth_param_index(key) }
}

/// An editable sound: wraps the engine's SynthSound. Same file format on every platform.
@MainActor
final class SoundDoc: ObservableObject, Identifiable {
    let id = UUID()
    let handle: OpaquePointer
    /// Bumped on every change so SwiftUI redraws.
    @Published private(set) var revision = 0

    let reverbParam = ParamInfo.index(of: "fx.reverb")
    private let engineParam = ParamInfo.index(of: "engine")

    init(factoryIndex: Int) {
        handle = synth_sound_create_factory(Int32(factoryIndex))
    }

    init?(json: String) {
        guard let h = synth_sound_create_json(json) else { return nil }
        handle = h
    }

    private init(handle: OpaquePointer) { self.handle = handle }

    func copy() -> SoundDoc { SoundDoc(handle: synth_sound_copy(handle)) }

    deinit { synth_sound_destroy(handle) }

    var name: String {
        get { String(cString: synth_sound_name(handle)) }
        set { synth_sound_set_name(handle, newValue); revision += 1 }
    }
    var category: String {
        get { String(cString: synth_sound_category(handle)) }
        set { synth_sound_set_category(handle, newValue); revision += 1 }
    }
    /// Engine bitmask (1 analog, 2 FM, 4 organ) for filtering the editor.
    var engineMask: Int32 { 1 << synth_sound_engine(handle) }

    func value(_ param: Int32) -> Float { synth_sound_get(handle, param) }
    func set(_ param: Int32, _ v: Float) { synth_sound_set(handle, param, v); revision += 1 }

    var json: String {
        guard let c = synth_sound_to_json(handle) else { return "" }
        defer { synth_string_free(c) }
        return String(cString: c)
    }
}

struct SavedSound: Identifiable, Hashable {
    var id: URL { url }
    let url: URL
    let name: String
    let category: String
}

/// "My Sounds": .soulsynth files in the shared App Group container (so the plug-in
/// inside GarageBand / Logic / MainStage sees the same library as the app).
@MainActor
final class SoundLibrary: ObservableObject {
    @Published private(set) var sounds: [SavedSound] = []
    let folder: URL

    init() {
        let fm = FileManager.default
        let base = fm.containerURL(forSecurityApplicationGroupIdentifier: AppConfig.appGroup)
            ?? fm.urls(for: .documentDirectory, in: .userDomainMask)[0]
        folder = base.appendingPathComponent("Sounds", isDirectory: true)
        try? fm.createDirectory(at: folder, withIntermediateDirectories: true)
        reload()
    }

    func reload() {
        let files = (try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil)) ?? []
        sounds = files
            .filter { $0.pathExtension.lowercased() == "soulsynth" }
            .compactMap { url in
                guard let json = try? String(contentsOf: url, encoding: .utf8),
                      let h = synth_sound_create_json(json) else { return nil }
                defer { synth_sound_destroy(h) }
                return SavedSound(url: url, name: String(cString: synth_sound_name(h)),
                                  category: String(cString: synth_sound_category(h)))
            }
            .sorted { $0.name.localizedCaseInsensitiveCompare($1.name) == .orderedAscending }
    }

    func json(for sound: SavedSound) -> String? {
        try? String(contentsOf: sound.url, encoding: .utf8)
    }

    /// Saves (or overwrites a sound with the same name).
    @discardableResult
    func save(_ doc: SoundDoc) throws -> SavedSound {
        let url = folder.appendingPathComponent(Self.fileName(for: doc.name))
        try doc.json.write(to: url, atomically: true, encoding: .utf8)
        reload()
        return sounds.first(where: { $0.url == url }) ?? SavedSound(url: url, name: doc.name, category: doc.category)
    }

    enum ImportError: LocalizedError {
        case notASound
        var errorDescription: String? { "That file isn't a Soul Synth sound." }
    }

    /// Imports a .soulsynth file (from Files, AirDrop, Mail, Messages…). Validated before copying.
    @discardableResult
    func importFile(at url: URL) throws -> SavedSound {
        let scoped = url.startAccessingSecurityScopedResource()
        defer { if scoped { url.stopAccessingSecurityScopedResource() } }
        let json = try String(contentsOf: url, encoding: .utf8)
        guard let h = synth_sound_create_json(json) else { throw ImportError.notASound }
        let name = String(cString: synth_sound_name(h))
        synth_sound_destroy(h)
        var dest = folder.appendingPathComponent(Self.fileName(for: name))
        var n = 2
        while FileManager.default.fileExists(atPath: dest.path) {
            if (try? String(contentsOf: dest, encoding: .utf8)) == json { break }  // same sound already here
            dest = folder.appendingPathComponent(Self.fileName(for: "\(name) \(n)")); n += 1
        }
        try json.write(to: dest, atomically: true, encoding: .utf8)
        reload()
        return sounds.first(where: { $0.url == dest }) ?? SavedSound(url: dest, name: name, category: "My Sounds")
    }

    func delete(_ sound: SavedSound) {
        try? FileManager.default.removeItem(at: sound.url)
        reload()
    }

    static func fileName(for name: String) -> String {
        let bad = CharacterSet(charactersIn: "/\\:?%*|\"<>").union(.newlines)
        let clean = name.components(separatedBy: bad).joined(separator: "-").trimmingCharacters(in: .whitespaces)
        return (clean.isEmpty ? "Sound" : clean) + ".soulsynth"
    }
}
