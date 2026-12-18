import SwiftUI

enum TuneTheme {
    static let background = Color(red: 0.07, green: 0.07, blue: 0.09)
    static let panel = Color(red: 0.12, green: 0.12, blue: 0.15)
    static let accent = Color(red: 1.0, green: 0.62, blue: 0.2)
    static let input = Color(white: 0.62)
    static let bypass = Color(red: 1.0, green: 0.85, blue: 0.3)
    static let good = Color(red: 0.4, green: 0.9, blue: 0.6)
}

/// The Soul Tune window: pitch graph and meter on top, scale notes, then the controls.
struct TuneView: View {
    @ObservedObject var model: TuneModel

    var body: some View {
        ScrollView {
            VStack(spacing: 10) {
                header
                HStack(alignment: .top, spacing: 10) {
                    NoteMeter(model: model).frame(width: 210)
                    PitchGraph(model: model).frame(minHeight: 190)
                }
                .frame(height: 200)
                NoteStrip(model: model)
                mainKnobs
                voiceRow
            }
            .padding(12)
        }
        .background(TuneTheme.background)
    }

    // MARK: header

    private var header: some View {
        HStack(spacing: 10) {
            Text("SOUL TUNE").font(.system(size: 16, weight: .heavy, design: .rounded))
                .foregroundStyle(TuneTheme.accent)
            Menu {
                ForEach(model.presets, id: \.number) { p in Button(p.name) { model.choose(p) } }
            } label: {
                Label(model.presetName.isEmpty ? "Presets" : model.presetName, systemImage: "slider.horizontal.3")
            }
            .buttonStyle(.bordered)
            Spacer(minLength: 4)
            picker("Input", TuneParam.inputType, (0..<Int(PT_INPUT_TYPE_COUNT)).map { String(cString: pt_input_type_name(Int32($0))) })
            picker("Key", TuneParam.key, TuneParam.noteNames)
            picker("Scale", TuneParam.scale, (0..<Int(PT_SCALE_COUNT)).map { String(cString: pt_scale_name(Int32($0))) })
        }
    }

    private func picker(_ title: String, _ id: Int, _ names: [String]) -> some View {
        Menu {
            ForEach(names.indices, id: \.self) { i in
                Button { model.set(id, Float(i)) } label: {
                    if model.int(id) == i { Label(names[i], systemImage: "checkmark") } else { Text(names[i]) }
                }
            }
        } label: {
            VStack(alignment: .leading, spacing: 0) {
                Text(title.uppercased()).font(.system(size: 9, weight: .bold)).foregroundStyle(.secondary)
                Text(names[min(max(model.int(id), 0), names.count - 1)]).font(.subheadline.weight(.semibold)).lineLimit(1)
            }
            .padding(.horizontal, 10).padding(.vertical, 4)
            .background(TuneTheme.panel, in: RoundedRectangle(cornerRadius: 8))
        }
    }

    // MARK: knobs

    private var mainKnobs: some View {
        HStack(spacing: 14) {
            knob("Retune Speed", TuneParam.retune) { $0 < 0.5 ? "Hard" : String(format: "%.0f ms", $0) }
            knob("Note Transition", TuneParam.transition) { $0 < 0.5 ? "Step" : String(format: "%.0f ms", $0) }
            knob("Humanize", TuneParam.humanize) { String(format: "%.0f", $0) }
            knob("Flex-Tune", TuneParam.flexTune) { String(format: "%.0f", $0) }
            knob("Natural Vibrato", TuneParam.naturalVibrato, bipolar: true) { String(format: "%+.0f", $0) }
            Divider().frame(height: 70)
            knob("Transpose", TuneParam.transpose, bipolar: true, step: 1) { String(format: "%+.0f st", $0) }
            knob("Throat", TuneParam.throat, bipolar: true) { String(format: "%+.1f", $0) }
            Divider().frame(height: 70)
            knob("Mix", TuneParam.mix) { String(format: "%.0f%%", $0) }
        }
        .padding(10)
        .frame(maxWidth: .infinity)
        .background(TuneTheme.panel, in: RoundedRectangle(cornerRadius: 12))
    }

