import SwiftUI
import WidgetKit

#if !WIDGET_PREVIEW
@main
struct AnvilWidgetBundle: WidgetBundle {
    var body: some Widget {
        CalendarWidget()
        NutritionWidget()
        QuickActionsWidget()
        WorkoutLiveActivity()
    }
}
#endif

// MARK: Look

extension Color {
    static let slate = Color(red: 0x1B / 255, green: 0x20 / 255, blue: 0x23 / 255)
    static let raised = Color(red: 0x2B / 255, green: 0x32 / 255, blue: 0x36 / 255)
    static let chalk = Color(red: 0xED / 255, green: 0xEF / 255, blue: 0xEA / 255)
    static let chalkMuted = Color(red: 0xA3 / 255, green: 0xAB / 255, blue: 0xA9 / 255)
    static let ember = Color(red: 0xFF / 255, green: 0x6A / 255, blue: 0x3D / 255)
    static let over = Color(red: 0xFF / 255, green: 0x8A / 255, blue: 0x8A / 255)
    static let protein = Color(red: 0xF2 / 255, green: 0x8B / 255, blue: 0x6B / 255)
    static let carbs = Color(red: 0xE5 / 255, green: 0xC1 / 255, blue: 0x5C / 255)
    static let fat = Color(red: 0x9F / 255, green: 0xB8 / 255, blue: 0x8A / 255)
    static let water = Color(red: 0x7C / 255, green: 0xB3 / 255, blue: 0xD6 / 255)
}

extension View {
    @ViewBuilder func anvilBackground() -> some View {
        if #available(iOS 17.0, *) {
            containerBackground(Color.slate, for: .widget)
        } else {
            padding().frame(maxWidth: .infinity, maxHeight: .infinity).background(Color.slate)
        }
    }
}

enum DeepLink {
    static func url(_ action: String) -> URL { URL(string: "anvil://widget/\(action)")! }
}

enum Copy {
    static let german = Locale.current.language.languageCode?.identifier == "de"
    static func pick(_ en: String, _ de: String) -> String { german ? de : en }
    static func whole(_ value: Double) -> String { Int(value.rounded()).formatted() }

    static func duration(_ seconds: Double) -> String {
        let minutes = Int(seconds) / 60
        let (h, m) = (minutes / 60, minutes % 60)
        if german { return h > 0 ? "\(h) Std. \(m) Min." : "\(m) Min." }
        return h > 0 ? "\(h)h \(m)m" : "\(m)m"
    }

    static func volume(_ kg: Double, _ unit: String) -> String {
        let value = unit == "lb" ? kg * 2.20462262 : kg
        return value >= 1000 ? "\((value / 1000).formatted(.number.precision(.fractionLength(1))))k \(unit)" : "\(whole(value)) \(unit)"
    }

    static func water(_ day: Snapshot.Day, _ unit: String) -> String {
        if unit == "oz" { return "\(whole(day.waterMl / 29.5735)) / \(whole(day.waterTargetMl / 29.5735)) oz" }
        let litres = { (ml: Double) in (ml / 1000).formatted(.number.precision(.fractionLength(1))) }
        return "\(litres(day.waterMl)) / \(litres(day.waterTargetMl)) L"
    }
}

// MARK: Data

struct AnvilEntry: TimelineEntry {
    let date: Date
    let snapshot: Snapshot

    /// Yesterday's meals and last month's workouts don't count any more.
    var day: Snapshot.Day {
        var day = snapshot.nutrition ?? .init()
        if day.date != AnvilStore.isoDay.string(from: date) {
            day.calories = 0; day.protein = 0; day.carbs = 0; day.fat = 0; day.waterMl = 0
        }
        return day
    }

    var month: Snapshot.Month {
        let now = Calendar(identifier: .gregorian).dateComponents([.year, .month], from: date)
        guard let month = snapshot.calendar, month.year == now.year, month.month == now.month else {
            var empty = Snapshot.Month()
            empty.streakDays = snapshot.calendar?.streakDays ?? 0
            return empty
        }
        return month
    }

