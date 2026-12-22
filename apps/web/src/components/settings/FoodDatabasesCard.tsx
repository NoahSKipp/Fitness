import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Database, Download, Upload } from "lucide-react";
import { apiGet, apiPost, apiPut } from "../../lib/api";
import { Badge, Button, Input, useToast } from "../ui/primitives";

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

interface ProviderView {
  openfoodfacts: { enabled: boolean };
  usda: { enabled: boolean; has_own_key: boolean; key_preview: string | null; using_demo_key: boolean };
  swissfood: { enabled: boolean };
  fatsecret: { enabled: boolean; active: boolean; client_id: string; has_secret: boolean };
}

function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="flex items-center gap-2 text-xs text-[#d8d0c8] cursor-pointer select-none">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="accent-[var(--color-accent)]" />
      {label}
    </label>
  );
}

/** Admin-only: online providers. Keys are stored encrypted on the server; users never see them. */
export function FoodProvidersCard() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { data } = useQuery({
    queryKey: ["admin-food-providers"],
    queryFn: () => apiGet<ProviderView>("/api/v1/admin/food-databases/providers"),
  });
  const [usdaKey, setUsdaKey] = useState("");
  const [fsId, setFsId] = useState<string | null>(null);
  const [fsSecret, setFsSecret] = useState("");

  const save = async (body: Record<string, unknown>, msg = "Saved") => {
    try {
      const next = await apiPut<ProviderView>("/api/v1/admin/food-databases/providers", body);
      qc.setQueryData(["admin-food-providers"], next);
      toast(msg, "success");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not save", "error");
    }
  };
  if (!data) return null;

  return (
    <div className="rounded-xl bg-[#0d0c0a] border border-white/[0.07] p-4 space-y-4">
      <div>
        <div className="text-sm font-semibold text-white">Online search providers</div>
        <div className="text-xs text-[#a39a91]">
          Results are cached in your database. Keys are encrypted on the server and never shown to users.
        </div>
      </div>

      <div className="flex flex-wrap gap-x-5 gap-y-2">
        <Toggle label="Open Food Facts" checked={data.openfoodfacts.enabled} onChange={(v) => void save({ openfoodfacts: { enabled: v } })} />
        <Toggle label="Swiss Food DB (DE/AT/CH users)" checked={data.swissfood.enabled} onChange={(v) => void save({ swissfood: { enabled: v } })} />
        <Toggle label="USDA FoodData Central" checked={data.usda.enabled} onChange={(v) => void save({ usda: { enabled: v } })} />
      </div>

      <div className="space-y-2">
        <div className="text-xs font-semibold text-[#a39a91]">
          USDA API key {data.usda.using_demo_key && <span className="text-amber-300">(using shared DEMO_KEY, rate limited)</span>}
        </div>
        <div className="flex gap-2">
          <Input
            type="password"
            placeholder={data.usda.has_own_key ? `Saved ${data.usda.key_preview ?? ""}` : "Free key from fdc.nal.usda.gov"}
            value={usdaKey}
            onChange={(e) => setUsdaKey(e.target.value)}
          />
          <Button size="sm" disabled={!usdaKey.trim()} onClick={() => void save({ usda: { api_key: usdaKey } }, "USDA key saved").then(() => setUsdaKey(""))}>
            Save
          </Button>
          {data.usda.has_own_key && (
            <Button size="sm" variant="ghost" onClick={() => void save({ usda: { clear_key: true } }, "USDA key removed")}>
              Remove
            </Button>
          )}
        </div>
      </div>

      <div className="space-y-2 border-t border-white/[0.06] pt-3">
        <div className="flex items-center justify-between gap-2">
          <div className="text-xs font-semibold text-[#a39a91]">FatSecret (optional, needs your own API credentials)</div>
          <Badge tone={data.fatsecret.active ? "emerald" : "neutral"}>{data.fatsecret.active ? "Active" : "Off"}</Badge>
        </div>
        <Input placeholder="Client ID" value={fsId ?? data.fatsecret.client_id} onChange={(e) => setFsId(e.target.value)} />
        <Input
          type="password"
          placeholder={data.fatsecret.has_secret ? "Client secret saved (enter to replace)" : "Client secret"}
          value={fsSecret}
          onChange={(e) => setFsSecret(e.target.value)}
        />
        <div className="flex flex-wrap items-center gap-3">
          <Toggle
            label="Enable FatSecret"
            checked={data.fatsecret.enabled}
            onChange={(v) => void save({ fatsecret: { enabled: v } })}
          />
          <Button
            size="sm"
            onClick={() =>
              void save(
                { fatsecret: { enabled: true, client_id: fsId ?? data.fatsecret.client_id, client_secret: fsSecret } },
                "FatSecret saved"
              ).then(() => {
                setFsSecret("");
                setFsId(null);
              })
            }
            disabled={!(fsId ?? data.fatsecret.client_id) || (!fsSecret && !data.fatsecret.has_secret)}
          >
            Save credentials
          </Button>
          {data.fatsecret.has_secret && (
            <Button size="sm" variant="ghost" onClick={() => void save({ fatsecret: { clear: true } }, "FatSecret removed")}>
              Remove
            </Button>
          )}
        </div>
        <p className="text-[11px] text-[#6f675f] leading-snug">
          Create an app at platform.fatsecret.com. FatSecret may require your server's IP to be whitelisted in their
          console. Results show up automatically for all users once enabled.
        </p>
      </div>
    </div>
  );
}
