import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Search } from "lucide-react";
import {
  EQUIPMENT_LABELS,
  EQUIPMENT_TYPES,
  MUSCLE_GROUPS,
  MUSCLE_GROUP_LABELS,
  TRACKING_TYPES,
  type EquipmentType,
  type MuscleGroup,
  type TrackingType,
} from "@anvil/shared";
import { apiGet, apiPost } from "../../lib/api";
import type { Exercise } from "../../lib/types";
import { Badge, Button, Input, Label, Modal, SelectNative, Textarea, useToast } from "../ui/primitives";
import { ExerciseThumbnail } from "./ExerciseMedia";

export function ExercisePickerModal({
  open,
  onOpenChange,
  onSelect,
  title = "Add Exercise",
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelect: (exercise: Exercise) => void;
  title?: string;
}) {
  const [search, setSearch] = useState("");
  const [muscle, setMuscle] = useState<string>("");
  const [equipment, setEquipment] = useState<string>("");
  const [creating, setCreating] = useState(false);

  const [newName, setNewName] = useState("");
  const [newMuscle, setNewMuscle] = useState<MuscleGroup>("chest");
  const [newEquip, setNewEquip] = useState<EquipmentType>("dumbbell");
  const [newTrack, setNewTrack] = useState<TrackingType>("weight_reps");
  const [newNotes, setNewNotes] = useState("");

  const queryClient = useQueryClient();
  const { toast } = useToast();

  const { data, isLoading } = useQuery({
    queryKey: ["exercises", search, muscle, equipment],
    queryFn: () => {
      const params = new URLSearchParams();
      if (search.trim()) params.set("q", search.trim());
      if (muscle) params.set("muscle_group", muscle);
      if (equipment) params.set("equipment", equipment);
      return apiGet<{ exercises: Exercise[] }>(`/api/v1/exercises?${params.toString()}`);
    },
    enabled: open,
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiPost<{ exercise: Exercise }>("/api/v1/exercises", {
        name: newName.trim(),
        primary_muscle: newMuscle,
        equipment: newEquip,
        tracking_type: newTrack,
        instructions: newNotes.trim() || null,
      }),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ["exercises"] });
      toast(`Created "${res.exercise.name}"`, "success");
      setCreating(false);
      setNewName("");
      setNewNotes("");
      onSelect(res.exercise);
      onOpenChange(false);
    },
    onError: (err: Error) => toast(err.message, "error"),
  });

  const exercises = data?.exercises ?? [];

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={creating ? "Create Custom Exercise" : title}
      maxWidth="max-w-3xl"
      fullScreenMobile
      contentClassName={creating ? undefined : "sm:h-[88vh]"}
      bodyClassName={creating ? undefined : "flex flex-col overflow-hidden p-0"}
    >
      {creating ? (
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!newName.trim()) return;
            createMutation.mutate();
          }}
        >
          <div>
            <Label>Exercise Name</Label>
            <Input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="e.g. Incline Cable Chest Press" required />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Primary Muscle</Label>
              <SelectNative value={newMuscle} onChange={(e) => setNewMuscle(e.target.value as MuscleGroup)}>
                {MUSCLE_GROUPS.map((m) => (
                  <option key={m} value={m}>{MUSCLE_GROUP_LABELS[m]}</option>
                ))}
              </SelectNative>
            </div>
            <div>
              <Label>Equipment</Label>
              <SelectNative value={newEquip} onChange={(e) => setNewEquip(e.target.value as EquipmentType)}>
                {EQUIPMENT_TYPES.map((eq) => (
                  <option key={eq} value={eq}>{EQUIPMENT_LABELS[eq]}</option>
                ))}
              </SelectNative>
            </div>
          </div>
          <div>
            <Label>Tracking Type</Label>
            <SelectNative value={newTrack} onChange={(e) => setNewTrack(e.target.value as TrackingType)}>
              {TRACKING_TYPES.map((t) => (
                <option key={t} value={t}>{t.replace(/_/g, " ")}</option>
              ))}
            </SelectNative>
          </div>
          <div>
            <Label>Instructions / Notes (optional)</Label>
            <Textarea rows={3} value={newNotes} onChange={(e) => setNewNotes(e.target.value)} placeholder="Form cues..." />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setCreating(false)}>Cancel</Button>
            <Button type="submit" disabled={createMutation.isPending}>
              {createMutation.isPending ? "Saving..." : "Create & Select"}
            </Button>
          </div>
        </form>
      ) : (
        <div className="h-full flex flex-col min-h-0">
          <div className="px-4 sm:px-5 pt-3 pb-3 border-b border-white/[0.06] bg-[#11151E] space-y-2.5 shrink-0">
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-[#6B7280] absolute left-3 top-1/2 -translate-y-1/2" />
                <Input
                  autoFocus
                  placeholder="Search 119+ exercises..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="pl-9"
                />
              </div>
              <Button variant="secondary" onClick={() => setCreating(true)}>
                <Plus className="w-4 h-4" /> Custom
              </Button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <SelectNative value={muscle} onChange={(e) => setMuscle(e.target.value)}>
                <option value="">All Muscles</option>
                {MUSCLE_GROUPS.map((m) => (
                  <option key={m} value={m}>{MUSCLE_GROUP_LABELS[m]}</option>
                ))}
              </SelectNative>
              <SelectNative value={equipment} onChange={(e) => setEquipment(e.target.value)}>
                <option value="">All Equipment</option>
                {EQUIPMENT_TYPES.map((eq) => (
                  <option key={eq} value={eq}>{EQUIPMENT_LABELS[eq]}</option>
                ))}
              </SelectNative>
            </div>

            <div className="text-[11px] font-medium text-[#6B7280]">
              {isLoading ? "Loading exercises..." : `Showing ${exercises.length} exercise${exercises.length === 1 ? "" : "s"}`}
            </div>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-white/[0.06] bg-[#090B10] overscroll-contain">
            {isLoading ? (
              <div className="p-8 text-center text-xs text-[#9CA3AF]">Loading exercises...</div>
            ) : exercises.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#9CA3AF]">
                No matches. Try creating a custom exercise!
              </div>
            ) : (
              exercises.map((ex) => (
                <button
                  key={ex.id}
                  type="button"
                  onClick={() => {
                    onSelect(ex);
                    onOpenChange(false);
                  }}
                  className="w-full flex items-center justify-between gap-3 px-4 sm:px-5 py-3.5 text-left hover:bg-[#181E2B] active:bg-[#222B3D] transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <ExerciseThumbnail name={ex.name} imageUrls={ex.image_urls} className="w-11 h-11" />
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium text-white">{ex.name}</div>
                      <div className="flex items-center gap-2 mt-0.5">
                        <span className="text-xs text-[#9CA3AF]">
                          {MUSCLE_GROUP_LABELS[ex.primary_muscle]}
                        </span>
                        <span className="text-[#4B5563]">•</span>
                        <span className="text-xs text-[#6B7280]">
                          {EQUIPMENT_LABELS[ex.equipment]}
                        </span>
                      </div>
                    </div>
                  </div>
                  {ex.is_custom && <Badge tone="cyan">Custom</Badge>}
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}
