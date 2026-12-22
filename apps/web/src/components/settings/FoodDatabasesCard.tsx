import { useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Database, Download, Upload } from "lucide-react";
import { apiGet, apiPost } from "../../lib/api";
import { Badge, Button, useToast } from "../ui/primitives";

interface ImportStatus {
  state: "idle" | "running" | "done" | "error";
  phase: "download" | "parse" | "save" | null;
  processed: number;
  imported: number;
  updated: number;
  error: string | null;
}
interface FoodDb {
  source: string;
  name: string;
  license: string;
  attribution: string;
  url: string;
  food_count: number;
  version: string | null;
  last_imported_at: string | null;
  status: ImportStatus;
}

/** Admin-only: manage imported food databases (German BLS). Everyone then finds these foods in search. */
export function FoodDatabasesCard() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const { data } = useQuery({
    queryKey: ["admin-food-dbs"],
    queryFn: () => apiGet<{ databases: FoodDb[] }>("/api/v1/admin/food-databases"),
    refetchInterval: (q) => (q.state.data?.databases.some((d) => d.status.state === "running") ? 1500 : false),
  });

  const start = async (file?: File) => {
    try {
      if (file) {
        const fd = new FormData();
        fd.append("file", file);
        await apiPost("/api/v1/admin/food-databases/bls/upload", fd);
      } else {
        await apiPost("/api/v1/admin/food-databases/bls/import", {});
      }
      toast("BLS import started", "info");
      qc.invalidateQueries({ queryKey: ["admin-food-dbs"] });
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not start the import", "error");
    }
  };

  return (
    <div className="space-y-3">
      {(data?.databases ?? []).map((db) => {
        const running = db.status.state === "running";
        return (
          <div key={db.source} className="rounded-xl bg-[#0d0c0a] border border-white/[0.07] p-4 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0">
                <Database className="w-4 h-4 text-accent mt-0.5 shrink-0" />
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-white">{db.name}</div>
                  <div className="text-xs text-[#a39a91]">
                    German reference table, about 7,100 generic foods (Hühnerei, Quark, Vollkornbrot…). Free,
                    {" "}{db.license}, no account needed.
                  </div>
                </div>
              </div>
              <Badge tone={db.food_count > 0 ? "emerald" : "neutral"}>
                {db.food_count > 0 ? `${db.food_count.toLocaleString()} foods` : "Not imported"}
              </Badge>
            </div>

            {db.last_imported_at && (
              <div className="text-xs text-[#8a8178]">
                Release {db.version ?? "?"} · imported {new Date(db.last_imported_at).toLocaleString()}
              </div>
            )}

            {running && (
              <div className="text-xs text-accent-soft">
                {db.status.phase === "download"
                  ? "Downloading the release…"
                  : `Importing… ${db.status.processed.toLocaleString()} foods processed`}
              </div>
            )}
            {db.status.state === "error" && (
              <div className="text-xs text-[#FB7185]">Import failed: {db.status.error}</div>
            )}
            {db.status.state === "done" && (
              <div className="text-xs text-[#34D399]">
                Done: {db.status.imported} new, {db.status.updated} updated.
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              <Button size="sm" disabled={running} onClick={() => void start()}>
                <Download className="w-3.5 h-3.5" /> {db.food_count > 0 ? "Re-import / update" : "Download & import"}
              </Button>
              <Button size="sm" variant="secondary" disabled={running} onClick={() => fileRef.current?.click()}>
                <Upload className="w-3.5 h-3.5" /> Upload file
              </Button>
              <input
                ref={fileRef}
                type="file"
                accept=".zip,.xlsx"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (f) void start(f);
                }}
              />
            </div>
            <p className="text-[11px] text-[#6f675f] leading-snug">
              Upload works for servers without internet access: download the ZIP from{" "}
              <a href={db.url} target="_blank" rel="noreferrer" className="underline">blsdb.de</a> and pick it
              here. {db.attribution}
            </p>
          </div>
        );
      })}
    </div>
  );
}
