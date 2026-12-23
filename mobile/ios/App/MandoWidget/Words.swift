import Foundation

func say(_ key: String.LocalizationValue) -> String {
    String(localized: key, bundle: Words.bundle)
}

/// Times are Mandø's, whatever zone the phone is in.
enum Words {
    // Variables so the picture tests can switch language.
    static var bundle = Bundle.main
    static var language = Bundle.main.preferredLocalizations.first ?? "en"

    static let zone = TimeZone(identifier: "Europe/Copenhagen")!
    static var calendar: Calendar = {
        var c = Calendar(identifier: .gregorian)
        c.timeZone = zone
        return c
    }()
    static var locale: Locale { Locale(identifier: language) }

    static func time(_ date: Date) -> String {
        let f = DateFormatter()
        f.locale = locale
        f.timeZone = zone
        f.dateFormat = language.hasPrefix("da") ? "HH.mm" : "HH:mm"
        return f.string(from: date)
    }

    /// "i morgen", "torsdag"; nil for today.
    static func day(_ date: Date, from now: Date) -> String? {
        let days = calendar.dateComponents([.day], from: calendar.startOfDay(for: now), to: calendar.startOfDay(for: date)).day ?? 0
        if days == 0 { return nil }
        return days == 1 ? say("tomorrow") : name(date, "EEEE")
    }

    /// "I dag", "Torsdag", at the start of a row.
    static func weekday(_ date: Date, from now: Date) -> String {
        if calendar.isDate(date, inSameDayAs: now) { return say("Today") }
        let day = name(date, "EEEE")
        return day.prefix(1).uppercased() + day.dropFirst()
    }

    /// "ons", "Wed"; nil for today.
    static func shortDay(_ date: Date, from now: Date) -> String? {
        calendar.isDate(date, inSameDayAs: now) ? nil : name(date, "EEE").replacingOccurrences(of: ".", with: "")
    }

    private static func name(_ date: Date, _ format: String) -> String {
        let f = DateFormatter()
        f.locale = locale
        f.timeZone = zone
        f.dateFormat = format
        return f.string(from: date)
    }

    static func signed(_ cm: Int) -> String {
        cm > 0 ? "+\(cm)" : cm < 0 ? "\u{2212}\(-cm)" : "0"
    }
}

/// The one thing a widget says, in the words of the website.
struct Answer {
    enum Tone { case go, no, check, quiet }
    var tone: Tone
    /// Short verdict, "Kan køres nu".
    var badge: String
    /// "Kør senest", or the whole message when there is no time to give.
    var lead: String
    var time: String?

    init(feed: Feed?, at now: Date) {
        guard let feed, let step = feed.step(at: now) else {
            self.init(tone: .quiet, badge: say("No fresh numbers"), lead: say("Tap to see the water level"))
            return
        }
        func lead(_ text: String, _ date: Date) -> String {
            Words.day(date, from: now).map { "\(text) \($0)" } ?? text
        }
        switch step.state {
        case .go:
            let badge = say("You can cross now")
            if let t = step.time {
                self.init(tone: .go, badge: badge, lead: lead(say("Leave by"), t), time: Words.time(t))
            } else {
                self.init(tone: .go, badge: badge, lead: say("No last departure in the forecast"))
            }
        case .due:
            self.init(tone: .check, badge: say("Check first"), lead: say("The road should be opening. Tap to see the water level"))
        case .wait:
            let badge = say("You can’t cross now")
            if let t = step.time {
                self.init(tone: .no, badge: badge, lead: lead(say("Wait until"), t), time: Words.time(t))
            } else {
                self.init(tone: .no, badge: badge, lead: say("No times right now"))
            }
        case .none:
            self.init(tone: .no, badge: say("You can’t cross now"), lead: say("No times in the forecast"))
        case .unknown:
            self.init(tone: .quiet, badge: say("We’re missing data"), lead: say("Tap to see the water level"))
        }
    }

    init(tone: Tone, badge: String, lead: String, time: String? = nil) {
        self.tone = tone
        self.badge = badge
        self.lead = lead
        self.time = time
    }
}
