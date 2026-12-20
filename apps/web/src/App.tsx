import { useEffect, useState } from "react";
import type { PluginListenerHandle } from "@capacitor/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useAuthStore } from "./stores/auth-store";
import { useActiveWorkoutStore } from "./stores/active-workout-store";
import { isNativeAndroid } from "./lib/platform";
import { AppUpdater } from "./lib/updater";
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

function AnvilApp() {
  const { user, initialized, hydrate, handleAuthCallbackUrl } = useAuthStore();
  const hydrateActiveWorkout = useActiveWorkoutStore((s) => s.hydrateFromServer);
  const [activeTab, setActiveTab] = useState<NavTab>("dashboard");
  const [detailExerciseId, setDetailExerciseId] = useState<string | null>(null);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  // Resilient Android deep-link Authentik SSO callback handling (window buffer + native buffer + plugin/window events + resume polling)
  useEffect(() => {
    let active = true;
    let pluginListener: PluginListenerHandle | null = null;

    const drainPending = async () => {
      if (!active) return;
      if (window.__pendingAnvilAuthUrl) {
        const url = window.__pendingAnvilAuthUrl;
        delete window.__pendingAnvilAuthUrl;
        await handleAuthCallbackUrl(url);
      }
      if (isNativeAndroid()) {
        try {
          const res = await AppUpdater.getPendingAuthCallback();
          if (res?.url) {
            await handleAuthCallbackUrl(res.url);
          }
        } catch {
          // ignore if plugin unavailable
        }
      }
    };

    const onWindowAuthEvent = (event: Event) => {
      const url =
        (event as CustomEvent<{ url?: string }>).detail?.url ??
        (event as Event & { url?: string }).url;
      if (isNativeAndroid()) {
        void AppUpdater.getPendingAuthCallback().catch(() => {});
      }
      if (url) {
        void handleAuthCallbackUrl(url);
      } else {
        void drainPending();
      }
    };

    const onResume = () => {
      void drainPending();
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void drainPending();
      }
    };

    void drainPending();
    window.addEventListener("anvilAuthCallback", onWindowAuthEvent);
    window.addEventListener("anvilAppResume", onResume);
    window.addEventListener("focus", onResume);
    document.addEventListener("visibilitychange", onVisibilityChange);

    if (isNativeAndroid()) {
      void AppUpdater.addListener("authCallback", (evt) => {
        void AppUpdater.getPendingAuthCallback().catch(() => {});
        if (evt?.url) {
          void handleAuthCallbackUrl(evt.url);
        } else {
          void drainPending();
        }
      })
        .then((handle) => {
          if (!active) {
            void handle.remove();
          } else {
            pluginListener = handle;
          }
        })
        .catch(() => {});
    }

    return () => {
      active = false;
      window.removeEventListener("anvilAuthCallback", onWindowAuthEvent);
      window.removeEventListener("anvilAppResume", onResume);
      window.removeEventListener("focus", onResume);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      if (pluginListener) {
        void pluginListener.remove().catch(() => {});
      }
    };
  }, [handleAuthCallbackUrl]);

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
        <AnvilApp />
      </ToastProvider>
    </QueryClientProvider>
  );
}

export default App;
