import CoreAudioKit
import SwiftUI

/// Apple's built-in Bluetooth LE MIDI pairing screen. Once a wireless keyboard is
/// connected here, it shows up as a normal MIDI source and the app picks it up
/// automatically.
struct BluetoothMIDIView: View {
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            BTMIDIController()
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
