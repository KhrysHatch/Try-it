import SwiftUI
import UniformTypeIdentifiers

/// Full sound editor. Every control is generated from the engine's parameter table
/// (the same table that defines the .soulsynth file), and edits are heard live
/// while you play.
struct SoundEditorView: View {
    @EnvironmentObject var model: SynthModel
    @EnvironmentObject var library: SoundLibrary
    @Environment(\.dismiss) private var dismiss
    @StateObject private var doc: SoundDoc
    let layer: Int
    let original: LayerState

    @State private var saved: SavedSound?
    @State private var message: String?

    init(layer: Int, doc: SoundDoc, original: LayerState) {
        self.layer = layer
        self.original = original
        _doc = StateObject(wrappedValue: doc)
    }

    private struct ParamGroup: Identifiable { let id: String; let params: [ParamInfo] }

    private var groups: [ParamGroup] {
        let mask = doc.engineMask
        var order: [String] = []
        var byGroup: [String: [ParamInfo]] = [:]
        for p in ParamInfo.all where p.engines & mask != 0 {
            if byGroup[p.group] == nil { order.append(p.group) }
            byGroup[p.group, default: []].append(p)
        }
        return order.map { ParamGroup(id: $0, params: byGroup[$0] ?? []) }
    }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    TextField("Name", text: Binding(get: { doc.name }, set: { doc.name = $0; changed() }))
                        .font(.headline)
                    Picker("Category", selection: Binding(get: { doc.category }, set: { doc.category = $0; changed() })) {
                        ForEach(categoryOptions, id: \.self) { Text($0).tag($0) }
                    }
                    if let saved {
                        ShareLink(item: saved.url) {
                            Label("Share “\(saved.name)” (AirDrop, Files, Messages…)", systemImage: "square.and.arrow.up")
                        }
                    }
                } footer: {
                    Text("Changes play live on layer \(layer + 1). Save to keep the sound in My Sounds — it opens on iPad, iPhone, Mac, and inside GarageBand, Logic and MainStage.")
                }
                ForEach(groups) { g in
                    Section(g.id) {
                        ForEach(g.params) { p in
                            ParamRow(param: p, doc: doc, onChange: changed)
                        }
                    }
                }
            }
            .navigationTitle("Edit Sound")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Revert") { model.revert(layer: layer, to: original); dismiss() }
                }
                ToolbarItem(placement: .primaryAction) {
                    Button("Save to My Sounds") { save() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") { dismiss() }
                }
            }
            .alert(message ?? "", isPresented: Binding(get: { message != nil }, set: { if !$0 { message = nil } })) {
                Button("OK", role: .cancel) {}
            }
        }
    }

    private var categoryOptions: [String] {
        var c = SynthModel.soundCategories
        if !c.contains(doc.category) { c.append(doc.category) }
        return c
    }

    private func changed() {
        model.applyEdit(doc, to: layer)
    }

    private func save() {
        // Don't let an edited factory sound masquerade under the factory name.
        if model.presets.contains(where: { $0.name == doc.name }) {
            doc.name = doc.name + " Custom"
            changed()
        }
        do {
            saved = try library.save(doc)
            message = "Saved “\(doc.name)” to My Sounds."
        } catch {
            message = "Couldn't save: \(error.localizedDescription)"
        }
    }
}

/// One parameter control, chosen by the parameter's kind.
struct ParamRow: View {
    let param: ParamInfo
    @ObservedObject var doc: SoundDoc
    let onChange: () -> Void

