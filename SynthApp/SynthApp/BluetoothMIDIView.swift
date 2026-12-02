import CoreAudioKit
import SwiftUI

/// Apple's built-in Bluetooth LE MIDI pairing screen. Once a wireless keyboard is
/// connected here, it shows up as a normal MIDI source and the app picks it up
/// automatically.
struct BluetoothMIDIView: View {
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            Group {
                if ProcessInfo.processInfo.isiOSAppOnMac {
                    // The iOS Bluetooth pairing panel isn't available when running on a Mac.
                    Text("On a Mac, pair Bluetooth MIDI keyboards in Audio MIDI Setup (Window ▸ Show MIDI Studio ▸ Configure Bluetooth). They then appear here automatically.")
                        .padding()
                } else {
                    BTMIDIController()
                }
            }
                .navigationTitle("Bluetooth MIDI")
                .navigationBarTitleDisplayMode(.inline)
                .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
        }
    }
}

private struct BTMIDIController: UIViewControllerRepresentable {
    func makeUIViewController(context: Context) -> CABTMIDICentralViewController {
        CABTMIDICentralViewController()
    }
    func updateUIViewController(_ uiViewController: CABTMIDICentralViewController, context: Context) {}
}
