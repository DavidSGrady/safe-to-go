import SwiftUI

extension Color {
    init(hex: UInt32) {
        self.init(red: Double(hex >> 16 & 255) / 255, green: Double(hex >> 8 & 255) / 255, blue: Double(hex & 255) / 255)
    }
}

/// The picture on the website: the road from the side, with the water at its
/// height against it. Same colours as src/next/RoadScene.vue.
struct RoadScene: View {
    /// Centimetres over (+) or under (−) the limit; nil draws no water at the road.
    var over: Int?
    var night: Bool
    /// How far down the road lies, and where the mill stands, as parts of the frame.
    var roadAt: CGFloat = 0.72
    var millAt: CGFloat = 0.8

    var body: some View {
        Canvas { g, size in
            let w = size.width, h = size.height
            let road = h * roadAt
            func fill(_ p: Path, _ day: UInt32, _ dark: UInt32, _ opacity: Double = 1) {
                g.fill(p, with: .color(Color(hex: night ? dark : day).opacity(opacity)))
            }

            // Mandø on the horizon.
            var island = Path()
            island.move(to: CGPoint(x: w * 0.38, y: road))
            island.addCurve(to: CGPoint(x: w * 0.72, y: road - 9), control1: CGPoint(x: w * 0.5, y: road), control2: CGPoint(x: w * 0.58, y: road - 8))
            island.addLine(to: CGPoint(x: w, y: road - 10))
            island.addLine(to: CGPoint(x: w, y: road))
            island.closeSubpath()
            fill(island, 0x6f8f86, 0x0b1a24)
            let mill = CGPoint(x: w * millAt, y: road - 9)
            var body = Path()
            body.addLines([CGPoint(x: mill.x - 5, y: mill.y), CGPoint(x: mill.x - 3, y: mill.y - 16), CGPoint(x: mill.x + 3, y: mill.y - 16), CGPoint(x: mill.x + 5, y: mill.y)])
            body.addEllipse(in: CGRect(x: mill.x - 3.4, y: mill.y - 19, width: 6.8, height: 6))
            for i in 0..<4 {
                let turn = CGAffineTransform(translationX: mill.x, y: mill.y - 16).rotated(by: .pi / 9 + .pi / 2 * CGFloat(i))
                body.addPath(Path(CGRect(x: -0.5, y: -12.5, width: 1, height: 12.5)).applying(turn))
                body.addPath(Path(CGRect(x: 0.4, y: -12, width: 2.6, height: 8.5)).applying(turn))
            }
            fill(body, 0x6f8f86, 0x0b1a24)
            for x: CGFloat in [14, 25] where mill.x + x + 9 < w {
                var house = Path()
                let left = mill.x + x, floor = mill.y
                house.addLines([
                    CGPoint(x: left, y: floor), CGPoint(x: left, y: floor - 4), CGPoint(x: left + 2.4, y: floor - 8),
                    CGPoint(x: left + 7, y: floor - 8), CGPoint(x: left + 9.4, y: floor - 4), CGPoint(x: left + 9.4, y: floor),
                ])
                fill(house, 0x6f8f86, 0x0b1a24)
                if night { g.fill(Path(CGRect(x: mill.x + x + 4, y: mill.y - 3.4, width: 1.8, height: 1.8)), with: .color(Color(hex: 0xffd98a))) }
            }

            // Mudflat, bank and road.
            fill(Path(CGRect(x: 0, y: road - 0.5, width: w, height: h - road + 1)), 0xcdbf9c, 0x3a4344)
            fill(Path(CGRect(x: 0, y: road, width: w, height: 9)), 0x8d8567, 0x39413d)
            fill(Path(CGRect(x: 0, y: road - 1.2, width: w, height: 2.4)), 0x46504e, 0x79868a)
            for x in stride(from: CGFloat(14), to: w, by: 34) {
                g.fill(Path(CGRect(x: x - 1.3, y: road - 14, width: 2.6, height: 14)), with: .color(Color(hex: 0x46504e).opacity(0.55)))
                g.fill(Path(CGRect(x: x - 0.8, y: road - 14, width: 1.6, height: 14)), with: .color(.white))
                g.fill(Path(CGRect(x: x - 0.8, y: road - 14, width: 1.6, height: 4)), with: .color(Color(hex: 0xd8452f)))
            }

            guard let over else { return }
            // Flattened at both ends, so extreme tides stay in the picture.
            let y = road + (over > 0 ? -min(10, 3.5 + CGFloat(over) * 0.08) : min(7, 2.5 + CGFloat(-over) * 0.06))
            fill(wave(y - 1.2, 1.8, 46, w, h, 12), 0x3b8aa0, 0x1f5a70, 0.45)
            fill(wave(y + 1.2, 2.2, 62, w, h, 0), 0x3b8aa0, 0x1f5a70, 0.88)
        }
    }

    private func wave(_ y: CGFloat, _ a: CGFloat, _ length: CGFloat, _ w: CGFloat, _ h: CGFloat, _ shift: CGFloat) -> Path {
        var p = Path()
        p.move(to: CGPoint(x: 0, y: h))
        for x in stride(from: 0, through: w + 2, by: 2) {
            p.addLine(to: CGPoint(x: x, y: y + a * sin((x + shift) / length * 2 * .pi)))
        }
        p.addLine(to: CGPoint(x: w + 2, y: h))
        p.closeSubpath()
        return p
    }
}

struct Sky: View {
    var night: Bool
    var body: some View {
        LinearGradient(
            stops: night
                ? [.init(color: Color(hex: 0x0c1c28), location: 0), .init(color: Color(hex: 0x2b5364), location: 0.8)]
                : [.init(color: Color(hex: 0xd3e8ee), location: 0), .init(color: Color(hex: 0xf3efe1), location: 0.72)],
            startPoint: .top, endPoint: .bottom)
    }
}
