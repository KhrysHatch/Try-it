import SwiftUI

@main
struct SoulSynthApp: App {
    @StateObject private var model = SynthModel()

    var body: some Scene {
        WindowGroup {
            ContentView()
                .environmentObject(model)
                .environmentObject(model.midi)
                .preferredColorScheme(.dark)
        }
    }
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