    static var sample: AnvilEntry {
        var s = Snapshot(apiBaseUrl: "sample", authToken: "sample")
        let now = Calendar(identifier: .gregorian).dateComponents([.year, .month], from: Date())
        s.calendar = .init(year: now.year ?? 0, month: now.month ?? 0, workoutDays: [2, 4, 7, 9, 12, 14, 17], workoutCount: 7,
                           totalDurationSeconds: 25_200, totalVolumeKg: 48_300, streakDays: 3)
        s.nutrition = .init(date: AnvilStore.isoDay.string(from: Date()), dayType: "training", calories: 1640, caloriesTarget: 2600,
                            protein: 118, proteinTarget: 170, carbs: 172, carbsTarget: 280, fat: 48, fatTarget: 80, waterMl: 1500, waterTargetMl: 3000)
        return AnvilEntry(date: Date(), snapshot: s)
    }
}

struct AnvilProvider: TimelineProvider {
    func placeholder(in context: Context) -> AnvilEntry { .sample }

    func getSnapshot(in context: Context, completion: @escaping (AnvilEntry) -> Void) {
        let stored = AnvilStore.load()
        completion(context.isPreview && !stored.signedIn ? .sample : AnvilEntry(date: Date(), snapshot: stored))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<AnvilEntry>) -> Void) {
        Task {
            let stored = AnvilStore.load()
            // The app has just sent fresh numbers itself when it asked for this
            let fresh = Date().timeIntervalSince1970 * 1000 - (stored.lastUpdatedMs ?? 0) < 60_000
            let snapshot = fresh ? stored : await AnvilStore.refresh()
            let now = Date()
            let midnight = Calendar.current.startOfDay(for: now.addingTimeInterval(86_400))
            completion(Timeline(
                entries: [AnvilEntry(date: now, snapshot: snapshot), AnvilEntry(date: midnight, snapshot: snapshot)],
                policy: .after(now.addingTimeInterval(30 * 60))
            ))
        }
    }
}

struct SignedIn<Content: View>: View {
    let entry: AnvilEntry
    @ViewBuilder let content: Content

    var body: some View {
        if entry.snapshot.signedIn {
            content
        } else {
            VStack(spacing: 4) {
                Text("Anvil").font(.headline).foregroundStyle(Color.chalk)
                Text(Copy.pick("Open the app and sign in", "App öffnen und anmelden"))
                    .font(.caption).foregroundStyle(Color.chalkMuted).multilineTextAlignment(.center)
            }
        }
    }
}

struct Pill: View {
    let text: String
    var filled = false

    var body: some View {
        Text(text)
            .font(.footnote.weight(.semibold))
            .lineLimit(1).minimumScaleFactor(0.8)
            .padding(.horizontal, 10).padding(.vertical, 7)
            .frame(maxWidth: .infinity)
            .background(filled ? Color.chalk : Color.raised, in: RoundedRectangle(cornerRadius: 10))
            .foregroundStyle(filled ? Color.slate : Color.chalk)
    }
}

struct Bar: View {
    let value: Double
    let target: Double
    let color: Color
    var height: CGFloat = 5

    var body: some View {
        GeometryReader { box in
            Capsule().fill(Color.raised)
                .overlay(alignment: .leading) {
                    Capsule().fill(color).frame(width: box.size.width * (target > 0 ? min(max(value / target, 0), 1) : 0))
                }
        }
        .frame(height: height)
    }
}

// MARK: Workout calendar

struct CalendarWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "calendar", provider: AnvilProvider()) { entry in
            SignedIn(entry: entry) { CalendarView(entry: entry) }
                .anvilBackground()
                .widgetURL(DeepLink.url("open_workout"))
        }
        .configurationDisplayName(Copy.pick("Workout Calendar", "Trainingskalender"))
        .description(Copy.pick("Your training days this month.", "Deine Trainingstage in diesem Monat."))
        .supportedFamilies([.systemMedium, .systemLarge])
    }
}

struct CalendarView: View {
    @Environment(\.widgetFamily) private var placedFamily
    /// Set when the view is drawn outside a widget
    var drawnFamily: WidgetFamily?
    private var family: WidgetFamily { drawnFamily ?? placedFamily }
    let entry: AnvilEntry

    var body: some View {
        let title = entry.date.formatted(.dateTime.month(.wide)).capitalized
        if family == .systemLarge {
            VStack(alignment: .leading, spacing: 10) {
                Text(title).font(.title3.bold()).foregroundStyle(Color.chalk)
                MonthGrid(entry: entry, size: 15)
                HStack { ForEach(stats, id: \.0) { stat($0) } }
            }
        } else {
            HStack(spacing: 14) {
                VStack(alignment: .leading, spacing: 5) {
                    Text(title).font(.headline).foregroundStyle(Color.chalk).lineLimit(1).minimumScaleFactor(0.7)
                    Spacer(minLength: 0)
                    ForEach(stats, id: \.0) { stat($0) }
                }
                .frame(width: 92, alignment: .leading)
                MonthGrid(entry: entry, size: 10)
            }
        }
    }

