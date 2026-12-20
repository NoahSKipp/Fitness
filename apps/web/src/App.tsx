import { useEffect, useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useAuthStore } from "./stores/auth-store";
import { useActiveWorkoutStore } from "./stores/active-workout-store";
import { AppShell, type NavTab } from "./components/layout/AppShell";
import { ToastProvider } from "./components/ui/primitives";
import { BrandLogo, BrandWordmark } from "./components/ui/BrandMark";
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
  const { user, initialized, hydrate, completeExternalLogin, setExternalError } = useAuthStore();
  const hydrateActiveWorkout = useActiveWorkoutStore((s) => s.hydrateFromServer);
  const [activeTab, setActiveTab] = useState<NavTab>("dashboard");
  const [detailExerciseId, setDetailExerciseId] = useState<string | null>(null);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  // Listen for Android deep-link Authentik SSO callbacks from MainActivity
  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<{ url?: string }>).detail;
      const rawUrl = detail?.url;
      if (!rawUrl || !rawUrl.includes("#")) return;
      const params = new URLSearchParams(rawUrl.split("#")[1] ?? "");
      const token = params.get("auth_token");
      const error = params.get("auth_error");
      if (error) {
        setExternalError(error);
      } else if (token) {
        void completeExternalLogin(token);
      }
    };
    window.addEventListener("ironsparkAuthCallback", handler);
    return () => window.removeEventListener("ironsparkAuthCallback", handler);
  }, [completeExternalLogin, setExternalError]);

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
      <div className="min-h-screen bg-[#000000] flex flex-col items-center justify-center gap-4">
        <BrandLogo className="w-16 h-16 animate-pulse" />
        <BrandWordmark size="md" />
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
