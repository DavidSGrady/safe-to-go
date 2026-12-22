import SwiftUI
import WidgetKit

struct Entry: TimelineEntry {
    var date: Date
    var feed: Feed?

    var answer: Answer { Answer(feed: feed, at: date) }
    var night: Bool { feed?.isNight(at: date) ?? false }
    /// Too old for an answer is too old for a picture of the water too.
    var over: Int? { feed.flatMap { f in f.step(at: date) == nil ? nil : f.measured.map { $0.cm - f.limit } } }
}

/// Ink on the sky, or the system's own when the phone tints the widget or removes the picture.
struct Ink {
    var strong: Color
    var badge: Color
    var onBadge: Color

    init(_ tone: Answer.Tone, night: Bool, plain: Bool) {
        if plain {
            strong = .primary
            badge = .primary.opacity(0.18)
            onBadge = .primary
            return
        }
        strong = night ? Color(hex: 0xf2f6f5) : Color(hex: 0x12262c)
        onBadge = .white
        switch tone {
        case .go: badge = Color(hex: 0x17683f)
        case .no: badge = Color(hex: 0xa3352a)
        case .check: badge = Color(hex: 0x855400)
        case .quiet: badge = Color(hex: 0x4c5c56)
        }
    }
}

struct AnswerBlock: View {
    var entry: Entry
    var ink: Ink
    private var symbol: String {
        switch entry.answer.tone {
        case .go: "checkmark"
        case .no: "xmark"
        case .check, .quiet: "questionmark"
        }
    }

    var body: some View {
        let a = entry.answer
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 4) {
                Image(systemName: symbol).font(.system(size: 9, weight: .heavy))
                Text(a.badge).font(.system(size: 12, weight: .semibold))
            }
            .lineLimit(1)
            .minimumScaleFactor(0.8)
            .foregroundStyle(ink.onBadge)
            .padding(.horizontal, 8)
            .padding(.vertical, 4)
            .background(ink.badge, in: Capsule())
            .padding(.leading, -2)

            if let time = a.time {
                Text(a.lead).font(.system(size: 14, weight: .medium)).lineLimit(1).minimumScaleFactor(0.75).padding(.top, 7)
                Text(time).font(.system(size: 36, weight: .semibold)).monospacedDigit().tracking(-1.2).padding(.top, -4)
            } else {
                Text(a.lead).font(.system(size: 14, weight: .semibold)).lineLimit(3).minimumScaleFactor(0.8).padding(.top, 8)
            }
        }
        .foregroundStyle(ink.strong)
    }
}

/// The measured water and the limit, so people can judge for themselves.
struct LevelLine: View {
    var entry: Entry
    var color: Color
    var body: some View {
        if let feed = entry.feed, let m = feed.measured {
            VStack(alignment: .leading, spacing: 0) {
                Text(say("\(Words.signed(m.cm)) cm at \(Words.time(m.t))")).font(.system(size: 12, weight: .semibold))
                Text(say("Limit \(Words.signed(feed.limit)) cm")).font(.system(size: 11, weight: .medium))
            }
            .monospacedDigit()
            .lineLimit(1)
            .minimumScaleFactor(0.8)
            .foregroundStyle(color)
        }
    }
}

struct SmallView: View {
    var entry: Entry
    var plain = false
    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            AnswerBlock(entry: entry, ink: Ink(entry.answer.tone, night: entry.night, plain: plain))
            Spacer(minLength: 0)
            // White on the water; without water it stands on the sand.
            LevelLine(entry: entry, color: plain ? .primary : entry.over == nil && !entry.night ? Color(hex: 0x12262c) : .white)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
        .padding(EdgeInsets(top: 14, leading: 15, bottom: 11, trailing: 12))
    }
}

