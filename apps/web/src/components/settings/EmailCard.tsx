import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { apiGet, apiPost, apiPut } from "../../lib/api";
import { Button, Card, Input, Label, Skeleton, Toggle, useToast } from "../ui/primitives";

interface MailView {
  configured: boolean;
  confirm_sign_ups: boolean;
  host: string;
  port: number;
  user: string;
  from: string;
  has_password: boolean;
  from_env: boolean;
}

/** Admin only: the email service behind sign-up codes and password resets. */
export function EmailCard() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { data } = useQuery({ queryKey: ["admin-mail"], queryFn: () => apiGet<MailView>("/api/v1/admin/mail") });
  const [draft, setDraft] = useState<Partial<Record<"host" | "port" | "user" | "from" | "password", string>>>({});
  const [busy, setBusy] = useState(false);
  if (!data) return <Skeleton className="h-64 rounded-2xl" />;

  const value = {
    host: draft.host ?? data.host,
    port: draft.port ?? String(data.port),
    user: draft.user ?? data.user,
    from: draft.from ?? data.from,
    password: draft.password ?? "",
  };
  const set = (key: keyof typeof value) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setDraft((d) => ({ ...d, [key]: e.target.value }));
  const run = async (fn: () => Promise<string>) => {
    setBusy(true);
    try {
      toast(await fn(), "success");
    } catch (err) {
      toast(err instanceof Error ? err.message : "That didn't work", "error");
    } finally {
      setBusy(false);
    }
  };
  const save = (body: object, message: string) =>
    run(async () => {
      qc.setQueryData(["admin-mail"], await apiPut<MailView>("/api/v1/admin/mail", body));
      setDraft({});
      return message;
    });

  return (
    <Card className="divide-y divide-ink/[0.07] p-0">
      <section className="space-y-1 p-5">
        <div className="flex min-h-11 items-center justify-between gap-3">
          <span className="text-sm font-semibold text-ink">New accounts confirm their email</span>
          <Toggle
            checked={data.configured && data.confirm_sign_ups}
            disabled={!data.configured || busy}
            ariaLabel="New accounts confirm their email"
            onChange={(v) => void save({ confirm_sign_ups: v }, "Saved")}
          />
        </div>
        <p className="text-xs leading-relaxed text-ink-muted">
          {data.configured
            ? "People enter a code from an email before their account is created. \"Forgot password?\" on the sign-in page works as well."
            : "Add an email service below. Then new accounts confirm their address, and people can reset a forgotten password."}
        </p>
      </section>

      <form
        className="space-y-3 p-5"
        onSubmit={(e) => {
          e.preventDefault();
          void save(
            {
              host: value.host.trim(),
              port: Number(value.port),
              user: value.user.trim(),
              from: value.from.trim(),
              ...(value.password ? { password: value.password } : {}),
            },
            "Email service saved"
          );
        }}
      >
        <div>
          <h3 className="text-base font-semibold text-ink">Email service (SMTP)</h3>
          <p className="text-xs text-ink-muted">Your email provider lists these under "SMTP".</p>
        </div>
        <div className="grid grid-cols-[1fr_5.5rem] gap-2">
          <div>
            <Label>Server</Label>
            <Input value={value.host} onChange={set("host")} placeholder="smtp.example.com" autoCapitalize="none" autoCorrect="off" />
          </div>
          <div>
            <Label>Port</Label>
            <Input value={value.port} onChange={set("port")} inputMode="numeric" />
          </div>
        </div>
        <div>
          <Label>User name</Label>
          <Input value={value.user} onChange={set("user")} autoComplete="off" autoCapitalize="none" autoCorrect="off" />
        </div>
        <div>
          <Label>Password</Label>
          <Input
            type="password"
            autoComplete="new-password"
            value={value.password}
            onChange={set("password")}
            placeholder={data.has_password ? "Saved, enter a new one to replace it" : ""}
          />
        </div>
        <div>
          <Label>Send from</Label>
          <Input type="email" value={value.from} onChange={set("from")} placeholder="anvil@example.com" autoCapitalize="none" />
        </div>
        <div className="flex flex-wrap gap-2 pt-1">
          <Button type="submit" size="sm" disabled={busy || !value.host.trim() || !value.from.trim() || !Number(value.port)}>
            Save
          </Button>
          {data.configured && (
            <Button
              size="sm"
              variant="secondary"
              type="button"
              disabled={busy || Object.keys(draft).length > 0}
              onClick={() =>
                void run(async () => `Sent to ${(await apiPost<{ sent_to: string }>("/api/v1/admin/mail/test")).sent_to}`)
              }
            >
              Send test email
            </Button>
          )}
          {data.configured && !data.from_env && (
            <Button size="sm" variant="ghost" type="button" disabled={busy} onClick={() => void save({ clear: true }, "Email service removed")}>
              Remove
            </Button>
          )}
        </div>
        {data.from_env && <p className="text-xs text-ink-muted">These come from the server's environment variables.</p>}
      </form>
    </Card>
  );
}
