import CoreAudioKit
import SwiftUI

/// Entry point of the Audio Unit extension: creates the audio unit for the host and
/// shows the plug-in window (the same layer cards, sound editor and My Sounds as the app).
public final class AudioUnitViewController: AUViewController, AUAudioUnitFactory {
    private var audioUnit: SoulSynthAudioUnit?
    private var hosting: UIHostingController<AnyView>?

    public func createAudioUnit(with componentDescription: AudioComponentDescription) throws -> AUAudioUnit {
        let au = try SoulSynthAudioUnit(componentDescription: componentDescription, options: [])
        audioUnit = au
        DispatchQueue.main.async { self.connectUI() }
        return au
    }

    public override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor(red: 0.07, green: 0.07, blue: 0.09, alpha: 1)
        preferredContentSize = CGSize(width: 860, height: 600)
        connectUI()
    }

    private func connectUI() {
        guard isViewLoaded, hosting == nil, let au = audioUnit else { return }
        let model = SynthModel(synth: au.synth, store: au, isPlugin: true)
        au.onStateRestored = { [weak model] layers in model?.adoptExternal(layers) }
        let root = PluginView()
            .environmentObject(model)
            .environmentObject(model.library)
            .preferredColorScheme(.dark)
        let hc = UIHostingController(rootView: AnyView(root))
        addChild(hc)
        hc.view.frame = view.bounds
        hc.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        hc.view.backgroundColor = .clear
        view.addSubview(hc.view)
        hc.didMove(toParent: self)
        hosting = hc
    }
}

/// The plug-in window: no on-screen keyboard (the host has one), otherwise the same controls.
struct PluginView: View {
    @EnvironmentObject var model: SynthModel
    @State private var showLibrary = false

    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 12) {
                Text("SOUL SYNTH").font(.system(size: 16, weight: .heavy, design: .rounded))
                    .foregroundStyle(Theme.accent)
                Spacer()
                Menu {
                    ForEach(SynthModel.combos) { combo in
                        Button(combo.name) { model.apply(combo) }
                    }
                } label: { Label("Combos", systemImage: "square.stack.3d.up.fill") }
                .buttonStyle(.bordered)
                Button { showLibrary = true } label: { Label("My Sounds", systemImage: "folder") }
                    .buttonStyle(.bordered)
                Button(role: .destructive) { model.panic() } label: { Text("Panic").font(.caption.bold()) }
                    .buttonStyle(.bordered)
            }
            .padding(.horizontal, 14).padding(.vertical, 8)
            .background(Theme.panel)
            LayersPanel(columns: 2)
        }
        .background(Theme.background)
        .sheet(isPresented: $showLibrary) {
            LibraryView().environmentObject(model).environmentObject(model.library)
        }
    }
}
