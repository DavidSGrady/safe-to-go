import AppIntents
import SwiftUI
import WidgetKit

enum Station: String, AppEnum {
    case ribe = "9006701"
    case mando = "9007101"

    static let typeDisplayRepresentation: TypeDisplayRepresentation = "Measuring station"
    static let caseDisplayRepresentations: [Station: DisplayRepresentation] = [
        .ribe: "Ribe Kammersluse",
        .mando: "Mandø",
    ]
}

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
        let dates = [now] + Set(changes.filter { $0 > now && $0 <= feed.validUntil }).sorted()
        // Come back soon after an opening is due: only a new measurement can confirm it.
        let due = feed.steps.first { $0.state == .due }.map { max($0.from, now) + 10 * 60 }
        let next = min(now + 20 * 60, due ?? .distantFuture)
        return Timeline(entries: dates.map { Entry(date: $0, feed: feed) }, policy: .after(next))
    }
}

struct WidgetView: View {
    @Environment(\.widgetFamily) private var family
    @Environment(\.widgetRenderingMode) private var mode
    @Environment(\.showsWidgetContainerBackground) private var showsBackground
    var entry: Entry

    var body: some View {
        let plain = mode != .fullColor || !showsBackground
        Group {
            switch family {
            case .accessoryInline: InlineView(entry: entry)
            case .accessoryRectangular: RectangularView(entry: entry)
            case .systemMedium: MediumView(entry: entry, plain: plain)
            default: SmallView(entry: entry, plain: plain)
            }
        }
        .containerBackground(for: .widget) {
            if family == .systemSmall || family == .systemMedium { Backdrop(entry: entry, family: family) }
        }
    }
}

@main
struct MandoWidget: Widget {
    var body: some WidgetConfiguration {
        AppIntentConfiguration(kind: "mando.crossing", intent: StationIntent.self, provider: Provider()) { WidgetView(entry: $0) }
            .configurationDisplayName("Drive to Mandø")
            .description("When you can cross, and how high the water is.")
            .supportedFamilies([.systemSmall, .systemMedium, .accessoryRectangular, .accessoryInline])
            .contentMarginsDisabled()
    }
}
