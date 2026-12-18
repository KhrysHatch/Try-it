import AVFoundation
import AudioToolbox
#if canImport(CoreAudio)
import CoreAudio  // AudioBufferList helpers
#endif

/// Parameter addresses. They match `PTParam` in Engine/PitchTune.h, and they're saved
/// in songs, so never renumber them.
enum TuneParam {
    static let key = 0, scale = 1, inputType = 2, retune = 3, humanize = 4, flexTune = 5
    static let naturalVibrato = 6, vibratoDepth = 7, vibratoRate = 8, vibratoDelay = 9
    static let transpose = 10, reference = 11, formantPreserve = 12, throat = 13
    static let tracking = 14, mix = 15, midiMode = 16, note0 = 17, transition = 29
    static let count = 30

    static let noteNames = ["C", "C♯", "D", "E♭", "E", "F", "F♯", "G", "A♭", "A", "B♭", "B"]
}

/// Soul Tune: real-time pitch correction as an Audio Unit v3 effect (Logic Pro,
/// GarageBand, MainStage, AUM, Cubasis…). Two versions share this class: a plain audio
/// effect, and a MIDI-controlled effect whose held MIDI notes become the target notes.
public final class SoulTuneAudioUnit: AUAudioUnit {
    let tuner: OpaquePointer

    private var inputBus: AUAudioUnitBus!
    private var outputBus: AUAudioUnitBus!
    private var inBusses: AUAudioUnitBusArray!
    private var outBusses: AUAudioUnitBusArray!
    private let io = TuneRenderBuffers()
    private var tree: AUParameterTree!
    private var preset: AUAudioUnitPreset?

    /// True for the MIDI-controlled version (MIDI target notes on by default).
    let isMIDIVersion: Bool

    public override init(componentDescription: AudioComponentDescription,
                         options: AudioComponentInstantiationOptions = []) throws {
        guard let t = pt_create(48_000) else {
            throw NSError(domain: NSOSStatusErrorDomain, code: Int(kAudioUnitErr_FailedInitialization))
        }
        tuner = t
        isMIDIVersion = componentDescription.componentType == kAudioUnitType_MusicEffect
        try super.init(componentDescription: componentDescription, options: options)
        assert(Int(pt_param_count()) == TuneParam.count, "TuneParam out of sync with PitchTune.h")

        guard let format = AVAudioFormat(standardFormatWithSampleRate: 48_000, channels: 2) else {
            throw NSError(domain: NSOSStatusErrorDomain, code: Int(kAudioUnitErr_FormatNotSupported))
        }
        inputBus = try AUAudioUnitBus(format: format)
        inputBus.maximumChannelCount = 2
        inputBus.name = "Vocal"
        outputBus = try AUAudioUnitBus(format: format)
        outputBus.maximumChannelCount = 2
        inBusses = AUAudioUnitBusArray(audioUnit: self, busType: .input, busses: [inputBus])
        outBusses = AUAudioUnitBusArray(audioUnit: self, busType: .output, busses: [outputBus])
        maximumFramesToRender = 4096

        tree = Self.makeTree()
        let tunerRef = tuner
        tree.implementorValueObserver = { [weak self] param, value in
            pt_set_param(tunerRef, Int32(param.address), value)
            if param.address == AUParameterAddress(TuneParam.inputType) {
                DispatchQueue.main.async { self?.latencyDidChange() }
            }
        }
        tree.implementorValueProvider = { param in
            pt_get_param(tunerRef, Int32(param.address))
        }
        tree.implementorStringFromValueCallback = { param, valuePtr in
            let v = valuePtr?.pointee ?? param.value
            if let names = param.valueStrings {
                let i = Int(v.rounded())
                return i >= 0 && i < names.count ? names[i] : "\(i)"
            }
            switch param.unit {
            case .milliseconds: return String(format: "%.0f ms", v)
            case .percent: return String(format: "%.0f%%", v)
            case .cents: return String(format: "%.0f ct", v)
            case .hertz: return String(format: "%.1f Hz", v)
            case .relativeSemiTones: return String(format: "%+.0f st", v)
            default: return String(format: "%.0f", v)
            }
        }
        if isMIDIVersion { tree.parameter(withAddress: AUParameterAddress(TuneParam.midiMode))?.value = 1 }
        applyFactoryPreset(0)
        preset = factoryPresets?.first
    }

