import CoreAudioKit
import SwiftUI

/// Apple's built-in Bluetooth LE MIDI pairing screen. Once a wireless keyboard is
/// connected here, it shows up as a normal MIDI source and the app picks it up
/// automatically. On a Mac, pairing is done in Audio MIDI Setup instead.
struct BluetoothMIDIView: View {
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            content
                .navigationTitle("Bluetooth MIDI")
                .navigationBarTitleDisplayMode(.inline)
                .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
        }
    }

    @ViewBuilder
    private var content: some View {
        #if targetEnvironment(macCatalyst)
        macInstructions
        #else
        if ProcessInfo.processInfo.isiOSAppOnMac {
            macInstructions
        } else {
            BTMIDIController()
        }
        #endif
    }

    private var macInstructions: some View {
        Text("On a Mac, pair Bluetooth MIDI keyboards in Audio MIDI Setup (Window ▸ Show MIDI Studio ▸ Bluetooth). USB keyboards work as soon as they're plugged in. Both then appear in Soul Synth automatically.")
            .padding()
    }
}

#if !targetEnvironment(macCatalyst)
private struct BTMIDIController: UIViewControllerRepresentable {
    func makeUIViewController(context: Context) -> CABTMIDICentralViewController {
        CABTMIDICentralViewController()
    }
    func updateUIViewController(_ uiViewController: CABTMIDICentralViewController, context: Context) {}
}
#endif
