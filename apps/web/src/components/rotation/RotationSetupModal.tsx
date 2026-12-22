import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, BedDouble, FolderOpen, Plus, X } from "lucide-react";
import { todayIsoDate } from "@anvil/shared";
import { apiGet } from "../../lib/api";
import { defaultRotation } from "../../lib/rotation";
import type { Routine, RoutineFolder, RoutineRotation } from "../../lib/types";
import { useAuthStore } from "../../stores/auth-store";
import { Button, Label, Modal, SelectNative, cn, useToast } from "../ui/primitives";

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

export function RotationSetupModal({
  open,
  onOpenChange,
  routines,
  current,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  routines: Routine[];
  current: RoutineRotation | null;
}) {
  const { toast } = useToast();
  const updatePreferences = useAuthStore((s) => s.updatePreferences);
  const today = todayIsoDate();
  const [slots, setSlots] = useState<Array<string | null>>([]);
  const [reset, setReset] = useState<RoutineRotation["reset"]>({ enabled: false, type: "weekly", weekday: 0, idle_days: 7 });
  const [saving, setSaving] = useState(false);

  const { data: foldersData } = useQuery({
    queryKey: ["routine-folders"],
    queryFn: () => apiGet<{ folders: RoutineFolder[] }>("/api/v1/routine-folders"),
    enabled: open,
  });
  const folders = foldersData?.folders ?? [];
  const byId = new Map(routines.map((r) => [r.id, r]));

  useEffect(() => {
    if (!open) return;
    setSlots(current ? current.slots.map((s) => s.routine_id) : []);
    setReset(current?.reset ?? { enabled: false, type: "weekly", weekday: 0, idle_days: 7 });
  }, [open, current]);

  const move = (i: number, d: -1 | 1) =>
    setSlots((cur) => {
      const j = i + d;
      if (j < 0 || j >= cur.length) return cur;
      const next = cur.slice();
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });

  const fromFolder = (folderId: string) => {
    const list = routines.filter((r) => r.folder_id === folderId).sort((a, b) => a.sort_order - b.sort_order);
    if (list.length === 0) {
      toast("That folder has no routines yet", "info");
      return;
    }
    setSlots(list.map((r) => r.id));
  };

  const save = async () => {
    if (!slots.some((s) => s !== null)) {
      toast("Add at least one routine to the rotation", "error");
      return;
    }
    setSaving(true);
    try {
      const base = current ?? defaultRotation([], today);
      // Editing the cycle restarts it at the first slot today so the order shown is the order you follow.
      await updatePreferences({
        routine_rotation: { ...base, slots: slots.map((routine_id) => ({ routine_id })), anchor_date: today, anchor_index: 0, reset },
      });
      toast("Rotation saved", "success");
      onOpenChange(false);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not save the rotation", "error");
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    setSaving(true);
    try {
      await updatePreferences({ routine_rotation: null });
      toast("Rotation removed", "info");
      onOpenChange(false);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not remove the rotation", "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={open} onOpenChange={onOpenChange} title="Routine rotation" maxWidth="max-w-lg">
      <div className="space-y-5">
        <p className="text-sm text-[#a39a91]">
          Build a cycle of routines and rest days. Each day shows what is next, and the cycle moves on once you log a workout.
        </p>

        <section className="space-y-2">
          <Label>Start from a folder</Label>
          {folders.length === 0 ? (
            <p className="text-xs text-[#8a8178]">No folders yet. Pick individual routines below.</p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {folders.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => fromFolder(f.id)}
                  className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.06] px-3 py-1.5 text-xs font-semibold text-[#d8d0c8] hover:bg-white/10 cursor-pointer"
                >
                  <FolderOpen className="w-3.5 h-3.5" /> {f.name}
                </button>
              ))}
            </div>
          )}
        </section>

        <section className="space-y-2">
          <Label>Cycle ({slots.length} {slots.length === 1 ? "day" : "days"})</Label>
          {slots.length === 0 && <p className="text-xs text-[#8a8178]">Empty. Add routines or a folder.</p>}
          <ol className="space-y-1.5">
            {slots.map((id, i) => {
              const r = id ? byId.get(id) : null;
              return (
                <li key={i} className="flex items-center gap-2 rounded-xl bg-white/[0.05] px-3 py-2">
                  <span className="w-5 text-center text-xs font-bold tabular-nums text-[#8a8178]">{i + 1}</span>
                  <span className={cn("min-w-0 flex-1 truncate text-sm", id ? "text-white" : "text-sky-300")}>
                    {id ? r?.name ?? "Deleted routine" : "Rest day"}
                  </span>
                  <button type="button" aria-label="Move up" onClick={() => move(i, -1)} className="p-1 text-[#a39a91] hover:text-white cursor-pointer">
                    <ArrowUp className="w-4 h-4" />
                  </button>
                  <button type="button" aria-label="Move down" onClick={() => move(i, 1)} className="p-1 text-[#a39a91] hover:text-white cursor-pointer">
                    <ArrowDown className="w-4 h-4" />
                  </button>
                  <button type="button" aria-label="Remove" onClick={() => setSlots((c) => c.filter((_, j) => j !== i))} className="p-1 text-[#FB7185] cursor-pointer">
                    <X className="w-4 h-4" />
                  </button>
                </li>
              );
            })}
          </ol>
          <div className="flex flex-wrap gap-1.5 pt-1">
            <button
              type="button"
              onClick={() => setSlots((c) => [...c, null])}
              className="inline-flex items-center gap-1.5 rounded-full border border-sky-400/30 px-3 py-1.5 text-xs font-semibold text-sky-300 hover:bg-sky-400/10 cursor-pointer"
            >
              <BedDouble className="w-3.5 h-3.5" /> Rest day
            </button>
            {routines.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => setSlots((c) => [...c, r.id])}
                className="inline-flex items-center gap-1 rounded-full bg-white/[0.06] px-3 py-1.5 text-xs font-semibold text-[#d8d0c8] hover:bg-white/10 cursor-pointer"
              >
                <Plus className="w-3 h-3" /> {r.name}
              </button>
            ))}
          </div>
        </section>

        <section className="space-y-2 rounded-2xl border border-white/[0.08] p-3">
          <label className="flex items-center justify-between gap-3 cursor-pointer">
            <span className="text-sm font-semibold text-white">Auto reset to the first workout</span>
            <input type="checkbox" className="h-5 w-5 accent-[var(--color-accent)]" checked={reset.enabled} onChange={(e) => setReset({ ...reset, enabled: e.target.checked })} />
          </label>
          {reset.enabled && (
            <div className="space-y-2">
              <SelectNative value={reset.type} onChange={(e) => setReset({ ...reset, type: e.target.value as "weekly" | "idle" })}>
                <option value="weekly">Every week on a set day</option>
                <option value="idle">After days without training</option>
              </SelectNative>
              {reset.type === "weekly" ? (
                <SelectNative value={reset.weekday} onChange={(e) => setReset({ ...reset, weekday: Number(e.target.value) })}>
                  {WEEKDAYS.map((d, i) => (
                    <option key={d} value={i}>
                      {d}
                    </option>
                  ))}
                </SelectNative>
              ) : (
                <SelectNative value={reset.idle_days} onChange={(e) => setReset({ ...reset, idle_days: Number(e.target.value) })}>
                  {[3, 5, 7, 10, 14, 21].map((n) => (
                    <option key={n} value={n}>
                      After {n} days of not training
                    </option>
                  ))}
                </SelectNative>
              )}
            </div>
          )}
          <p className="text-xs text-[#8a8178]">Off by default: the cycle waits for you and never skips a workout you missed.</p>
        </section>

        <div className="flex gap-2">
          {current && (
            <Button variant="outline" onClick={remove} disabled={saving}>
              Remove
            </Button>
          )}
          <Button className="flex-1" onClick={save} disabled={saving}>
            Save rotation
          </Button>
        </div>
      </div>
    </Modal>
  );
}
