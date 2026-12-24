import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiDelete, apiGet, apiPost } from "../../lib/api";
import { openAuthPath } from "../../lib/external-auth";
import { isNativeApp } from "../../lib/platform";
import type { User } from "../../lib/types";
import { useAuthStore, type AuthProvidersInfo } from "../../stores/auth-store";
import { GoogleIcon } from "../ui/GoogleIcon";
import { Button, cn, useToast } from "../ui/primitives";

/** Connects a Google account to this one, so it can be used to sign in. Hidden where Google is off. */
export function GoogleAccountRow({ className }: { className?: string }) {
  const user = useAuthStore((s) => s.user);
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const { data } = useQuery({ queryKey: ["auth-providers"], queryFn: () => apiGet<AuthProvidersInfo>("/api/v1/auth/providers") });
  const connected = user?.google_connected ?? false;
  const only = user?.auth_provider === "google";
  if (!user || (!connected && !data?.google?.enabled)) return null;

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      toast(err instanceof Error ? err.message : "That didn't work", "error");
    } finally {
      setBusy(false);
    }
  };
  const connect = () =>
    run(async () => {
      // Both apps come back through the same link; servers know it as "android"
      const platform = isNativeApp() ? "android" : "web";
      await openAuthPath((await apiPost<{ path: string }>("/api/v1/auth/google/link/start", { platform })).path);
    });
  const disconnect = () =>
    run(async () => {
      const res = await apiDelete<{ user: User }>("/api/v1/auth/google/link");
      useAuthStore.setState({ user: res.user });
      toast("Google is disconnected", "success");
    });

  return (
    <div className={cn("flex items-center gap-3", className)}>
      <GoogleIcon className="h-5 w-5 shrink-0" />
      <div className="min-w-0 flex-1">
        <div className="text-sm font-semibold text-ink">Google</div>
        <p className="text-xs text-ink-muted">
          {only ? "You sign in with Google" : connected ? "Connected. You can sign in with it." : "Connect it to sign in without a password"}
        </p>
      </div>
      {!only && (
        <Button size="sm" variant="secondary" disabled={busy} onClick={() => void (connected ? disconnect() : connect())}>
          {connected ? "Disconnect" : "Connect"}
        </Button>
      )}
    </div>
  );
}