    deinit { pt_destroy(tuner) }

    // MARK: parameters

    private static func makeTree() -> AUParameterTree {
        let rw: AudioUnitParameterOptions = [.flag_IsReadable, .flag_IsWritable]
        func p(_ id: Int, _ unit: AudioUnitParameterUnit, _ strings: [String]? = nil) -> AUParameter {
            let name = String(cString: pt_param_name(Int32(id)))
            let identifier = name.lowercased().replacingOccurrences(of: " ", with: "_")
                .replacingOccurrences(of: "#", with: "s").replacingOccurrences(of: "-", with: "")
            let param = AUParameterTree.createParameter(
                withIdentifier: identifier, name: name, address: AUParameterAddress(id),
                min: pt_param_min(Int32(id)), max: pt_param_max(Int32(id)), unit: unit, unitName: nil,
                flags: rw, valueStrings: strings, dependentParameters: nil)
            param.value = pt_param_default(Int32(id))
            return param
        }
        let scales = (0..<Int(PT_SCALE_COUNT)).map { String(cString: pt_scale_name(Int32($0))) }
        let types = (0..<Int(PT_INPUT_TYPE_COUNT)).map { String(cString: pt_input_type_name(Int32($0))) }
        let main = AUParameterTree.createGroup(withIdentifier: "main", name: "Pitch Correction", children: [
            p(TuneParam.key, .indexed, TuneParam.noteNames),
            p(TuneParam.scale, .indexed, scales),
            p(TuneParam.inputType, .indexed, types),
            p(TuneParam.retune, .milliseconds),
            p(TuneParam.transition, .milliseconds),
            p(TuneParam.humanize, .percent),
            p(TuneParam.flexTune, .percent),
            p(TuneParam.tracking, .generic),
            p(TuneParam.reference, .hertz),
            p(TuneParam.midiMode, .boolean),
            p(TuneParam.mix, .percent),
        ])
        let voice = AUParameterTree.createGroup(withIdentifier: "voice", name: "Voice", children: [
            p(TuneParam.naturalVibrato, .percent),
            p(TuneParam.vibratoDepth, .cents),
            p(TuneParam.vibratoRate, .hertz),
            p(TuneParam.vibratoDelay, .milliseconds),
            p(TuneParam.transpose, .relativeSemiTones),
            p(TuneParam.formantPreserve, .boolean),
            p(TuneParam.throat, .relativeSemiTones),
        ])
        let notes = AUParameterTree.createGroup(withIdentifier: "notes", name: "Scale Notes",
            children: (0..<12).map { p(TuneParam.note0 + $0, .indexed, ["Correct", "Bypass", "Remove"]) })
        return AUParameterTree.createTree(withChildren: [main, voice, notes])
    }

    public override var parameterTree: AUParameterTree? {
        get { tree }
        set { if let t = newValue { tree = t } }
    }

    /// The controls a host shows when the plug-in window is closed (e.g. Logic's Controls view).
    public override func parametersForOverview(withCount count: Int) -> [NSNumber] {
        let order = [TuneParam.retune, TuneParam.transition, TuneParam.humanize, TuneParam.flexTune, TuneParam.key,
                     TuneParam.scale, TuneParam.transpose, TuneParam.throat, TuneParam.mix]
        return order.prefix(count).map { NSNumber(value: $0) }
    }

    // MARK: presets

