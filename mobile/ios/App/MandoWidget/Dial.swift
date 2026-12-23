import SwiftUI
import WidgetKit

/// A twelve-hour clock whose ring is the next twelve hours: green when you can
/// set off, blue when you can't, and a red dot for now.
struct DialView: View {
    var entry: Entry
    var family: WidgetFamily
    var plain = false

    private var ink: Color { plain ? .primary : Color(hex: entry.night ? 0xf5f7f6 : 0x12262c) }
    private var soft: Color { plain ? .primary : Color(hex: entry.night ? 0xa9b7ba : 0x54676d) }

    var body: some View {
        GeometryReader { space in
            let u = space.size.height / 340
            HStack(spacing: 0) {
                ZStack {
                    DialRing(entry: entry, plain: plain)
                    centre(u)
                }
                .frame(width: space.size.height, height: space.size.height)
                if family == .systemMedium {
                    list(u)
                        .padding(.leading, 24 * u)
                        .padding(.trailing, 34 * u)
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                }
            }
        }
    }

    private func centre(_ u: CGFloat) -> some View {
        let a = entry.answer
        return VStack(spacing: 0) {
            if let time = a.time {
                Text(a.lead).font(.system(size: 23 * u, weight: .semibold)).foregroundStyle(soft).multilineTextAlignment(.center)
                    .lineLimit(2).frame(width: 140 * u)
                Text(time).font(.system(size: 66 * u, weight: .bold)).tracking(-2.2 * u).monospacedDigit().foregroundStyle(ink)
                    .lineLimit(1).frame(width: 186 * u).padding(.vertical, -4 * u)
            } else {
                Text(a.badge).font(.system(size: 32 * u, weight: .bold)).multilineTextAlignment(.center).foregroundStyle(ink)
                    .lineLimit(3).frame(width: 172 * u).padding(.bottom, 8 * u)
            }
            if let feed = entry.feed, let m = feed.measured {
                Text(say("\(Words.signed(m.cm)) cm at \(Words.time(m.t))")).font(.system(size: 21 * u, weight: .bold)).foregroundStyle(ink).lineLimit(1).frame(width: 176 * u)
                Text(say("Limit \(Words.signed(feed.limit))")).font(.system(size: 20 * u, weight: .semibold)).foregroundStyle(soft).lineLimit(1).frame(width: 130 * u)
            }
        }
        .monospacedDigit()
        .minimumScaleFactor(0.6)
    }

    @ViewBuilder private func list(_ u: CGFloat) -> some View {
        let rows = entry.trips
        if rows.isEmpty {
            Text(entry.answer.lead).font(.system(size: 28 * u, weight: .semibold)).foregroundStyle(ink).minimumScaleFactor(0.7)
                .frame(maxWidth: .infinity, alignment: .leading)
        } else {
            VStack(spacing: 0) {
                HStack {
                    Spacer()
                    Text(say("From")).frame(width: 96 * u, alignment: .leading)
                    Text(say("Latest")).frame(width: 96 * u, alignment: .trailing)
                }
                .font(.system(size: 21 * u, weight: .semibold))
                .foregroundStyle(soft)
                .padding(.bottom, 8 * u)
                ForEach(rows) { row in
                    HStack {
                        Text(row.day).font(.system(size: 24 * u, weight: .medium))
                        Spacer(minLength: 0)
                        Text(row.from).font(.system(size: 28 * u, weight: .semibold)).frame(width: 96 * u, alignment: .leading)
                        Text(row.latest).font(.system(size: 28 * u, weight: .bold)).frame(width: 96 * u, alignment: .trailing)
                    }
                    .foregroundStyle(ink)
                    .padding(.vertical, 8 * u)
                    .overlay(alignment: .bottom) { soft.opacity(0.35).frame(height: 0.75) }
                }
                if let station = entry.feed.flatMap({ Station(rawValue: $0.station) }) {
                    Text(say("Measured at \(station.name)")).font(.system(size: 21 * u, weight: .medium)).foregroundStyle(soft)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(.top, 16 * u)
                }
            }
            .monospacedDigit()
            .lineLimit(1)
            .minimumScaleFactor(0.65)
        }
    }
}

