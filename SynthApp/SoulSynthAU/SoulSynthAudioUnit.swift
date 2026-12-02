import AVFoundation
import AudioToolbox
#if canImport(CoreAudio)
import CoreAudio  // UnsafeMutableAudioBufferListPointer on Mac Catalyst
#endif

/// Soul Synth as an Audio Unit v3 instrument (GarageBand, Logic Pro, MainStage, AUM…).
/// The host feeds MIDI through the render call; the 4-layer setup, including any
/// custom sounds, is saved inside the host's song/project via `fullState`.
///
/// Multi-output: 4 stereo outputs. Each layer picks one in its settings; in Logic or
/// MainStage load the "Multi-Output" version and add aux channels to route them. Outputs
/// the host never asks for (e.g. the plain stereo version) fold back onto Main.
public final class SoulSynthAudioUnit: AUAudioUnit, LayerStore {
    static let outputPairs = 4

    let synth: OpaquePointer

    private var busList: [AUAudioUnitBus] = []
    private var outBusses: AUAudioUnitBusArray!
    private let render = RenderState(channels: 2 * SoulSynthAudioUnit.outputPairs)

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
        for i in 0..<Self.outputPairs {
            let bus = try AUAudioUnitBus(format: format)
            bus.maximumChannelCount = 2
            bus.name = i == 0 ? "Main" : "Out \(2 * i + 1)-\(2 * i + 2)"
            busList.append(bus)
        }
        outBusses = AUAudioUnitBusArray(audioUnit: self, busType: .output, busses: busList)
        maximumFramesToRender = 4096

        for l in layers { EngineBridge.push(l, to: synth) }
    }

    deinit {
        synth_destroy(synth)
    }

    // MARK: busses & render resources

    public override var outputBusses: AUAudioUnitBusArray { outBusses }

    public override var channelCapabilities: [NSNumber]? { [0, 2] }  // no input, stereo per output

    /// Hosts (and auval) ask before changing an output's format: any sample rate is fine,
    /// as long as it's stereo, non-interleaved 32-bit float (what the engine renders).
    public override func shouldChange(to format: AVAudioFormat, for bus: AUAudioUnitBus) -> Bool {
        format.channelCount == 2 && format.commonFormat == .pcmFormatFloat32 && !format.isInterleaved
    }

    public override func allocateRenderResources() throws {
        try super.allocateRenderResources()
        for bus in busList where bus.format.channelCount != 2 {
            throw NSError(domain: NSOSStatusErrorDomain, code: Int(kAudioUnitErr_FormatNotSupported))
        }
        synth_set_sample_rate(synth, busList[0].format.sampleRate)
        render.prepare(capacity: Int(maximumFramesToRender))
        render.musicalContext = musicalContextBlock
        render.transportState = transportStateBlock
    }

    public override func deallocateRenderResources() {
        super.deallocateRenderResources()
        render.musicalContext = nil
        render.transportState = nil
    }

    // MARK: render

    public override var internalRenderBlock: AUInternalRenderBlock {
        let synth = self.synth
        let state = self.render
        let pairs = Self.outputPairs
        return { _, timestamp, frameCount, outputBusNumber, outputData, eventsHead, _ in
            let n = Int(frameCount)
            guard n <= state.capacity else { return kAudioUnitErr_TooManyFramesToProcess }
            let bus = max(0, min(outputBusNumber, pairs - 1))
            let time = timestamp.pointee.mSampleTime

            // Hosts ask for each output separately: render every output once per cycle,
            // then hand out the requested pair.
            if time != state.lastTime || n != state.lastFrames {
                state.lastTime = time
                state.lastFrames = n
                state.cycle &+= 1

                // Outputs the host hasn't pulled recently aren't connected: fold onto Main.
                var active = 1
                while active < pairs && state.cycle &- state.lastPulled[active] < 64 { active += 1 }

                // Follow the host's tempo / position for the arpeggiators.
                var tempo = 0.0, beat = 0.0
                var playing = false
                if let mc = state.musicalContext, mc(&tempo, nil, nil, &beat, nil, nil) {
                    var flags = AUHostTransportStateFlags()
                    if let ts = state.transportState, ts(&flags, nil, nil, nil) {
                        playing = flags.contains(.moving)
                    }
                    synth_set_host_clock(synth, tempo, beat, playing ? 1 : 0)
                }

                // Render in segments between MIDI events so notes land on the exact sample.
                let start = AUEventSampleTime(time)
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
                    for c in 0..<(2 * pairs) { state.offsetPointers[c] = state.storage[c] + done }
                    synth_render_multi(synth, state.offsetPointers, Int32(2 * active), Int32(end - done))
                    for c in (2 * active)..<(2 * pairs) { state.storage[c].advanced(by: done).update(repeating: 0, count: end - done) }
                    done = end
                }
            }
            state.lastPulled[bus] = state.cycle

            let buffers = UnsafeMutableAudioBufferListPointer(outputData)
            guard buffers.count >= 2 else { return kAudioUnitErr_FormatNotSupported }
            for c in 0..<2 {
                let src = state.storage[2 * bus + c]
                if let dst = buffers[c].mData?.assumingMemoryBound(to: Float.self) {
                    dst.update(from: src, count: n)
                } else {
                    buffers[c].mData = UnsafeMutableRawPointer(src)  // host asked us to provide the buffer
                }
                buffers[c].mDataByteSize = UInt32(n * MemoryLayout<Float>.size)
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

/// Render-thread state: per-channel buffers for all outputs (allocated off the audio
/// thread), the per-cycle cache, and the host's musical clock blocks.
final class RenderState {
    let channelCount: Int
    private(set) var storage: [UnsafeMutablePointer<Float>]
    let offsetPointers: UnsafeMutablePointer<UnsafeMutablePointer<Float>?>
    private(set) var capacity: Int
    var lastTime: Double = -1
    var lastFrames = 0
    var cycle: UInt64 = 1_000  // outputs start as "not connected" until the host pulls them
    var lastPulled: [UInt64]
    var musicalContext: AUHostMusicalContextBlock?
    var transportState: AUHostTransportStateBlock?

    init(channels: Int) {
        channelCount = channels
        capacity = 4096
        storage = (0..<channels).map { _ in
            let p = UnsafeMutablePointer<Float>.allocate(capacity: 4096)
            p.initialize(repeating: 0, count: 4096)
            return p
        }
        offsetPointers = .allocate(capacity: channels)
        offsetPointers.initialize(repeating: nil, count: channels)
        lastPulled = [UInt64](repeating: 0, count: channels / 2)
    }

    func prepare(capacity needed: Int) {
        lastTime = -1
        guard needed > capacity else { return }
        for p in storage { p.deallocate() }
        capacity = needed
        storage = (0..<channelCount).map { _ in
            let p = UnsafeMutablePointer<Float>.allocate(capacity: needed)
            p.initialize(repeating: 0, count: needed)
            return p
        }
    }

    deinit {
        for p in storage { p.deallocate() }
        offsetPointers.deallocate()
    }
}
