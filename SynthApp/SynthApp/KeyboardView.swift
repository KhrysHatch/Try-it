import SwiftUI
import UIKit

/// Multitouch piano keyboard, also playable from a hardware keyboard ("Musical
/// Typing", toggled with ⌘K, GarageBand layout):
///
///     W E   T Y U   O P          <- black keys
///    A S D F G H J K L ; '       <- white keys (A = C)
///    Z / X  octave down / up      C / V  velocity down / up
///    Tab    sustain               1 / 2  pitch bend down / up
///    3–8    modulation (3 = off)
///
/// Touch velocity comes from where you strike the key: nearer the front = louder.
struct KeyboardView: UIViewRepresentable {
    let lowestNote: Int
    let octaves: Int
    var typingEnabled = false
    var typingVelocity = 100
    let onNoteOn: (Int, Int) -> Void
    let onNoteOff: (Int) -> Void
    var onTyping: (TypingCommand) -> Void = { _ in }

    func makeUIView(context: Context) -> KeyboardUIView {
        let v = KeyboardUIView()
        v.isMultipleTouchEnabled = true
        v.backgroundColor = .black
        update(v)
        return v
    }

    func updateUIView(_ uiView: KeyboardUIView, context: Context) { update(uiView) }

    private func update(_ v: KeyboardUIView) {
        v.onNoteOn = onNoteOn
        v.onNoteOff = onNoteOff
        v.onTyping = onTyping
        v.typingVelocity = typingVelocity
        if v.lowestNote != lowestNote || v.octaves != octaves {
            v.releaseAll()
            v.lowestNote = lowestNote
            v.octaves = octaves
            v.setNeedsDisplay()
        }
        if v.typingEnabled != typingEnabled {
            v.typingEnabled = typingEnabled
            if !typingEnabled { v.releaseTypedNotes() }
            v.setNeedsDisplay()
        }
        // Keep keyboard focus while typing is on (sheets and menus can take it).
        if typingEnabled && !v.isFirstResponder && v.window != nil {
            DispatchQueue.main.async { v.becomeFirstResponder() }
        }
    }
}

final class KeyboardUIView: UIView {
    var lowestNote = 48
    var octaves = 2
    var typingEnabled = false
    var typingVelocity = 100
    var onNoteOn: ((Int, Int) -> Void)?
    var onNoteOff: ((Int) -> Void)?
    var onTyping: ((TypingCommand) -> Void)?

    private var touchNotes: [ObjectIdentifier: Int] = [:]
    private var typedNotes: [UIKeyboardHIDUsage: Int] = [:]
    private var held: [Int: Int] = [:]  // note -> number of fingers/keys holding it

    private static let blackOffsets: [Int: CGFloat] = [1: 0.62, 3: 1.72, 6: 3.6, 8: 4.68, 10: 5.76]
    private static let whiteSemis = [0, 2, 4, 5, 7, 9, 11]

    /// Physical key -> semitone above the keyboard's lowest C (GarageBand Musical Typing).
    private static let typingMap: [UIKeyboardHIDUsage: Int] = [
        .keyboardA: 0, .keyboardW: 1, .keyboardS: 2, .keyboardE: 3, .keyboardD: 4,
        .keyboardF: 5, .keyboardT: 6, .keyboardG: 7, .keyboardY: 8, .keyboardH: 9,
        .keyboardU: 10, .keyboardJ: 11, .keyboardK: 12, .keyboardO: 13, .keyboardL: 14,
        .keyboardP: 15, .keyboardSemicolon: 16, .keyboardQuote: 17,
    ]
    private static let typingLabels: [Int: String] = [
        0: "A", 1: "W", 2: "S", 3: "E", 4: "D", 5: "F", 6: "T", 7: "G", 8: "Y", 9: "H",
        10: "U", 11: "J", 12: "K", 13: "O", 14: "L", 15: "P", 16: ";", 17: "'",
    ]
    private static let modLevels: [UIKeyboardHIDUsage: Float] = [
        .keyboard3: 0, .keyboard4: 0.2, .keyboard5: 0.4, .keyboard6: 0.6, .keyboard7: 0.8, .keyboard8: 1.0,
    ]

    override var canBecomeFirstResponder: Bool { true }

    override func didMoveToWindow() {
        super.didMoveToWindow()
        if window != nil && typingEnabled { becomeFirstResponder() }
    }