struct DialRing: View {
    var entry: Entry
    var plain: Bool
    /// Stops short of a full turn, so the end doesn't run into now.
    private static let span: TimeInterval = 11.3 * 3600

    var body: some View {
        let night = entry.night, now = entry.date
        let known = entry.feed?.step(at: now) != nil
        let shut: Color = plain ? .primary.opacity(0.25) : !known ? Color(hex: night ? 0x3a4447 : 0xd9dddb) : Color(hex: night ? 0x2d6f86 : 0x9cc7d4)
        let open: Color = plain ? .primary : Color(hex: night ? 0x4fd08a : 0x1c8a52)
        let check: Color = plain ? .primary.opacity(0.6) : Color(hex: night ? 0xf0b45a : 0xd98a1c)
        let tick: Color = plain ? .primary.opacity(0.5) : Color(hex: night ? 0x7d8d91 : 0x7b8b8f)

        ZStack {
            Canvas { g, size in
                let k = Kit(size)
                if known {
                    k.arc(&g, from: now, to: now + Self.span, shut)
                } else {
                    g.stroke(Path(ellipseIn: CGRect(x: k.mid - k.r, y: k.mid - k.r, width: 2 * k.r, height: 2 * k.r)), with: .color(shut), lineWidth: k.thick)
                }
                for hour in 0..<12 {
                    let long = hour % 3 == 0, a = CGFloat(hour) / 12 * 2 * .pi
                    g.stroke(Path { $0.move(to: k.at(a, 112)); $0.addLine(to: k.at(a, long ? 98 : 104)) }, with: .color(tick),
                             style: StrokeStyle(lineWidth: (long ? 5 : 3) * k.u, lineCap: .round))
                }
            }
            if known {
                Canvas { g, size in
                    let k = Kit(size)
                    for w in entry.openings where w.from < now + Self.span {
                        k.arc(&g, from: w.from, to: min(w.to, now + Self.span), w.sure ? open : check)
                    }
                }
                .widgetAccentable()
                GeometryReader { space in
                    let k = Kit(space.size), p = k.at(Kit.angle(now), 136)
                    Circle().frame(width: 38 * k.u, height: 38 * k.u).position(p).blendMode(.destinationOut)
                    Circle().fill(plain ? Color.primary : Color(hex: 0xe8513a)).frame(width: 26 * k.u, height: 26 * k.u).position(p)
                }
            }
        }
        // Lets the dot cut its gap out of the ring, whatever lies behind.
        .compositingGroup()
        .accessibilityHidden(true)
    }

    /// Clock geometry on a dial 340 units across.
    private struct Kit {
        var u, mid, r, thick: CGFloat
        init(_ size: CGSize) { u = size.height / 340; mid = 170 * u; r = 136 * u; thick = 26 * u }

        static func angle(_ d: Date) -> CGFloat {
            let c = Words.calendar.dateComponents([.hour, .minute], from: d)
            return CGFloat((c.hour! % 12) * 60 + c.minute!) / 720 * 2 * .pi
        }
        func at(_ a: CGFloat, _ radius: CGFloat) -> CGPoint { CGPoint(x: mid + radius * u * sin(a), y: mid - radius * u * cos(a)) }
        func arc(_ g: inout GraphicsContext, from: Date, to: Date, _ color: Color) {
            let a = Self.angle(from) - .pi / 2
            let turn = CGFloat(to.timeIntervalSince(from) / 43200) * 2 * .pi
            let p = Path { $0.addArc(center: CGPoint(x: mid, y: mid), radius: r, startAngle: .radians(a), endAngle: .radians(a + turn), clockwise: false) }
            g.stroke(p, with: .color(color), lineWidth: thick)
        }
    }
}

struct DialBackdrop: View {
    var night: Bool
    var body: some View { Color(hex: night ? 0x101719 : 0xfbfbf8) }
}
