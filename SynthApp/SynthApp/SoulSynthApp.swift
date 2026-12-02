import SwiftUI

@main
struct SoulSynthApp: App {
    @StateObject private var app = AppContainer()

    var body: some Scene {
        WindowGroup {
            ContentView()
                .environmentObject(app.model)
                .environmentObject(app.model.library)
                .environmentObject(app.midi)
                .preferredColorScheme(.dark)
                // A .soulsynth file opened from Files, AirDrop, Mail or Messages.
                .onOpenURL { url in app.open(url) }
                .alert(app.message ?? "", isPresented: Binding(get: { app.message != nil },
                                                               set: { if !$0 { app.message = nil } })) {
                    Button("OK", role: .cancel) {}
                }
        }
    }
}

/// Owns the stand-alone app's audio output and MIDI input.
@MainActor
final class AppContainer: ObservableObject {
    let audio = AudioEngine()
    let model: SynthModel
    let midi: MIDIManager
    @Published var message: String?

    init() {
        model = SynthModel(synth: audio.synth, store: UserDefaultsLayerStore())
        midi = MIDIManager(synth: audio.synth)
        midi.onNote = { [weak model] note in model?.lastNote = note }
    }

    func open(_ url: URL) {
        do {
            let sound = try model.library.importFile(at: url)
            model.choose(saved: sound, for: 0)
            message = "Added “\(sound.name)” to My Sounds and loaded it on Layer 1."
        } catch {
            message = error.localizedDescription
        }
    }
}