    private static let presetTable: [(String, [Int: Float])] = [
        ("Natural Vocal", [TuneParam.retune: 40, TuneParam.transition: 80, TuneParam.humanize: 30, TuneParam.flexTune: 20]),
        ("Pop Polish", [TuneParam.retune: 20, TuneParam.transition: 60, TuneParam.humanize: 15]),
        ("R&B Smooth", [TuneParam.retune: 30, TuneParam.transition: 120, TuneParam.humanize: 45, TuneParam.flexTune: 25]),
        ("Gospel Lead (runs stay free)", [TuneParam.retune: 55, TuneParam.transition: 70, TuneParam.humanize: 50, TuneParam.flexTune: 40]),
        ("Hard Tune Effect", [TuneParam.retune: 0, TuneParam.transition: 0]),
        ("Hard Tune + Vibrato", [TuneParam.retune: 0, TuneParam.transition: 0, TuneParam.vibratoDepth: 35, TuneParam.vibratoRate: 5.5, TuneParam.vibratoDelay: 250]),
        ("Subtle Live", [TuneParam.retune: 90, TuneParam.transition: 100, TuneParam.humanize: 60, TuneParam.flexTune: 50]),
        ("Steady Vibrato (tame wobble)", [TuneParam.retune: 60, TuneParam.humanize: 30, TuneParam.naturalVibrato: -60]),
        ("Octave Up, Same Voice", [TuneParam.retune: 25, TuneParam.transpose: 12]),
        ("Deeper Voice", [TuneParam.retune: 30, TuneParam.throat: -3]),
    ]
    /// Settings a preset leaves alone: the song's key and scale, the singer's range, notes and MIDI.
    private static let keptByPresets: Set<Int> = Set([TuneParam.key, TuneParam.scale, TuneParam.inputType,
                                                      TuneParam.reference, TuneParam.midiMode, TuneParam.tracking]
                                                     + (0..<12).map { TuneParam.note0 + $0 })

    public override var factoryPresets: [AUAudioUnitPreset]? {
        Self.presetTable.enumerated().map { i, entry in
            let p = AUAudioUnitPreset()
            p.number = i
            p.name = entry.0
            return p
        }
    }

    public override var currentPreset: AUAudioUnitPreset? {
        get { preset }
        set {
            guard let newPreset = newValue else { preset = nil; return }
            if newPreset.number >= 0 {
                guard newPreset.number < Self.presetTable.count else { return }
                applyFactoryPreset(newPreset.number)
                preset = newPreset
            } else if let state = try? presetState(for: newPreset) {
                fullStateForDocument = state  // a user preset
                preset = newPreset
            }
        }
    }

    func applyFactoryPreset(_ number: Int) {
        let values = Self.presetTable[number].1
        for id in 0..<TuneParam.count where !Self.keptByPresets.contains(id) {
            tree.parameter(withAddress: AUParameterAddress(id))?.value = values[id] ?? pt_param_default(Int32(id))
        }
    }

    public override var supportsUserPresets: Bool { true }

    // MARK: busses, latency, bypass

    public override var inputBusses: AUAudioUnitBusArray { inBusses }
    public override var outputBusses: AUAudioUnitBusArray { outBusses }
    public override var channelCapabilities: [NSNumber]? { [1, 1, 2, 2] }
    public override var canProcessInPlace: Bool { true }

    public override func shouldChange(to format: AVAudioFormat, for bus: AUAudioUnitBus) -> Bool {
        (1...2).contains(format.channelCount) && format.commonFormat == .pcmFormatFloat32 && !format.isInterleaved
    }

    /// Pitch detection needs a couple of periods of the lowest note, so the delay depends on
    /// the input type (≈20 ms for Soprano, ≈33 ms for Alto/Tenor). Hosts compensate for it.
    public override var latency: TimeInterval {
        let rate = outputBus?.format.sampleRate ?? 48_000
        let type = Int32(pt_get_param(tuner, Int32(TuneParam.inputType)).rounded())
        return Double(pt_latency_for_type(rate, type)) / rate
    }

    private func latencyDidChange() {
        willChangeValue(forKey: "latency")
        didChangeValue(forKey: "latency")
    }

    public override var shouldBypassEffect: Bool {
        didSet { pt_set_bypass(tuner, shouldBypassEffect ? 1 : 0) }
    }

    public override func allocateRenderResources() throws {
        try super.allocateRenderResources()
        guard inputBus.format.channelCount == outputBus.format.channelCount else {
            throw NSError(domain: NSOSStatusErrorDomain, code: Int(kAudioUnitErr_FormatNotSupported))
        }
        pt_prepare(tuner, outputBus.format.sampleRate)
        io.prepare(capacity: Int(maximumFramesToRender), channels: Int(outputBus.format.channelCount))
        latencyDidChange()
    }

    public override func deallocateRenderResources() {
        super.deallocateRenderResources()
        pt_all_notes_off(tuner)
    }

    // MARK: render

