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
        var sky, disc, sand, sea, ditch, road, edge, grass, light, strip: Color
        static let day = Palette(sky: 0xf3e3bf, disc: 0xe9992f, sand: 0xd9c08c, sea: 0x2c7a74, ditch: 0x1f5f60, road: 0xf7ecd0, edge: 0x7d5a38, grass: 0x8c9a3f, light: 0xb3b95a, strip: 0x1f5f60)
        static let dark = Palette(sky: 0x15293a, disc: 0xf1dfb4, sand: 0x8a7f63, sea: 0x1b4a55, ditch: 0x123640, road: 0xd9cfb4, edge: 0x5b4a35, grass: 0x4a5a34, light: 0x667445, strip: 0x0e1e2b)
        init(sky: UInt32, disc: UInt32, sand: UInt32, sea: UInt32, ditch: UInt32, road: UInt32, edge: UInt32, grass: UInt32, light: UInt32, strip: UInt32) {
            self.sky = Color(hex: sky); self.disc = Color(hex: disc); self.sand = Color(hex: sand); self.sea = Color(hex: sea); self.ditch = Color(hex: ditch)
            self.road = Color(hex: road); self.edge = Color(hex: edge); self.grass = Color(hex: grass); self.light = Color(hex: light); self.strip = Color(hex: strip)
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
            let mill = CGPoint(x: w - (wide ? 116 : 50), y: top - 8)
            let r: CGFloat = wide ? 84 : 40
            g.fill(Path(ellipseIn: CGRect(x: mill.x - r, y: top - (wide ? 56 : 28) - r, width: 2 * r, height: 2 * r)), with: .color(c.disc))
            if night {
                let stars: [(CGFloat, CGFloat)] = wide ? [(328, 44), (258, 92), (38, 40), (208, 34), (300, 130)] : [(34, 60), (66, 92)]
                for (x, y) in stars {
                    g.fill(Path(ellipseIn: CGRect(x: w - x - 2, y: y - 2, width: 4, height: 4)), with: .color(c.disc))
                }
            }

            // The road runs from two points on the floor to one on the horizon.
            let far: CGFloat = wide ? 452 : 212
            let near: (CGFloat, CGFloat) = wide ? (far - 190, far - 10) : (far - 150, far - 20)
            func sides(_ y: CGFloat) -> (CGFloat, CGFloat) {
                let u = (y - top) / (floor - top)
                return (far - 3 + (near.0 - far + 3) * u, far + 3 + (near.1 - far - 3) * u)
            }

            switch road {
            case .open:
                band(c.sea, top, floor)
                let edges: [CGFloat] = [top, top + 8, top + 20, top + 40, top + 66, floor]
                for i in 0..<5 {
                    let y0 = edges[i], y1 = edges[i + 1]
                    if i % 2 == 1 { band(c.sand, y0, y1); continue }
                    let a = sides(y0), b = sides(y1), pool = far * 0.35
                    fill(c.sand, [(0, y0), (a.0 - pool * 0.5, y0), (b.0 - pool, y1), (0, y1)])
                    fill(c.sand, [(a.1 + pool * 0.7, y0), (w, y0), (w, y1), (b.1 + pool, y1)])
                }
                fill(c.ditch, [(far - 5, top), (far + 8, top), (near.1 + 44, floor), (near.0 - 34, floor)])
                fill(c.edge, [(far - 3, top), (far + 5, top), (near.1 + 16, floor), (near.0 - 10, floor)])
                fill(c.road, [(far - 3, top), (far + 3, top), (near.1, floor), (near.0, floor)])
            case .flooded:
                band(c.sea, top, floor)
                let shore = top + (wide ? 28 : 33), s = sides(shore)
                fill(c.ditch.opacity(0.45), [(far - 3, top), (far + 3, top), (s.1, shore), (s.0, shore)])
                let ripples: [(CGFloat, CGFloat, CGFloat)] = wide
                    ? [(30, 214, 110), (200, 226, 60), (540, 240, 90), (620, 226, 80), (60, 250, 90), (330, 208, 40)]
                    : [(20, 212, 60), (250, 222, 70), (60, 232, 50), (280, 250, 46), (10, 262, 40)]
                for (x, y, length) in ripples {
                    g.fill(Path(roundedRect: CGRect(x: x, y: y, width: length, height: 3), cornerRadius: 1.5), with: .color(Color(hex: night ? 0x3f7c86 : 0x6fb3a6)))
                }
                fill(c.edge, [(s.0 - 6, shore), (s.1 + 7, shore), (near.1 + 16, floor), (near.0 - 10, floor)])
                fill(c.road, [(s.0, shore), (s.1, shore), (near.1, floor), (near.0, floor)])
                g.fill(Path(roundedRect: CGRect(x: s.0 - 16, y: shore - 2, width: s.1 - s.0 + 34, height: 5), cornerRadius: 2.5), with: .color(Color(hex: 0xfbf5e6)))
            case .unknown:
                // Nothing about the water or the road: we don't know.
                band(c.sand, top, floor)
            }

            // Mandø.
            let shore = far - (wide ? 200 : 110)
            fill(c.grass, [(shore, top + 1), (shore + 34, top - 9), (w, top - 9), (w, top + 1)])
            fill(c.light, [(shore + 34, top - 9), (w, top - 9), (w, top - 6), (shore + 24, top - 6)])
            if road != .unknown { fill(c.road, [(far - 3, top + 1), (far + 3, top + 1), (far + 2, top - 9), (far - 1, top - 9)]) }
            picture("Mill", mill, wide ? 111 : 58, 222 / 198)

            if road != .unknown {
                let y: CGFloat = road == .open ? 260 : 281, s = sides(y - 5)
                picture("Car", CGPoint(x: (s.0 + s.1) / 2 + 5, y: y), (wide ? 63 : 52) * (road == .open ? 0.92 : 1), 92 / 112)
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
