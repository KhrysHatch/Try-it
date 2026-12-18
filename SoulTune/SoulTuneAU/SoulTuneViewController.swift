import CoreAudioKit
import SwiftUI

#if os(macOS)
typealias TuneHostingController = NSHostingController<AnyView>
#else
typealias TuneHostingController = UIHostingController<AnyView>
#endif

/// Entry point of the Soul Tune extension: creates the audio unit for the host and shows
/// the plug-in window. Builds natively for macOS (Logic Pro, MainStage, GarageBand) and
/// also compiles for iPadOS.
public final class SoulTuneViewController: AUViewController, AUAudioUnitFactory {
    private var audioUnit: SoulTuneAudioUnit?
    private var hosting: TuneHostingController?
    private static let size = CGSize(width: 900, height: 620)

    public func createAudioUnit(with componentDescription: AudioComponentDescription) throws -> AUAudioUnit {
        let au = try SoulTuneAudioUnit(componentDescription: componentDescription, options: [])
        audioUnit = au
        DispatchQueue.main.async { self.connectUI() }
        return au
    }

    #if os(macOS)
    // There's no storyboard or nib, so the Mac view controller has to make its own view.
    public override func loadView() {
        let v = NSView(frame: NSRect(origin: .zero, size: Self.size))
        v.wantsLayer = true
        v.layer?.backgroundColor = NSColor(red: 0.07, green: 0.07, blue: 0.09, alpha: 1).cgColor
        view = v
    }
    #endif

    public override func viewDidLoad() {
        super.viewDidLoad()
        #if !os(macOS)
        view.backgroundColor = UIColor(red: 0.07, green: 0.07, blue: 0.09, alpha: 1)
        #endif
        preferredContentSize = Self.size
        connectUI()
    }

    private func connectUI() {
        guard isViewLoaded, hosting == nil, let au = audioUnit else { return }
        let root = TuneView(model: TuneModel(audioUnit: au)).preferredColorScheme(.dark)
        let hc = TuneHostingController(rootView: AnyView(root))
        addChild(hc)
        hc.view.frame = view.bounds
        #if os(macOS)
        hc.view.autoresizingMask = [.width, .height]
        #else
        hc.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        hc.view.backgroundColor = .clear
        #endif
        view.addSubview(hc.view)
        #if !os(macOS)
        hc.didMove(toParent: self)
        #endif
        hosting = hc
    }
}

/// Bridges the audio unit's parameters and pitch meter to SwiftUI. Polls at 30 Hz so the
/// window follows host automation and preset changes as well as the live pitch.
final class TuneModel: ObservableObject {
    let audioUnit: SoulTuneAudioUnit
    @Published private(set) var values: [Float]
    @Published private(set) var meter = PTMeter()
    @Published private(set) var history = PitchHistory()
    @Published private(set) var presetName = ""

    private var timer: Timer?
    private var token: AUParameterObserverToken?

    init(audioUnit: SoulTuneAudioUnit) {
        self.audioUnit = audioUnit
        values = (0..<TuneParam.count).map { pt_get_param(audioUnit.tuner, Int32($0)) }
        presetName = audioUnit.currentPreset?.name ?? ""
        token = audioUnit.parameterTree?.token(byAddingParameterObserver: { _, _ in })
        timer = Timer.scheduledTimer(withTimeInterval: 1.0 / 30.0, repeats: true) { [weak self] _ in self?.tick() }
    }

    deinit {
        timer?.invalidate()
        if let t = token { audioUnit.parameterTree?.removeParameterObserver(t) }
    }

    func value(_ id: Int) -> Float { values[id] }
    func int(_ id: Int) -> Int { Int(values[id].rounded()) }

    func set(_ id: Int, _ v: Float) {
        let clamped = min(max(v, pt_param_min(Int32(id))), pt_param_max(Int32(id)))
        values[id] = clamped
        audioUnit.parameterTree?.parameter(withAddress: AUParameterAddress(id))?.setValue(clamped, originator: token)
        presetName = ""  // edited
    }

    var presets: [AUAudioUnitPreset] { audioUnit.factoryPresets ?? [] }

    func choose(_ preset: AUAudioUnitPreset) {
        audioUnit.currentPreset = preset
        presetName = preset.name
        tick()
    }

    /// Pitch classes the corrector will tune to (key/scale minus removed notes).
    var allowedNotes: Set<Int> {
        let key = int(TuneParam.key)
        let mask = Int(pt_scale_mask(Int32(int(TuneParam.scale))))
        return Set((0..<12).filter { pc in
            mask & (1 << ((pc - key + 12) % 12)) != 0 && int(TuneParam.note0 + pc) != 2
        })
    }

    private func tick() {
        let fresh = (0..<TuneParam.count).map { pt_get_param(audioUnit.tuner, Int32($0)) }
        if fresh != values { values = fresh }
        let m = audioUnit.meter()
        meter = m
        history.push(input: m.voiced != 0 ? m.inputNote : .nan, output: m.voiced != 0 ? m.outputNote : .nan)
    }
}

/// The last few seconds of input and corrected pitch, for the graph.
struct PitchHistory {
    static let length = 150  // 5 s at 30 Hz
    private(set) var input = [Float](repeating: .nan, count: PitchHistory.length)
    private(set) var output = [Float](repeating: .nan, count: PitchHistory.length)

    mutating func push(input i: Float, output o: Float) {
        input.removeFirst(); input.append(i)
        output.removeFirst(); output.append(o)
    }

    /// Recent centre of the melody, to keep the graph framed on the singer.
    var centre: Float? {
        let v = output.suffix(60).filter { !$0.isNaN }
        guard !v.isEmpty else { return nil }
        return v.sorted()[v.count / 2]
    }
}