    private var voiceRow: some View {
        HStack(spacing: 14) {
            VStack(alignment: .leading, spacing: 2) {
                Text("CREATE VIBRATO").font(.system(size: 9, weight: .bold)).foregroundStyle(.secondary)
                HStack(spacing: 12) {
                    knob("Depth", TuneParam.vibratoDepth) { String(format: "%.0f ct", $0) }
                    knob("Rate", TuneParam.vibratoRate) { String(format: "%.1f Hz", $0) }
                    knob("Delay", TuneParam.vibratoDelay) { String(format: "%.0f ms", $0) }
                }
            }
            Divider().frame(height: 70)
            knob("Tracking", TuneParam.tracking) { $0 < 25 ? "Strict" : $0 > 75 ? "Relaxed" : String(format: "%.0f", $0) }
            VStack(alignment: .leading, spacing: 8) {
                toggle("Formant Preserve", TuneParam.formantPreserve)
                toggle("MIDI Target Notes", TuneParam.midiMode)
                HStack(spacing: 6) {
                    Text("A4 =").font(.caption).foregroundStyle(.secondary)
                    Stepper(value: Binding(get: { Double(model.value(TuneParam.reference)) },
                                           set: { model.set(TuneParam.reference, Float($0)) }),
                            in: 420...460, step: 1) {
                        Text(String(format: "%.0f Hz", model.value(TuneParam.reference))).font(.caption.monospacedDigit())
                    }
                    .frame(width: 150)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .padding(10)
        .background(TuneTheme.panel, in: RoundedRectangle(cornerRadius: 12))
    }

    private func toggle(_ title: String, _ id: Int) -> some View {
        Toggle(title, isOn: Binding(get: { model.value(id) >= 0.5 }, set: { model.set(id, $0 ? 1 : 0) }))
            .font(.caption.weight(.semibold))
            .tint(TuneTheme.accent)
            .frame(width: 210)
    }

    private func knob(_ title: String, _ id: Int, bipolar: Bool = false, step: Float = 0,
                      format: @escaping (Float) -> String) -> some View {
        Knob(title: title, value: model.value(id),
             range: pt_param_min(Int32(id))...pt_param_max(Int32(id)),
             defaultValue: pt_param_default(Int32(id)), bipolar: bipolar, step: step, format: format) {
            model.set(id, $0)
        }
    }
}

// MARK: - pitch display

private func noteName(_ midi: Int) -> String {
    "\(TuneParam.noteNames[((midi % 12) + 12) % 12])\(midi / 12 - 1)"
}

/// The target note, and how far the singer is from it (input) versus what's coming out.
struct NoteMeter: View {
    @ObservedObject var model: TuneModel

    var body: some View {
        let m = model.meter
        let voiced = m.voiced != 0 && m.targetNote >= 0
        let inCents = voiced ? (m.inputNote - Float(m.targetNote)) * 100 : 0
        let outCents = voiced ? (m.outputNote - Float(m.targetNote) - model.value(TuneParam.transpose)) * 100 : 0
        VStack(spacing: 8) {
            Text(voiced ? noteName(Int(m.targetNote)) : "–")
                .font(.system(size: 54, weight: .heavy, design: .rounded))
                .foregroundStyle(voiced ? TuneTheme.accent : .secondary)
                .frame(height: 64)
            CentsBar(input: inCents, output: outCents, active: voiced)
                .frame(height: 34)
            HStack {
                Text(voiced ? String(format: "in %+.0f ct", inCents) : "no pitch")
                    .foregroundStyle(TuneTheme.input)
                Spacer()
                if voiced { Text(String(format: "out %+.0f ct", outCents)).foregroundStyle(TuneTheme.accent) }
            }
            .font(.caption.monospacedDigit())
            HStack(spacing: 4) {
                Circle().fill(voiced ? TuneTheme.good : Color.white.opacity(0.15)).frame(width: 7, height: 7)
                Text(model.value(TuneParam.midiMode) >= 0.5 ? "Tracking · MIDI targets" : "Tracking")
                    .font(.caption2).foregroundStyle(.secondary)
                Spacer()
                Text(String(format: "latency %.0f ms", model.audioUnit.latency * 1000))
                    .font(.caption2.monospacedDigit()).foregroundStyle(.secondary)
            }
        }
        .padding(10)
        .frame(maxHeight: .infinity)
        .background(TuneTheme.panel, in: RoundedRectangle(cornerRadius: 12))
    }
}

/// −100…+100 cents bar: grey tick for the voice, orange tick for the corrected output.
struct CentsBar: View {
    let input: Float
    let output: Float
    let active: Bool

    var body: some View {
        GeometryReader { g in
            let w = g.size.width, h = g.size.height
            let x: (Float) -> CGFloat = { c in w / 2 + CGFloat(max(-100, min(100, c)) / 100) * (w / 2 - 4) }
            ZStack(alignment: .topLeading) {
                RoundedRectangle(cornerRadius: 6).fill(Color.black.opacity(0.35))
                ForEach([-50, -25, 25, 50], id: \.self) { c in
                    Rectangle().fill(Color.white.opacity(0.12)).frame(width: 1, height: h * 0.4)
                        .position(x: x(Float(c)), y: h / 2)
                }
                Rectangle().fill(Color.white.opacity(0.5)).frame(width: 2, height: h).position(x: w / 2, y: h / 2)
                if active {
                    Capsule().fill(TuneTheme.input).frame(width: 4, height: h * 0.8).position(x: x(input), y: h / 2)
                    Capsule().fill(TuneTheme.accent).frame(width: 6, height: h).position(x: x(output), y: h / 2)
                }
            }
        }
    }
}

/// Scrolling graph of the last 5 s: grey = voice, orange = corrected. Lines mark the notes
/// it can tune to.
struct PitchGraph: View {
    @ObservedObject var model: TuneModel
    @State var centre: Float = 60

    var body: some View {
        let hist = model.history
        let allowed = model.allowedNotes
        let transpose = model.value(TuneParam.transpose)
        Canvas { ctx, size in
            let span: Float = 14  // semitones shown
            let lo = centre - span / 2
            let y: (Float) -> CGFloat = { n in size.height * CGFloat(1 - (n - lo) / span) }
            // Note lanes
            for n in Int(lo.rounded(.down))...Int((lo + span).rounded(.up)) {
                let pc = ((n - Int(transpose.rounded())) % 12 + 12) % 12
                let on = allowed.contains(pc)
                let yy = y(Float(n))
                var line = Path(); line.move(to: CGPoint(x: 30, y: yy)); line.addLine(to: CGPoint(x: size.width, y: yy))
                ctx.stroke(line, with: .color(Color.white.opacity(on ? 0.16 : 0.04)), lineWidth: on ? 1 : 0.5)
                if on {
                    ctx.draw(Text(noteName(n)).font(.system(size: 9, weight: .semibold)).foregroundColor(.secondary),
                             at: CGPoint(x: 15, y: yy))
                }
            }
            // Traces
            func trace(_ values: [Float], _ color: Color, _ width: CGFloat) {
                var path = Path()
                var drawing = false
                let dx = (size.width - 30) / CGFloat(PitchHistory.length - 1)
                for (i, v) in values.enumerated() {
                    guard !v.isNaN else { drawing = false; continue }
                    let p = CGPoint(x: 30 + CGFloat(i) * dx, y: y(v))
                    if drawing { path.addLine(to: p) } else { path.move(to: p); drawing = true }
                }
                ctx.stroke(path, with: .color(color), style: StrokeStyle(lineWidth: width, lineCap: .round, lineJoin: .round))
            }
            trace(hist.input, TuneTheme.input.opacity(0.8), 1.5)
            trace(hist.output, TuneTheme.accent, 2.5)
        }
        .background(TuneTheme.panel, in: RoundedRectangle(cornerRadius: 12))
        .clipShape(RoundedRectangle(cornerRadius: 12))
        .onChange(of: hist.centre) { c in
            // Follow the singer smoothly; jump when they leave the window.
            guard let c else { return }
            if abs(c - centre) > 5 { centre = c.rounded() } else { centre += (c - centre) * 0.08 }
        }
    }
}

// MARK: - scale notes

/// The 12 notes: tap to cycle Correct → Bypass (left alone) → Remove (never tuned to).
/// Notes outside the scale are dimmed.
struct NoteStrip: View {
    @ObservedObject var model: TuneModel

    var body: some View {
        let allowedByScale = scaleNotes
        let midi = model.value(TuneParam.midiMode) >= 0.5
        HStack(spacing: 5) {
            ForEach(0..<12, id: \.self) { pc in
                let state = model.int(TuneParam.note0 + pc)
                let inScale = allowedByScale.contains(pc)
                Button {
                    model.set(TuneParam.note0 + pc, Float((state + 1) % 3))
                } label: {
                    VStack(spacing: 2) {
                        Text(TuneParam.noteNames[pc]).font(.system(size: 15, weight: .bold, design: .rounded))
                            .strikethrough(state == 2)
                        Text(state == 1 ? "BYPASS" : state == 2 ? "OFF" : inScale ? "TUNE" : "–")
                            .font(.system(size: 8, weight: .bold))
                    }
                    .frame(maxWidth: .infinity, minHeight: 42)
                    .foregroundStyle(color(state: state, inScale: inScale, isTarget: isTarget(pc)))
                    .background(background(state: state, inScale: inScale, isTarget: isTarget(pc)),
                                in: RoundedRectangle(cornerRadius: 8))
                }
                .buttonStyle(.plain)
            }
        }
        .opacity(midi ? 0.55 : 1)
        .overlay(alignment: .trailing) {
            if midi {
                Text("MIDI notes are the targets while any are held")
                    .font(.caption2).padding(4)
                    .background(TuneTheme.background.opacity(0.9), in: RoundedRectangle(cornerRadius: 4))
                    .padding(.trailing, 8)
            }
        }
    }

    private var scaleNotes: Set<Int> {
        let key = model.int(TuneParam.key)
        let mask = Int(pt_scale_mask(Int32(model.int(TuneParam.scale))))
        return Set((0..<12).filter { mask & (1 << (($0 - key + 12) % 12)) != 0 })
    }

    private func isTarget(_ pc: Int) -> Bool {
        let m = model.meter
        return m.voiced != 0 && m.targetNote >= 0 && Int(m.targetNote) % 12 == pc
    }

    private func color(state: Int, inScale: Bool, isTarget: Bool) -> Color {
        if isTarget { return .black }
        if state == 2 || !inScale { return .white.opacity(0.3) }
        return state == 1 ? TuneTheme.bypass : .white
    }

    private func background(state: Int, inScale: Bool, isTarget: Bool) -> Color {
        if isTarget { return TuneTheme.accent }
        if state == 2 || !inScale { return TuneTheme.panel.opacity(0.6) }
        return state == 1 ? TuneTheme.bypass.opacity(0.15) : TuneTheme.panel
    }
}

// MARK: - knob

/// Rotary control: drag up/down (150 pt covers the full range),
/// double-tap to reset.
struct Knob: View {
    let title: String
    let value: Float
    let range: ClosedRange<Float>
    let defaultValue: Float
    var bipolar = false
    var step: Float = 0
    let format: (Float) -> String
    let onChange: (Float) -> Void

    @State var dragStart: Float?

    private var norm: CGFloat { CGFloat((value - range.lowerBound) / (range.upperBound - range.lowerBound)) }

    var body: some View {
        VStack(spacing: 3) {
            ZStack {
                Circle().trim(from: 0, to: 0.75)
                    .stroke(Color.white.opacity(0.12), style: StrokeStyle(lineWidth: 5, lineCap: .round))
                    .rotationEffect(.degrees(135))
                let from = bipolar ? min(0.375, 0.75 * norm) : 0
                let to = bipolar ? max(0.375, 0.75 * norm) : 0.75 * norm
                Circle().trim(from: from, to: max(to, from + 0.002))
                    .stroke(TuneTheme.accent, style: StrokeStyle(lineWidth: 5, lineCap: .round))
                    .rotationEffect(.degrees(135))
                Text(format(value))
                    .font(.system(size: 11, weight: .semibold, design: .rounded).monospacedDigit())
                    .minimumScaleFactor(0.7)
                    .lineLimit(1)
                    .padding(.horizontal, 6)
            }
            .frame(width: 60, height: 60)
            .contentShape(Rectangle())
            .gesture(
                DragGesture(minimumDistance: 1)
                    .onChanged { g in
                        if dragStart == nil { dragStart = value }
                        let span = range.upperBound - range.lowerBound
                        var v = (dragStart ?? value) + Float(-g.translation.height / 150) * span
                        if step > 0 { v = (v / step).rounded() * step }
                        onChange(min(max(v, range.lowerBound), range.upperBound))
                    }
                    .onEnded { _ in dragStart = nil }
            )
            .simultaneousGesture(TapGesture(count: 2).onEnded { onChange(defaultValue) })
            Text(title).font(.system(size: 10, weight: .semibold)).foregroundStyle(.secondary).lineLimit(1)
        }
        .frame(minWidth: 70)
    }
}
