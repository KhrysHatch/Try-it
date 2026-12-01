import SwiftUI
import UIKit

/// Multitouch piano keyboard. Velocity comes from where you strike the key: nearer
/// the front edge = louder (like playing closer to the key tip on a real piano).
/// Sliding a finger glisses across keys.
struct KeyboardView: UIViewRepresentable {
    let lowestNote: Int
    let octaves: Int
    let onNoteOn: (Int, Int) -> Void
    let onNoteOff: (Int) -> Void

    func makeUIView(context: Context) -> KeyboardUIView {
        let v = KeyboardUIView()
        v.isMultipleTouchEnabled = true
        v.backgroundColor = .black
        update(v)
        return v
    }

    func updateUIView(_ uiView: KeyboardUIView, context: Context) { update(uiView) }

    private func update(_ v: KeyboardUIView) {
        if v.lowestNote != lowestNote || v.octaves != octaves {
            v.releaseAll()
            v.lowestNote = lowestNote
            v.octaves = octaves
            v.setNeedsDisplay()
        }
        v.onNoteOn = onNoteOn
        v.onNoteOff = onNoteOff
    }
}

final class KeyboardUIView: UIView {
    var lowestNote = 48
    var octaves = 2
    var onNoteOn: ((Int, Int) -> Void)?
    var onNoteOff: ((Int) -> Void)?

    private var touchNotes: [ObjectIdentifier: Int] = [:]
    private var held: [Int: Int] = [:]  // note -> touch count

    private static let blackOffsets: [Int: CGFloat] = [1: 0.62, 3: 1.72, 6: 3.6, 8: 4.68, 10: 5.76]
    private static let whiteSemis = [0, 2, 4, 5, 7, 9, 11]

    private var whiteCount: Int { octaves * 7 + 1 }
    private var whiteWidth: CGFloat { bounds.width / CGFloat(whiteCount) }
    private var blackWidth: CGFloat { whiteWidth * 0.62 }
    private var blackHeight: CGFloat { bounds.height * 0.6 }

    override func draw(_ rect: CGRect) {
        guard let ctx = UIGraphicsGetCurrentContext() else { return }
        let ww = whiteWidth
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
        }
        for o in 0..<octaves {
            for (semi, off) in Self.blackOffsets {
                let note = lowestNote + o * 12 + semi
                let x = (CGFloat(o * 7) + off) * ww
                let r = CGRect(x: x, y: 0, width: blackWidth, height: blackHeight)
                ctx.setFillColor((held[note] != nil ? UIColor(red: 1, green: 0.55, blue: 0.15, alpha: 1) : UIColor(white: 0.1, alpha: 1)).cgColor)
                ctx.addPath(UIBezierPath(roundedRect: r, byRoundingCorners: [.bottomLeft, .bottomRight], cornerRadii: CGSize(width: 3, height: 3)).cgPath)
                ctx.fillPath()
            }
        }
    }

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
        held.removeAll(); touchNotes.removeAll()
        setNeedsDisplay()
    }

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
}
