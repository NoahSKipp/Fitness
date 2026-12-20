import { useCallback, useEffect, useRef, useState } from "react";
import type { PluginListenerHandle } from "@capacitor/core";
import { QueryClient, QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import { mlToOz, toKg, todayIsoDate } from "@anvil/shared";
import { useAuthStore } from "./stores/auth-store";
import { useActiveWorkoutStore } from "./stores/active-workout-store";
import { apiPost } from "./lib/api";
import { useBackHandler } from "./lib/back-navigation";
import { maybeAutoWriteHydration, maybeAutoWriteWeight } from "./lib/health-connect";
import { isNativeAndroid } from "./lib/platform";
import { AppUpdater } from "./lib/updater";
import { AppShell, type NavTab } from "./components/layout/AppShell";
import { QuickActionSheet, type QuickActionType } from "./components/layout/QuickActionSheet";
import { Button, Input, Label, Modal, ToastProvider, useToast } from "./components/ui/primitives";
import { BrandLogo, BrandWordmark } from "./components/ui/BrandMark";
import { AuthPage } from "./pages/AuthPage";
import { DashboardPage } from "./pages/DashboardPage";
import { NutritionPage } from "./pages/NutritionPage";
import { WorkoutPage } from "./pages/WorkoutPage";
import { SocialPage } from "./pages/SocialPage";
import { AnalyticsPage } from "./pages/AnalyticsPage";
import { SettingsPage } from "./pages/SettingsPage";
import { ActiveWorkoutSheet } from "./components/workout/ActiveWorkoutSheet";
import { ExerciseDetailModal } from "./components/workout/ExerciseDetailModal";
import { FoodSearchModal } from "./components/nutrition/FoodSearchModal";
import { AiMealParserModal } from "./components/nutrition/AiMealParserModal";
import { BarcodeScannerModal } from "./components/nutrition/BarcodeScannerModal";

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
  const {
    workout: activeWorkout,
    startWorkout,
    openSheet,
    hydrateFromServer: hydrateActiveWorkout,
  } = useActiveWorkoutStore();
  const qc = useQueryClient();
  const { toast } = useToast();

  const [activeTab, setActiveTab] = useState<NavTab>("dashboard");
  const tabHistoryRef = useRef<NavTab[]>([]);
  const lastExitPressRef = useRef<number>(0);

  const [detailExerciseId, setDetailExerciseId] = useState<string | null>(null);
  const [quickActionOpen, setQuickActionOpen] = useState(false);

  // Global quick-log modals triggered from FAB / Dashboard
  const [foodSearchOpen, setFoodSearchOpen] = useState(false);
  const [aiMealOpen, setAiMealOpen] = useState(false);
  const [barcodeOpen, setBarcodeOpen] = useState(false);
  const [weightModalOpen, setWeightModalOpen] = useState(false);
  const [quickWeightVal, setQuickWeightVal] = useState("");
  const [quickWeightFat, setQuickWeightFat] = useState("");
  const [savingWeight, setSavingWeight] = useState(false);

  // Signals into child pages
  const [openRoutineBuilderSignal, setOpenRoutineBuilderSignal] = useState(0);
  const [openComposerSignal, setOpenComposerSignal] = useState(0);

  const navigateTab = useCallback((next: NavTab) => {
    setActiveTab((prev) => {
      if (prev === next) return prev;
      tabHistoryRef.current = [...tabHistoryRef.current.slice(-10), prev];
      return next;
    });
  }, []);

  // Root Android back-button handler (LIFO stack pops modals/sheets/customize mode first)
  useBackHandler(Boolean(user), () => {
    if (tabHistoryRef.current.length > 0) {
      const prevTab = tabHistoryRef.current.pop()!;
      setActiveTab(prevTab);
      return true;
    }
    if (activeTab !== "dashboard") {
      setActiveTab("dashboard");
      return true;
    }
    const now = Date.now();
    if (now - lastExitPressRef.current < 2000) {
      lastExitPressRef.current = 0;
      return false;
    }
    lastExitPressRef.current = now;
    toast("Press back again to exit", "info");
    return true;
  });

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  // Resilient Android deep-link Authentik SSO callback handling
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

  const handleQuickAction = async (action: QuickActionType) => {
    const today = todayIsoDate();
    switch (action) {
      case "start_workout":
        if (activeWorkout) {
          openSheet();
        } else {
          try {
            await startWorkout({ title: "Quick Workout" });
          } catch (err) {
            toast(err instanceof Error ? err.message : "Failed to start workout", "error");
          }
        }
        break;
      case "log_food":
        setFoodSearchOpen(true);
        break;
      case "ai_meal":
        setAiMealOpen(true);
        break;
      case "scan_barcode":
        setBarcodeOpen(true);
        break;
      case "quick_water":
        try {
          const res = await apiPost<{ log?: { id?: string } }>("/api/v1/nutrition/water", {
            logged_date: today,
            amount_ml: 250,
          });
          void maybeAutoWriteHydration(250, res?.log?.id);
          qc.invalidateQueries({ queryKey: ["nutrition"] });
          const wu = user?.water_unit ?? "ml";
          toast(`+${wu === "oz" ? `${mlToOz(250)} oz` : "250 ml"} water`, "success");
        } catch (err) {
          toast(err instanceof Error ? err.message : "Failed to log water", "error");
        }
        break;
      case "log_weight":
        setWeightModalOpen(true);
        break;
      case "create_routine":
        navigateTab("workout");
        setOpenRoutineBuilderSignal((n) => n + 1);
        break;
      case "share_post":
        navigateTab("social");
        setOpenComposerSignal((n) => n + 1);
        break;
    }
  };

  const handleSaveQuickWeight = async (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number(quickWeightVal);
    if (!Number.isFinite(num) || num <= 0) return;
    setSavingWeight(true);
    try {
      const weightUnit = user?.weight_unit ?? "kg";
      const weightKg = toKg(num, weightUnit);
      const res = await apiPost<{ metric?: { id?: string } }>("/api/v1/metrics/body", {
        recorded_date: todayIsoDate(),
        weight_kg: weightKg,
        body_fat_pct: quickWeightFat.trim() ? Number(quickWeightFat) : null,
      });
      void maybeAutoWriteWeight(weightKg, res?.metric?.id);
      qc.invalidateQueries({ queryKey: ["body-metrics"] });
      qc.invalidateQueries({ queryKey: ["analytics"] });
      setQuickWeightVal("");
      setQuickWeightFat("");
      setWeightModalOpen(false);
      toast("Body weight saved!", "success");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to log body weight", "error");
    } finally {
      setSavingWeight(false);
    }
  };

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

  const today = todayIsoDate();
  const weightUnit = user.weight_unit ?? "kg";

  return (
    <>
      <AppShell
        activeTab={activeTab}
        onTabChange={navigateTab}
        onOpenQuickActions={() => setQuickActionOpen(true)}
      >
        {activeTab === "dashboard" && (
          <DashboardPage
            onNavigate={navigateTab}
            onOpenAiMeal={() => setAiMealOpen(true)}
            onOpenQuickWeight={() => setWeightModalOpen(true)}
          />
        )}
        {activeTab === "nutrition" && (
          <NutritionPage onOpenSettings={() => navigateTab("settings")} />
        )}
        {activeTab === "workout" && (
          <WorkoutPage
            onOpenExerciseDetail={(id) => setDetailExerciseId(id)}
            openBuilderSignal={openRoutineBuilderSignal}
            onBuilderSignalConsumed={() => setOpenRoutineBuilderSignal(0)}
          />
        )}
        {activeTab === "social" && (
          <SocialPage
            openComposerSignal={openComposerSignal}
            onComposerSignalConsumed={() => setOpenComposerSignal(0)}
          />
        )}
        {activeTab === "analytics" && <AnalyticsPage />}
        {activeTab === "settings" && <SettingsPage />}
      </AppShell>

      <QuickActionSheet
        open={quickActionOpen}
        onOpenChange={setQuickActionOpen}
        onAction={(a) => void handleQuickAction(a)}
      />

      <FoodSearchModal
        open={foodSearchOpen}
        onOpenChange={setFoodSearchOpen}
        mealSlot="lunch"
        loggedDate={today}
        onLogged={() => qc.invalidateQueries({ queryKey: ["nutrition"] })}
      />

      <AiMealParserModal
        open={aiMealOpen}
        onOpenChange={setAiMealOpen}
        mealSlot="lunch"
        loggedDate={today}
        onOpenSettings={() => navigateTab("settings")}
      />

      <BarcodeScannerModal
        open={barcodeOpen}
        onOpenChange={setBarcodeOpen}
        mealSlot="lunch"
        loggedDate={today}
      />

      <Modal
        open={weightModalOpen}
        onOpenChange={setWeightModalOpen}
        title="Log Body Weight"
        description={`Today (${today})`}
        maxWidth="max-w-sm"
      >
        <form className="space-y-3" onSubmit={(e) => void handleSaveQuickWeight(e)}>
          <div>
            <Label>Weight ({weightUnit})</Label>
            <Input
              autoFocus
              type="number"
              step="0.1"
              placeholder={weightUnit === "lb" ? "180.0" : "80.0"}
              value={quickWeightVal}
              onChange={(e) => setQuickWeightVal(e.target.value)}
              required
            />
          </div>
          <div>
            <Label>Body Fat % (optional)</Label>
            <Input
              type="number"
              step="0.1"
              placeholder="15.0"
              value={quickWeightFat}
              onChange={(e) => setQuickWeightFat(e.target.value)}
            />
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="secondary" onClick={() => setWeightModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={savingWeight}>
              {savingWeight ? "Saving..." : "Save Weight"}
            </Button>
          </div>
        </form>
      </Modal>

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
