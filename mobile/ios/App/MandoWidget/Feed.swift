import AppIntents
import Foundation

enum Station: String, AppEnum {
    case ribe = "9006701"
    case mando = "9007101"

    static let typeDisplayRepresentation: TypeDisplayRepresentation = "Measuring station"
    static let caseDisplayRepresentations: [Station: DisplayRepresentation] = [
        .ribe: "Ribe Kammersluse",
        .mando: "Mandø",
    ]

    var name: String {
        switch self {
        case .ribe: "Ribe Kammersluse"
        case .mando: "Mandø"
        }
    }
}

/// Mirrors `WidgetFeed` in src/lib/widget.ts. The server decides what to say and
/// when; nothing in here works out whether the road is open.
struct Feed: Decodable {
    enum State: String, Decodable { case go, due, wait, none, unknown }
    struct Step: Decodable { var from: Date; var state: State; var time: Date? }
    struct Measured: Decodable { var t: Date; var cm: Int }
    struct Window: Decodable { var start: Date; var deadline: Date? }
    struct Sun: Decodable { var rise: Date; var set: Date }
    struct Point: Decodable { var t: Date; var cm: Int; var measured: Bool }

    var station: String
    var validUntil: Date
    var limit: Int
    var measured: Measured?
    var steps: [Step]
    var windows: [Window]
    var sun: [Sun]
    var curve: [Point]

    static func decode(_ data: Data) throws -> Feed {
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .millisecondsSince1970
        return try decoder.decode(Feed.self, from: data)
    }

    static func load(station: String) async throws -> Feed {
        let base = Bundle.main.object(forInfoDictionaryKey: "SiteURL") as? String ?? ""
        guard var url = URLComponents(string: base + "/api/widget") else { throw URLError(.badURL) }
        url.queryItems = [URLQueryItem(name: "station", value: station)]
        guard let address = url.url else { throw URLError(.badURL) }
        let request = URLRequest(url: address, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 15)
        let (data, response) = try await URLSession.shared.data(for: request)
        guard (response as? HTTPURLResponse)?.statusCode == 200 else { throw URLError(.badServerResponse) }
        let feed = try decode(data)
        UserDefaults.standard.set(data, forKey: "feed.\(station)")
        return feed
    }

    /// The last one that arrived, for when there is no coverage. It still goes
    /// quiet at its own `validUntil`.
    static func saved(station: String) -> Feed? {
        UserDefaults.standard.data(forKey: "feed.\(station)").flatMap { try? decode($0) }
    }

    /// Nil once the numbers are too old to give an answer.
    func step(at date: Date) -> Step? {
        date >= validUntil ? nil : steps.last { $0.from <= date } ?? steps.first
    }

    func isNight(at date: Date) -> Bool {
        !sun.contains { $0.rise <= date && date <= $0.set }
    }
}
