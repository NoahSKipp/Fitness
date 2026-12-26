import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { defaultMealSlot } from "./lib/meal-slot";
import { Onboarding } from "./components/onboarding/Onboarding";
import { useModeFlags } from "./lib/app-mode";
import type { PluginListenerHandle } from "@capacitor/core";
import { QueryClient, QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import { SlidersHorizontal } from "lucide-react";
import { MEAL_SLOTS, type MealSlot, addDaysIsoDate, mlToOz, toKg, todayIsoDate } from "@anvil/shared";
import { useAuthStore } from "./stores/auth-store";
import { useActiveWorkoutStore } from "./stores/active-workout-store";
import { apiGet, apiPost } from "./lib/api";
import { deviceTimeZone, onAppActive, useToday } from "./lib/local-day";
import { useBackHandler } from "./lib/back-navigation";
import {
  HealthConnectNative,
  maybeAutoWriteHydration,
  maybeAutoWriteWeight,
  setHealthConnectPrefs,
} from "./lib/health-connect";
import { HEALTH_APP, isNativeApp } from "./lib/platform";
import type { DayNutrition, FoodItem } from "./lib/types";
import { AppUpdater } from "./lib/updater";
import {
  consumePendingWidgetAction,
  syncAndroidWidgets,
  type AndroidWidgetAction,
} from "./lib/widgets";
import { syncRoutinesCatalogToWear } from "./lib/wear-sync";
import { AUTO_SYNC_PERIOD_MS, autoSyncHealth, syncHealthConnect } from "./lib/health-sync";
import { AppShell, type NavTab } from "./components/layout/AppShell";
import { YearReviewStory, openYearReview } from "./components/year/YearReview";
import { NotificationsModal, useUnreadNotifications } from "./components/notifications/NotificationsModal";
import { startPhoneNotifications } from "./lib/social-notifications";
import { initWorkoutNotification } from "./lib/workout-notification";
import { QuickActionSheet, type QuickActionType } from "./components/layout/QuickActionSheet";
import { Button, Input, Label, Modal, ToastProvider, cn, useToast } from "./components/ui/primitives";
import { BrandLogo, BrandWordmark } from "./components/ui/BrandMark";
import { AuthPage } from "./pages/AuthPage";
import { DashboardPage } from "./pages/DashboardPage";
import { NutritionPage } from "./pages/NutritionPage";
import { WorkoutPage } from "./pages/WorkoutPage";
import { SocialPage, type SocialTarget } from "./pages/SocialPage";
import { AnalyticsPage } from "./pages/AnalyticsPage";
import { SettingsPage, type SettingsSectionId } from "./pages/SettingsPage";
import { ActiveWorkoutSheet } from "./components/workout/ActiveWorkoutSheet";
import { ExerciseDetailModal } from "./components/workout/ExerciseDetailModal";
import { FoodSearchModal } from "./components/nutrition/FoodSearchModal";
import { AiMealParserModal } from "./components/nutrition/AiMealParserModal";
import { BarcodeScannerModal } from "./components/nutrition/BarcodeScannerModal";
import { FoodDetailModal } from "./components/nutrition/FoodDetailModal";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 20_000,
      retry: 1,
    },
  },
});

