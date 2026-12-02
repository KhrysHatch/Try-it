import AVFoundation
#if canImport(CoreAudio)
import CoreAudio  // UnsafeMutableAudioBufferListPointer on Mac Catalyst
#endif

/// Owns the C++ synth engine and feeds it to the hardware through an AVAudioSourceNode.
/// The render block calls straight into C — no Swift allocation or locking on the
/// audio thread.
final class AudioEngine {
    private(set) var synth: OpaquePointer?
    private let engine = AVAudioEngine()
    private var sourceNode: AVAudioSourceNode?
    private var sampleRate: Double = 48_000
    private var observers: [NSObjectProtocol] = []

    init() {
        configureSession()
        sampleRate = AVAudioSession.sharedInstance().sampleRate
        if sampleRate <= 0 { sampleRate = 48_000 }
        synth = synth_create(sampleRate)
        buildGraph()
        start()

        let nc = NotificationCenter.default
        observers.append(nc.addObserver(forName: AVAudioSession.interruptionNotification, object: nil, queue: .main) { [weak self] note in
            self?.handleInterruption(note)
        })
        observers.append(nc.addObserver(forName: AVAudioSession.mediaServicesWereResetNotification, object: nil, queue: .main) { [weak self] _ in
            self?.configureSession()
            self?.start()
        })
        // Route changed (headphones, audio interface...): restart on the new hardware.
        observers.append(nc.addObserver(forName: .AVAudioEngineConfigurationChange, object: engine, queue: .main) { [weak self] _ in
            self?.start()
        })
    }

    deinit {
        observers.forEach { NotificationCenter.default.removeObserver($0) }
        engine.stop()
        if let s = synth { synth_destroy(s) }
    }

    private func configureSession() {
        let session = AVAudioSession.sharedInstance()
        do {
            // .playback keeps sounding with the ring/silent switch on; mixWithOthers lets
            // you play along with a track from another app.
            try session.setCategory(.playback, mode: .default, options: [.mixWithOthers])
            // ~2.7 ms buffers at 48 kHz: low enough to feel like a hardware synth.
            try session.setPreferredIOBufferDuration(128.0 / 48_000.0)
            try session.setPreferredSampleRate(48_000)
            try session.setActive(true)
        } catch {
            print("Audio session error: \(error)")
        }
    }

    private func buildGraph() {
        guard let format = AVAudioFormat(standardFormatWithSampleRate: sampleRate, channels: 2) else { return }
        let synthPtr = synth
        let node = AVAudioSourceNode(format: format) { _, _, frameCount, audioBufferList -> OSStatus in
            let buffers = UnsafeMutableAudioBufferListPointer(audioBufferList)
            guard buffers.count >= 2,
                  let left = buffers[0].mData?.assumingMemoryBound(to: Float.self),
                  let right = buffers[1].mData?.assumingMemoryBound(to: Float.self) else {
                return noErr
            }
            synth_render(synthPtr, left, right, Int32(frameCount))
            return noErr
        }
        sourceNode = node
        engine.attach(node)
        engine.connect(node, to: engine.mainMixerNode, format: format)
        engine.mainMixerNode.outputVolume = 1.0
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
}
