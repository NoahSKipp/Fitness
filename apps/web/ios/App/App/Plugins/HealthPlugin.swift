import Capacitor
import HealthKit
import UIKit

/// Apple Health behind the same interface as Health Connect on Android (src/lib/health-connect.ts).
@objc(HealthPlugin)
class HealthPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "HealthPlugin"
    let jsName = "HealthConnect"
    let pluginMethods: [CAPPluginMethod] = [
        "isAvailable", "checkPermissions", "requestPermissions", "openHealthConnectSettings", "readDailySummary",
        "readExerciseSessions", "writeWorkout", "writeNutrition", "writeHydration", "writeWeight",
    ].map { CAPPluginMethod(name: $0, returnType: CAPPluginReturnPromise) }

    private let store = HKHealthStore()
    private let bpm = HKUnit.count().unitDivided(by: .minute())
    private let calendar = Calendar(identifier: .gregorian)

    private let readTypes: Set<HKObjectType> = [
        HKQuantityType(.stepCount), HKQuantityType(.activeEnergyBurned), HKQuantityType(.basalEnergyBurned),
        HKQuantityType(.distanceWalkingRunning), HKQuantityType(.distanceCycling), HKQuantityType(.distanceSwimming),
        HKQuantityType(.heartRate), HKQuantityType(.restingHeartRate), HKQuantityType(.bodyMass),
        HKQuantityType(.bodyFatPercentage), HKCategoryType(.sleepAnalysis), HKObjectType.workoutType(),
    ]
    private let writeTypes: Set<HKSampleType> = [
        HKObjectType.workoutType(), HKQuantityType(.bodyMass), HKQuantityType(.dietaryWater),
        HKQuantityType(.dietaryEnergyConsumed), HKQuantityType(.dietaryProtein), HKQuantityType(.dietaryCarbohydrates),
        HKQuantityType(.dietaryFatTotal), HKQuantityType(.dietaryFiber), HKQuantityType(.dietarySugar), HKQuantityType(.dietarySodium),
    ]

    private var usable: Bool { HKHealthStore.isHealthDataAvailable() && Signing.allowsHealth }

    @objc func isAvailable(_ call: CAPPluginCall) {
        call.resolve([
            "available": usable,
            "status": usable ? "available" : HKHealthStore.isHealthDataAvailable() ? "not_signed" : "unavailable",
        ])
    }

    // MARK: Permissions

    /// Apple never tells an app what it may read, only whether it still has to ask.
    @objc override func checkPermissions(_ call: CAPPluginCall) {
        let total = readTypes.count + writeTypes.count
        guard usable else { return call.resolve(["granted": false, "anyGranted": false, "permissions": [], "totalRequired": total]) }
        store.getRequestStatusForAuthorization(toShare: writeTypes, read: readTypes) { status, _ in
            let asked = status == .unnecessary
            let names = asked ? (self.readTypes.map { "read:\($0.identifier)" } + self.writeTypes.map { "write:\($0.identifier)" }) : []
            call.resolve(["granted": asked, "anyGranted": asked, "permissions": names, "totalRequired": total])
        }
    }

    @objc override func requestPermissions(_ call: CAPPluginCall) {
        guard usable else { return call.reject("This copy of Anvil can't use Apple Health") }
        store.requestAuthorization(toShare: writeTypes, read: readTypes) { ok, error in
            if ok { self.checkPermissions(call) } else { call.reject(error?.localizedDescription ?? "Apple Health said no") }
        }
    }

    @objc func openHealthConnectSettings(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            UIApplication.shared.open(URL(string: "x-apple-health://")!) { _ in call.resolve() }
        }
    }

    // MARK: Reading

    @objc func readDailySummary(_ call: CAPPluginCall) {
        guard usable else { return call.reject("Apple Health is not available") }
        let count = min(max(call.getInt("days") ?? 7, 1), 90)
        Task {
            let today = calendar.startOfDay(for: Date())
            let starts = (0..<count).reversed().compactMap { calendar.date(byAdding: .day, value: -$0, to: today) }
            guard let from = starts.first else { return call.resolve(["days": [], "synced_at": Self.iso.string(from: Date())]) }

            async let steps = daily(.stepCount, .cumulativeSum, from)
            async let active = daily(.activeEnergyBurned, .cumulativeSum, from)
            async let basal = daily(.basalEnergyBurned, .cumulativeSum, from)
            async let distance = daily(.distanceWalkingRunning, .cumulativeSum, from)
            async let heart = daily(.heartRate, [.discreteAverage, .discreteMax], from)
            async let resting = daily(.restingHeartRate, .discreteAverage, from)
            async let weight = daily(.bodyMass, .mostRecent, from)
            async let fat = daily(.bodyFatPercentage, .mostRecent, from)
            async let sleep = sleepMinutes(from)
            let (stepDays, activeDays, basalDays, distanceDays) = await (steps, active, basal, distance)
            let (heartDays, restingDays, weightDays, fatDays, sleepDays) = await (heart, resting, weight, fat, sleep)

            let days: [JSObject] = starts.map { day in
                let date = AnvilStore.isoDay.string(from: day)
                var out: JSObject = ["date": date]
                if let v = stepDays?.statistics(for: day)?.sumQuantity() { out["steps"] = Int(v.doubleValue(for: .count()).rounded()) }
                let burned = activeDays?.statistics(for: day)?.sumQuantity()?.doubleValue(for: .kilocalorie())
                if let burned {
                    out["active_calories_kcal"] = Int(burned.rounded())
                }
                if let rest = basalDays?.statistics(for: day)?.sumQuantity()?.doubleValue(for: .kilocalorie()) {
                    out["total_calories_kcal"] = Int((rest + (burned ?? 0)).rounded())
                }
                if let v = distanceDays?.statistics(for: day)?.sumQuantity() { out["distance_m"] = Int(v.doubleValue(for: .meter()).rounded()) }
                if let v = heartDays?.statistics(for: day)?.averageQuantity() { out["avg_hr_bpm"] = Int(v.doubleValue(for: bpm).rounded()) }
                if let v = heartDays?.statistics(for: day)?.maximumQuantity() { out["max_hr_bpm"] = Int(v.doubleValue(for: bpm).rounded()) }
                if let v = restingDays?.statistics(for: day)?.averageQuantity() { out["resting_hr_bpm"] = Int(v.doubleValue(for: bpm).rounded()) }
                if let v = weightDays?.statistics(for: day)?.mostRecentQuantity() { out["weight_kg"] = v.doubleValue(for: .gramUnit(with: .kilo)) }
                if let v = fatDays?.statistics(for: day)?.mostRecentQuantity() { out["body_fat_pct"] = v.doubleValue(for: .percent()) * 100 }
                if let v = sleepDays[date], v > 0 { out["sleep_minutes"] = v }
                return out
            }
            call.resolve(["days": days, "synced_at": Self.iso.string(from: Date())])
        }
    }

    private func daily(_ id: HKQuantityTypeIdentifier, _ options: HKStatisticsOptions, _ from: Date) async -> HKStatisticsCollection? {
        await withCheckedContinuation { done in
            let query = HKStatisticsCollectionQuery(
                quantityType: HKQuantityType(id),
                quantitySamplePredicate: HKQuery.predicateForSamples(withStart: from, end: nil),
                options: options, anchorDate: from, intervalComponents: DateComponents(day: 1)
            )
            query.initialResultsHandler = { _, result, _ in done.resume(returning: result) }
            store.execute(query)
        }
    }

    private func samples(_ type: HKSampleType, _ from: Date) async -> [HKSample] {
        await withCheckedContinuation { done in
            let query = HKSampleQuery(
                sampleType: type, predicate: HKQuery.predicateForSamples(withStart: from, end: nil), limit: HKObjectQueryNoLimit,
                sortDescriptors: [NSSortDescriptor(key: HKSampleSortIdentifierStartDate, ascending: true)]
            ) { _, result, _ in done.resume(returning: result ?? []) }
            store.execute(query)
        }
    }

    /// Minutes asleep per day. A watch writes many short phases and the phone may write the same night
    /// again, so overlaps count once and a whole night belongs to the day it ends on.
    private func sleepMinutes(_ from: Date) async -> [String: Int] {
        let all = await samples(HKCategoryType(.sleepAnalysis), from.addingTimeInterval(-12 * 3600)).compactMap { $0 as? HKCategorySample }
        let asleepValues = Set(HKCategoryValueSleepAnalysis.allAsleepValues.map(\.rawValue))
        let asleep = all.filter { asleepValues.contains($0.value) }
        let used = asleep.isEmpty ? all.filter { $0.value == HKCategoryValueSleepAnalysis.inBed.rawValue } : asleep

        var nights: [(end: Date, seconds: TimeInterval)] = []
        for sample in used {
            if let night = nights.last, sample.startDate.timeIntervalSince(night.end) < 2 * 3600 {
                let extra = max(0, sample.endDate.timeIntervalSince(max(night.end, sample.startDate)))
                nights[nights.count - 1] = (max(night.end, sample.endDate), night.seconds + extra)
            } else {
                nights.append((sample.endDate, sample.endDate.timeIntervalSince(sample.startDate)))
            }
        }
        return nights.reduce(into: [:]) { $0[AnvilStore.isoDay.string(from: $1.end), default: 0] += Int($1.seconds / 60) }
    }

    /// Workouts that other apps or a watch recorded. Anvil's own are left out.
    @objc func readExerciseSessions(_ call: CAPPluginCall) {
        guard usable else { return call.resolve(["sessions": []]) }
        let days = min(max(call.getInt("days") ?? 7, 1), 30)
        Task {
            var out: [JSObject] = []
            for case let workout as HKWorkout in await samples(.workoutType(), Date(timeIntervalSinceNow: -Double(days) * 86400)) {
                let source = workout.sourceRevision.source
                guard source != HKSource.default(), workout.duration >= 120 else { continue }
                let (kind, distanceType) = Self.kind(workout.workoutActivityType)
                var o: JSObject = [
                    "id": workout.uuid.uuidString, "title": "", "kind": kind,
                    "start": Self.iso.string(from: workout.startDate), "end": Self.iso.string(from: workout.endDate),
                    "duration_seconds": Int(workout.duration), "source": source.bundleIdentifier,
                ]
                if let heart = await during(workout, .heartRate, [.discreteAverage, .discreteMax, .discreteMin]) {
                    if let v = heart.averageQuantity() { o["avg_hr_bpm"] = Int(v.doubleValue(for: bpm).rounded()) }
                    if let v = heart.maximumQuantity() { o["max_hr_bpm"] = Int(v.doubleValue(for: bpm).rounded()) }
                    if let v = heart.minimumQuantity() { o["min_hr_bpm"] = Int(v.doubleValue(for: bpm).rounded()) }
                }
                if let v = await during(workout, .activeEnergyBurned, .cumulativeSum)?.sumQuantity() {
                    o["active_calories_kcal"] = Int(v.doubleValue(for: .kilocalorie()).rounded())
                }
                if let distanceType, let v = await during(workout, distanceType, .cumulativeSum)?.sumQuantity() {
                    o["distance_m"] = Int(v.doubleValue(for: .meter()).rounded())
                }
                out.append(o)
            }
            call.resolve(["sessions": out])
        }
    }

    private func during(_ workout: HKWorkout, _ id: HKQuantityTypeIdentifier, _ options: HKStatisticsOptions) async -> HKStatistics? {
        if let own = workout.statistics(for: HKQuantityType(id)) { return own }
        return await withCheckedContinuation { done in
            store.execute(HKStatisticsQuery(
                quantityType: HKQuantityType(id),
                quantitySamplePredicate: HKQuery.predicateForSamples(withStart: workout.startDate, end: workout.endDate),
                options: options
            ) { _, result, _ in done.resume(returning: result) })
        }
    }

    private static func kind(_ type: HKWorkoutActivityType) -> (String, HKQuantityTypeIdentifier?) {
        switch type {
        case .running: return ("run", .distanceWalkingRunning)
        case .walking: return ("walk", .distanceWalkingRunning)
        case .hiking: return ("hike", .distanceWalkingRunning)
        case .cycling: return ("bike", .distanceCycling)
        case .swimming: return ("swim", .distanceSwimming)
        default: return ("other", nil)
        }
    }

    // MARK: Writing

    @objc func writeWorkout(_ call: CAPPluginCall) {
        guard let start = AnvilStore.parseDate(call.getString("startTime")), let given = AnvilStore.parseDate(call.getString("endTime")) else {
            return call.reject("startTime and endTime are required")
        }
        guard mayWrite(HKObjectType.workoutType()) else { return call.resolve(["written": false]) }
        let end = given > start ? given : start.addingTimeInterval(60)
        let config = HKWorkoutConfiguration()
        switch call.getString("exerciseType") {
        case "running", "cardio": config.activityType = .running
        case "other": config.activityType = .other
        default: config.activityType = .traditionalStrengthTraining
        }
        var meta = metadata(call)
        meta[HKMetadataKeyWorkoutBrandName] = call.getString("title") ?? "Anvil Workout"
        finish(call) { [store] in
            let builder = HKWorkoutBuilder(healthStore: store, configuration: config, device: .local())
            try await builder.beginCollection(at: start)
            try await builder.addMetadata(meta)
            try await builder.endCollection(at: end)
            _ = try await builder.finishWorkout()
        }
    }

    @objc func writeNutrition(_ call: CAPPluginCall) {
        let date = AnvilStore.parseDate(call.getString("time")) ?? Date()
        let parts: [(String, HKQuantityTypeIdentifier, HKUnit)] = [
            ("calories", .dietaryEnergyConsumed, .kilocalorie()), ("protein", .dietaryProtein, .gram()),
            ("carbs", .dietaryCarbohydrates, .gram()), ("fat", .dietaryFatTotal, .gram()), ("fiber", .dietaryFiber, .gram()),
            ("sugar", .dietarySugar, .gram()), ("sodiumMg", .dietarySodium, .gramUnit(with: .milli)),
        ]
        let samples = parts.compactMap { key, id, unit -> HKSample? in
            guard let value = call.getDouble(key), value > 0, mayWrite(HKQuantityType(id)) else { return nil }
            return HKQuantitySample(type: HKQuantityType(id), quantity: HKQuantity(unit: unit, doubleValue: value), start: date, end: date)
        }
        guard !samples.isEmpty else { return call.resolve(["written": false]) }
        var meta = metadata(call)
        meta[HKMetadataKeyFoodType] = call.getString("name") ?? "Meal"
        let meal = HKCorrelation(type: HKCorrelationType(.food), start: date, end: date, objects: Set(samples), metadata: meta)
        finish(call) { [store] in try await store.save(meal) }
    }

    @objc func writeHydration(_ call: CAPPluginCall) {
        writeQuantity(call, "amountMl", .dietaryWater, .literUnit(with: .milli))
    }

    @objc func writeWeight(_ call: CAPPluginCall) {
        writeQuantity(call, "weightKg", .bodyMass, .gramUnit(with: .kilo))
    }

    private func writeQuantity(_ call: CAPPluginCall, _ key: String, _ id: HKQuantityTypeIdentifier, _ unit: HKUnit) {
        guard let value = call.getDouble(key), value > 0 else { return call.reject("\(key) must be positive") }
        guard mayWrite(HKQuantityType(id)) else { return call.resolve(["written": false]) }
        let date = AnvilStore.parseDate(call.getString("time")) ?? Date()
        let sample = HKQuantitySample(type: HKQuantityType(id), quantity: HKQuantity(unit: unit, doubleValue: value), start: date, end: date, metadata: metadata(call))
        finish(call) { [store] in try await store.save(sample) }
    }

    private func mayWrite(_ type: HKObjectType) -> Bool {
        usable && store.authorizationStatus(for: type) == .sharingAuthorized
    }

    /// With the same identifier Apple Health replaces the entry instead of adding it twice.
    private func metadata(_ call: CAPPluginCall) -> [String: Any] {
        guard let id = call.getString("clientRecordId"), !id.isEmpty else { return [:] }
        return [HKMetadataKeySyncIdentifier: id, HKMetadataKeySyncVersion: Int(Date().timeIntervalSince1970)]
    }

    private func finish(_ call: CAPPluginCall, _ write: @escaping () async throws -> Void) {
        Task {
            do {
                try await write()
                call.resolve(["written": true])
            } catch {
                call.reject("Could not write to Apple Health: \(error.localizedDescription)")
            }
        }
    }

    private static let iso: ISO8601DateFormatter = {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return f
    }()
}
