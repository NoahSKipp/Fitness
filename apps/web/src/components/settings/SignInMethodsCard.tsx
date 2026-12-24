import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ClipboardCopy, Mail, ShieldCheck } from "lucide-react";
import { apiGet, apiPut } from "../../lib/api";
import { GoogleIcon } from "../ui/GoogleIcon";
import { Button, Card, Input, Label, Skeleton, Toggle, useToast } from "../ui/primitives";

type Method = "local" | "google" | "authentik";
interface MethodsView {
  /** Run as a service: no Authentik */
  hosted: boolean;
  local: { login: boolean; register: boolean };
  google: { login: boolean; register: boolean; configured: boolean; client_id: string; has_secret: boolean; from_env: boolean };
  authentik: { login: boolean; register: boolean; configured: boolean; register_url: string };
  google_redirect_uri: string;
}

/** Admin only: which ways to sign in and register this server offers. */
export function SignInMethodsCard() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { data, isError, refetch } = useQuery({
    queryKey: ["admin-auth-methods"],
    queryFn: () => apiGet<MethodsView>("/api/v1/admin/auth"),
  });
  const [clientId, setClientId] = useState<string | null>(null);
  const [secret, setSecret] = useState("");
  const [registerUrl, setRegisterUrl] = useState<string | null>(null);

  const save = async (body: Record<string, unknown>, message = "Saved") => {
    try {
      qc.setQueryData(["admin-auth-methods"], await apiPut<MethodsView>("/api/v1/admin/auth", body));
      void qc.invalidateQueries({ queryKey: ["auth-providers"] });
      toast(message, "success");
      return true;
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not save", "error");
      return false;
    }
  };

  if (isError) {
    return (
      <Card className="space-y-3 p-5 text-sm text-ink-muted">
        <p>Couldn't load the sign-in methods. Your server needs version 0.51.0 or newer.</p>
        <Button size="sm" variant="secondary" onClick={() => void refetch()}>
          Try again
        </Button>
      </Card>
    );
  }
  if (!data) return <Skeleton className="h-64 rounded-2xl" />;

  const switches = (method: Method, name: string, ready = true) => {
    const m = data[method];
    const row = (key: "login" | "register", label: string, on: boolean, disabled: boolean) => (
      <div className="flex min-h-11 items-center justify-between gap-3">
        <span className="text-sm text-ink-soft">{label}</span>
        <Toggle checked={on} disabled={disabled} ariaLabel={`${name}: ${label}`} onChange={(v) => void save({ [method]: { [key]: v } })} />
      </div>
    );
    return (
      <div>
        {row("login", "Sign in", ready && m.login, !ready)}
        {row("register", "Create new accounts", ready && m.login && m.register, !ready || !m.login)}
      </div>
    );
  };
  const heading = (icon: React.ReactNode, title: string, note: string) => (
    <div className="flex items-start gap-3">
      <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center">{icon}</span>
      <div>
        <h3 className="text-base font-semibold text-ink">{title}</h3>
        <p className="text-xs text-ink-muted">{note}</p>
      </div>
    </div>
  );
  const id = clientId ?? data.google.client_id;
  const url = registerUrl ?? data.authentik.register_url;

  return (
    <Card className="divide-y divide-ink/[0.07] p-0">
      <section className="space-y-2 p-5">
        {heading(<Mail className="h-5 w-5 text-ink" />, "Email and password", "Administrators can always sign in with their password, even when this is off.")}
        {switches("local", "Email and password")}
      </section>

      <section className="space-y-2 p-5">
        {heading(<GoogleIcon className="h-5 w-5" />, "Google", data.google.configured ? "Ready to use" : "Add your keys to turn it on")}
        {switches("google", "Google", data.google.configured)}
        <details className="group" open={!data.google.configured}>
          <summary className="cursor-pointer py-2 text-sm font-medium text-ink-soft">Google keys</summary>
          <div className="space-y-3 pt-1">
            <p className="text-xs leading-relaxed text-ink-muted">
              In the Google Cloud console, create an OAuth client of the type "Web application" and add this address as an
              authorized redirect URI:
            </p>
            <div className="flex items-center gap-2">
              <code className="min-w-0 flex-1 break-all rounded-lg bg-well px-3 py-2 text-xs text-ink">{data.google_redirect_uri}</code>
              <Button
                size="sm"
                variant="secondary"
                aria-label="Copy redirect address"
                onClick={() =>
                  void navigator.clipboard.writeText(data.google_redirect_uri).then(
                    () => toast("Copied", "success"),
                    () => toast("Could not copy", "error")
                  )
                }
              >
                <ClipboardCopy className="h-4 w-4" />
              </Button>
            </div>
            <div>
              <Label>Client ID</Label>
              <Input value={id} onChange={(e) => setClientId(e.target.value)} autoCapitalize="none" autoCorrect="off" />
            </div>
            <div>
              <Label>Client secret</Label>
              <Input
                type="password"
                autoComplete="off"
                value={secret}
                onChange={(e) => setSecret(e.target.value)}
                placeholder={data.google.has_secret ? "Saved, enter a new one to replace it" : ""}
              />
            </div>
            <div className="flex gap-2">
              <Button
                size="sm"
                disabled={!id.trim() || !secret.trim()}
                onClick={() =>
                  void save({ google: { client_id: id, client_secret: secret } }, "Google keys saved").then((ok) => {
                    if (!ok) return;
                    setClientId(null);
                    setSecret("");
                  })
                }
              >
                Save keys
              </Button>
              {data.google.client_id && !data.google.from_env && (
                <Button size="sm" variant="ghost" onClick={() => void save({ google: { clear: true } }, "Google keys removed").then(() => setClientId(null))}>
                  Remove keys
                </Button>
              )}
            </div>
            {data.google.from_env && <p className="text-xs text-ink-muted">These keys come from the server's environment variables.</p>}
          </div>
        </details>
      </section>

      {!data.hosted && (
        <section className="space-y-2 p-5">
          {heading(
            <ShieldCheck className="h-5 w-5 text-ink" />,
            "Authentik",
            data.authentik.configured ? "Ready to use" : "Set the AUTHENTIK_ variables on your server to use it"
          )}
          {switches("authentik", "Authentik", data.authentik.configured)}
          {data.authentik.configured && (
            <div className="space-y-2 pt-1">
              <Label>Authentik sign-up page (optional)</Label>
              <div className="flex gap-2">
                <Input
                  type="url"
                  value={url}
                  onChange={(e) => setRegisterUrl(e.target.value)}
                  placeholder="https://auth.example.com/if/flow/enrollment/"
                  autoCapitalize="none"
                  autoCorrect="off"
                />
                <Button
                  size="sm"
                  disabled={url.trim() === data.authentik.register_url}
                  onClick={() => void save({ authentik: { register_url: url.trim() } }).then((ok) => ok && setRegisterUrl(null))}
                >
                  Save
                </Button>
              </div>
              <p className="text-xs text-ink-muted">
                "Sign up with Authentik" opens this page, so people without an Authentik account can make one. Leave it empty
                to use the normal Authentik login.
              </p>
            </div>
          )}
        </section>
      )}
    </Card>
  );
}