    // MARK: drawing

    private var whiteCount: Int { octaves * 7 + 1 }
    private var whiteWidth: CGFloat { bounds.width / CGFloat(whiteCount) }
    private var blackWidth: CGFloat { whiteWidth * 0.62 }
    private var blackHeight: CGFloat { bounds.height * 0.6 }

    override func draw(_ rect: CGRect) {
        guard let ctx = UIGraphicsGetCurrentContext() else { return }
        let ww = whiteWidth
        let labelFont = UIFont.systemFont(ofSize: 11, weight: .bold)
        for i in 0..<whiteCount {
            let note = lowestNote + (i / 7) * 12 + Self.whiteSemis[i % 7]
            let r = CGRect(x: CGFloat(i) * ww, y: 0, width: ww, height: bounds.height).insetBy(dx: 1, dy: 0)
            ctx.setFillColor((held[note] != nil ? UIColor(red: 1, green: 0.75, blue: 0.45, alpha: 1) : UIColor(white: 0.93, alpha: 1)).cgColor)
            ctx.addPath(UIBezierPath(roundedRect: r, byRoundingCorners: [.bottomLeft, .bottomRight], cornerRadii: CGSize(width: 5, height: 5)).cgPath)
            ctx.fillPath()
            if note % 12 == 0 {
                let label = "C\(note / 12 - 1)" as NSString
                label.draw(at: CGPoint(x: r.minX + 4, y: bounds.height - 18),
                           withAttributes: [.font: UIFont.systemFont(ofSize: 10, weight: .semibold), .foregroundColor: UIColor.gray])
            }
            if typingEnabled, let key = Self.typingLabels[note - lowestNote] {
                drawKeyLabel(key, centerX: r.midX, y: bounds.height - 40, font: labelFont, color: UIColor(red: 0.85, green: 0.45, blue: 0.05, alpha: 1))
            }
        }
        for o in 0..<octaves {
            for (semi, off) in Self.blackOffsets {
                let note = lowestNote + o * 12 + semi
                let x = (CGFloat(o * 7) + off) * ww
                let r = CGRect(x: x, y: 0, width: blackWidth, height: blackHeight)
                ctx.setFillColor((held[note] != nil ? UIColor(red: 1, green: 0.55, blue: 0.15, alpha: 1) : UIColor(white: 0.1, alpha: 1)).cgColor)
                ctx.addPath(UIBezierPath(roundedRect: r, byRoundingCorners: [.bottomLeft, .bottomRight], cornerRadii: CGSize(width: 3, height: 3)).cgPath)
                ctx.fillPath()
                if typingEnabled, let key = Self.typingLabels[note - lowestNote] {
                    drawKeyLabel(key, centerX: r.midX, y: blackHeight - 20, font: labelFont, color: UIColor(red: 1, green: 0.7, blue: 0.35, alpha: 1))
                }
            }
        }
    }

    private func drawKeyLabel(_ text: String, centerX: CGFloat, y: CGFloat, font: UIFont, color: UIColor) {
        let s = text as NSString
        let attrs: [NSAttributedString.Key: Any] = [.font: font, .foregroundColor: color]
        let size = s.size(withAttributes: attrs)
        s.draw(at: CGPoint(x: centerX - size.width / 2, y: y), withAttributes: attrs)
    }

    // MARK: note bookkeeping

    private func note(at p: CGPoint) -> Int? {
        guard bounds.contains(p) else { return nil }
        let ww = whiteWidth
        if p.y < blackHeight {
            for o in 0..<octaves {
                for (semi, off) in Self.blackOffsets {
                    let x = (CGFloat(o * 7) + off) * ww
                    if p.x >= x && p.x <= x + blackWidth { return lowestNote + o * 12 + semi }
                }
            }
        }
        let i = min(Int(p.x / ww), whiteCount - 1)
        return lowestNote + (i / 7) * 12 + Self.whiteSemis[i % 7]
    }

    private func velocity(at p: CGPoint, note: Int) -> Int {
        let isBlack = Self.blackOffsets[((note - lowestNote) % 12 + 12) % 12] != nil
        let h = isBlack ? blackHeight : bounds.height
        let t = max(0, min(1, p.y / h))
        return Int(45 + t * 82)  // 45..127
    }

