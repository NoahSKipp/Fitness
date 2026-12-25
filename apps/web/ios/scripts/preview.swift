import SwiftUI
import UIKit
import WidgetKit

/// Draws the widgets and the lock screen workout into pictures, see smoke.sh.
@main
struct Preview {
    @MainActor static func main() {
        let out = CommandLine.arguments[1]
        let entry = AnvilEntry.sample
        let small = CGSize(width: 170, height: 170), medium = CGSize(width: 364, height: 170), large = CGSize(width: 364, height: 382)
        draw(CalendarView(entry: entry, drawnFamily: .systemMedium), medium, "\(out)/widget-calendar.png")
        draw(CalendarView(entry: entry, drawnFamily: .systemLarge), large, "\(out)/widget-calendar-large.png")
        draw(NutritionView(entry: entry, drawnFamily: .systemMedium), medium, "\(out)/widget-nutrition.png")
        draw(NutritionView(entry: entry, drawnFamily: .systemSmall), small, "\(out)/widget-nutrition-small.png")
        draw(QuickActionsView(entry: entry), medium, "\(out)/widget-quick.png")
        let workout = WorkoutAttributes(title: "Push day", startedAt: Date(timeIntervalSinceNow: -1500))
        let rest = WorkoutAttributes.ContentState(exercise: "Bench Press (Barbell)", detail: "Set 3 of 4 · 80 kg × 8", restEndsAt: Date(timeIntervalSinceNow: 75), restTotalSeconds: 120)
        draw(LockScreenView(workout: workout, state: rest, resting: true).padding(-16), CGSize(width: 364, height: 160), "\(out)/lock-rest.png")
        draw(LockScreenView(workout: workout, state: rest, resting: false).padding(-16), CGSize(width: 364, height: 90), "\(out)/lock-set.png")
    }

    @MainActor static func draw(_ view: some View, _ size: CGSize, _ path: String) {
        let renderer = ImageRenderer(content: view.padding(16).frame(width: size.width, height: size.height).background(Color.slate))
        renderer.scale = 2
        guard let png = renderer.uiImage?.pngData() else { return print("no picture for \(path)") }
        try? png.write(to: URL(fileURLWithPath: path))
    }
}
