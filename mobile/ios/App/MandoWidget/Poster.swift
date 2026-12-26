import SwiftUI
import WidgetKit

/// The travel poster from the sign on the island: the road to the mill, with the
/// car on its way when it's open and waiting at the water's edge when it isn't.
/// Everything is drawn on a sheet 340 units high, scaled to the widget.
struct PosterView: View {
    var entry: Entry
    var family: WidgetFamily
    var plain = false

    var body: some View {
        GeometryReader { space in
            let sheet = PosterSheet(size: space.size, wide: family == .systemMedium)
            let a = entry.answer
            let ink: Color = plain ? .primary : Color(hex: entry.night ? 0xf6ecd2 : 0x1d2b33)
            let label: Color = plain ? .primary : Color(hex: entry.night ? 0xf0b45a : 0x9a3522)
            let strip: Color = plain ? .primary : Color(hex: 0xfbf5e6)
            let left: CGFloat = sheet.wide ? 34 : 26
            let room = sheet.width - 2 * left

            ZStack(alignment: .topLeading) {
                if let time = a.time {
                    sheet.text(a.lead, .medium, sheet.wide ? 30 : 27, x: left, top: 24, width: room).foregroundStyle(label)
                    sheet.text(time, .bold, sheet.wide ? 112 : 94, x: left - 2, top: 58, width: room).foregroundStyle(ink).widgetAccentable()
                } else {
                    sheet.text(a.badge, .bold, sheet.wide ? 44 : 38, x: left, top: 26, width: room).foregroundStyle(ink).widgetAccentable()
                    sheet.text(a.lead, .medium, sheet.wide ? 28 : 25, x: left, top: sheet.wide ? 82 : 76, width: sheet.wide ? 380 : 218, lines: 3).foregroundStyle(ink)
                }
                HStack(spacing: 8 * sheet.scale) {
                    if let feed = entry.feed, let m = feed.measured {
                        Text(say("\(Words.signed(m.cm)) cm at \(Words.time(m.t))"))
                        Spacer(minLength: 0)
                        if sheet.wide {
                            Text(say("Limit \(Words.signed(feed.limit)) cm"))
                            Spacer(minLength: 0)
                            if let next = entry.next { Text(next) }
                        } else {
                            Text(say("Limit \(Words.signed(feed.limit))"))
                        }
                    }
                }
                .font(Art.font(.medium, 22 * sheet.scale))
                .lineLimit(1)
                .minimumScaleFactor(0.7)
                .foregroundStyle(strip)
                .frame(width: room * sheet.scale, height: 54 * sheet.scale)
                .offset(x: left * sheet.scale, y: PosterSheet.floor * sheet.scale)
            }
        }
    }
}

struct PosterSheet {
    static let horizon: CGFloat = 196
    /// Where the picture ends and the strip with the numbers begins.
    static let floor: CGFloat = 286

    var scale: CGFloat
    var width: CGFloat
    var wide: Bool

    init(size: CGSize, wide: Bool) {
        scale = max(size.height, 1) / 340
        width = size.width / scale
        self.wide = wide
    }

    func text(_ words: String, _ weight: Art.Weight, _ size: CGFloat, x: CGFloat, top: CGFloat, width: CGFloat, lines: Int = 1) -> some View {
        Text(words)
            .font(Art.font(weight, size * scale))
            .lineLimit(lines)
            .minimumScaleFactor(0.6)
            .fixedSize(horizontal: false, vertical: true)
            .frame(width: width * scale, alignment: .leading)
            // Oswald's own line is half again as tall as its letters.
            .offset(x: x * scale, y: (top - size * 0.24) * scale)
    }
}

struct PosterScene: View {
    enum Road { case open, flooded, unknown }
    var road: Road
    var night: Bool
    var wide: Bool

