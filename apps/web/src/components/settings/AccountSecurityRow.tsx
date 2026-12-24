import { useState } from "react";
import { Lock } from "lucide-react";
import { apiPost } from "../../lib/api";
import type { User } from "../../lib/types";
import { useAuthStore } from "../../stores/auth-store";
import { Button, Input, Label, Modal, cn, useToast } from "../ui/primitives";

/** Change the password, or sign out every other device. */
export function AccountSecurityRow({ className }: { className?: string }) {
  const user = useAuthStore((s) => s.user);
  const adoptSession = useAuthStore((s) => s.adoptSession);
  const { toast } = useToast();
  const [open, setOpen] = useState<"password" | "devices" | null>(null);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [busy, setBusy] = useState(false);
  if (!user) return null;
  const hasPassword = (user.auth_provider ?? "local") === "local";

  const close = () => {
    setOpen(null);
    setCurrent("");
    setNext("");
  };
  const run = async (path: string, body: object, done: string) => {
    setBusy(true);
    try {
      adoptSession(await apiPost<{ token: string; user: User }>(path, body));
      toast(done, "success");
      close();
    } catch (err) {
      toast(err instanceof Error ? err.message : "That didn't work", "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={cn("flex flex-wrap items-center justify-between gap-3", className)}>
      <div className="flex items-center gap-3 text-sm font-semibold text-ink">
        <Lock className="h-5 w-5 shrink-0 text-ink-muted" />
        {hasPassword ? "Password and devices" : "Signed-in devices"}
      </div>
      <div className="flex gap-2">
        {hasPassword && (
          <Button size="sm" variant="secondary" onClick={() => setOpen("password")}>
            Change password
          </Button>
        )}
        <Button size="sm" variant="secondary" onClick={() => setOpen("devices")}>
          Sign out others
        </Button>
      </div>

      <Modal
        open={open === "password"}
        onOpenChange={(o) => !o && close()}
        title="Change password"
        description="All other devices are signed out."
        maxWidth="max-w-md"
      >
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void run("/api/v1/auth/password", { current_password: current, new_password: next }, "Password changed");
          }}
        >
          <div>
            <Label>Current password</Label>
            <Input type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />
          </div>
          <div>
            <Label>New password</Label>
            <Input type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} />
            <p className="mt-1 text-xs text-ink-faint">At least 8 characters</p>
          </div>
          <Button type="submit" className="w-full" disabled={busy || !current || next.length < 8}>
            Change password
          </Button>
        </form>
      </Modal>

      <Modal
        open={open === "devices"}
        onOpenChange={(o) => !o && close()}
        title="Sign out other devices?"
        description="Every phone and browser except this one has to sign in again. API keys keep working."
        maxWidth="max-w-md"
      >
        <Button
          className="w-full"
          disabled={busy}
          onClick={() => void run("/api/v1/auth/sign-out-everywhere", {}, "Other devices are signed out")}
        >
          Sign out other devices
        </Button>
      </Modal>
    </div>
  );
}
