import { useEffect, useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Flame } from "lucide-react";
import { useAuthStore } from "./stores/auth-store";
import { useActiveWorkoutStore } from "./stores/active-workout-store";
import { AppShell, type NavTab } from "./components/layout/AppShell";
import { ToastProvider } from "./components/ui/primitives";
import { AuthPage } from "./pages/AuthPage";
import { DashboardPage } from "./pages/DashboardPage";
import { NutritionPage } from "./pages/NutritionPage";
import { WorkoutPage } from "./pages/WorkoutPage";
import { AnalyticsPage } from "./pages/AnalyticsPage";
import { SettingsPage } from "./pages/SettingsPage";
import { ActiveWorkoutSheet } from "./components/workout/ActiveWorkoutSheet";
import { ExerciseDetailModal } from "./components/workout/ExerciseDetailModal";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 20_000,
      retry: 1,
    },
  },
});

function IronSparkApp() {
  const { user, initialized, hydrate } = useAuthStore();
  const hydrateActiveWorkout = useActiveWorkoutStore((s) => s.hydrateFromServer);
  const [activeTab, setActiveTab] = useState<NavTab>("dashboard");
  const [detailExerciseId, setDetailExerciseId] = useState<string | null>(null);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [activeTab]);

  useEffect(() => {
    if (user) {
      void hydrateActiveWorkout();
    }
  }, [user, hydrateActiveWorkout]);

  if (!initialized) {
    return (
      <div className="min-h-screen bg-[#0B0E14] flex flex-col items-center justify-center gap-3">
        <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-[#2563EB] to-[#10B981] flex items-center justify-center animate-pulse">
          <Flame className="w-6 h-6 text-white" />
        </div>
        <div className="text-xs text-[#6B7280]">Loading IronSpark...</div>
      </div>
    );
  }

  if (!user) {
    return <AuthPage />;
  }

  return (
    <>
      <AppShell activeTab={activeTab} onTabChange={setActiveTab}>
        {activeTab === "dashboard" && <DashboardPage onNavigate={setActiveTab} />}
        {activeTab === "nutrition" && (
          <NutritionPage onOpenSettings={() => setActiveTab("settings")} />
        )}
        {activeTab === "workout" && (
          <WorkoutPage onOpenExerciseDetail={(id) => setDetailExerciseId(id)} />
        )}
        {activeTab === "analytics" && <AnalyticsPage />}
        {activeTab === "settings" && <SettingsPage />}
      </AppShell>

      <ActiveWorkoutSheet onOpenExerciseDetail={(id) => setDetailExerciseId(id)} />

      <ExerciseDetailModal
        exerciseId={detailExerciseId}
        onClose={() => setDetailExerciseId(null)}
      />
    </>
  );
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <IronSparkApp />
      </ToastProvider>
    </QueryClientProvider>
  );
}

export default App;
