import SwiftUI

/// Soul Tune's Mac app. Apple only installs Audio Unit v3 plug-ins from inside an app, so
/// this small app carries the plug-in: open it once and Soul Tune appears in Logic Pro,
/// MainStage and GarageBand. You don't need to keep it open.
@main
struct SoulTuneApp: App {
    var body: some Scene {
        WindowGroup("Soul Tune") {
            InstallView()
        }
        .windowResizability(.contentSize)
    }
}

struct InstallView: View {
    private let accent = Color(red: 1.0, green: 0.62, blue: 0.2)

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text("SOUL TUNE")
                .font(.system(size: 28, weight: .heavy, design: .rounded))
                .foregroundStyle(accent)
            Text("Pitch correction plug-in is installed.")
                .font(.headline)
            VStack(alignment: .leading, spacing: 6) {
                Text("1. Open Logic Pro, MainStage or GarageBand.")
                Text("2. On a vocal track, click an empty Audio FX slot.")
                Text("3. Choose Audio Units › Soul Audio › Soul Tune.")
            }
            Text("For MIDI target notes, load Soul Tune (MIDI) from the instrument slot under AU MIDI-controlled Effects.")
                .font(.callout)
                .foregroundStyle(.secondary)
                .fixedSize(horizontal: false, vertical: true)
            Text("If it doesn't show up, open Logic Pro › Settings › Plug-in Manager and click Reset & Rescan Selection. You can quit this app; the plug-in stays installed.")
                .font(.callout)
                .foregroundStyle(.secondary)
                .fixedSize(horizontal: false, vertical: true)
        }
        .padding(28)
        .frame(width: 460)
        .preferredColorScheme(.dark)
    }
}
