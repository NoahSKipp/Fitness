import { useState } from "react";
import { apiPost } from "../../lib/api";
import { useAuthStore } from "../../stores/auth-store";
import type { User } from "../../lib/types";
import { Button, Input, Label, useToast } from "../ui/primitives";

const ErrorBox = ({ text }: { text: string }) => (
  <div role="alert" className="rounded-lg bg-danger/10 border border-danger/30 px-3 py-2 text-xs text-danger">{text}</div>
);
const Code = ({ value, onChange }: { value: string; onChange: (v: string) => void }) => (
  <div>
    <Label>Code</Label>
    <Input
      autoFocus
      inputMode="numeric"
      autoComplete="one-time-code"
      maxLength={6}
      value={value}
      onChange={(e) => onChange(e.target.value.replace(/\D/g, ""))}
      placeholder="6 digits"
      className="bg-canvas text-center text-lg tracking-[0.3em] tabular-nums placeholder:text-sm placeholder:tracking-normal"
    />
  </div>
);

function useSubmit() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = (fn: () => Promise<void>) => async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(err instanceof Error ? err.message : "That didn't work");
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, submit };
}

/** Last step of signing up: the code from the email. */
export function ConfirmEmailForm({ ticket, email, onBack }: { ticket: string; email: string; onBack: () => void }) {
  const adoptSession = useAuthStore((s) => s.adoptSession);
  const { toast } = useToast();
  const [code, setCode] = useState("");
  const { busy, error, submit } = useSubmit();
  return (
    <form
      className="space-y-3.5"
      onSubmit={submit(async () => {
        adoptSession(await apiPost<{ token: string; user: User }>("/api/v1/auth/register/confirm", { ticket, code }));
        toast("Account created!", "success");
      })}
    >
      <div>
        <h2 className="text-base font-semibold text-ink">Check your email</h2>
        <p className="mt-1 text-sm text-ink-muted">
          We sent a code to <span className="break-all text-ink-soft">{email}</span>. It can take a minute; also look in your spam folder.
        </p>
      </div>
      <Code value={code} onChange={setCode} />
      {error && <ErrorBox text={error} />}
      <Button type="submit" className="w-full" disabled={busy || code.length !== 6}>
        Create account
      </Button>
      <Button type="button" variant="ghost" className="w-full" onClick={onBack}>
        Back
      </Button>
    </form>
  );
}

/** Forgotten password: ask for a code, then choose a new password with it. */
export function ForgotPasswordForm({ initialEmail, onDone }: { initialEmail: string; onDone: (email?: string) => void }) {
  const { toast } = useToast();
  const [email, setEmail] = useState(initialEmail);
  const [ticket, setTicket] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const { busy, error, submit } = useSubmit();
  return (
    <form
      className="space-y-3.5"
      onSubmit={submit(async () => {
        if (!ticket) {
          setTicket((await apiPost<{ ticket: string }>("/api/v1/auth/password/forgot", { email: email.trim() })).ticket);
          return;
        }
        await apiPost("/api/v1/auth/password/reset", { ticket, code, new_password: password });
        toast("Password changed. Sign in with it now.", "success");
        onDone(email.trim());
      })}
    >
      <div>
        <h2 className="text-base font-semibold text-ink">{ticket ? "Check your email" : "Forgot your password?"}</h2>
        <p className="mt-1 text-sm text-ink-muted">
          {ticket ? (
            <>
              If there is an account for <span className="break-all text-ink-soft">{email.trim()}</span>, we sent it a code. Also look in your spam folder.
            </>
          ) : (
            "We'll email you a code to choose a new one."
          )}
        </p>
      </div>
      {ticket ? (
        <>
          <Code value={code} onChange={setCode} />
          <div>
            <Label>New password</Label>
            <Input
              type="password"
              autoComplete="new-password"
              minLength={8}
              maxLength={128}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Min 8 characters"
              className="bg-canvas"
            />
          </div>
        </>
      ) : (
        <div>
          <Label>Email</Label>
          <Input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" className="bg-canvas" />
        </div>
      )}
      {error && <ErrorBox text={error} />}
      <Button type="submit" className="w-full" disabled={busy || (ticket ? code.length !== 6 || password.length < 8 : !email.trim())}>
        {ticket ? "Change password" : "Send code"}
      </Button>
      <Button type="button" variant="ghost" className="w-full" onClick={() => onDone()}>
        Back
      </Button>
    </form>
  );
}