function AnvilApp() {
  const { user, initialized, hydrate, handleAuthCallbackUrl, linkNotice } = useAuthStore();
  const {
    workout: activeWorkout,
    startWorkout,
    openSheet,
    hydrateFromServer: hydrateActiveWorkout,
  } = useActiveWorkoutStore();
  const qc = useQueryClient();
  const { toast } = useToast();
  useEffect(() => {
    if (!linkNotice) return;
    toast(linkNotice.text, linkNotice.ok ? "success" : "error");
    useAuthStore.setState({ linkNotice: null });
  }, [linkNotice, toast]);

  const [activeTab, setActiveTab] = useState<NavTab>("dashboard");
  const modeFlagsNow = useModeFlags();
  const tabHistoryRef = useRef<NavTab[]>([]);
  const lastExitPressRef = useRef<number>(0);

  const [detailExerciseId, setDetailExerciseId] = useState<string | null>(null);
  const [detailFood, setDetailFood] = useState<FoodItem | null>(null);
  const [quickActionOpen, setQuickActionOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [socialTarget, setSocialTarget] = useState<SocialTarget | null>(null);
  const clearSocialTarget = useCallback(() => setSocialTarget(null), []);
  const unreadNotifications = useUnreadNotifications(Boolean(user) && modeFlagsNow.workouts);
  const [dashboardCustomizing, setDashboardCustomizing] = useState(false);
  const [syncingHealth, setSyncingHealth] = useState(false);

  // Global quick-log modals triggered from FAB / Dashboard
  const [foodSearchOpen, setFoodSearchOpen] = useState(false);
  const [aiMealOpen, setAiMealOpen] = useState(false);
  const [barcodeOpen, setBarcodeOpen] = useState(false);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const [pickedSlot, setPickedSlot] = useState<MealSlot | null>(null);
  const anyFoodOpen = foodSearchOpen || aiMealOpen || barcodeOpen;
  useEffect(() => {
    if (!anyFoodOpen) setPickedSlot(null);
  }, [anyFoodOpen]);
  const baseSlot = useMemo(() => defaultMealSlot(), [foodSearchOpen, aiMealOpen, barcodeOpen]);
  const quickSlot = pickedSlot ?? baseSlot;
  const [weightModalOpen, setWeightModalOpen] = useState(false);
  const [quickWeightVal, setQuickWeightVal] = useState("");
  const [quickWeightFat, setQuickWeightFat] = useState("");
  const [savingWeight, setSavingWeight] = useState(false);

  // Signals into child pages
  const [openRoutineBuilderSignal, setOpenRoutineBuilderSignal] = useState(0);
  const [openRecipesSignal, setOpenRecipesSignal] = useState(0);
  const [nutritionCustomizeSignal, setNutritionCustomizeSignal] = useState(0);
  const clearNutritionSignals = useCallback(() => {
    setOpenRecipesSignal(0);
    setNutritionCustomizeSignal(0);
  }, []);
  // Leaving the dashboard ends its edit mode
  useEffect(() => {
    if (activeTab !== "dashboard") setDashboardCustomizing(false);
  }, [activeTab]);
  const [settingsInitialSection, setSettingsInitialSection] = useState<SettingsSectionId | null>(null);

  const navigateTab = useCallback((next: NavTab) => {
    setActiveTab((prev) => {
      if (prev === next) return prev;
      tabHistoryRef.current = [...tabHistoryRef.current.slice(-10), prev];
      return next;
    });
  }, []);

  const openSettingsSection = useCallback(
    (section: SettingsSectionId) => {
      setSettingsInitialSection(section);
      navigateTab("settings");
    },
    [navigateTab]
  );

  // Root back-button (Android) and edge swipe (iPhone) handler (LIFO stack pops modals/sheets/customize mode first)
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

  // If the mode changes (Settings), leave tabs that no longer exist.
  useEffect(() => {
    const hidden =
      (!modeFlagsNow.nutrition && activeTab === "nutrition") ||
      (!modeFlagsNow.workouts &&
        (activeTab === "workout" || activeTab === "social" || activeTab === "analytics"));
    if (hidden) setActiveTab("dashboard");
  }, [modeFlagsNow, activeTab]);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  // Resilient app deep-link Authentik SSO callback handling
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
      if (isNativeApp()) {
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
      if (isNativeApp()) {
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

    if (isNativeApp()) {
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
      return useActiveWorkoutStore.getState().initWearSync();
    }
  }, [user, hydrateActiveWorkout]);

  // Home screen widget deep-link actions & auto-sync
  useEffect(() => {
    if (!user || !isNativeApp()) return;

    const handleWidgetAction = async (action: AndroidWidgetAction) => {
      if (action === "open_workout") {
        navigateTab("workout");
      } else if (action === "open_nutrition") {
        navigateTab("nutrition");
      } else if (action === "open_notifications") {
        setNotificationsOpen(true);
      } else if (action === "quick_food") {
        navigateTab("nutrition");
        setFoodSearchOpen(true);
      } else if (action === "start_workout") {
        if (useActiveWorkoutStore.getState().workout) {
          openSheet();
        } else {
          try {
            await startWorkout();
            openSheet();
          } catch (err) {
            toast(err instanceof Error ? err.message : "Could not start workout", "error");
          }
        }
      }
    };

    const drainAction = async () => {
      const action = await consumePendingWidgetAction();
      if (action) void handleWidgetAction(action);
    };

    let syncTimer: ReturnType<typeof setTimeout> | null = null;
    let wearCatalogTimer: ReturnType<typeof setTimeout> | null = null;
    const scheduleSync = () => {
      if (syncTimer) clearTimeout(syncTimer);
      syncTimer = setTimeout(() => {
        const currentUser = useAuthStore.getState().user;
        if (currentUser) void syncAndroidWidgets(currentUser);
      }, 1200);
    };
    const scheduleWearCatalogSync = () => {
      if (wearCatalogTimer) clearTimeout(wearCatalogTimer);
      wearCatalogTimer = setTimeout(() => {
        const currentUser = useAuthStore.getState().user;
        if (currentUser) void syncRoutinesCatalogToWear(currentUser.weight_unit ?? "kg");
      }, 1500);
    };

    const onWidgetEvent = (evt: Event) => {
      const action = (evt as CustomEvent<{ action?: string }>).detail?.action;
      if (action) {
        void consumePendingWidgetAction();
        void handleWidgetAction(action as AndroidWidgetAction);
      } else {
        void drainAction();
      }
    };

    const onAppResume = () => {
      void drainAction();
      scheduleSync();
      scheduleWearCatalogSync();
    };

    // Initial drain & sync on login/hydration
    void drainAction();
    void syncAndroidWidgets(user);

    const unsubscribeCache = qc.getQueryCache().subscribe((event) => {
      if (event.type !== "updated" || event.action.type !== "success") return;
      const rootKey = event.query.queryKey[0];
      if (rootKey === "workouts" || rootKey === "nutrition") {
        scheduleSync();
      }
      if (rootKey === "routines" || rootKey === "routine-folders" || rootKey === "workouts") {
        scheduleWearCatalogSync();
      }
    });

    window.addEventListener("anvilWidgetAction", onWidgetEvent);
    window.addEventListener("anvilAppResume", onAppResume);
    return () => {
      if (syncTimer) clearTimeout(syncTimer);
      if (wearCatalogTimer) clearTimeout(wearCatalogTimer);
      unsubscribeCache();
      window.removeEventListener("anvilWidgetAction", onWidgetEvent);
      window.removeEventListener("anvilAppResume", onAppResume);
    };
  }, [user, navigateTab, openSheet, startWorkout, qc, toast]);

  useEffect(() => {
    if (!user) return;
    return initWorkoutNotification();
  }, [user]);

  const userId = user?.id;
  useEffect(() => {
    if (userId && modeFlagsNow.workouts) startPhoneNotifications();
  }, [userId, modeFlagsNow.workouts]);

  const openSocialTarget = (target: SocialTarget) => {
    setNotificationsOpen(false);
    setSocialTarget(target);
    navigateTab("social");
  };

  const handleManualHealthSync = async () => {
    if (!isNativeApp()) {
      qc.invalidateQueries({ queryKey: ["health-connect"] });
      toast("Health data comes from the phone app. Showing what it synced last.", "info");
      return;
    }
    setSyncingHealth(true);
    try {
      const res = await syncHealthConnect(qc, 7);
      toast(
        `Synced ${res.synced_days} days & ${res.synced_weights} weight entr${res.synced_weights === 1 ? "y" : "ies"}!`,
        "success"
      );
    } catch (err) {
      toast(err instanceof Error ? err.message : `${HEALTH_APP} sync failed`, "error");
    } finally {
      setSyncingHealth(false);
    }
  };

  useToday(); // draws everything again on a new day

  // The server sorts workouts into days by this time zone
  const signedInAs = user?.id;
  useEffect(() => {
    if (!signedInAs) return;
    let saving = false;
    let refused = "";
    const send = async () => {
      const timezone = deviceTimeZone();
      if (saving || timezone === refused || timezone === useAuthStore.getState().user?.timezone) return;
      saving = true;
      try {
        const saved = await useAuthStore.getState().updatePreferences({ timezone });
        if (saved.timezone !== timezone) refused = timezone;
        await qc.invalidateQueries();
      } catch {
        // offline: tried again in a minute
      } finally {
        saving = false;
      }
    };
    void send();
    return onAppActive(() => void send());
  }, [signedInAs, qc]);

  // Automatic health sync: on launch, whenever the app returns to the foreground,
  // and every few minutes while it stays open.
  useEffect(() => {
    if (!user || !isNativeApp()) return;
    void autoSyncHealth(qc);
    const onVisible = () => {
      if (document.visibilityState === "visible") void autoSyncHealth(qc);
    };
    const onResume = () => void autoSyncHealth(qc);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("anvilAppResume", onResume);
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") void autoSyncHealth(qc, true);
    }, AUTO_SYNC_PERIOD_MS);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("anvilAppResume", onResume);
      window.clearInterval(id);
    };
  }, [user, qc]);

  const handleCopyYesterdayGlobal = async (today: string) => {
    const yesterday = addDaysIsoDate(today, -1);
    try {
      const prev = await apiGet<{ days: DayNutrition[] }>(
        `/api/v1/nutrition/logs?from=${yesterday}&to=${yesterday}`
      );
      const yDay = prev.days?.[0];
      const allEntries = yDay ? MEAL_SLOTS.flatMap((slot) => yDay.meals?.[slot] ?? []) : [];
      if (allEntries.length === 0) {
        toast("No meals logged yesterday to copy", "info");
        return;
      }
      await apiPost("/api/v1/nutrition/logs", {
        entries: allEntries.map((e) => ({
          logged_date: today,
          meal_slot: e.meal_slot,
          entry_type: e.entry_type,
          food_id: e.food_id ?? null,
          recipe_id: e.recipe_id ?? null,
          name: e.name,
          brand: e.brand ?? null,
          quantity: e.quantity,
          serving_size: e.serving_size,
          serving_unit: e.serving_unit,
          calories_kcal: e.calories_kcal,
          protein_g: e.protein_g,
          carbs_g: e.carbs_g,
          fat_g: e.fat_g,
          fiber_g: e.fiber_g,
          sugar_g: e.sugar_g,
          sodium_mg: e.sodium_mg,
          notes: e.notes ?? null,
        })),
      });
      await qc.invalidateQueries({ queryKey: ["nutrition"] });
      toast(`Copied ${allEntries.length} item${allEntries.length === 1 ? "" : "s"} from yesterday`, "success");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to copy yesterday's meals", "error");
    }
  };

  const logQuickWater = async (today: string, amountMl: number) => {
    try {
      const res = await apiPost<{ log?: { id?: string } }>("/api/v1/nutrition/water", {
        logged_date: today,
        amount_ml: amountMl,
      });
      void maybeAutoWriteHydration(amountMl, res?.log?.id);
      qc.invalidateQueries({ queryKey: ["nutrition"] });
      const wu = user?.water_unit ?? "ml";
      toast(`+${wu === "oz" ? `${mlToOz(amountMl)} oz` : `${amountMl} ml`} water`, "success");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to log water", "error");
    }
  };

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
      case "quick_water_250":
        await logQuickWater(today, 250);
        break;
      case "quick_water_500":
        await logQuickWater(today, 500);
        break;
      case "copy_yesterday":
        await handleCopyYesterdayGlobal(today);
        break;
      case "log_weight":
        setWeightModalOpen(true);
        break;
      case "recipes":
        navigateTab("nutrition");
        setOpenRecipesSignal((n) => n + 1);
        break;
      case "create_routine":
        navigateTab("workout");
        setOpenRoutineBuilderSignal((n) => n + 1);
        break;
      case "sync_health":
        await handleManualHealthSync();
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
      <div className="min-h-screen bg-canvas flex flex-col items-center justify-center gap-4">
        <BrandLogo className="w-16 h-16 animate-pulse" />
        <BrandWordmark size="md" />
      </div>
    );
  }

  if (!user) {
    return <AuthPage />;
  }

  if (user.onboarding_done === false) {
    return <Onboarding />;
  }

  const today = todayIsoDate();
  const weightUnit = user.weight_unit ?? "kg";

  return (
    <>
      <AppShell
        activeTab={activeTab}
        onTabChange={navigateTab}
        onOpenQuickActions={() => setQuickActionOpen(true)}
        onOpenNotifications={() => setNotificationsOpen(true)}
        unreadNotifications={unreadNotifications}
        onOpenUpdateSettings={() => openSettingsSection("updates")}
        headerAction={
          activeTab === "dashboard" || activeTab === "nutrition" ? (
            <button
              type="button"
              onClick={() =>
                activeTab === "nutrition"
                  ? setNutritionCustomizeSignal((n) => n + 1)
                  : setDashboardCustomizing((v) => !v)
              }
              aria-label={activeTab === "nutrition" ? "Customize nutrition page" : dashboardCustomizing ? "Done customizing dashboard" : "Customize dashboard"}
              title={activeTab === "nutrition" ? "Customize page" : dashboardCustomizing ? "Done customizing" : "Customize dashboard"}
              className={cn(
                "w-9 h-9 rounded-xl flex items-center justify-center transition-colors cursor-pointer",
                activeTab === "dashboard" && dashboardCustomizing
                  ? "bg-ink/10 text-ink-soft"
                  : "text-ink-muted hover:text-ink hover:bg-ink/[0.06]"
              )}
            >
              <SlidersHorizontal className="w-[18px] h-[18px]" />
            </button>
          ) : undefined
        }
      >
        {activeTab === "dashboard" && (
          <DashboardPage
            onNavigate={navigateTab}
            onOpenBreak={() => openSettingsSection("break")}
            onOpenAiMeal={() => setAiMealOpen(true)}
            onOpenQuickWeight={() => setWeightModalOpen(true)}
            customizing={dashboardCustomizing}
            onCustomizingChange={setDashboardCustomizing}
          />
        )}
        {activeTab === "nutrition" && (
          <NutritionPage
            onOpenSettings={() => openSettingsSection("nutrition")}
            openRecipesSignal={openRecipesSignal}
            customizeSignal={nutritionCustomizeSignal}
            onSignalConsumed={clearNutritionSignals}
          />
        )}
        {activeTab === "workout" && (
          <WorkoutPage
            onOpenExerciseDetail={(id) => setDetailExerciseId(id)}
            openBuilderSignal={openRoutineBuilderSignal}
            onBuilderSignalConsumed={() => setOpenRoutineBuilderSignal(0)}
          />
        )}
        {activeTab === "social" && <SocialPage target={socialTarget} onTargetConsumed={clearSocialTarget} />}
        {activeTab === "analytics" && <AnalyticsPage />}
        {activeTab === "settings" && (
          <SettingsPage
            initialSection={settingsInitialSection}
            onInitialSectionConsumed={() => setSettingsInitialSection(null)}
          />
        )}
      </AppShell>

      <NotificationsModal
        open={notificationsOpen}
        onOpenChange={setNotificationsOpen}
        onOpenPost={(postId, comments) => openSocialTarget({ postId, comments })}
        onOpenProfile={(profileId) => openSocialTarget({ profileId })}
        onOpenChallenge={(challengeId) => openSocialTarget({ challengeId })}
        onOpenYear={(year) => {
          setNotificationsOpen(false);
          openYearReview(year);
        }}
      />
      <YearReviewStory />

      <QuickActionSheet
        open={quickActionOpen}
        onOpenChange={setQuickActionOpen}
        onAction={(a) => void handleQuickAction(a)}
        syncingHealth={syncingHealth}
      />

      <FoodSearchModal
        open={foodSearchOpen}
        onOpenChange={setFoodSearchOpen}
        mealSlot={quickSlot}
        loggedDate={today}
        onLogged={() => qc.invalidateQueries({ queryKey: ["nutrition"] })}
        onOpenFoodDetail={(food) => setDetailFood(food)}
        onOpenAi={(slot) => {
          setPickedSlot(slot);
          setFoodSearchOpen(false);
          setAiMealOpen(true);
        }}
        onOpenBarcode={(slot) => {
          setPickedSlot(slot);
          setFoodSearchOpen(false);
          setBarcodeOpen(true);
        }}
      />

      <AiMealParserModal
        open={aiMealOpen}
        onOpenChange={setAiMealOpen}
        mealSlot={quickSlot}
        loggedDate={today}
        onOpenSettings={() => openSettingsSection("ai")}
      />

      <BarcodeScannerModal
        open={barcodeOpen}
        onOpenChange={setBarcodeOpen}
        mealSlot={quickSlot}
        loggedDate={today}
        onOpenFoodDetail={(food) => setDetailFood(food)}
      />

      <FoodDetailModal
        foodId={detailFood?.id ?? null}
        initialFood={detailFood}
        mealSlot={quickSlot}
        loggedDate={today}
        onClose={() => setDetailFood(null)}
        onLogged={() => {
          setFoodSearchOpen(false);
          setBarcodeOpen(false);
        }}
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
