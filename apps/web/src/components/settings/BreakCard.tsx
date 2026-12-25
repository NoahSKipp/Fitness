import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Pause } from "lucide-react";
import { apiDelete, apiPut } from "../../lib/api";
import { breakLabel, breakUrl, useMyBreak, type MyBreak } from "../../lib/breaks";
import { Button, Card, ConfirmModal, Input, Label, SegmentedTabs, Toggle, useToast } from "../ui/primitives";

const localDate = (plusDays = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + plusDays);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/** Time off training: shown on the profile, optionally posted, and it does not end a streak. */
export function BreakCard() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { data, isError } = useMyBreak();
  const current = data?.break ?? null;

  const [start, setStart] = useState(localDate());
  const [end, setEnd] = useState(localDate(7));
  const [openEnd, setOpenEnd] = useState(false);
  const [reason, setReason] = useState("");
  const [post, setPost] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    if (!data) return;
    setPost(data.posted);
    setReason(data.break?.reason ?? "");
    setStart(data.break?.start_date ?? localDate());
    setOpenEnd(Boolean(data.break && !data.break.end_date));
    setEnd(data.break?.end_date ?? localDate(7));
  }, [data]);

  const run = async (action: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await action();
      for (const key of ["my-break", "social-feed", "social-profile", "analytics"]) {
        void queryClient.invalidateQueries({ queryKey: [key] });
      }
      toast(done, "success");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not save your break", "error");
    } finally {
      setBusy(false);
    }
  };

  const save = () =>
    run(
      async () =>
        queryClient.setQueryData(
          ["my-break"],
          await apiPut<MyBreak>(breakUrl(), { start_date: start, end_date: openEnd ? null : end, reason: reason.trim() || null, post })
        ),
      current ? "Break updated" : "Enjoy your break"
    );

  const upcoming = current?.status === "upcoming";
  const wrongDates = !start || (!openEnd && (!end || end < start || end < localDate()));

  if (isError) {
    return <Card className="p-5 text-sm text-ink-muted">Breaks could not be loaded. Your server may need an update.</Card>;
  }

  return (
    <Card className="overflow-hidden divide-y divide-ink/[0.07]">
      {current && (
        <div className="p-5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0 text-sm font-semibold text-ink">
            <Pause className="w-4 h-4 shrink-0 text-accent" /> {breakLabel(current)}
          </div>
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => setConfirming(true)}>
            {upcoming ? "Remove break" : "End break"}
          </Button>
        </div>
      )}

      <div className="p-5 space-y-4">
        <p className="text-xs text-ink-muted leading-relaxed">
          Holiday, injury or just tired: days off during a break don&apos;t end your streak. Everyone who can see your profile
          sees the break and its reason.
        </p>
        <div>
          <Label>Ends</Label>
          <SegmentedTabs
            items={[
              { id: "date", label: "On a date" },
              { id: "open", label: "No end date" },
            ]}
            value={openEnd ? "open" : "date"}
            onChange={(v) => setOpenEnd(v === "open")}
          />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <Label htmlFor="break-start">First day</Label>
            <Input id="break-start" type="date" value={start} onChange={(e) => setStart(e.target.value)} />
          </div>
          {!openEnd && (
            <div>
              <Label htmlFor="break-end">Last day</Label>
              <Input
                id="break-end"
                type="date"
                value={end}
                min={start > localDate() ? start : localDate()}
                onChange={(e) => setEnd(e.target.value)}
              />
            </div>
          )}
        </div>
        <div>
          <Label htmlFor="break-reason">Reason (optional)</Label>
          <Input
            id="break-reason"
            value={reason}
            maxLength={200}
            placeholder="Holiday in Italy"
            onChange={(e) => setReason(e.target.value)}
          />
        </div>
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="text-sm font-semibold text-ink">Post to feed</div>
            <p className="text-xs text-ink-muted mt-0.5">
              {data?.posted && !post ? "Saving removes the post, its likes and its comments." : "Shares the dates and the reason as a post."}
            </p>
          </div>
          <Toggle checked={post} onChange={setPost} ariaLabel="Post to feed" />
        </div>
        <Button className="w-full" disabled={busy || !data || wrongDates} onClick={() => void save()}>
          {current ? "Save changes" : "Start break"}
        </Button>
      </div>

      <ConfirmModal
        open={confirming}
        onOpenChange={setConfirming}
        title={upcoming ? "Remove this break?" : "End your break?"}
        description={
          current && current.start_date >= localDate()
            ? `The break is removed${data?.posted ? ", and so is its post" : ""}.`
            : "Yesterday becomes its last day. Good to have you back."
        }
        confirmLabel={upcoming ? "Remove break" : "End break"}
        onConfirm={() => run(() => apiDelete(breakUrl()), upcoming ? "Break removed" : "Welcome back")}
      />
    </Card>
  );
}
