import AppIntents
import SwiftUI
import WidgetKit

struct StationIntent: WidgetConfigurationIntent {
    static let title: LocalizedStringResource = "Measuring station"
    static let description = IntentDescription("Choose which gauge the times come from.")

    // The website's own default.
    @Parameter(title: "Measuring station", default: .ribe)
    var station: Station
}

struct Provider: AppIntentTimelineProvider {
    func placeholder(in context: Context) -> Entry { Entry(date: .now, feed: nil) }

    func snapshot(for intent: StationIntent, in context: Context) async -> Entry {
        let station = intent.station.rawValue
        let feed = try? await Feed.load(station: station)
        return Entry(date: .now, feed: feed ?? Feed.saved(station: station))
    }

    func timeline(for intent: StationIntent, in context: Context) async -> Timeline<Entry> {
        let station = intent.station.rawValue
        let fresh = try? await Feed.load(station: station)
        let now = Date.now
        guard let feed = fresh ?? Feed.saved(station: station) else {
            return Timeline(entries: [Entry(date: now, feed: nil)], policy: .after(now + 10 * 60))
        }
        // One entry per change, plus one that takes the answer down when it gets too old.
        let changes = feed.steps.map(\.from) + feed.sun.flatMap { [$0.rise, $0.set] } + [feed.validUntil]
        // And one every ten minutes, to move the clock's dot along.
        let ticks = stride(from: 600.0, to: feed.validUntil.timeIntervalSince(now), by: 600).map { now + $0 }
        let dates = [now] + Set((changes + ticks).filter { $0 > now && $0 <= feed.validUntil }).sorted()
        // Come back soon after an opening is due: only a new measurement can confirm it.
        let due = feed.steps.first { $0.state == .due }.map { max($0.from, now) + 10 * 60 }
        let next = min(now + 20 * 60, due ?? .distantFuture)
        return Timeline(entries: dates.map { Entry(date: $0, feed: feed) }, policy: .after(next))
    }
}

enum Design { case poster, dial }

struct WidgetView: View {
    @Environment(\.widgetFamily) private var family
    @Environment(\.widgetRenderingMode) private var mode
    @Environment(\.showsWidgetContainerBackground) private var showsBackground
    var design: Design
    var entry: Entry

    var body: some View {
        let plain = mode != .fullColor || !showsBackground
        Group {
            switch (family, design) {
            case (.accessoryInline, _): InlineView(entry: entry)
            case (.accessoryRectangular, _): RectangularView(entry: entry)
            case (_, .poster): PosterView(entry: entry, family: family, plain: plain)
            case (_, .dial): DialView(entry: entry, family: family, plain: plain)
            }
        }
        .containerBackground(for: .widget) {
            switch design {
            case .poster: PosterScene(entry: entry, wide: family == .systemMedium)
            case .dial: DialBackdrop(night: entry.night)
            }
        }
    }
}

/// Two designs, side by side where you add a widget.
@main
struct MandoWidgets: WidgetBundle {
    var body: some Widget {
        PosterWidget()
        DialWidget()
    }
}

struct PosterWidget: Widget {
    var body: some WidgetConfiguration {
        AppIntentConfiguration(kind: "mando.poster", intent: StationIntent.self, provider: Provider()) { WidgetView(design: .poster, entry: $0) }
            .configurationDisplayName("Mandø poster")
            .description("A picture of the road and the water, with the time you need.")
            .supportedFamilies([.systemSmall, .systemMedium, .accessoryRectangular, .accessoryInline])
            .contentMarginsDisabled()
    }
}

struct DialWidget: Widget {
    var body: some WidgetConfiguration {
        AppIntentConfiguration(kind: "mando.clock", intent: StationIntent.self, provider: Provider()) { WidgetView(design: .dial, entry: $0) }
            .configurationDisplayName("Mandø clock")
            .description("The green part of the ring is when you can drive. The red dot is now.")
            .supportedFamilies([.systemSmall, .systemMedium])
            .contentMarginsDisabled()
    }
}
