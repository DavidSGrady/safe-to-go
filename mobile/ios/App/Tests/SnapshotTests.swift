import SwiftUI
import WidgetKit
import XCTest

/// Draws the widgets in every state, in both languages, and keeps the pictures.
/// Also checks the few decisions the phone makes itself.
@MainActor
final class SnapshotTests: XCTestCase {
    private func moment(_ text: String) -> Date { ISO8601DateFormatter().date(from: text)! }

    /// A day at Ribe: low in the morning, over the road from about 14 to 18.
    private func feed(at now: Date, cm: Int, _ state: Feed.State, _ time: Date?) -> Feed {
        let start = moment("2026-12-22T00:00:00Z")
        let curve = (-9...126).map { i -> Feed.Point in
            let t = start.addingTimeInterval(Double(i) * 1200)
            let hours = t.timeIntervalSince(moment("2026-12-22T15:00:00Z")) / 3600
            return Feed.Point(t: t, cm: Int(12 + 82 * cos(hours / 12.4 * 2 * .pi)), measured: t <= now)
        }.filter { $0.t >= now - 3 * 3600 && $0.t <= now + 21 * 3600 }
        return Feed(
            station: "9006701", validUntil: now + 80 * 60, limit: 50,
            measured: .init(t: now - 600, cm: cm),
            steps: [.init(from: now, state: state, time: time)],
            windows: [
                .init(start: moment("2026-12-22T05:00:00Z"), deadline: moment("2026-12-22T12:05:00Z")),
                .init(start: moment("2026-12-22T17:10:00Z"), deadline: moment("2026-12-23T00:40:00Z")),
            ],
            sun: [.init(rise: moment("2026-12-22T07:50:00Z"), set: moment("2026-12-22T14:55:00Z"))],
            curve: curve)
    }

    func testPictures() throws {
        let day = moment("2026-12-22T09:20:00Z"), wet = moment("2026-12-22T14:20:00Z"), dusk = moment("2026-12-22T17:12:00Z")
        let open = feed(at: day, cm: -58, .go, moment("2026-12-22T12:05:00Z"))
        let cases: [(String, Entry)] = [
            ("1-go", Entry(date: day, feed: open)),
            ("2-wait", Entry(date: wet, feed: feed(at: wet, cm: 91, .wait, moment("2026-12-22T17:10:00Z")))),
            ("3-due", Entry(date: dusk, feed: feed(at: dusk, cm: 52, .due, moment("2026-12-23T00:40:00Z")))),
            ("4-go-night", Entry(date: dusk, feed: feed(at: dusk, cm: 38, .go, moment("2026-12-23T00:40:00Z")))),
            ("5-tomorrow", Entry(date: dusk, feed: feed(at: dusk, cm: 73, .wait, moment("2026-12-23T05:35:00Z")))),
            ("6-old", Entry(date: day + 81 * 60, feed: open)),
        ]
        Art.bundle = Bundle(for: Self.self)
        XCTAssertNotNil(UIImage(named: "Mill", in: Art.bundle, with: nil))
        for language in ["da", "en"] {
            let path = try XCTUnwrap(Bundle(for: Self.self).path(forResource: language, ofType: "lproj"))
            Words.bundle = try XCTUnwrap(Bundle(path: path))
            Words.language = language
            for (name, entry) in cases {
                let picture = HStack(spacing: 20) {
                    card(PosterView(entry: entry, family: .systemSmall), PosterScene(entry: entry, wide: false), small)
                    card(PosterView(entry: entry, family: .systemMedium), PosterScene(entry: entry, wide: true), medium)
                    card(DialView(entry: entry, family: .systemSmall), DialBackdrop(night: entry.night), small)
                    card(DialView(entry: entry, family: .systemMedium), DialBackdrop(night: entry.night), medium)
                    RectangularView(entry: entry).foregroundStyle(.white).frame(width: 160, height: 72).padding(12).background(Color(hex: 0x3c4a5a))
                }.padding(20).background(Color(hex: 0x9fb0b8))
                let renderer = ImageRenderer(content: picture)
                renderer.scale = 3
                let shot = XCTAttachment(image: try XCTUnwrap(renderer.uiImage))
                shot.name = "\(language)-\(name)"
                shot.lifetime = .keepAlways
                add(shot)
            }
        }
    }

    private let small = CGSize(width: 170, height: 170), medium = CGSize(width: 364, height: 170)

    private func card(_ view: some View, _ backdrop: some View, _ size: CGSize) -> some View {
        view.frame(width: size.width, height: size.height)
            .background(backdrop)
            .clipShape(RoundedRectangle(cornerRadius: 24, style: .continuous))
    }

    func testOldNumbersGiveNoAnswer() {
        let now = moment("2026-12-22T09:20:00Z")
        let f = feed(at: now, cm: -58, .go, moment("2026-12-22T12:05:00Z"))
        XCTAssertNotNil(Answer(feed: f, at: f.validUntil - 1).time)
        XCTAssertEqual(Answer(feed: f, at: f.validUntil).tone, .quiet)
        XCTAssertNil(Answer(feed: f, at: f.validUntil).time)
        XCTAssertEqual(Answer(feed: nil, at: now).tone, .quiet)
    }

    func testTheRingNeverPromisesMoreThanTheAnswer() {
        let now = moment("2026-12-22T09:20:00Z")
        func openings(_ state: Feed.State) -> [Entry.Opening] { Entry(date: now, feed: feed(at: now, cm: 40, state, now + 3600)).openings }
        XCTAssertEqual(openings(.go).map(\.sure), [true, true])
        XCTAssertEqual(openings(.due).map(\.sure), [false, true])
        XCTAssertEqual(openings(.wait).count, 1)
        let f = feed(at: now, cm: 40, .go, now + 3600)
        XCTAssertTrue(Entry(date: f.validUntil, feed: f).openings.isEmpty)
        XCTAssertTrue(Entry(date: f.validUntil, feed: f).trips.isEmpty)
    }

    func testStepsFollowTheClock() {
        let now = moment("2026-12-22T09:20:00Z")
        var f = feed(at: now, cm: -58, .go, now + 600)
        f.steps.append(.init(from: now + 600, state: .wait, time: now + 7200))
        XCTAssertEqual(Answer(feed: f, at: now + 599).tone, .go)
        XCTAssertEqual(Answer(feed: f, at: now + 600).tone, .no)
    }

    func testDecodesTheServersAnswer() throws {
        let json = #"{"version":1,"station":"9006701","generatedAt":1797925535317,"validUntil":1797928800000,"limit":50,"measured":{"t":1797923400000,"cm":-26},"steps":[{"from":1797925535317,"state":"go","time":null}],"windows":[{"start":1797901800000,"deadline":null}],"sun":[{"rise":1797926100000.5,"set":1797951600000}],"curve":[{"t":1797915600000,"cm":-53,"measured":true}]}"#
        XCTAssertEqual(try Feed.decode(Data(json.utf8)).limit, 50)
    }
}