    public override var internalRenderBlock: AUInternalRenderBlock {
        let tuner = self.tuner
        let io = self.io
        return { _, timestamp, frameCount, _, outputData, eventsHead, pullInputBlock in
            let n = Int(frameCount)
            guard n <= io.capacity else { return kAudioUnitErr_TooManyFramesToProcess }
            guard let pull = pullInputBlock else { return kAudioUnitErr_NoConnection }

            // MIDI target notes and automation. Applied at the start of the buffer: a few
            // ms of timing doesn't matter for choosing which note to tune to.
            var event = eventsHead
            while let e = event {
                switch e.pointee.head.eventType {
                case .MIDI:
                    let m = e.pointee.MIDI
                    let status = m.data.0 & 0xF0
                    if status == 0x90 && m.data.2 > 0 { pt_note_on(tuner, Int32(m.data.1)) }
                    else if status == 0x80 || status == 0x90 { pt_note_off(tuner, Int32(m.data.1)) }
                    else if status == 0xB0 && (m.data.1 == 123 || m.data.1 == 120) { pt_all_notes_off(tuner) }
                case .parameter, .parameterRamp:
                    // Hosts (and auval) may schedule addresses we don't own; Int32(_:) would
                    // trap on a large UInt64, so drop anything outside our parameter range.
                    let p = e.pointee.parameter
                    if p.parameterAddress < AUParameterAddress(TuneParam.count) {
                        pt_set_param(tuner, Int32(p.parameterAddress), p.value)
                    }
                default:
                    break
                }
                event = e.pointee.head.next.map { UnsafePointer($0) }
            }

            // Pull the input into our own buffers (the host may substitute its own).
            let input = io.inputList
            let channels = min(io.channels, Int(input.count))
            for c in 0..<channels {
                input[c].mNumberChannels = 1
                input[c].mData = UnsafeMutableRawPointer(io.storage[c])
                input[c].mDataByteSize = UInt32(n * MemoryLayout<Float>.size)
            }
            var pullFlags = AudioUnitRenderActionFlags()
            let status = pull(&pullFlags, timestamp, frameCount, 0, input.unsafeMutablePointer)
            guard status == noErr else { return status }

            let output = UnsafeMutableAudioBufferListPointer(outputData)
            let outChannels = min(channels, output.count)
            for c in 0..<outChannels {
                if output[c].mData == nil { output[c].mData = input[c].mData }  // process in place
                output[c].mDataByteSize = UInt32(n * MemoryLayout<Float>.size)
                guard let src = input[c].mData, let dst = output[c].mData else { return kAudioUnitErr_InvalidParameter }
                io.inPointers[c] = UnsafePointer(src.assumingMemoryBound(to: Float.self))
                io.outPointers[c] = dst.assumingMemoryBound(to: Float.self)
            }
            pt_process(tuner, io.inPointers, io.outPointers, Int32(outChannels), Int32(n))
            return noErr
        }
    }

    // MARK: meter (UI)

    func meter() -> PTMeter {
        var m = PTMeter()
        pt_get_meter(tuner, &m)
        return m
    }
}

/// Render-thread buffers, allocated off the audio thread.
final class TuneRenderBuffers {
    private(set) var capacity = 0
    private(set) var channels = 2
    private(set) var storage: [UnsafeMutablePointer<Float>] = []
    let inputList = AudioBufferList.allocate(maximumBuffers: 2)
    let inPointers = UnsafeMutablePointer<UnsafePointer<Float>?>.allocate(capacity: 2)
    let outPointers = UnsafeMutablePointer<UnsafeMutablePointer<Float>?>.allocate(capacity: 2)

    init() {
        inPointers.initialize(repeating: nil, count: 2)
        outPointers.initialize(repeating: nil, count: 2)
        prepare(capacity: 4096, channels: 2)
    }

    func prepare(capacity needed: Int, channels ch: Int) {
        channels = max(1, min(2, ch))
        inputList.count = channels
        guard needed > capacity else { return }
        for p in storage { p.deallocate() }
        capacity = needed
        storage = (0..<2).map { _ in
            let p = UnsafeMutablePointer<Float>.allocate(capacity: needed)
            p.initialize(repeating: 0, count: needed)
            return p
        }
    }

    deinit {
        for p in storage { p.deallocate() }
        free(inputList.unsafeMutablePointer)
        inPointers.deallocate()
        outPointers.deallocate()
    }
}
