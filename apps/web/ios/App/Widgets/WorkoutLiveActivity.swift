import ActivityKit
import SwiftUI
import WidgetKit

struct WorkoutLiveActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: WorkoutAttributes.self) { context in
            LockScreenView(workout: context.attributes, state: context.state, resting: context.isResting)
                .activityBackgroundTint(Color.slate)
                .activitySystemActionForegroundColor(Color.chalk)
                .widgetURL(DeepLink.url("open_workout"))
        } dynamicIsland: { context in
            DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    Image(systemName: context.isResting ? "timer" : "dumbbell.fill").font(.title3).foregroundStyle(Color.ember)
                        .padding(.leading, 4)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    Clock(workout: context.attributes, state: context.state, resting: context.isResting).font(.title2.bold()).frame(width: 76, alignment: .trailing)
                }
                DynamicIslandExpandedRegion(.center) {
                    Text(context.state.exercise).font(.headline).foregroundStyle(Color.chalk).lineLimit(1)
                }
                DynamicIslandExpandedRegion(.bottom) {
                    VStack(spacing: 8) {
                        Text(context.state.detail).font(.subheadline).foregroundStyle(Color.chalkMuted).lineLimit(1)
                        if context.isResting { RestButtons() }
                    }
                }
            } compactLeading: {
                Image(systemName: context.isResting ? "timer" : "dumbbell.fill").foregroundStyle(Color.ember)
            } compactTrailing: {
                Clock(workout: context.attributes, state: context.state, resting: context.isResting).font(.caption.bold()).frame(width: 46)
            } minimal: {
                Image(systemName: context.isResting ? "timer" : "dumbbell.fill").foregroundStyle(Color.ember)
            }
            .widgetURL(DeepLink.url("open_workout"))
        }
    }
}

extension ActivityViewContext where Attributes == WorkoutAttributes {
    var isResting: Bool {
        guard let end = state.restEndsAt else { return false }
        return !isStale && end > Date()
    }
}

/// The rest counting down, otherwise how long the workout has been running.
struct Clock: View {
    let workout: WorkoutAttributes
    let state: WorkoutAttributes.ContentState
    let resting: Bool

    var body: some View {
        if resting, let end = state.restEndsAt {
            Text(timerInterval: Date()...end, countsDown: true)
                .monospacedDigit().multilineTextAlignment(.trailing).foregroundStyle(Color.ember)
        } else {
            Text(workout.startedAt, style: .timer)
                .monospacedDigit().multilineTextAlignment(.trailing).foregroundStyle(Color.chalk)
        }
    }
}

struct LockScreenView: View {
    let workout: WorkoutAttributes
    let state: WorkoutAttributes.ContentState
    let resting: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .center, spacing: 12) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(resting ? "Rest · next up" : workout.title)
                        .font(.caption.weight(.medium)).foregroundStyle(resting ? Color.ember : Color.chalkMuted).lineLimit(1)
                    Text(state.exercise).font(.headline).foregroundStyle(Color.chalk).lineLimit(1)
                    Text(state.detail).font(.subheadline).foregroundStyle(Color.chalkMuted).lineLimit(1)
                }
                Spacer(minLength: 8)
                Clock(workout: workout, state: state, resting: resting).font(.system(size: 34, weight: .bold)).lineLimit(1).minimumScaleFactor(0.6).frame(maxWidth: 124, alignment: .trailing)
            }
            if resting, let end = state.restEndsAt {
                ProgressView(timerInterval: end.addingTimeInterval(-Double(max(state.restTotalSeconds, 1)))...end, countsDown: true) {
                    EmptyView()
                } currentValueLabel: {
                    EmptyView()
                }
                .tint(Color.ember)
                RestButtons()
            }
        }
        .padding(16)
    }
}

/// Buttons on the lock screen need iOS 17.
struct RestButtons: View {
    var body: some View {
        if #available(iOS 17.0, *) {
            HStack(spacing: 8) {
                button("−15s", "sub15")
                button("Skip", "skip", filled: true)
                button("+15s", "add15")
            }
        }
    }

    @available(iOS 17.0, *)
    private func button(_ title: String, _ action: String, filled: Bool = false) -> some View {
        Button(intent: RestActionIntent(action)) { Pill(text: title, filled: filled) }.buttonStyle(.plain)
    }
}
