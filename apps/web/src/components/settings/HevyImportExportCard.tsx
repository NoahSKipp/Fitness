import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Download, FileSpreadsheet, ListPlus, Upload } from "lucide-react";
import { apiPost, getStoredToken } from "../../lib/api";
import { isNativeApp, resolveApiUrl } from "../../lib/platform";
import { Badge, Button, Card, Modal, cn, useToast } from "../ui/primitives";
import { HevyRoutineImportModal } from "../workout/HevyRoutineImportModal";

interface HevyImportSummary {
  dry_run: boolean;
  workouts_found: number;
  workouts_imported: number;
  workouts_skipped_duplicate: number;
  sets_imported: number;
  exercises_created: number;
  created_exercises: Array<{
    name: string;
    equipment: string;
    tracking_type: string;
    primary_muscle: string;
  }>;
  prs_calculated: number;
  preview_workouts: Array<{
    title: string;
    start_time: string;
    end_time: string;
    duration_seconds: number;
    exercises_count: number;
    sets_count: number;
    duplicate: boolean;
  }>;
}

export function HevyImportExportCard() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const fileRef = useRef<HTMLInputElement | null>(null);

  const [dragging, setDragging] = useState(false);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  // CSV text is read up front and sent as JSON: Android WebView can fail to upload
  // File objects backed by content:// URIs via FormData ("Failed to fetch").
  const [pendingCsv, setPendingCsv] = useState("");
  const [source, setSource] = useState<"csv" | "api">("csv");
  const [apiKey, setApiKey] = useState("");
  const [preview, setPreview] = useState<HevyImportSummary | null>(null);
  const [result, setResult] = useState<HevyImportSummary | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [importing, setImporting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [routineImportOpen, setRoutineImportOpen] = useState(false);

  const handleFileSelected = async (file: File) => {
    setLoadingPreview(true);
    setResult(null);
    setPendingFile(file);
    setSource("csv");
    try {
      const csv = await file.text();
      setPendingCsv(csv);
      const summary = await apiPost<HevyImportSummary>(
        "/api/v1/workouts/import/hevy?dry_run=true",
        { csv }
      );
      setPreview(summary);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to parse CSV file", "error");
      setPendingFile(null);
    } finally {
      setLoadingPreview(false);
    }
  };

  const handleApiPreview = async () => {
    if (apiKey.trim().length < 8) return;
    setResult(null);
    setPendingFile(null);
    setSource("api");
    setLoadingPreview(true);
    try {
      const summary = await apiPost<HevyImportSummary>("/api/v1/workouts/import/hevy-api?dry_run=true", {
        api_key: apiKey.trim(),
      });
      setPreview(summary);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not read your Hevy history", "error");
    } finally {
      setLoadingPreview(false);
    }
  };

  const handleConfirmImport = async () => {
    if (source === "csv" && !pendingFile) return;
    setImporting(true);
    try {
      const summary =
        source === "api"
          ? await apiPost<HevyImportSummary>("/api/v1/workouts/import/hevy-api", { api_key: apiKey.trim() })
          : await apiPost<HevyImportSummary>("/api/v1/workouts/import/hevy", { csv: pendingCsv });
      setApiKey("");
      setPreview(null);
      setResult(summary);
      setPendingFile(null);
      queryClient.invalidateQueries({ queryKey: ["workouts"] });
      queryClient.invalidateQueries({ queryKey: ["exercises"] });
      queryClient.invalidateQueries({ queryKey: ["analytics"] });
      queryClient.invalidateQueries({ queryKey: ["nutrition"] });
      toast(
        `Imported ${summary.workouts_imported} workout${summary.workouts_imported === 1 ? "" : "s"} (${summary.sets_imported} sets)`,
        "success"
      );
    } catch (err) {
      toast(err instanceof Error ? err.message : "Import failed", "error");
    } finally {
      setImporting(false);
    }
  };

  const handleExport = async () => {
    setExporting(true);
    try {
      const token = getStoredToken();
      const res = await fetch(resolveApiUrl("/api/v1/workouts/export/hevy"), {
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        ...(isNativeApp() ? {} : { credentials: "include" as RequestCredentials }),
      });
      if (!res.ok) throw new Error(`Export failed (${res.status})`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "anvil-hevy-export.csv";
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast("Exported Hevy CSV!", "success");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to export CSV", "error");
    } finally {
      setExporting(false);
    }
  };

  return (
    <>
      <Card className="p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <FileSpreadsheet className="w-4 h-4 text-accent" />
            <div>
              <h2 className="text-lg font-bold text-white">CSV Import &amp; Export</h2>
              <p className="text-xs text-[#a39a91]">
                Move your own training history between apps using the common 14-column CSV layout.
              </p>
              <p className="mt-1 text-xs text-[#867d74]">
                Anvil is an independent app. It is not affiliated with, sponsored or endorsed by Hevy. &ldquo;Hevy&rdquo; is a trademark of its owner and is used here only to describe file compatibility.
              </p>
            </div>
          </div>
          <Button size="sm" variant="secondary" onClick={handleExport} disabled={exporting}>
            <Download className="w-3.5 h-3.5" />
            {exporting ? "Exporting..." : "Export Hevy CSV"}
          </Button>
        </div>

        <input
          ref={fileRef}
          type="file"
          accept=".csv,text/csv"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void handleFileSelected(file);
            e.target.value = "";
          }}
        />

        <div className="rounded-xl bg-[#0d0c0a] border border-white/[0.07] p-4 space-y-2">
          <div className="text-sm font-semibold text-white">Import directly with a Hevy API key</div>
          <p className="text-xs text-[#8a8178]">
            Needs Hevy PRO. Create a key at hevy.com/settings?developer and paste it here. It is sent only to
            your own server to fetch your history once, and is never stored.
          </p>
          <div className="flex gap-2">
            <input
              type="password"
              autoComplete="off"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder="Hevy API key"
              className="flex-1 min-w-0 rounded-xl bg-white/[0.05] border border-white/[0.08] px-3 py-2 text-sm text-white placeholder:text-[#6f675f] outline-none focus:border-accent/60"
            />
            <Button size="sm" onClick={handleApiPreview} disabled={loadingPreview || apiKey.trim().length < 8}>
              {loadingPreview && source === "api" ? "Reading..." : "Preview"}
            </Button>
          </div>
        </div>

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            const file = e.dataTransfer.files?.[0];
            if (file) void handleFileSelected(file);
          }}
          onClick={() => fileRef.current?.click()}
          className={cn(
            "rounded-xl border-2 border-dashed p-8 text-center cursor-pointer transition-colors",
            dragging
              ? "border-accent bg-accent/10"
              : "border-white/15 bg-[#0d0c0a] hover:border-accent/50"
          )}
        >
          <Upload className="w-7 h-7 text-accent-soft mx-auto mb-2" />
          <div className="text-sm font-medium text-white">
            {loadingPreview
              ? "Analyzing CSV export..."
              : "Drop your Hevy workout_data.csv here or click to browse"}
          </div>
          <div className="text-xs text-[#8a8178] mt-1">
            Auto-creates custom exercises, preserves supersets &amp; decimals, deduplicates re-imports, and recalculates PRs.
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-white/[0.06]">
          <span className="text-xs text-[#a39a91]">
            Want to bring your Hevy routine templates &amp; folders over too?
          </span>
          <Button
            size="sm"
            variant="outline"
            onClick={() => setRoutineImportOpen(true)}
          >
            <ListPlus className="w-3.5 h-3.5" /> Import Routines from Hevy →
          </Button>
        </div>
      </Card>

      <HevyRoutineImportModal
        open={routineImportOpen}
        onOpenChange={setRoutineImportOpen}
      />

      {/* Preview Modal */}
      <Modal
        open={Boolean(preview)}
        onOpenChange={(o) => {
          if (!o) {
            setPreview(null);
            setPendingFile(null);
          }
        }}
        title="Preview Hevy CSV Import"
        description={source === "api" ? "Hevy API history" : pendingFile?.name}
        maxWidth="max-w-xl"
      >
        {preview && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
              <div className="rounded-lg bg-[#0d0c0a] border border-white/[0.06] p-3">
                <div className="text-xs text-[#8a8178]">New Workouts</div>
                <div className="font-mono text-lg font-bold text-[#34D399] tabular-nums">
                  {preview.workouts_imported}
                </div>
              </div>
              <div className="rounded-lg bg-[#0d0c0a] border border-white/[0.06] p-3">
                <div className="text-xs text-[#8a8178]">Duplicates</div>
                <div className="font-mono text-lg font-bold text-[#FBBF24] tabular-nums">
                  {preview.workouts_skipped_duplicate}
                </div>
              </div>
              <div className="rounded-lg bg-[#0d0c0a] border border-white/[0.06] p-3">
                <div className="text-xs text-[#8a8178]">Sets</div>
                <div className="font-mono text-lg font-bold text-white tabular-nums">
                  {preview.sets_imported}
                </div>
              </div>
              <div className="rounded-lg bg-[#0d0c0a] border border-white/[0.06] p-3">
                <div className="text-xs text-[#8a8178]">New Exercises</div>
                <div className="font-mono text-lg font-bold text-accent-soft tabular-nums">
                  {preview.exercises_created}
                </div>
              </div>
            </div>

            {preview.created_exercises.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-xs font-semibold text-[#a39a91]">
                  Auto-Created Custom Exercises
                </div>
                <div className="max-h-36 overflow-y-auto rounded-lg bg-[#0d0c0a] border border-white/[0.06] divide-y divide-white/[0.05]">
                  {preview.created_exercises.map((ex) => (
                    <div key={ex.name} className="px-3 py-2 flex items-center justify-between gap-2 text-xs">
                      <span className="text-white truncate">{ex.name}</span>
                      <div className="flex items-center gap-1 shrink-0">
                        <Badge tone="blue">{ex.equipment.replace(/_/g, " ")}</Badge>
                        <Badge tone="cyan">{ex.tracking_type.replace(/_/g, " ")}</Badge>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <div className="text-xs font-semibold text-[#a39a91]">
                Workouts Detected ({preview.workouts_found})
              </div>
              <div className="max-h-40 overflow-y-auto rounded-lg bg-[#0d0c0a] border border-white/[0.06] divide-y divide-white/[0.05]">
                {preview.preview_workouts.slice(0, 20).map((w, idx) => (
                  <div key={idx} className="px-3 py-2 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <div className="text-white truncate">{w.title}</div>
                      <div className="text-xs font-mono text-[#8a8178]">
                        {new Date(w.start_time).toISOString().slice(0, 16).replace("T", " ")} UTC · {w.exercises_count} ex · {w.sets_count} sets
                      </div>
                    </div>
                    {w.duplicate ? (
                      <Badge tone="amber">Skip (Dup)</Badge>
                    ) : (
                      <Badge tone="emerald">Import</Badge>
                    )}
                  </div>
                ))}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-white/[0.08]">
              <Button
                variant="secondary"
                onClick={() => {
                  setPreview(null);
                  setPendingFile(null);
                }}
              >
                Cancel
              </Button>
              <Button
                onClick={handleConfirmImport}
                disabled={importing || preview.workouts_imported === 0}
              >
                {importing
                  ? "Importing..."
                  : preview.workouts_imported === 0
                  ? "Nothing New to Import"
                  : `Import ${preview.workouts_imported} Workout${preview.workouts_imported === 1 ? "" : "s"}`}
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Post-Import Summary Modal */}
      <Modal
        open={Boolean(result)}
        onOpenChange={(o) => !o && setResult(null)}
        title="Hevy Import Complete"
        maxWidth="max-w-md"
      >
        {result && (
          <div className="space-y-4">
            <div className="flex items-center gap-2 text-sm text-[#34D399] font-medium">
              <CheckCircle2 className="w-5 h-5 shrink-0" />
              Successfully synced your workout history and recalculated PRs.
            </div>
            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div className="rounded-lg bg-[#0d0c0a] border border-white/[0.06] p-3">
                <span className="text-[#8a8178] block">Workouts Imported</span>
                <span className="font-mono text-base font-bold text-white">{result.workouts_imported}</span>
              </div>
              <div className="rounded-lg bg-[#0d0c0a] border border-white/[0.06] p-3">
                <span className="text-[#8a8178] block">Duplicates Skipped</span>
                <span className="font-mono text-base font-bold text-[#FBBF24]">{result.workouts_skipped_duplicate}</span>
              </div>
              <div className="rounded-lg bg-[#0d0c0a] border border-white/[0.06] p-3">
                <span className="text-[#8a8178] block">Sets Imported</span>
                <span className="font-mono text-base font-bold text-white">{result.sets_imported}</span>
              </div>
              <div className="rounded-lg bg-[#0d0c0a] border border-white/[0.06] p-3">
                <span className="text-[#8a8178] block">PRs Recalculated</span>
                <span className="font-mono text-base font-bold text-[#34D399]">{result.prs_calculated}</span>
              </div>
              <div className="col-span-2 rounded-lg bg-[#0d0c0a] border border-white/[0.06] p-3">
                <span className="text-[#8a8178] block">Custom Exercises Created</span>
                <span className="font-mono text-base font-bold text-accent-soft">{result.exercises_created}</span>
              </div>
            </div>
            <Button className="w-full" onClick={() => setResult(null)}>
              Done
            </Button>
          </div>
        )}
      </Modal>
    </>
  );
}