    var body: some View {
        switch param.kind {
        case .bool:
            Toggle(param.label, isOn: Binding(get: { doc.value(param.id) > 0.5 },
                                              set: { doc.set(param.id, $0 ? 1 : 0); onChange() }))
        case .choice:
            Picker(param.label, selection: Binding(get: { Int(doc.value(param.id).rounded()) },
                                                   set: { doc.set(param.id, Float($0)); onChange() })) {
                ForEach(param.options.indices, id: \.self) { i in Text(param.options[i]).tag(i) }
            }
        case .int:
            Stepper("\(param.label): \(Int(doc.value(param.id).rounded()))",
                    value: Binding(get: { Int(doc.value(param.id).rounded()) },
                                   set: { doc.set(param.id, Float($0)); onChange() }),
                    in: Int(param.min)...Int(param.max))
        case .float:
            VStack(alignment: .leading, spacing: 2) {
                HStack {
                    Text(param.label).font(.subheadline)
                    Spacer()
                    Text(formatted(doc.value(param.id))).font(.caption.monospacedDigit()).foregroundStyle(.secondary)
                }
                Slider(value: Binding(get: { position(doc.value(param.id)) },
                                      set: { doc.set(param.id, value(at: $0)); onChange() }),
                       in: 0...1)
            }
        }
    }

    // Log-scaled parameters (cutoff, times, rates, ratios) get musical slider travel.
    private func position(_ v: Float) -> Float {
        guard param.max > param.min else { return 0 }
        if param.logScale && param.min > 0 {
            return log(max(v, param.min) / param.min) / log(param.max / param.min)
        }
        return (v - param.min) / (param.max - param.min)
    }

    private func value(at t: Float) -> Float {
        if param.logScale && param.min > 0 { return param.min * pow(param.max / param.min, t) }
        return param.min + t * (param.max - param.min)
    }

    private func formatted(_ v: Float) -> String {
        let span = param.max - param.min
        if param.logScale { return String(format: v >= 100 ? "%.0f" : (v >= 1 ? "%.2f" : "%.3f"), v) }
        if span >= 100 { return String(format: "%.0f", v) }
        if span >= 10 { return String(format: "%.1f", v) }
        return String(format: "%.2f", v)
    }
}

/// "My Sounds": load, share, import and delete saved sounds.
struct LibraryView: View {
    @EnvironmentObject var model: SynthModel
    @EnvironmentObject var library: SoundLibrary
    @Environment(\.dismiss) private var dismiss
    @State private var importing = false
    @State private var message: String?

    var body: some View {
        NavigationStack {
            List {
                if library.sounds.isEmpty {
                    Text("No saved sounds yet. Edit a layer's sound (the waveform button) and tap “Save to My Sounds”, or import a .soulsynth file someone shared with you.")
                        .foregroundStyle(.secondary)
                }
                ForEach(library.sounds) { s in
                    HStack {
                        VStack(alignment: .leading) {
                            Text(s.name).font(.headline)
                            Text(s.category).font(.caption).foregroundStyle(.secondary)
                        }
                        Spacer()
                        Menu {
                            ForEach(0..<4, id: \.self) { i in
                                Button("Load into Layer \(i + 1)") { model.choose(saved: s, for: i) }
                            }
                        } label: { Image(systemName: "square.and.arrow.down.on.square") }
                        .accessibilityLabel("Load \(s.name)")
                        ShareLink(item: s.url) { Image(systemName: "square.and.arrow.up") }
                            .accessibilityLabel("Share \(s.name)")
                    }
                    .buttonStyle(.borderless)
                }
                .onDelete { idx in idx.map { library.sounds[$0] }.forEach(library.delete) }
            }
            .navigationTitle("My Sounds")
            .toolbar {
                ToolbarItem(placement: .primaryAction) {
                    Button { importing = true } label: { Label("Import", systemImage: "square.and.arrow.down") }
                }
                ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } }
            }
            .fileImporter(isPresented: $importing, allowedContentTypes: [.soulSynthSound, .json]) { result in
                switch result {
                case .success(let url):
                    do { let s = try library.importFile(at: url); message = "Imported “\(s.name)”." }
                    catch { message = error.localizedDescription }
                case .failure(let error):
                    message = error.localizedDescription
                }
            }
            .alert(message ?? "", isPresented: Binding(get: { message != nil }, set: { if !$0 { message = nil } })) {
                Button("OK", role: .cancel) {}
            }
        }
    }
}
