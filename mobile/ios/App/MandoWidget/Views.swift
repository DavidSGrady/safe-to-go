import CoreText
import SwiftUI
import WidgetKit

struct Entry: TimelineEntry {
    var date: Date
    var feed: Feed?

    var answer: Answer { Answer(feed: feed, at: date) }
    var night: Bool { feed?.isNight(at: date) ?? false }

    struct Opening { var from: Date; var to: Date; var sure: Bool }

    /// When you can set off, from now on. One that has begun counts only when
    /// the answer is "go"; when it still has to be measured it isn't sure.
    var openings: [Opening] {
        guard let feed, let step = feed.step(at: date) else { return [] }
        return feed.windows.compactMap { w in
            let to = w.deadline ?? feed.curve.last?.t ?? w.start
            let begun = w.start <= date
            guard to > date, !begun || step.state == .go || step.state == .due else { return nil }
            return Opening(from: max(w.start, date), to: to, sure: !begun || step.state == .go)
        }
    }

    struct Trip: Identifiable { var id: Int; var day: String; var from: String; var latest: String }

    /// The same as rows: "Onsdag 04.00 10.41".
    var trips: [Trip] {
        guard let feed, let step = feed.step(at: date) else { return [] }
        let rows = feed.windows.filter { w in
            (w.deadline ?? .distantFuture) > date && (w.start > date || step.state == .go || step.state == .due)
        }
        return rows.prefix(3).enumerated().map { i, w in
            let going = w.start <= date
            return Trip(id: i, day: going ? say("Today") : Words.weekday(w.start, from: date),
                        from: going && step.state == .go ? say("now") : Words.time(w.start),
                        latest: w.deadline.map(Words.time) ?? "\u{2013}")
        }
    }

    /// "Derefter ons 04.00–10.41", or the whole of the opening being waited for.
    var next: String? {
        guard let feed, let step = feed.step(at: date), let w = feed.windows.first(where: { $0.start > date }) else { return nil }
        let hours = w.deadline.map { "\(Words.time(w.start))\u{2013}\(Words.time($0))" } ?? say("from \(Words.time(w.start))")
        let text = Words.shortDay(w.start, from: date).map { "\($0) \(hours)" } ?? hours
        return step.state == .wait ? say("Drive \(text)") : say("Then \(text)")
    }
}

extension Color {
    init(hex: UInt32) {
        self.init(red: Double(hex >> 16 & 255) / 255, green: Double(hex >> 8 & 255) / 255, blue: Double(hex & 255) / 255)
    }
}

/// The poster's letters and drawings.
enum Art {
    enum Weight: String { case medium = "Oswald-Medium", bold = "Oswald-Bold" }

    // A variable so the picture tests can use their own copy.
    static var bundle = Bundle.main
    private static let registered: Void = {
        for name in ["Oswald-Medium", "Oswald-Bold"] {
            if let url = bundle.url(forResource: name, withExtension: "ttf") { CTFontManagerRegisterFontsForURL(url as CFURL, .process, nil) }
        }
    }()

    static func font(_ weight: Weight, _ size: CGFloat) -> Font {
        _ = registered
        return .custom(weight.rawValue, fixedSize: size)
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
