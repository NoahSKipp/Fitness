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
    try {
      const fd = new FormData();
      fd.append("file", file);
      const summary = await apiPost<HevyImportSummary>(
        "/api/v1/workouts/import/hevy?dry_run=true",
        fd
      );
      setPreview(summary);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to parse CSV file", "error");
      setPendingFile(null);
    } finally {
      setLoadingPreview(false);
    }
  };

  const handleConfirmImport = async () => {
    if (!pendingFile) return;
    setImporting(true);
    try {
      const fd = new FormData();
      fd.append("file", pendingFile);
      const summary = await apiPost<HevyImportSummary>("/api/v1/workouts/import/hevy", fd);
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
            <FileSpreadsheet className="w-4 h-4 text-[#3B82F6]" />
            <div>
              <h2 className="text-base font-semibold text-white">Hevy CSV Import &amp; Export</h2>
              <p className="text-xs text-[#9CA3AF]">
                Lossless 14-column Hevy format across English, German, Spanish, French, Italian &amp; Portuguese locales.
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
              ? "border-[#3B82F6] bg-[#3B82F6]/10"
              : "border-white/15 bg-[#0C0C0E] hover:border-[#3B82F6]/50"
          )}
        >
          <Upload className="w-7 h-7 text-[#60A5FA] mx-auto mb-2" />
          <div className="text-sm font-medium text-white">
            {loadingPreview
              ? "Analyzing CSV export..."
              : "Drop your Hevy workout_data.csv here or click to browse"}
          </div>
          <div className="text-[11px] text-[#6B7280] mt-1">
            Auto-creates custom exercises, preserves supersets &amp; decimals, deduplicates re-imports, and recalculates PRs.
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-white/[0.06]">
          <span className="text-xs text-[#9CA3AF]">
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
        description={pendingFile?.name}
        maxWidth="max-w-xl"
      >
        {preview && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
              <div className="rounded-lg bg-[#0C0C0E] border border-white/[0.06] p-3">
                <div className="text-[10px] uppercase text-[#6B7280]">New Workouts</div>
                <div className="font-mono text-lg font-bold text-[#34D399] tabular-nums">
                  {preview.workouts_imported}
                </div>
              </div>
              <div className="rounded-lg bg-[#0C0C0E] border border-white/[0.06] p-3">
                <div className="text-[10px] uppercase text-[#6B7280]">Duplicates</div>
                <div className="font-mono text-lg font-bold text-[#FBBF24] tabular-nums">
                  {preview.workouts_skipped_duplicate}
                </div>
              </div>
              <div className="rounded-lg bg-[#0C0C0E] border border-white/[0.06] p-3">
                <div className="text-[10px] uppercase text-[#6B7280]">Sets</div>
                <div className="font-mono text-lg font-bold text-white tabular-nums">
                  {preview.sets_imported}
                </div>
              </div>
              <div className="rounded-lg bg-[#0C0C0E] border border-white/[0.06] p-3">
                <div className="text-[10px] uppercase text-[#6B7280]">New Exercises</div>
                <div className="font-mono text-lg font-bold text-[#60A5FA] tabular-nums">
                  {preview.exercises_created}
                </div>
              </div>
            </div>

            {preview.created_exercises.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-xs font-semibold text-[#9CA3AF]">
                  Auto-Created Custom Exercises
                </div>
                <div className="max-h-36 overflow-y-auto rounded-lg bg-[#0C0C0E] border border-white/[0.06] divide-y divide-white/[0.05]">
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
              <div className="text-xs font-semibold text-[#9CA3AF]">
                Workouts Detected ({preview.workouts_found})
              </div>
              <div className="max-h-40 overflow-y-auto rounded-lg bg-[#0C0C0E] border border-white/[0.06] divide-y divide-white/[0.05]">
                {preview.preview_workouts.slice(0, 20).map((w, idx) => (
                  <div key={idx} className="px-3 py-2 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <div className="text-white truncate">{w.title}</div>
                      <div className="text-[10px] font-mono text-[#6B7280]">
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
              <div className="rounded-lg bg-[#0C0C0E] border border-white/[0.06] p-3">
                <span className="text-[#6B7280] block">Workouts Imported</span>
                <span className="font-mono text-base font-bold text-white">{result.workouts_imported}</span>
              </div>
              <div className="rounded-lg bg-[#0C0C0E] border border-white/[0.06] p-3">
                <span className="text-[#6B7280] block">Duplicates Skipped</span>
                <span className="font-mono text-base font-bold text-[#FBBF24]">{result.workouts_skipped_duplicate}</span>
              </div>
              <div className="rounded-lg bg-[#0C0C0E] border border-white/[0.06] p-3">
                <span className="text-[#6B7280] block">Sets Imported</span>
                <span className="font-mono text-base font-bold text-white">{result.sets_imported}</span>
              </div>
              <div className="rounded-lg bg-[#0C0C0E] border border-white/[0.06] p-3">
                <span className="text-[#6B7280] block">PRs Recalculated</span>
                <span className="font-mono text-base font-bold text-[#34D399]">{result.prs_calculated}</span>
              </div>
              <div className="col-span-2 rounded-lg bg-[#0C0C0E] border border-white/[0.06] p-3">
                <span className="text-[#6B7280] block">Custom Exercises Created</span>
                <span className="font-mono text-base font-bold text-[#60A5FA]">{result.exercises_created}</span>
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