struct MediumView: View {
    var entry: Entry
    var plain = false
    var body: some View {
        let ink = Ink(entry.answer.tone, night: entry.night, plain: plain)
        HStack(spacing: 12) {
            VStack(alignment: .leading, spacing: 0) {
                AnswerBlock(entry: entry, ink: ink)
                Spacer(minLength: 0)
                LevelLine(entry: entry, color: ink.strong)
            }
            .frame(width: 136, alignment: .leading)
            if let feed = entry.feed, feed.step(at: entry.date) != nil {
                LevelChart(feed: feed, now: entry.date, night: entry.night, plain: plain)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
        .padding(EdgeInsets(top: 14, leading: 15, bottom: 12, trailing: 15))
    }
}

/// The water against the limit for the rest of the day: solid is measured,
/// dashed is forecast, green along the bottom is when you can set off.
struct LevelChart: View {
    var feed: Feed
    var now: Date
    var night: Bool
    var plain: Bool

    var body: some View {
        Canvas { g, size in
            let points = feed.curve
            guard let first = points.first?.t, let last = points.last?.t, last > first else { return }
            let ink: Color = plain ? .primary : night ? Color(hex: 0xf2f6f5) : Color(hex: 0x12262c)
            let water: Color = plain ? .primary : Color(hex: night ? 0x7cc4d8 : 0x2a7489)
            let red: Color = plain ? .primary : Color(hex: night ? 0xf0988c : 0xa3352a)
            let green: Color = plain ? .primary : Color(hex: night ? 0x6fd19c : 0x17683f)

            let plot = CGRect(x: 0, y: 4, width: size.width - 25, height: size.height - 4 - 24)
            let levels = points.map(\.cm) + [feed.limit]
            let low = CGFloat(levels.min()!) - 6, high = CGFloat(levels.max()!) + 6
            func x(_ d: Date) -> CGFloat { min(max(d.timeIntervalSince(first) / last.timeIntervalSince(first), 0), 1) * plot.width }
            func y(_ cm: Int) -> CGFloat { plot.maxY - (CGFloat(cm) - low) / (high - low) * plot.height }
            func line(_ part: [Feed.Point]) -> Path { Path { $0.addLines(part.map { CGPoint(x: x($0.t), y: y($0.cm)) }) } }

            var area = line(points)
            area.addLine(to: CGPoint(x: plot.maxX, y: plot.maxY))
            area.addLine(to: CGPoint(x: 0, y: plot.maxY))
            g.fill(area, with: .color(water.opacity(0.2)))

            let limit = y(feed.limit)
            g.stroke(Path { $0.move(to: CGPoint(x: 0, y: limit)); $0.addLine(to: CGPoint(x: plot.maxX, y: limit)) }, with: .color(red), lineWidth: 1.2)
            g.draw(Text(verbatim: Words.signed(feed.limit)).font(.system(size: 11, weight: .semibold)).foregroundStyle(red), at: CGPoint(x: size.width, y: limit), anchor: .trailing)

            let measured = points.filter(\.measured)
            let forecast = points.filter { !$0.measured }
            g.stroke(line(measured), with: .color(water), style: StrokeStyle(lineWidth: 2.2, lineCap: .round, lineJoin: .round))
            g.stroke(line(measured.suffix(1) + forecast), with: .color(water), style: StrokeStyle(lineWidth: 2, lineCap: .round, lineJoin: .round, dash: [3.5, 3.5]))
            if let m = feed.measured {
                let dot = CGRect(x: x(m.t) - 3.5, y: y(m.cm) - 3.5, width: 7, height: 7)
                g.fill(Path(ellipseIn: dot), with: .color(ink))
            }

            for window in feed.windows {
                let from = max(window.start, now), to = min(window.deadline ?? last, last)
                guard to > from else { continue }
                let bar = CGRect(x: x(from), y: plot.maxY + 4, width: max(x(to) - x(from), 2), height: 4)
                g.fill(Path(roundedRect: bar, cornerRadius: 2), with: .color(green))
            }
            // Every sixth hour on the clock.
            var tick = Words.calendar.startOfDay(for: first)
            while tick <= last {
                if tick >= first, x(tick) > 8, x(tick) < plot.maxX - 8 {
                    let hour = Words.calendar.component(.hour, from: tick)
                    g.draw(Text(verbatim: String(format: "%02d", hour)).font(.system(size: 10, weight: .medium)).foregroundStyle(ink.opacity(0.75)), at: CGPoint(x: x(tick), y: size.height), anchor: .bottom)
                }
                tick = Words.calendar.date(byAdding: .hour, value: 6, to: tick)!
            }
        }
        .accessibilityHidden(true)
    }
}

/// What lies behind the words on the Home Screen.
struct Backdrop: View {
    var entry: Entry
    var family: WidgetFamily
    var body: some View {
        ZStack(alignment: .bottom) {
            Sky(night: entry.night)
            if family == .systemSmall {
                RoadScene(over: entry.over, night: entry.night, roadAt: 0.36, millAt: 0.87).frame(height: 76)
            }
        }
    }
}

// Lock Screen

struct RectangularView: View {
    var entry: Entry
    var body: some View {
        let a = entry.answer
        VStack(alignment: .leading, spacing: 0) {
            if let time = a.time {
                Text(a.lead).font(.system(size: 13, weight: .medium))
                Text(time).font(.system(size: 25, weight: .semibold)).monospacedDigit().tracking(-0.6).padding(.vertical, -2).widgetAccentable()
                if let feed = entry.feed, let m = feed.measured {
                    Text(say("\(Words.signed(m.cm)) cm, limit \(Words.signed(feed.limit))")).font(.system(size: 13)).monospacedDigit()
                }
            } else {
                Text(a.badge).font(.system(size: 14, weight: .semibold)).widgetAccentable()
                Text(a.lead).font(.system(size: 13)).lineLimit(2)
            }
        }
        .minimumScaleFactor(0.8)
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

struct InlineView: View {
    var entry: Entry
    var body: some View {
        let a = entry.answer
        Text(a.time.map { "\(a.lead) \($0)" } ?? a.badge)
    }
}
