import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  ClipboardPaste,
  FileSpreadsheet,
  KeyRound,
  Upload,
} from "lucide-react";
import { apiPost } from "../../lib/api";
import { Badge, Button, Input, Label, Modal, Textarea, cn, useToast } from "../ui/primitives";

interface HevyRoutineImportSummary {
  source: "hevy_api" | "hevy_csv" | "hevy_text";
  routines_imported: number;
  routines_skipped_duplicate: number;
  folders_created: number;
  exercises_created: number;
  imported_routines: Array<{
    id: string;
    name: string;
    folder_id: string | null;
    exercises_count: number;
    sets_count: number;
  }>;
}

interface CsvPreviewTemplate {
  title: string;
  last_performed: string;
  exercises_count: number;
  sets_count: number;
  exercise_names: string[];
  already_exists: boolean;
}

interface CsvPreviewResponse extends HevyRoutineImportSummary {
  dry_run: boolean;
  templates: CsvPreviewTemplate[];
}

export function HevyRoutineImportModal({
  open,
  onOpenChange,
  onImported,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onImported?: () => void;
}) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const fileRef = useRef<HTMLInputElement | null>(null);

  const [tab, setTab] = useState<"api" | "csv" | "text">("api");
  const [busy, setBusy] = useState(false);
  const [summary, setSummary] = useState<HevyRoutineImportSummary | null>(null);

  // API key tab
  const [apiKey, setApiKey] = useState("");

  // CSV tab
  const [csvFile, setCsvFile] = useState<File | null>(null);
  const [csvTemplates, setCsvTemplates] = useState<CsvPreviewTemplate[] | null>(null);
  const [selectedTitles, setSelectedTitles] = useState<Record<string, boolean>>({});
  const [csvFolderName, setCsvFolderName] = useState("Imported from Hevy");

  // Text/Link tab
  const [pasteText, setPasteText] = useState("");
  const [textFolderName, setTextFolderName] = useState("Imported from Hevy");

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ["routine-folders"] });
    queryClient.invalidateQueries({ queryKey: ["routines"] });
    queryClient.invalidateQueries({ queryKey: ["exercises"] });
    onImported?.();
  };

  const resetAndClose = (next: boolean) => {
    if (!next) {
      setSummary(null);
      setCsvTemplates(null);
      setCsvFile(null);
      setSelectedTitles({});
    }
    onOpenChange(next);
  };

  const handleApiImport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!apiKey.trim()) return;
    setBusy(true);
    try {
      const res = await apiPost<HevyRoutineImportSummary>("/api/v1/routines/import/hevy-api", {
        api_key: apiKey.trim(),
      });
      setSummary(res);
      setApiKey("");
      invalidateAll();
      toast(`Imported ${res.routines_imported} routine${res.routines_imported === 1 ? "" : "s"} from Hevy`, "success");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Hevy API import failed", "error");
    } finally {
      setBusy(false);
    }
  };

  const handleCsvPreview = async (file: File) => {
    setBusy(true);
    setSummary(null);
    setCsvFile(file);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await apiPost<CsvPreviewResponse>(
        "/api/v1/routines/import/hevy-csv?dry_run=true",
        fd
      );
      setCsvTemplates(res.templates);
      const defaults: Record<string, boolean> = {};
      for (const tpl of res.templates) {
        defaults[tpl.title] = !tpl.already_exists;
      }
      setSelectedTitles(defaults);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to parse Hevy CSV", "error");
      setCsvFile(null);
    } finally {
      setBusy(false);
    }
  };

  const handleCsvConfirm = async () => {
    if (!csvFile || !csvTemplates) return;
    const titles = csvTemplates
      .filter((t) => selectedTitles[t.title])
      .map((t) => t.title);
    if (titles.length === 0) {
      toast("Select at least one routine template to import.", "error");
      return;
    }
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append("file", csvFile);
      fd.append("folder_name", csvFolderName.trim() || "Imported from Hevy");
      fd.append("titles", JSON.stringify(titles));
      const res = await apiPost<CsvPreviewResponse>("/api/v1/routines/import/hevy-csv", fd);
      setSummary(res);
      setCsvTemplates(null);
      setCsvFile(null);
      invalidateAll();
      toast(`Created ${res.routines_imported} routine${res.routines_imported === 1 ? "" : "s"} from CSV`, "success");
    } catch (err) {
      toast(err instanceof Error ? err.message : "CSV routine import failed", "error");
    } finally {
      setBusy(false);
    }
  };

  const handleTextImport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pasteText.trim()) return;
    setBusy(true);
    try {
      const res = await apiPost<HevyRoutineImportSummary>("/api/v1/routines/import/hevy-text", {
        text: pasteText.trim(),
        folder_name: textFolderName.trim() || null,
      });
      setSummary(res);
      setPasteText("");
      invalidateAll();
      toast(`Imported ${res.routines_imported} routine${res.routines_imported === 1 ? "" : "s"}`, "success");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not parse routine text", "error");
    } finally {
      setBusy(false);
    }
  };

  const selectedCount = csvTemplates
    ? csvTemplates.filter((t) => selectedTitles[t.title]).length
    : 0;

  return (
    <Modal
      open={open}
      onOpenChange={resetAndClose}
      title="Import Routines from Hevy"
      description="Pull folders and routines via your Hevy API key, extract templates from workout_data.csv, or paste shared routines."
      maxWidth="max-w-xl"
      fullScreenMobile
    >
      {summary ? (
        <div className="space-y-4">
          <div className="flex items-center gap-2 text-sm text-[#34D399] font-medium">
            <CheckCircle2 className="w-5 h-5 shrink-0" />
            Hevy routine import complete!
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center text-xs">
            <div className="rounded-xl bg-[#0B0E14] border border-white/[0.06] p-3">
              <div className="text-[10px] uppercase text-[#6B7280]">Imported</div>
              <div className="font-mono text-lg font-bold text-[#34D399]">{summary.routines_imported}</div>
            </div>
            <div className="rounded-xl bg-[#0B0E14] border border-white/[0.06] p-3">
              <div className="text-[10px] uppercase text-[#6B7280]">Skipped</div>
              <div className="font-mono text-lg font-bold text-[#FBBF24]">{summary.routines_skipped_duplicate}</div>
            </div>
            <div className="rounded-xl bg-[#0B0E14] border border-white/[0.06] p-3">
              <div className="text-[10px] uppercase text-[#6B7280]">Folders</div>
              <div className="font-mono text-lg font-bold text-white">{summary.folders_created}</div>
            </div>
            <div className="rounded-xl bg-[#0B0E14] border border-white/[0.06] p-3">
              <div className="text-[10px] uppercase text-[#6B7280]">New Ex.</div>
              <div className="font-mono text-lg font-bold text-[#60A5FA]">{summary.exercises_created}</div>
            </div>
          </div>

          {summary.imported_routines.length > 0 && (
            <div className="max-h-48 overflow-y-auto rounded-xl bg-[#0B0E14] border border-white/[0.06] divide-y divide-white/[0.06]">
              {summary.imported_routines.map((r) => (
                <div key={r.id} className="px-3.5 py-2.5 flex items-center justify-between text-xs">
                  <span className="font-medium text-white truncate">{r.name}</span>
                  <span className="font-mono text-[#9CA3AF] shrink-0 ml-2">
                    {r.exercises_count} ex · {r.sets_count} sets
                  </span>
                </div>
              ))}
            </div>
          )}

          <Button className="w-full" onClick={() => resetAndClose(false)}>
            Done
          </Button>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-3 gap-1 rounded-xl bg-[#0B0E14] p-1 border border-white/[0.06]">
            {[
              { id: "api", label: "Hevy API Key", icon: KeyRound },
              { id: "csv", label: "From CSV", icon: FileSpreadsheet },
              { id: "text", label: "Paste / Link", icon: ClipboardPaste },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id as typeof tab)}
                  className={cn(
                    "py-2 px-1.5 text-[11px] sm:text-xs font-semibold rounded-lg flex items-center justify-center gap-1.5 cursor-pointer transition-colors",
                    tab === item.id ? "bg-[#1780EA] text-white" : "text-[#9CA3AF] hover:text-white"
                  )}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </div>

          {tab === "api" && (
            <form onSubmit={(e) => void handleApiImport(e)} className="space-y-3.5">
              <div className="rounded-xl bg-[#0B0E14] border border-white/[0.06] p-3.5 text-xs text-[#9CA3AF] space-y-1">
                <p className="font-semibold text-white">Direct sync with Hevy Pro</p>
                <p>
                  Generate a key at <span className="font-mono text-[#60A5FA]">hevy.com/settings?developer</span> and paste it below. Your key is used once for this import and never stored.
                </p>
              </div>
              <div>
                <Label>Hevy API Key</Label>
                <Input
                  type="password"
                  autoFocus
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                  className="font-mono"
                  required
                />
              </div>
              <Button type="submit" className="w-full" disabled={busy || apiKey.trim().length < 6}>
                {busy ? "Syncing from Hevy..." : "Import All Folders & Routines"}
              </Button>
            </form>
          )}

          {tab === "csv" && (
            <div className="space-y-3.5">
              <input
                ref={fileRef}
                type="file"
                accept=".csv,text/csv"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleCsvPreview(file);
                  e.target.value = "";
                }}
              />

              {!csvTemplates ? (
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  disabled={busy}
                  className="w-full rounded-xl border-2 border-dashed border-white/15 bg-[#0B0E14] hover:border-[#1780EA]/60 p-7 text-center cursor-pointer transition-colors"
                >
                  <Upload className="w-7 h-7 text-[#60A5FA] mx-auto mb-2" />
                  <div className="text-sm font-medium text-white">
                    {busy ? "Extracting routine templates..." : "Select your Hevy workout_data.csv"}
                  </div>
                  <div className="text-[11px] text-[#6B7280] mt-1">
                    Groups workouts by title and turns your latest session of each into a reusable routine with supersets &amp; target sets.
                  </div>
                </button>
              ) : (
                <div className="space-y-3">
                  <div>
                    <Label>Target Folder Name</Label>
                    <Input
                      value={csvFolderName}
                      onChange={(e) => setCsvFolderName(e.target.value)}
                      placeholder="Imported from Hevy"
                    />
                  </div>
                  <div className="flex items-center justify-between text-xs text-[#9CA3AF]">
                    <span>
                      Found {csvTemplates.length} unique routine{csvTemplates.length === 1 ? "" : "s"}
                    </span>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          const all: Record<string, boolean> = {};
                          csvTemplates.forEach((t) => {
                            all[t.title] = true;
                          });
                          setSelectedTitles(all);
                        }}
                        className="text-[#60A5FA] hover:underline cursor-pointer"
                      >
                        All
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedTitles({})}
                        className="hover:text-white cursor-pointer"
                      >
                        None
                      </button>
                    </div>
                  </div>
                  <div className="max-h-60 overflow-y-auto rounded-xl bg-[#0B0E14] border border-white/[0.06] divide-y divide-white/[0.05]">
                    {csvTemplates.map((tpl) => {
                      const checked = Boolean(selectedTitles[tpl.title]);
                      return (
                        <label
                          key={tpl.title}
                          className="flex items-start gap-3 px-3.5 py-2.5 cursor-pointer hover:bg-white/[0.03]"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setSelectedTitles((p) => ({ ...p, [tpl.title]: !p[tpl.title] }))
                            }
                            className="mt-1 accent-[#1780EA]"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-sm font-medium text-white truncate">
                                {tpl.title}
                              </span>
                              {tpl.already_exists && <Badge tone="amber">Exists</Badge>}
                            </div>
                            <div className="text-[11px] text-[#6B7280] font-mono">
                              {tpl.exercises_count} ex · {tpl.sets_count} sets · Last{" "}
                              {tpl.last_performed.slice(0, 10)}
                            </div>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => {
                        setCsvTemplates(null);
                        setCsvFile(null);
                      }}
                    >
                      Back
                    </Button>
                    <Button
                      type="button"
                      className="flex-1"
                      disabled={busy || selectedCount === 0}
                      onClick={() => void handleCsvConfirm()}
                    >
                      {busy
                        ? "Importing..."
                        : `Import ${selectedCount} Routine${selectedCount === 1 ? "" : "s"}`}
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}

          {tab === "text" && (
            <form onSubmit={(e) => void handleTextImport(e)} className="space-y-3.5">
              <div>
                <Label>Folder Name (optional)</Label>
                <Input
                  value={textFolderName}
                  onChange={(e) => setTextFolderName(e.target.value)}
                  placeholder="Imported from Hevy"
                />
              </div>
              <div>
                <Label>Paste Hevy Share Text, Routine JSON, or URL</Label>
                <Textarea
                  rows={7}
                  value={pasteText}
                  onChange={(e) => setPasteText(e.target.value)}
                  placeholder={`Push Day\nBench Press (Barbell)\nSet 1: 80 kg x 8\nSet 2: 80 kg x 8\n\nIncline Dumbbell Press\n3 x 10`}
                  className="font-mono text-xs"
                  required
                />
              </div>
              <Button type="submit" className="w-full" disabled={busy || pasteText.trim().length < 3}>
                {busy ? "Parsing & Importing..." : "Parse & Import Routine"}
              </Button>
            </form>
          )}
        </div>
      )}
    </Modal>
  );
}