    private struct Palette {
        var sky, disc, sand, sea, ditch, road, edge, grass, light, strip, shade, dune, fence, twigs, post, shadow: Color
        static let day = Palette(sky: 0xf3e3bf, disc: 0xe9992f, sand: 0xd9c08c, sea: 0x2c7a74, ditch: 0x1f5f60, road: 0xf7ecd0, edge: 0x7d5a38, grass: 0x8c9a3f, light: 0xb3b95a, strip: 0x1f5f60, shade: 0x6d7d31, dune: 0xc9ad76, fence: 0x4a2f22, twigs: 0xb9824a, post: 0x2f1d15, shadow: 0xddc796)
        static let dark = Palette(sky: 0x15293a, disc: 0xf1dfb4, sand: 0x8a7f63, sea: 0x1b4a55, ditch: 0x123640, road: 0xd9cfb4, edge: 0x5b4a35, grass: 0x4a5a34, light: 0x667445, strip: 0x0e1e2b, shade: 0x38472a, dune: 0x776d54, fence: 0x2c2019, twigs: 0x7d6040, post: 0x1c1410, shadow: 0x968b6f)
        init(sky: UInt32, disc: UInt32, sand: UInt32, sea: UInt32, ditch: UInt32, road: UInt32, edge: UInt32, grass: UInt32, light: UInt32, strip: UInt32,
             shade: UInt32, dune: UInt32, fence: UInt32, twigs: UInt32, post: UInt32, shadow: UInt32) {
            self.sky = Color(hex: sky); self.disc = Color(hex: disc); self.sand = Color(hex: sand); self.sea = Color(hex: sea); self.ditch = Color(hex: ditch)
            self.road = Color(hex: road); self.edge = Color(hex: edge); self.grass = Color(hex: grass); self.light = Color(hex: light); self.strip = Color(hex: strip)
            self.shade = Color(hex: shade); self.dune = Color(hex: dune); self.fence = Color(hex: fence); self.twigs = Color(hex: twigs); self.post = Color(hex: post); self.shadow = Color(hex: shadow)
        }
    }

