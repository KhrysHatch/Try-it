import AVFoundation
#if canImport(CoreAudio)
import CoreAudio  // UnsafeMutableAudioBufferListPointer + device selection on Mac Catalyst
#endif

struct AudioOutputDevice: Identifiable, Hashable {
    let id: UInt32
    let name: String
    let channels: Int
}

/// Owns the C++ synth engine and feeds it to the hardware through an AVAudioSourceNode
/// connected straight to the output, with as many channels as the interface has (up to
/// 8), so layers can be sent to separate outputs. The render block calls straight into
/// C — no Swift allocation or locking on the audio thread.
final class AudioEngine: ObservableObject {
    private(set) var synth: OpaquePointer?

    /// Output channels in use (2 = stereo; 4/6/8 on multi-output interfaces).
    @Published private(set) var outputChannels = 2
    @Published private(set) var outputName = "Speakers"
    @Published private(set) var bufferFrames: Int
    /// Mac only: the selectable output devices.
    @Published private(set) var devices: [AudioOutputDevice] = []
    @Published private(set) var selectedDeviceName: String?

    static let bufferChoices = [64, 128, 256, 512, 1024]

    private let engine = AVAudioEngine()
    private var sourceNode: AVAudioSourceNode?
    private var sampleRate: Double = 48_000
    private var observers: [NSObjectProtocol] = []
    private let channelPointers = UnsafeMutablePointer<UnsafeMutablePointer<Float>?>.allocate(capacity: 8)
    private let bufferKey = "SoulSynth.audio.bufferFrames"
    private let deviceKey = "SoulSynth.audio.outputDevice"

    init() {
        let saved = UserDefaults.standard.integer(forKey: bufferKey)
        bufferFrames = AudioEngine.bufferChoices.contains(saved) ? saved : 128
        channelPointers.initialize(repeating: nil, count: 8)
        configureSession()
        sampleRate = AVAudioSession.sharedInstance().sampleRate
        if sampleRate <= 0 { sampleRate = 48_000 }
        synth = synth_create(sampleRate)
        #if targetEnvironment(macCatalyst)
        devices = AudioEngine.macOutputDevices()
        if let name = UserDefaults.standard.string(forKey: deviceKey),
           let dev = devices.first(where: { $0.name == name }) {
            setMacDevice(dev.id)
            selectedDeviceName = name
        }
        #endif
        rebuildGraph()
        start()

        let nc = NotificationCenter.default
        observers.append(nc.addObserver(forName: AVAudioSession.interruptionNotification, object: nil, queue: .main) { [weak self] note in
            self?.handleInterruption(note)
        })
        observers.append(nc.addObserver(forName: AVAudioSession.mediaServicesWereResetNotification, object: nil, queue: .main) { [weak self] _ in
            self?.configureSession()
            self?.rebuildGraph()
            self?.start()
        })
        // Route / device changed (headphones, interface plugged in…): rebuild for the
        // new hardware, which may have a different channel count or sample rate.
        observers.append(nc.addObserver(forName: .AVAudioEngineConfigurationChange, object: engine, queue: .main) { [weak self] _ in
            self?.rebuildGraph()
            self?.start()
        })
    }

    deinit {
        observers.forEach { NotificationCenter.default.removeObserver($0) }
        engine.stop()
        if let s = synth { synth_destroy(s) }
        channelPointers.deallocate()
    }

    private func configureSession() {
        let session = AVAudioSession.sharedInstance()
        do {
            // .playback keeps sounding with the ring/silent switch on; mixWithOthers lets
            // you play along with a track from another app.
            try session.setCategory(.playback, mode: .default, options: [.mixWithOthers])
            try session.setPreferredSampleRate(48_000)
            try session.setPreferredIOBufferDuration(Double(bufferFrames) / 48_000.0)
            try session.setActive(true)
            // Multi-output interfaces: ask for every output channel (up to 8).
            let maxCh = session.maximumOutputNumberOfChannels
            if maxCh > 2 { try? session.setPreferredOutputNumberOfChannels(min(maxCh, 8)) }
        } catch {
            print("Audio session error: \(error)")
        }
    }

    /// Smaller = lower latency (more CPU). 128 frames ≈ 2.7 ms at 48 kHz.
    func setBufferFrames(_ frames: Int) {
        bufferFrames = frames
        UserDefaults.standard.set(frames, forKey: bufferKey)
        try? AVAudioSession.sharedInstance().setPreferredIOBufferDuration(Double(frames) / max(sampleRate, 1))
        #if targetEnvironment(macCatalyst)
        if let au = engine.outputNode.audioUnit {
            var f = UInt32(frames)
            AudioUnitSetProperty(au, kAudioDevicePropertyBufferFrameSize, kAudioUnitScope_Global, 0, &f, UInt32(MemoryLayout<UInt32>.size))
        }
        #endif
    }

    private func rebuildGraph() {
        engine.stop()
        if let old = sourceNode {
            engine.disconnectNodeOutput(old)
            engine.detach(old)
            sourceNode = nil
        }
        let hw = engine.outputNode.outputFormat(forBus: 0)
        let channels = max(2, min(Int(hw.channelCount), 8))
        if hw.sampleRate > 0 && hw.sampleRate != sampleRate {
            sampleRate = hw.sampleRate
            if let s = synth { synth_set_sample_rate(s, sampleRate) }  // engine is stopped: safe
        }
        let format: AVAudioFormat?
        if channels == 2 {
            format = AVAudioFormat(standardFormatWithSampleRate: sampleRate, channels: 2)
        } else {
            let layout = AVAudioChannelLayout(layoutTag: kAudioChannelLayoutTag_DiscreteInOrder | UInt32(channels))
            format = layout.map { AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: sampleRate, interleaved: false, channelLayout: $0) }
        }
        guard let format else { return }

