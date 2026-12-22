import { useState } from "react";
import { ExternalLink, HeartPulse, ShieldCheck, Trash2 } from "lucide-react";
import { Button, Card, Input, Label, Modal, useToast } from "../ui/primitives";
import { apiRequest } from "../../lib/api";
import { useAuthStore } from "../../stores/auth-store";
import { useActiveWorkoutStore } from "../../stores/active-workout-store";

/** Operators of a public deployment can point this at their own policy page. */
const PRIVACY_POLICY_URL = (import.meta.env.VITE_PRIVACY_POLICY_URL as string | undefined) ?? "";

export function PrivacyLegalCard() {
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);
  const clearWorkoutLocal = useActiveWorkoutStore((s) => s.clearLocal);
  const { toast } = useToast();

  const [open, setOpen] = useState(false);
  const [confirmText, setConfirmText] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);

  const needsPassword = (user?.auth_provider ?? "local") === "local";
  const canSubmit = confirmText === "DELETE" && (!needsPassword || password.length > 0) && !busy;

  const handleDelete = async () => {
    setBusy(true);
    try {
      await apiRequest("/api/v1/auth/me", {
        method: "DELETE",
        body: JSON.stringify({ confirm: "DELETE", password: needsPassword ? password : undefined }),
      });
      toast("Your account and data were deleted.", "success");
      clearWorkoutLocal();
      setOpen(false);
      await logout();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not delete the account.", "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Card className="p-5 space-y-5">
        <div>
          <h2 className="text-lg font-bold text-white">Privacy &amp; Legal</h2>
          <p className="text-sm text-[#a39a91]">
            Your data lives on the Anvil server you connect to. It is never sold or shared with advertisers.
          </p>
        </div>

        <div className="space-y-3 text-sm text-[#d8d0c8]">
          <div className="flex gap-3">
            <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-accent" />
            <p>
              Workouts, nutrition logs, body metrics and photos are stored on your server. Health Connect and
              watch data is only read after you grant permission, and you can revoke it at any time in Android settings.
            </p>
          </div>
          <div className="flex gap-3">
            <HeartPulse className="mt-0.5 h-5 w-5 shrink-0 text-accent" />
            <p>
              Anvil is a tracking tool. It does not provide medical advice, diagnosis or treatment. Talk to a
              qualified professional before changing your training or nutrition, especially with a health condition.
            </p>
          </div>
        </div>

        <div className="rounded-xl bg-[#1d1a18] p-3 text-xs leading-relaxed text-[#a39a91]">
          <p className="mb-1 text-sm font-semibold text-white">Credits</p>
          <p>
            Exercise illustrations: <a className="text-accent underline" href="https://github.com/bryllim/workout-guide" target="_blank" rel="noreferrer">Workout Guide</a> by Bryl Lim,
            based on artwork from <a className="text-accent underline" href="https://github.com/everkinetic/data" target="_blank" rel="noreferrer">Everkinetic</a>,
            licensed under <a className="text-accent underline" href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noreferrer">CC BY-SA 4.0</a>.
            The images are included unmodified.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {PRIVACY_POLICY_URL && (
            <a
              href={PRIVACY_POLICY_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[#1d1a18] px-4 text-sm font-semibold text-white hover:bg-[#282421]"
            >
              Privacy policy <ExternalLink className="h-3.5 w-3.5" />
            </a>
          )}
          <a
            href="https://github.com/NoahSKipp/Fitness/blob/main/docs/THIRD_PARTY_NOTICES.md"
            target="_blank"
            rel="noreferrer"
            className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[#1d1a18] px-4 text-sm font-semibold text-white hover:bg-[#282421]"
          >
            Open-source notices <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>

        <div className="rounded-xl border border-[#EF4444]/25 bg-[#EF4444]/[0.06] p-4 space-y-3">
          <div>
            <h3 className="text-base font-bold text-[#F87171]">Delete account</h3>
            <p className="text-sm text-[#a39a91]">
              Permanently removes your profile, workouts, routines, nutrition logs, measurements, social posts and
              API keys from the server. This cannot be undone. Export your data first if you want a copy.
            </p>
          </div>
          <Button variant="danger" onClick={() => setOpen(true)}>
            <Trash2 className="h-4 w-4" /> Delete my account
          </Button>
        </div>

        <p className="text-[11px] leading-snug text-[#6f675f] border-t border-white/[0.06] pt-3">
          Food data: Open Food Facts (ODbL), USDA FoodData Central, and, where the server admin imported it, the
          Bundeslebensmittelschlüssel (BLS 4.0) by the Max Rubner-Institut, licensed CC BY 4.0, imported and
          reformatted by Anvil. The Max Rubner-Institut does not endorse Anvil.
        </p>
      </Card>

      <Modal
        open={open}
        onOpenChange={(v) => {
          if (!busy) setOpen(v);
        }}
        title="Delete account?"
        description="Everything tied to this account will be erased immediately."
      >
        <div className="space-y-4">
          <div>
            <Label htmlFor="del-confirm">
              Type <span className="font-bold text-white">DELETE</span> to confirm
            </Label>
            <Input
              id="del-confirm"
              autoCapitalize="characters"
              autoComplete="off"
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
              placeholder="DELETE"
            />
          </div>
          {needsPassword && (
            <div>
              <Label htmlFor="del-pass">Password</Label>
              <Input
                id="del-pass"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>
          )}
          <div className="flex gap-2 pt-1">
            <Button variant="secondary" className="flex-1" disabled={busy} onClick={() => setOpen(false)}>
              Keep account
            </Button>
            <Button
              className="flex-1 !bg-[#EF4444] !text-white hover:!bg-[#DC2626]"
              disabled={!canSubmit}
              onClick={() => void handleDelete()}
            >
              {busy ? "Deleting…" : "Delete forever"}
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
}