    var body: some View {
        Canvas { g, size in
            let sheet = PosterSheet(size: size, wide: wide)
            g.scaleBy(x: sheet.scale, y: sheet.scale)
            let w = sheet.width, top = PosterSheet.horizon, floor = PosterSheet.floor
            let c = night ? Palette.dark : Palette.day

            func fill(_ color: Color, _ points: [(CGFloat, CGFloat)]) {
                g.fill(Path { $0.addLines(points.map { CGPoint(x: $0.0, y: $0.1) }); $0.closeSubpath() }, with: .color(color))
            }
            func band(_ color: Color, _ from: CGFloat, _ to: CGFloat) {
                g.fill(Path(CGRect(x: 0, y: from, width: w, height: to - from)), with: .color(color))
            }
            func picture(_ name: String, _ foot: CGPoint, _ width: CGFloat, _ ratio: CGFloat) {
                g.draw(Image(name, bundle: Art.bundle), in: CGRect(x: foot.x - width / 2, y: foot.y - width * ratio, width: width, height: width * ratio))
            }

            // Sky, with the sun or the moon behind the mill.
            band(c.sky, 0, top + 1)
            let mill = CGPoint(x: w - (wide ? 116 : 51), y: top - 4)
            let r: CGFloat = wide ? 75 : 42
            g.fill(Path(ellipseIn: CGRect(x: mill.x - r, y: top - (wide ? 50 : 28) - r, width: 2 * r, height: 2 * r)), with: .color(c.disc))
            if night {
                let stars: [(CGFloat, CGFloat)] = wide ? [(328, 44), (258, 92), (38, 40), (208, 34), (300, 130)] : [(34, 60), (66, 92)]
                for (x, y) in stars {
                    g.fill(Path(ellipseIn: CGRect(x: w - x - 2, y: y - 2, width: 4, height: 4)), with: .color(c.disc))
                }
            }

            // The road to the island as in the film about it: seen from behind the car, in metres.
            // x is to the right of the road's middle, y above it, z away from us.
            // The same drawing as android/…/widget/Poster.kt: change one, change both.
            let far = w * (wide ? 0.54 : 0.578)
            let focus: CGFloat = 466.7, eye: CGFloat = 3.3
            let flats: CGFloat = -1.3, hedge: CGFloat = -0.55, brink: CGFloat = 50, away: CGFloat = 325
            func at(_ x: CGFloat, _ y: CGFloat, _ z: CGFloat) -> (CGFloat, CGFloat) {
                (far + focus * (x - 1.2) / z, top + focus * (eye - y) / z)
            }
            /// A strip from one distance to another along the road, between two lines at their own heights.
            func strip(_ color: Color, _ a: (CGFloat, CGFloat), _ b: (CGFloat, CGFloat), _ z0: CGFloat, _ z1: CGFloat) {
                fill(color, [at(a.0, a.1, z0), at(b.0, b.1, z0), at(b.0, b.1, z1), at(a.0, a.1, z1)])
            }
            func lane(to end: CGFloat) {
                strip(c.edge, (-4.1, flats), (-2.6, 0), 7, end)
                strip(c.edge, (2.6, 0), (4.1, flats), 7, end)
                strip(c.road, (-2.6, 0), (2.6, 0), 7, end)
            }

            switch road {
            case .open:
                band(c.sea, top, floor)
                // Rows of brushwood fences across the flats, the farthest first. Some fields are dry, some still hold water.
                for row in stride(from: 16, through: 0, by: -1) {
                    let z = CGFloat(row) * 17 - 2, near = max(z, 7.5)
                    for side in [-1, 1] {
                        let s = CGFloat(side)
                        for field in stride(from: 3, through: 0, by: -1) {
                            let noise: Double = sin(Double(row * 2 + side) * 12.98 + Double(field) * 78.23) * 43758.5
                            let dry = abs(noise).truncatingRemainder(dividingBy: 1)
                            let x = 7.6 + CGFloat(field) * 15
                            if dry >= 0.3 { strip(c.sand, (s * x, flats), (s * (x + 15), flats), near, z + 17) }
                            if dry > 0.6 { strip(c.dune, (s * (x + 5.2), flats), (s * (x + 12), flats), max(z + 6.8, 7.5), max(z + 8, 7.5)) }
                        }
                        if z <= 7.6 { continue }
                        let a = s * 7.6, b = s * 67.6
                        strip(c.twigs, (a, hedge), (b, hedge), z, z + 0.5)
                        fill(c.fence, [at(a, hedge, z), at(b, hedge, z), at(b, flats, z), at(a, flats, z)])
                        if z < 75 {
                            for i in 0..<40 {
                                let p = at(s * (8 + CGFloat(i) * 1.5), hedge + 0.13, z)
                                if p.0 > -5, p.0 < w + 5 {
                                    g.fill(Path(CGRect(x: p.0, y: p.1, width: max(0.5, focus * 0.16 / z), height: at(0, flats, z).1 - p.1)), with: .color(c.post))
                                }
                            }
                        }
                    }
                }
                strip(c.ditch, (-7, flats - 0.1), (7, flats - 0.1), 7, away)
                lane(to: away)
            case .flooded:
                band(c.sea, top, floor)
                let ripples: [(CGFloat, CGFloat, CGFloat)] = wide
                    ? [(30, 214, 110), (200, 226, 60), (540, 240, 90), (620, 226, 80), (60, 250, 90), (330, 208, 40)]
                    : [(20, 212, 60), (250, 222, 70), (60, 232, 50), (280, 250, 46), (10, 262, 40)]
                for (x, y, length) in ripples {
                    g.fill(Path(roundedRect: CGRect(x: x * w / (wide ? 728 : 340), y: y, width: length, height: 3), cornerRadius: 1.5), with: .color(Color(hex: night ? 0x3f7c86 : 0x6fb3a6)))
                }
                // Under water from the shore and out.
                strip(c.ditch.opacity(0.45), (-2.6, 0), (2.6, 0), brink, away)
                lane(to: brink)
                let l = at(-3.8, 0, brink), r = at(3.8, 0, brink)
                g.fill(Path(roundedRect: CGRect(x: l.0, y: l.1 - 2, width: r.0 - l.0, height: 5), cornerRadius: 2.5), with: .color(Color(hex: 0xfbf5e6)))
            case .unknown:
                // Nothing about the water or the road: we don't know.
                band(c.sand, top, floor)
            }

            // Mandø behind its dyke, on both sides of the road.
            let shore = far - (wide ? 203 : 120), slope: CGFloat = wide ? 69 : 47, foot = top + 10, crown = top - 4.7
            fill(c.grass, [(shore, foot), (shore + slope, crown), (w, crown), (w, foot)])
            fill(c.light, [(shore + slope, crown), (w, crown), (w, crown + 2.3), (shore + slope * 0.85, crown + 2.3)])
            fill(c.shade, [(shore, foot), (shore + 7, foot - 1.7), (w, foot - 1.7), (w, foot)])
            if road != .unknown { fill(c.road, [(far - 7, foot + 0.3), (far + 3.6, foot + 0.3), (far + 1, crown), (far - 4.4, crown)]) }
            picture("Mill", mill, wide ? 94 : 52, 222 / 198)

            if road != .unknown {
                // The car's shadow, then the car.
                let p = at(-0.25, 0, 18.5)
                fill(c.shadow, [(p.0 + 22, p.1 - 1), (p.0 - 27, p.1 + 7), (p.0 - 70, p.1 + 7), (p.0 - 34, p.1 - 19), (p.0 + 9, p.1 - 19)])
                picture("Car", CGPoint(x: p.0 + 7, y: p.1), 67, 92 / 112)
            }
            band(c.strip, floor, 341)
        }
        .accessibilityHidden(true)
    }
}

extension PosterScene {
    /// Only an answer of "go" draws the road open.
    init(entry: Entry, wide: Bool) {
        let road: Road = switch entry.answer.tone {
        case .go: .open
        case .no, .check: .flooded
        case .quiet: .unknown
        }
        self.init(road: road, night: entry.night, wide: wide)
    }
}