        let synthPtr = synth
        let ptrs = channelPointers
        let node = AVAudioSourceNode(format: format) { _, _, frameCount, audioBufferList -> OSStatus in
            let buffers = UnsafeMutableAudioBufferListPointer(audioBufferList)
            let n = min(buffers.count, 8)
            guard n >= 2 else { return noErr }
            for i in 0..<n { ptrs[i] = buffers[i].mData?.assumingMemoryBound(to: Float.self) }
            for i in 0..<n where ptrs[i] == nil { return noErr }
            synth_render_multi(synthPtr, ptrs, Int32(n), Int32(frameCount))
            return noErr
        }
        sourceNode = node
        engine.attach(node)
        engine.connect(node, to: engine.outputNode, format: format)

        outputChannels = channels
        let route = AVAudioSession.sharedInstance().currentRoute.outputs.first?.portName
        outputName = selectedDeviceName ?? route ?? "Speakers"
    }

    func start() {
        guard !engine.isRunning else { return }
        do {
            engine.prepare()
            try engine.start()
        } catch {
            print("Audio engine start error: \(error)")
        }
    }

    private func handleInterruption(_ note: Notification) {
        guard let info = note.userInfo,
              let raw = info[AVAudioSessionInterruptionTypeKey] as? UInt,
              let type = AVAudioSession.InterruptionType(rawValue: raw) else { return }
        if type == .began {
            if let s = synth { synth_all_notes_off(s) }
        } else {
            try? AVAudioSession.sharedInstance().setActive(true)
            start()
        }
    }

    // MARK: - Mac output device selection

    #if targetEnvironment(macCatalyst)
    func selectMacDevice(_ device: AudioOutputDevice) {
        if let s = synth { synth_all_notes_off(s) }
        setMacDevice(device.id)
        selectedDeviceName = device.name
        UserDefaults.standard.set(device.name, forKey: deviceKey)
        rebuildGraph()
        start()
    }

    func refreshMacDevices() { devices = AudioEngine.macOutputDevices() }

    private func setMacDevice(_ id: UInt32) {
        engine.stop()
        guard let au = engine.outputNode.audioUnit else { return }
        var dev = AudioDeviceID(id)
        AudioUnitSetProperty(au, kAudioOutputUnitProperty_CurrentDevice, kAudioUnitScope_Global, 0,
                             &dev, UInt32(MemoryLayout<AudioDeviceID>.size))
    }

    static func macOutputDevices() -> [AudioOutputDevice] {
        var addr = AudioObjectPropertyAddress(mSelector: kAudioHardwarePropertyDevices,
                                              mScope: kAudioObjectPropertyScopeGlobal,
                                              mElement: kAudioObjectPropertyElementMain)
        var size: UInt32 = 0
        let system = AudioObjectID(kAudioObjectSystemObject)
        guard AudioObjectGetPropertyDataSize(system, &addr, 0, nil, &size) == noErr, size > 0 else { return [] }
        var ids = [AudioDeviceID](repeating: 0, count: Int(size) / MemoryLayout<AudioDeviceID>.size)
        guard AudioObjectGetPropertyData(system, &addr, 0, nil, &size, &ids) == noErr else { return [] }
        return ids.compactMap { id -> AudioOutputDevice? in
            let ch = outputChannelCount(id)
            guard ch > 0 else { return nil }  // input-only device
            return AudioOutputDevice(id: id, name: deviceName(id), channels: ch)
        }
    }

    private static func outputChannelCount(_ id: AudioDeviceID) -> Int {
        var addr = AudioObjectPropertyAddress(mSelector: kAudioDevicePropertyStreamConfiguration,
                                              mScope: kAudioDevicePropertyScopeOutput,
                                              mElement: kAudioObjectPropertyElementMain)
        var size: UInt32 = 0
        guard AudioObjectGetPropertyDataSize(id, &addr, 0, nil, &size) == noErr, size > 0 else { return 0 }
        let raw = UnsafeMutableRawPointer.allocate(byteCount: Int(size), alignment: 16)
        defer { raw.deallocate() }
        guard AudioObjectGetPropertyData(id, &addr, 0, nil, &size, raw) == noErr else { return 0 }
        let list = UnsafeMutableAudioBufferListPointer(raw.assumingMemoryBound(to: AudioBufferList.self))
        return list.reduce(0) { $0 + Int($1.mNumberChannels) }
    }

    private static func deviceName(_ id: AudioDeviceID) -> String {
        var addr = AudioObjectPropertyAddress(mSelector: kAudioObjectPropertyName,
                                              mScope: kAudioObjectPropertyScopeGlobal,
                                              mElement: kAudioObjectPropertyElementMain)
        var name: Unmanaged<CFString>?
        var size = UInt32(MemoryLayout<Unmanaged<CFString>?>.size)
        guard AudioObjectGetPropertyData(id, &addr, 0, nil, &size, &name) == noErr, let n = name else { return "Audio device" }
        return n.takeRetainedValue() as String
    }
    #endif
}
