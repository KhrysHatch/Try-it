import CoreMIDI
import Foundation

/// Listens to every MIDI source on the device — USB keyboards (through the camera
/// adapter / USB-C), Bluetooth LE MIDI, network sessions and other apps — and
/// forwards channel messages straight into the synth engine on CoreMIDI's thread.
final class MIDIManager: ObservableObject {
    @Published private(set) var deviceNames: [String] = []
    /// Last note-on number seen (for "learn split point"). Updated on the main thread.
    @Published private(set) var lastNote: Int = -1
    /// Called on the main thread for every note-on (used for "learn split point").
    var onNote: (@MainActor (Int) -> Void)?

    private var client = MIDIClientRef()
    private var inputPort = MIDIPortRef()
    private var connected: [MIDIEndpointRef] = []
    private let synth: OpaquePointer?

    init(synth: OpaquePointer?) {
        self.synth = synth

        let status = MIDIClientCreateWithBlock("SoulSynth" as CFString, &client) { [weak self] notification in
            if notification.pointee.messageID == .msgSetupChanged {
                DispatchQueue.main.async { self?.connectAllSources() }
            }
        }
        guard status == noErr else { print("MIDI client error \(status)"); return }

        let synthPtr = synth
        MIDIInputPortCreateWithProtocol(client, "SoulSynth Input" as CFString, ._1_0, &inputPort) { [weak self] eventList, _ in
            MIDIManager.dispatch(eventList, to: synthPtr) { note in
                Task { @MainActor in self?.lastNote = note; self?.onNote?(note) }
            }
        }
        connectAllSources()
    }

    deinit {
        MIDIPortDispose(inputPort)
        MIDIClientDispose(client)
    }

    func connectAllSources() {
        for src in connected { MIDIPortDisconnectSource(inputPort, src) }
        connected.removeAll()
        var names: [String] = []
        let count = MIDIGetNumberOfSources()
        for i in 0..<count {
            let src = MIDIGetSource(i)
            guard src != 0 else { continue }
            if MIDIPortConnectSource(inputPort, src, nil) == noErr {
                connected.append(src)
                names.append(MIDIManager.displayName(of: src))
            }
        }
        deviceNames = names
    }

    private static func displayName(of endpoint: MIDIEndpointRef) -> String {
        var cfName: Unmanaged<CFString>?
        if MIDIObjectGetStringProperty(endpoint, kMIDIPropertyDisplayName, &cfName) == noErr, let name = cfName?.takeRetainedValue() {
            return name as String
        }
        return "MIDI Device"
    }

    /// Parses Universal MIDI Packets. With the 1.0 protocol requested, channel voice
    /// messages arrive as message type 0x2 (one 32-bit word each).
    private static func dispatch(_ list: UnsafePointer<MIDIEventList>, to synth: OpaquePointer?, noteSeen: (Int) -> Void) {
        guard let synth else { return }
        let wordsOffset = MemoryLayout<MIDIEventPacket>.offset(of: \MIDIEventPacket.words) ?? 12
        for packet in list.unsafeSequence() {
            let wordCount = Int(packet.pointee.wordCount)
            let words = UnsafeRawPointer(packet).advanced(by: wordsOffset).assumingMemoryBound(to: UInt32.self)
            var i = 0
            while i < wordCount {
                let w = words[i]
                let type = Int(w >> 28)
                if type == 0x2 {
                    let status = UInt8((w >> 16) & 0xFF)
                    let d1 = UInt8((w >> 8) & 0x7F)
                    let d2 = UInt8(w & 0x7F)
                    synth_midi(synth, status, d1, d2)
                    if status & 0xF0 == 0x90 && d2 > 0 { noteSeen(Int(d1)) }
                }
                // advance by the size of this UMP message type
                switch type {
                case 0x0, 0x1, 0x2, 0x6, 0x7: i += 1
                case 0x3, 0x4, 0x8, 0x9, 0xA: i += 2
                case 0xB, 0xC: i += 3
                default: i += 4
                }
            }
        }
    }
}
