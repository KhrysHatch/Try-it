import CoreMIDI
import Foundation

/// Listens to MIDI sources on the device — USB keyboards, Bluetooth LE MIDI, network
/// sessions and other apps — and forwards channel messages straight into the synth
/// engine on CoreMIDI's thread, tagged with the device they came from so each layer
/// can listen to a specific device. Devices can be switched off individually, and
/// control changes are reported for MIDI learn.
final class MIDIManager: ObservableObject {
    @Published private(set) var devices: [MIDIDeviceInfo] = []
    /// Last note-on number seen (for "learn split point"). Updated on the main thread.
    @Published private(set) var lastNote: Int = -1
    /// Called on the main thread for every note-on (used for "learn split point").
    var onNote: (@MainActor (Int) -> Void)?
    /// Called on the main thread for every control change: (device id, channel 1-16, controller, value).
    var onControl: (@MainActor (Int32, Int, Int, Int) -> Void)?
    /// Called on the main thread when the device list changes.
    var onDevicesChanged: (@MainActor ([MIDIDeviceInfo]) -> Void)?

    var deviceNames: [String] { devices.filter(\.enabled).map(\.name) }

    private var client = MIDIClientRef()
    private var inputPort = MIDIPortRef()
    private var connected: [MIDIEndpointRef] = []
    private let synth: OpaquePointer?
    private let disabledKey = "SoulSynth.midi.disabledDevices"
    private var disabled: Set<Int32> {
        get { Set((UserDefaults.standard.array(forKey: disabledKey) as? [Int] ?? []).map { Int32(truncatingIfNeeded: $0) }) }
        set { UserDefaults.standard.set(newValue.map { Int($0) }, forKey: disabledKey) }
    }

    init(synth: OpaquePointer?) {
        self.synth = synth

        let status = MIDIClientCreateWithBlock("SoulSynth" as CFString, &client) { [weak self] notification in
            if notification.pointee.messageID == .msgSetupChanged {
                DispatchQueue.main.async { self?.connectAllSources() }
            }
        }
        guard status == noErr else { print("MIDI client error \(status)"); return }

        let synthPtr = synth
        MIDIInputPortCreateWithProtocol(client, "SoulSynth Input" as CFString, ._1_0, &inputPort) { [weak self] eventList, refCon in
            // Each source is connected with its unique id as the connection refCon.
            let source = Int32(truncatingIfNeeded: Int(bitPattern: refCon))
            MIDIManager.dispatch(eventList, source: source, to: synthPtr,
                                 noteSeen: { note in
                                     Task { @MainActor in self?.lastNote = note; self?.onNote?(note) }
                                 },
                                 controlSeen: { ch, cc, value in
                                     Task { @MainActor in self?.onControl?(source, ch, cc, value) }
                                 })
        }
        connectAllSources()
    }

    deinit {
        MIDIPortDispose(inputPort)
        MIDIClientDispose(client)
    }

    func setEnabled(_ enabled: Bool, device id: Int32) {
        var d = disabled
        if enabled { d.remove(id) } else { d.insert(id) }
        disabled = d
        connectAllSources()
    }

    func connectAllSources() {
        for src in connected { MIDIPortDisconnectSource(inputPort, src) }
        connected.removeAll()
        let off = disabled
        var list: [MIDIDeviceInfo] = []
        let count = MIDIGetNumberOfSources()
        for i in 0..<count {
            let src = MIDIGetSource(i)
            guard src != 0 else { continue }
            var uid: Int32 = 0
            MIDIObjectGetIntegerProperty(src, kMIDIPropertyUniqueID, &uid)
            if uid == 0 { uid = Int32(truncatingIfNeeded: Int(i) + 1) }  // never 0: 0 means "any device"
            let info = MIDIDeviceInfo(id: uid, name: MIDIManager.displayName(of: src), enabled: !off.contains(uid))
            list.append(info)
            if info.enabled {
                let refCon = UnsafeMutableRawPointer(bitPattern: Int(uid))
                if MIDIPortConnectSource(inputPort, src, refCon) == noErr { connected.append(src) }
            }
        }
        devices = list
        let callback = onDevicesChanged
        Task { @MainActor in callback?(list) }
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
    private static func dispatch(_ list: UnsafePointer<MIDIEventList>, source: Int32, to synth: OpaquePointer?,
                                 noteSeen: (Int) -> Void, controlSeen: (Int, Int, Int) -> Void) {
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
                    synth_midi_from(synth, source, status, d1, d2)
                    switch status & 0xF0 {
                    case 0x90 where d2 > 0: noteSeen(Int(d1))
                    case 0xB0: controlSeen(Int(status & 0x0F) + 1, Int(d1), Int(d2))
                    default: break
                    }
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
