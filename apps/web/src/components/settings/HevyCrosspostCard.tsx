import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, ExternalLink, Loader2 } from "lucide-react";
import { apiGet, apiPost, apiPut } from "../../lib/api";
import { Button, Card, Input, Label, Toggle, useToast } from "../ui/primitives";

interface HevySettings {
  enabled: boolean;
  has_key: boolean;
  key_preview: string | null;
  last_sync?: { workout: string; status: string | null; error: string | null; at: string } | null;
}

export function HevyCrosspostCard() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { data } = useQuery({
    queryKey: ["settings", "hevy"],
    queryFn: () => apiGet<HevySettings>("/api/v1/settings/hevy"),
  });
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);

  const apply = (next: HevySettings) => queryClient.setQueryData(["settings", "hevy"], next);

  const saveKey = async () => {
    setBusy(true);
    try {
      const next = await apiPut<HevySettings>("/api/v1/settings/hevy", { api_key: key.trim() });
      apply(next);
      setKey("");
      toast("Hevy connected", "success");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not save the key", "error");
    } finally {
      setBusy(false);
    }
  };

  const setEnabled = async (enabled: boolean) => {
    try {
      apply(await apiPut<HevySettings>("/api/v1/settings/hevy", { enabled }));
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not update the setting", "error");
    }
  };

  const test = async () => {
    setBusy(true);
    try {
      const r = await apiPost<{ ok: boolean; name: string | null }>("/api/v1/settings/hevy/test", {});
      toast(r.name ? `Connected to Hevy as ${r.name}` : "Hevy connection works", "success");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Hevy rejected the key", "error");
    } finally {
      setBusy(false);
    }
  };

  const disconnect = async () => {
    setBusy(true);
    try {
      apply(await apiPut<HevySettings>("/api/v1/settings/hevy", { clear_api_key: true }));
      toast("Hevy disconnected", "info");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not disconnect", "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="p-5 space-y-5">
      <div>
        <h2 className="text-lg font-bold text-white">Hevy crosspost</h2>
        <p className="text-sm text-[#a39a91]">
          When you finish a workout here, also log it in your Hevy account. Needs Hevy PRO for the API key.
        </p>
      </div>

      <div className="space-y-2">
        <Label>Hevy API key</Label>
        {data?.has_key ? (
          <div className="flex items-center justify-between gap-2 rounded-xl bg-[#1d1a18] px-3 py-2.5 text-sm text-white">
            <span className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-[#34D399]" /> Key saved <span className="text-[#8a8178]">{data.key_preview}</span>
            </span>
            <span className="flex gap-1">
              <Button size="sm" variant="ghost" onClick={test} disabled={busy}>
                Test
              </Button>
              <Button size="sm" variant="ghost" onClick={disconnect} disabled={busy}>
                Remove
              </Button>
            </span>
          </div>
        ) : (
          <div className="flex gap-2">
            <Input
              type="password"
              autoComplete="off"
              value={key}
              onChange={(e) => setKey(e.target.value)}
              placeholder="Paste your Hevy API key"
            />
            <Button onClick={saveKey} disabled={busy || key.trim().length < 10}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : "Save"}
            </Button>
          </div>
        )}
        <a
          href="https://hevy.com/settings?developer"
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 text-xs text-accent underline"
        >
          Get your key at hevy.com/settings?developer <ExternalLink className="h-3 w-3" />
        </a>
      </div>

      <div className="flex items-center justify-between gap-4">
        <div>
          <div className="text-sm font-semibold text-white">Send finished workouts to Hevy</div>
          <div className="text-xs text-[#8a8178]">Off by default. You can also send single workouts from History.</div>
        </div>
        <Toggle checked={!!data?.enabled} disabled={!data?.has_key} onChange={setEnabled} ariaLabel="Crosspost to Hevy" />
      </div>

      {data?.last_sync && (
        <div
          className={`rounded-xl p-3 text-xs leading-relaxed ${
            data.last_sync.status === "failed" ? "bg-[#FB7185]/10 text-[#FDA4AF]" : "bg-[#1d1a18] text-[#a39a91]"
          }`}
        >
          <p className="font-semibold text-white">
            Last attempt: {data.last_sync.status === "failed" ? "failed" : "sent"} · {data.last_sync.workout}
          </p>
          <p>{new Date(data.last_sync.at).toLocaleString()}</p>
          {data.last_sync.error && <p className="mt-1 break-words">{data.last_sync.error}</p>}
        </div>
      )}

      <div className="rounded-xl bg-[#1d1a18] p-3 text-xs leading-relaxed text-[#a39a91] space-y-1">
        <p className="font-semibold text-white">What gets sent</p>
        <p>
          Title, notes, start and end time, every completed set (weight, reps, distance, time, RPE, set type), exercise
          notes, supersets, the workout photo (Hevy keeps one resized to 800 px), and whether it is private. Your gym is
          added to the workout notes as "📍 Gym". Edits to a workout later update it in Hevy.
        </p>
        <p className="font-semibold text-white pt-1">What Hevy does not accept</p>
        <p>
          Hevy's public API has no fields for location or comments, so likes and comments stay in Anvil. Exercises Hevy
          does not know are created as custom exercises in your Hevy account. Deleting a workout here does not delete it
          in Hevy.
        </p>
      </div>
    </Card>
  );
}