    private func press(_ n: Int, vel: Int) {
        guard n >= 0 && n <= 127 else { return }
        held[n, default: 0] += 1
        if held[n] == 1 { onNoteOn?(n, vel) }
        setNeedsDisplay()
    }

    private func lift(_ n: Int) {
        guard let c = held[n] else { return }
        if c <= 1 { held[n] = nil; onNoteOff?(n) } else { held[n] = c - 1 }
        setNeedsDisplay()
    }

    func releaseAll() {
        for n in held.keys { onNoteOff?(n) }
        held.removeAll(); touchNotes.removeAll(); typedNotes.removeAll()
        setNeedsDisplay()
    }

    func releaseTypedNotes() {
        for (_, n) in typedNotes { lift(n) }
        typedNotes.removeAll()
    }

    // MARK: touch

    override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent?) {
        for t in touches {
            let p = t.location(in: self)
            if let n = note(at: p) { touchNotes[ObjectIdentifier(t)] = n; press(n, vel: velocity(at: p, note: n)) }
        }
    }

    override func touchesMoved(_ touches: Set<UITouch>, with event: UIEvent?) {
        for t in touches {
            let id = ObjectIdentifier(t)
            let p = t.location(in: self)
            let n = note(at: p)
            if n != touchNotes[id] {
                if let old = touchNotes[id] { lift(old) }
                if let n { touchNotes[id] = n; press(n, vel: velocity(at: p, note: n)) } else { touchNotes[id] = nil }
            }
        }
    }

    override func touchesEnded(_ touches: Set<UITouch>, with event: UIEvent?) {
        for t in touches {
            if let n = touchNotes.removeValue(forKey: ObjectIdentifier(t)) { lift(n) }
        }
    }

    override func touchesCancelled(_ touches: Set<UITouch>, with event: UIEvent?) {
        touchesEnded(touches, with: event)
    }

    // MARK: hardware keyboard (Musical Typing)

    /// Returns true if the press was consumed by Musical Typing.
    private func handleDown(_ key: UIKey) -> Bool {
        guard typingEnabled else { return false }
        // Leave ⌘/⌃/⌥ combinations (⌘K, app shortcuts) to the rest of the app.
        if !key.modifierFlags.intersection([.command, .control, .alternate]).isEmpty { return false }
        let code = key.keyCode
        if let semi = Self.typingMap[code] {
            guard typedNotes[code] == nil else { return true }  // ignore auto-repeat
            let n = lowestNote + semi
            typedNotes[code] = n
            press(n, vel: typingVelocity)
            return true
        }
        switch code {
        case .keyboardZ: onTyping?(.octave(-1))
        case .keyboardX: onTyping?(.octave(1))
        case .keyboardC: onTyping?(.velocity(-16))
        case .keyboardV: onTyping?(.velocity(16))
        case .keyboardTab: onTyping?(.sustain(true))
        case .keyboard1: onTyping?(.bend(-1))
        case .keyboard2: onTyping?(.bend(1))
        default:
            if let m = Self.modLevels[code] { onTyping?(.modulation(m)) } else { return false }
        }
        return true
    }

    private func handleUp(_ key: UIKey) -> Bool {
        guard typingEnabled else { return false }
        let code = key.keyCode
        if let n = typedNotes.removeValue(forKey: code) { lift(n); return true }
        switch code {
        case .keyboardTab: onTyping?(.sustain(false))
        case .keyboard1, .keyboard2: onTyping?(.bend(0))
        default: return Self.typingMap[code] != nil
        }
        return true
    }

    override func pressesBegan(_ presses: Set<UIPress>, with event: UIPressesEvent?) {
        var unhandled = Set<UIPress>()
        for p in presses {
            if let key = p.key, handleDown(key) { continue }
            unhandled.insert(p)
        }
        if !unhandled.isEmpty { super.pressesBegan(unhandled, with: event) }
    }

    override func pressesEnded(_ presses: Set<UIPress>, with event: UIPressesEvent?) {
        var unhandled = Set<UIPress>()
        for p in presses {
            if let key = p.key, handleUp(key) { continue }
            unhandled.insert(p)
        }
        if !unhandled.isEmpty { super.pressesEnded(unhandled, with: event) }
    }

    override func pressesCancelled(_ presses: Set<UIPress>, with event: UIPressesEvent?) {
        pressesEnded(presses, with: event)
    }
}