    private var stats: [(String, String)] {
        [
            ("Workouts", "\(entry.month.workoutCount)"),
            (Copy.pick("Duration", "Dauer"), Copy.duration(entry.month.totalDurationSeconds)),
            (Copy.pick("Volume", "Volumen"), Copy.volume(entry.month.totalVolumeKg, entry.snapshot.weightUnit)),
        ]
    }

    private func stat(_ item: (String, String)) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(item.1).font(.system(size: 14, weight: .semibold)).monospacedDigit().foregroundStyle(Color.chalk).lineLimit(1).minimumScaleFactor(0.7)
            Text(item.0).font(.system(size: 10)).foregroundStyle(Color.chalkMuted)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

struct MonthGrid: View {
    let entry: AnvilEntry
    let size: CGFloat

    var body: some View {
        var calendar = Calendar(identifier: .gregorian)
        calendar.locale = .current
        let first = calendar.date(from: calendar.dateComponents([.year, .month], from: entry.date)) ?? entry.date
        let count = calendar.range(of: .day, in: .month, for: first)?.count ?? 30
        let offset = (calendar.component(.weekday, from: first) + 5) % 7 // Monday first
        let today = calendar.component(.day, from: entry.date)
        let names = calendar.veryShortStandaloneWeekdaySymbols
        let trained = Set(entry.month.workoutDays)

        return VStack(spacing: 0) {
            HStack(spacing: 0) {
                ForEach(0..<7, id: \.self) { i in
                    Text(names[(i + 1) % 7]).font(.system(size: size - 1)).foregroundStyle(Color.chalkMuted).frame(maxWidth: .infinity)
                }
            }
            ForEach(0..<((offset + count + 6) / 7), id: \.self) { row in
                HStack(spacing: 0) {
                    ForEach(0..<7, id: \.self) { column in
                        let day = row * 7 + column - offset + 1
                        cell(day >= 1 && day <= count ? day : nil, trained: trained.contains(day), today: day == today)
                    }
                }
                .frame(maxHeight: .infinity)
            }
        }
    }

    private func cell(_ day: Int?, trained: Bool, today: Bool) -> some View {
        Text(day.map(String.init) ?? "")
            .font(.system(size: size, weight: trained || today ? .bold : .regular)).monospacedDigit()
            .foregroundStyle(trained ? Color.slate : today ? Color.ember : Color.chalk)
            .frame(width: size * 1.75, height: size * 1.6)
            .background { if trained, day != nil { Circle().fill(Color.chalk) } }
            .frame(maxWidth: .infinity)
    }
}

// MARK: Nutrition

struct NutritionWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "nutrition", provider: AnvilProvider()) { entry in
            SignedIn(entry: entry) { NutritionView(entry: entry) }
                .anvilBackground()
                .widgetURL(DeepLink.url("open_nutrition"))
        }
        .configurationDisplayName(Copy.pick("Daily Nutrition", "Ernährung heute"))
        .description(Copy.pick("Calories, macros and water today.", "Kalorien, Makros und Wasser heute."))
        .supportedFamilies([.systemSmall, .systemMedium])
    }
}

struct NutritionView: View {
    @Environment(\.widgetFamily) private var placedFamily
    /// Set when the view is drawn outside a widget
    var drawnFamily: WidgetFamily?
    private var family: WidgetFamily { drawnFamily ?? placedFamily }
    let entry: AnvilEntry

