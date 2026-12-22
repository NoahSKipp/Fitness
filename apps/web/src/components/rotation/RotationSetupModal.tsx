import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, BedDouble, ChevronDown, ChevronRight, FolderOpen, ListPlus, Plus, X } from "lucide-react";
import { todayIsoDate } from "@anvil/shared";
import { apiGet } from "../../lib/api";
import { defaultRotation } from "../../lib/rotation";
import type { Routine, RoutineFolder, RoutineRotation } from "../../lib/types";
import { useAuthStore } from "../../stores/auth-store";
import { Button, Label, Modal, SelectNative, cn, useToast } from "../ui/primitives";

function RoutineRow({ r, onAdd, indent }: { r: Routine; onAdd: () => void; indent?: boolean }) {
  return (
    <button
      type="button"
      onClick={onAdd}
      className={cn("flex w-full items-center gap-3 py-2.5 pr-3 text-left hover:bg-white/[0.04] cursor-pointer", indent ? "pl-11" : "pl-3")}
    >
      <span className="min-w-0 flex-1">
        <span className="block text-sm leading-snug text-white">{r.name}</span>
        <span className="block text-xs text-[#8a8178]">{r.exercises.length} exercises</span>
      </span>
      <Plus className="w-4 h-4 text-[#a39a91]" />
    </button>
  );
}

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
  const [openFolders, setOpenFolders] = useState<Record<string, boolean>>({});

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

  const groups = folders
    .map((f) => ({ id: f.id, name: f.name, routines: routines.filter((r) => r.folder_id === f.id).sort((a, b) => a.sort_order - b.sort_order) }))
    .filter((g) => g.routines.length > 0);
  const folderIds = new Set(folders.map((f) => f.id));
  const unfiled = routines.filter((r) => !r.folder_id || !folderIds.has(r.folder_id));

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
          <Label>Cycle ({slots.length} {slots.length === 1 ? "day" : "days"})</Label>
          {slots.length === 0 && <p className="text-xs text-[#8a8178]">Empty. Add routines or a folder.</p>}
          <ol className="space-y-1.5">
            {slots.map((id, i) => {
              const r = id ? byId.get(id) : null;
              return (
                <li key={i} className="flex items-center gap-2 rounded-xl bg-white/[0.05] px-3 py-2">
                  <span className="w-5 text-center text-xs font-bold tabular-nums text-[#8a8178]">{i + 1}</span>
                  <span className={cn("min-w-0 flex-1 text-sm leading-snug", id ? "text-white" : "text-sky-300")}>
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
        </section>

        <section className="space-y-2">
          <Label>Add to the cycle</Label>
          <div className="overflow-hidden rounded-2xl border border-white/[0.08] divide-y divide-white/[0.06]">
            <button
              type="button"
              onClick={() => setSlots((c) => [...c, null])}
              className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-white/[0.04] cursor-pointer"
            >
              <BedDouble className="w-4 h-4 text-sky-300" />
              <span className="flex-1 text-sm font-semibold text-sky-300">Rest day</span>
              <Plus className="w-4 h-4 text-[#a39a91]" />
            </button>
            {groups.map((g) => {
              const isOpen = openFolders[g.id] ?? false;
              return (
                <div key={g.id}>
                  <div className="flex items-center gap-1 pr-2 hover:bg-white/[0.04]">
                    <button
                      type="button"
                      onClick={() => setOpenFolders((o) => ({ ...o, [g.id]: !isOpen }))}
                      className="flex flex-1 items-center gap-3 px-3 py-2.5 text-left cursor-pointer"
                      aria-expanded={isOpen}
                    >
                      {isOpen ? <ChevronDown className="w-4 h-4 text-[#a39a91]" /> : <ChevronRight className="w-4 h-4 text-[#a39a91]" />}
                      <FolderOpen className="w-4 h-4 text-accent" />
                      <span className="min-w-0 flex-1 text-sm font-semibold leading-snug text-white">{g.name}</span>
                      <span className="w-5 shrink-0 text-right text-xs tabular-nums text-[#8a8178]">{g.routines.length}</span>
                    </button>
                    <button
                      type="button"
                      aria-label={`Add all ${g.routines.length} routines from ${g.name}`}
                      title="Add all routines in this folder"
                      onClick={() => setSlots((c) => [...c, ...g.routines.map((r) => r.id)])}
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[#a39a91] hover:bg-white/10 hover:text-white cursor-pointer"
                    >
                      <ListPlus className="h-5 w-5" />
                    </button>
                  </div>
                  {isOpen && (
                    <div className="bg-black/20">
                      {g.routines.map((r) => (
                        <RoutineRow key={r.id} r={r} onAdd={() => setSlots((c) => [...c, r.id])} indent />
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
            {unfiled.map((r) => (
              <RoutineRow key={r.id} r={r} onAdd={() => setSlots((c) => [...c, r.id])} />
            ))}
            {routines.length === 0 && <p className="px-3 py-3 text-xs text-[#8a8178]">No routines yet. Create some on the Workout page first.</p>}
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
