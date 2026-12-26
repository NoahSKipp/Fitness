import Foundation

/// The numbers the widgets show, in the shape src/lib/widgets.ts sends them.
struct Snapshot: Codable {
    struct Month: Codable {
        var year = 0
        var month = 0
        var workoutDays: [Int] = []
        var workoutCount = 0
        var totalDurationSeconds = 0.0
        var totalVolumeKg = 0.0
        var streakDays = 0
    }

    struct Day: Codable {
        var date = ""
        var dayType: String?
        var calories = 0.0
        var caloriesTarget = 2000.0
        var protein = 0.0
        var proteinTarget = 150.0
        var carbs = 0.0
        var carbsTarget = 200.0
        var fat = 0.0
        var fatTarget = 70.0
        var waterMl = 0.0
        var waterTargetMl = 2500.0
    }

    var apiBaseUrl = ""
    var authToken = ""
    var weightUnit = "kg"
    var waterUnit = "ml"
    var calendar: Month?
    var nutrition: Day?
    var lastUpdatedMs: Double?

    var signedIn: Bool { !apiBaseUrl.isEmpty && !authToken.isEmpty }
}

enum AnvilStore {
    static let defaults = Signing.appGroup.flatMap { UserDefaults(suiteName: $0) } ?? .standard
    private static let key = "snapshot"

    static func load() -> Snapshot {
        guard let data = defaults.data(forKey: key) else { return Snapshot() }
        return (try? JSONDecoder().decode(Snapshot.self, from: data)) ?? Snapshot()
    }

    static func save(_ snapshot: Snapshot) {
        var next = snapshot
        next.lastUpdatedMs = Date().timeIntervalSince1970 * 1000
        defaults.set(try? JSONEncoder().encode(next), forKey: key)
    }

    static func clear() {
        defaults.removeObject(forKey: key)
    }

    // MARK: Server

    static func get(_ path: String, _ snapshot: Snapshot) async -> [String: Any]? {
        guard snapshot.signedIn, let url = URL(string: snapshot.apiBaseUrl + path) else { return nil }
        var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 10)
        request.setValue("Bearer \(snapshot.authToken)", forHTTPHeaderField: "Authorization")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        guard let (data, response) = try? await URLSession.shared.data(for: request),
              (response as? HTTPURLResponse)?.statusCode == 200 else { return nil }
        return (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
    }

    /// Asks the server for this month and today, and keeps what could not be loaded.
    static func refresh() async -> Snapshot {
        var snapshot = load()
        guard snapshot.signedIn else { return snapshot }
        let calendar = Calendar(identifier: .gregorian)
        let now = Date()
        let parts = calendar.dateComponents([.year, .month], from: now)
        guard let first = calendar.date(from: parts),
              let next = calendar.date(byAdding: .month, value: 1, to: first),
              let before = calendar.date(byAdding: .day, value: -1, to: first) else { return snapshot }
        let today = isoDay.string(from: now)

        async let workouts = get("/api/v1/workouts?from=\(isoDay.string(from: before))&to=\(isoDay.string(from: next))&status=completed&limit=100", snapshot)
        async let summary = get("/api/v1/workouts/analytics/summary?days=30", snapshot)
        async let logs = get("/api/v1/nutrition/logs?from=\(today)&to=\(today)", snapshot)
        let (workoutBody, summaryBody, logBody) = await (workouts, summary, logs)

        var month = snapshot.calendar ?? .init()
        if let list = workoutBody?["workouts"] as? [[String: Any]] {
            // The day it was where the workout took place, if the server knows
            func day(_ workout: [String: Any]) -> DateComponents? {
                guard let start = parseDate(workout["start_time"] as? String) else { return nil }
                var there = calendar
                if let name = workout["time_zone"] as? String, let zone = TimeZone(identifier: name) { there.timeZone = zone }
                return there.dateComponents([.year, .month, .day], from: start)
            }
            let inMonth = list.filter {
                guard let date = day($0) else { return false }
                return date.year == parts.year && date.month == parts.month
            }
            month.year = parts.year ?? 0
            month.month = parts.month ?? 0
            month.workoutDays = Set(inMonth.compactMap { day($0)?.day }).sorted()
            month.workoutCount = inMonth.count
            month.totalDurationSeconds = inMonth.reduce(0) { $0 + number($1["duration_seconds"]) }
            month.totalVolumeKg = inMonth.reduce(0) { $0 + number($1["total_volume_kg"]) }
        }
        if let streak = summaryBody?["current_streak_days"] { month.streakDays = Int(number(streak)) }
        snapshot.calendar = month

        if let day = (logBody?["days"] as? [[String: Any]])?.first {
            let totals = day["totals"] as? [String: Any] ?? [:]
            let target = day["target"] as? [String: Any] ?? [:]
            snapshot.nutrition = .init(
                date: day["date"] as? String ?? today,
                dayType: day["day_type"] as? String,
                calories: number(totals["calories_kcal"]), caloriesTarget: number(target["calories_kcal"], 2000),
                protein: number(totals["protein_g"]), proteinTarget: number(target["protein_g"], 150),
                carbs: number(totals["carbs_g"]), carbsTarget: number(target["carbs_g"], 200),
                fat: number(totals["fat_g"]), fatTarget: number(target["fat_g"], 70),
                waterMl: number(totals["water_ml"]), waterTargetMl: number(target["water_ml"], 2500)
            )
        }

        // Signed out, or someone else signed in, while the requests were running
        guard load().authToken == snapshot.authToken else { return load() }
        if workoutBody != nil || logBody != nil { save(snapshot) }
        return snapshot
    }

    // MARK: Values

    static let isoDay: DateFormatter = {
        let f = DateFormatter()
        f.calendar = Calendar(identifier: .gregorian)
        f.locale = Locale(identifier: "en_US_POSIX")
        f.timeZone = .autoupdatingCurrent
        f.dateFormat = "yyyy-MM-dd"
        return f
    }()

    static func parseDate(_ text: String?) -> Date? {
        guard let text else { return nil }
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        if let date = f.date(from: text) { return date }
        f.formatOptions = [.withInternetDateTime]
        return f.date(from: text)
    }

    static func number(_ value: Any?, _ fallback: Double = 0) -> Double {
        if let n = value as? NSNumber { return n.doubleValue }
        if let s = value as? String, let n = Double(s) { return n }
        return fallback
    }
}