    var body: some View {
        let day = entry.day
        let left = day.caloriesTarget - day.calories
        VStack(alignment: .leading, spacing: family == .systemSmall ? 6 : 9) {
            HStack(alignment: .firstTextBaseline, spacing: 4) {
                Text(Copy.whole(day.calories)).font(.system(size: 26, weight: .bold)).monospacedDigit().foregroundStyle(Color.chalk)
                if family != .systemSmall {
                    Text("/ \(Copy.whole(day.caloriesTarget)) kcal").font(.caption).foregroundStyle(Color.chalkMuted)
                    Spacer()
                    Link(destination: DeepLink.url("quick_food")) {
                        Image(systemName: "plus").font(.system(size: 14, weight: .bold)).foregroundStyle(Color.slate)
                            .frame(width: 30, height: 30).background(Color.chalk, in: Circle())
                    }
                }
            }
            Text(left >= 0
                ? Copy.pick("\(Copy.whole(left)) kcal left", "\(Copy.whole(left)) kcal übrig")
                : Copy.pick("\(Copy.whole(-left)) kcal over", "\(Copy.whole(-left)) kcal drüber"))
                .font(.caption.weight(.medium)).foregroundStyle(left >= 0 ? Color.chalkMuted : Color.over)
            Bar(value: day.calories, target: day.caloriesTarget, color: left >= 0 ? .chalk : .over, height: 6)
            if family == .systemSmall {
                Spacer(minLength: 0)
                row("P", day.protein, day.proteinTarget, .protein)
                row(Copy.pick("C", "K"), day.carbs, day.carbsTarget, .carbs)
                row("F", day.fat, day.fatTarget, .fat)
            } else {
                HStack(spacing: 12) {
                    macro("Protein", day.protein, day.proteinTarget, .protein)
                    macro(Copy.pick("Carbs", "Kohlenh."), day.carbs, day.carbsTarget, .carbs)
                    macro(Copy.pick("Fat", "Fett"), day.fat, day.fatTarget, .fat)
                }
                HStack(spacing: 5) {
                    Image(systemName: "drop.fill").foregroundStyle(Color.water)
                    Text(Copy.water(day, entry.snapshot.waterUnit)).foregroundStyle(Color.chalkMuted).monospacedDigit()
                }
                .font(.caption2)
            }
        }
    }

    private func row(_ name: String, _ value: Double, _ target: Double, _ color: Color) -> some View {
        HStack(spacing: 6) {
            Text(name).font(.caption2.bold()).foregroundStyle(Color.chalkMuted).frame(width: 10)
            Bar(value: value, target: target, color: color)
            Text("\(Copy.whole(value))g").font(.caption2).monospacedDigit().foregroundStyle(Color.chalk).frame(width: 36, alignment: .trailing)
        }
    }

    private func macro(_ name: String, _ value: Double, _ target: Double, _ color: Color) -> some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(name).font(.caption2).foregroundStyle(Color.chalkMuted)
            Text("\(Copy.whole(value)) / \(Copy.whole(target))g").font(.caption.weight(.semibold)).monospacedDigit()
                .foregroundStyle(Color.chalk).lineLimit(1).minimumScaleFactor(0.7)
            Bar(value: value, target: target, color: color)
        }
    }
}

// MARK: Quick actions

struct QuickActionsWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "quick_actions", provider: AnvilProvider()) { entry in
            SignedIn(entry: entry) { QuickActionsView(entry: entry) }
                .anvilBackground()
                .widgetURL(DeepLink.url("open_workout"))
        }
        .configurationDisplayName(Copy.pick("Quick Actions & Streak", "Schnellzugriff & Serie"))
        .description(Copy.pick("Start a workout or log a meal.", "Training starten oder Mahlzeit eintragen."))
        .supportedFamilies([.systemMedium])
    }
}

struct QuickActionsView: View {
    let entry: AnvilEntry

    var body: some View {
        let month = entry.month
        let left = entry.day.caloriesTarget - entry.day.calories
        VStack(alignment: .leading, spacing: 3) {
            Text(Copy.pick("\(month.streakDays) day streak", "\(month.streakDays) Tage Serie"))
                .font(.title3.bold()).foregroundStyle(Color.chalk)
            Text(Copy.pick(
                "\(month.workoutCount) workout\(month.workoutCount == 1 ? "" : "s") this month",
                "\(month.workoutCount) Workout\(month.workoutCount == 1 ? "" : "s") diesen Monat"
            ))
            .font(.caption).foregroundStyle(Color.chalkMuted)
            Text(left >= 0
                ? Copy.pick("\(Copy.whole(left)) kcal left today", "Heute \(Copy.whole(left)) kcal übrig")
                : Copy.pick("\(Copy.whole(-left)) kcal over today", "Heute \(Copy.whole(-left)) kcal drüber"))
                .font(.caption).foregroundStyle(left >= 0 ? Color.chalkMuted : Color.over)
            Spacer(minLength: 6)
            HStack(spacing: 10) {
                Link(destination: DeepLink.url("start_workout")) { Pill(text: "+ Workout", filled: true) }
                Link(destination: DeepLink.url("quick_food")) { Pill(text: Copy.pick("+ Meal", "+ Mahlzeit")) }
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }
}
