import AVFoundation
import AudioToolbox
#if canImport(CoreAudio)
import CoreAudio  // UnsafeMutableAudioBufferListPointer on Mac Catalyst
#endif

/// Soul Synth as an Audio Unit v3 instrument (GarageBand, Logic Pro, MainStage, AUM…).
/// The host feeds MIDI through the render call; the 4-layer setup, including any
/// custom sounds, is saved inside the host's song/project via `fullState`.
public final class SoulSynthAudioUnit: AUAudioUnit, LayerStore {
    let synth: OpaquePointer

    private var outBus: AUAudioUnitBus!
    private var outBusses: AUAudioUnitBusArray!
    private let scratch = ScratchBuffers()

    private let stateLock = NSLock()
    private var layers: [LayerState]

    /// Called on the main thread when the host restores a song (UI refresh).
    var onStateRestored: (([LayerState]) -> Void)?

    private static let stateKey = "soulsynth.layers"

    public override init(componentDescription: AudioComponentDescription,
                         options: AudioComponentInstantiationOptions = []) throws {
        guard let s = synth_create(48_000) else {
            throw NSError(domain: NSOSStatusErrorDomain, code: Int(kAudioUnitErr_FailedInitialization))
        }
        synth = s
        layers = EngineBridge.defaultLayers()
        try super.init(componentDescription: componentDescription, options: options)

        guard let format = AVAudioFormat(standardFormatWithSampleRate: 48_000, channels: 2) else {
            throw NSError(domain: NSOSStatusErrorDomain, code: Int(kAudioUnitErr_FormatNotSupported))
        }
        outBus = try AUAudioUnitBus(format: format)
        outBus.maximumChannelCount = 2
        outBusses = AUAudioUnitBusArray(audioUnit: self, busType: .output, busses: [outBus])
        maximumFramesToRender = 4096

        for l in layers { EngineBridge.push(l, to: synth) }
    }

    deinit {
        synth_destroy(synth)
    }

    // MARK: busses & render resources

    public override var outputBusses: AUAudioUnitBusArray { outBusses }

    public override var channelCapabilities: [NSNumber]? { [0, 2] }  // no input, stereo out

    /// Hosts (and auval) ask before changing the output format: any sample rate is fine,
    /// as long as it's stereo, non-interleaved 32-bit float (what the engine renders).
    public override func shouldChange(to format: AVAudioFormat, for bus: AUAudioUnitBus) -> Bool {
        format.channelCount == 2 && format.commonFormat == .pcmFormatFloat32 && !format.isInterleaved
    }

    public override func allocateRenderResources() throws {
        try super.allocateRenderResources()
        guard outBus.format.channelCount == 2 else {
            throw NSError(domain: NSOSStatusErrorDomain, code: Int(kAudioUnitErr_FormatNotSupported))
        }
        synth_set_sample_rate(synth, outBus.format.sampleRate)
        scratch.ensure(capacity: Int(maximumFramesToRender))
    }

    public override func deallocateRenderResources() {
        super.deallocateRenderResources()
    }

    // MARK: render

    public override var internalRenderBlock: AUInternalRenderBlock {
        let synth = self.synth
        let scratch = self.scratch
        return { _, timestamp, frameCount, _, outputData, eventsHead, _ in
            let buffers = UnsafeMutableAudioBufferListPointer(outputData)
            guard buffers.count >= 2 else { return kAudioUnitErr_FormatNotSupported }
            let n = Int(frameCount)
            guard n <= scratch.capacity else { return kAudioUnitErr_TooManyFramesToProcess }
            // Hosts may pass nil buffers and expect us to supply our own.
            if buffers[0].mData == nil { buffers[0].mData = UnsafeMutableRawPointer(scratch.left) }
            if buffers[1].mData == nil { buffers[1].mData = UnsafeMutableRawPointer(scratch.right) }
            buffers[0].mDataByteSize = UInt32(n * MemoryLayout<Float>.size)
            buffers[1].mDataByteSize = UInt32(n * MemoryLayout<Float>.size)
            guard let l = buffers[0].mData?.assumingMemoryBound(to: Float.self),
                  let r = buffers[1].mData?.assumingMemoryBound(to: Float.self) else { return noErr }

            // Render in segments between MIDI events so notes land on the exact sample.
            let start = AUEventSampleTime(timestamp.pointee.mSampleTime)
            var event = eventsHead
            var done = 0
            while done < n {
                while let e = event {
                    let offset = Int(max(0, e.pointee.head.eventSampleTime - start))
                    if offset > done { break }
                    if e.pointee.head.eventType == .MIDI {
                        let m = e.pointee.MIDI
                        synth_midi(synth, m.data.0, m.data.1, m.data.2)
                    }
                    event = e.pointee.head.next.map { UnsafePointer($0) }
                }
                var end = n
                if let e = event {
                    end = min(n, max(done + 1, Int(e.pointee.head.eventSampleTime - start)))
                }
                synth_render(synth, l + done, r + done, Int32(end - done))
                done = end
            }
            return noErr
        }
    }

    // MARK: state (saved in the host's song)

    func loadLayers() -> [LayerState]? {
        stateLock.lock(); defer { stateLock.unlock() }
        return layers
    }

    func saveLayers(_ newLayers: [LayerState]) {
        stateLock.lock(); defer { stateLock.unlock() }
        layers = newLayers
    }

    public override var fullState: [String: Any]? {
        get {
            var state = super.fullState ?? [:]
            if let data = try? JSONEncoder().encode(loadLayers() ?? []) { state[Self.stateKey] = data }
            return state
        }
        set {
            super.fullState = newValue
            guard let data = newValue?[Self.stateKey] as? Data,
                  let restored = try? JSONDecoder().decode([LayerState].self, from: data),
                  restored.count == 4 else { return }
            saveLayers(restored)
            for l in restored { EngineBridge.push(l, to: synth) }
            let callback = onStateRestored
            DispatchQueue.main.async { callback?(restored) }
        }
    }

    public override var supportsUserPresets: Bool { false }
}

/// Output buffers for hosts that don't provide their own. Allocated off the audio thread.
final class ScratchBuffers {
    private(set) var left: UnsafeMutablePointer<Float>
    private(set) var right: UnsafeMutablePointer<Float>
    private(set) var capacity: Int

    init() {
        capacity = 4096
        left = .allocate(capacity: capacity)
        right = .allocate(capacity: capacity)
        left.initialize(repeating: 0, count: capacity)
        right.initialize(repeating: 0, count: capacity)
    }

    func ensure(capacity needed: Int) {
        guard needed > capacity else { return }
        left.deallocate(); right.deallocate()
        capacity = needed
        left = .allocate(capacity: capacity)
        right = .allocate(capacity: capacity)
        left.initialize(repeating: 0, count: capacity)
        right.initialize(repeating: 0, count: capacity)
    }

    deinit { left.deallocate(); right.deallocate() }
}
