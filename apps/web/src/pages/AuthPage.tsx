import { useEffect, useState } from "react";
import { CheckCircle2, Server, ShieldCheck } from "lucide-react";
import { useAuthStore, type AuthProvidersInfo, type EmailConfirmation } from "../stores/auth-store";
import { apiGet } from "../lib/api";
import {
  getServerUrl,
  isNativeApp,
  setServerUrl,
  testServerConnection,
} from "../lib/platform";
import { startExternalLogin } from "../lib/external-auth";
import { ConfirmEmailForm, ForgotPasswordForm } from "../components/auth/EmailCodeForm";
import { GoogleIcon } from "../components/ui/GoogleIcon";
import { Button, Card, Input, Label, useToast } from "../components/ui/primitives";
import { BrandLogo, BrandWordmark } from "../components/ui/BrandMark";

export function AuthPage() {
  const { login, register, loading, externalError, clearExternalError } = useAuthStore();
  const { toast } = useToast();
  const native = isNativeApp();

  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [error, setError] = useState<string | null>(null);

  const [serverInput, setServerInput] = useState(() => getServerUrl());
  const [connectedUrl, setConnectedUrl] = useState(() => getServerUrl());
  const [testingServer, setTestingServer] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [serverLatency, setServerLatency] = useState<number | null>(null);

  const [confirm, setConfirm] = useState<EmailConfirmation | null>(null);
  const [forgot, setForgot] = useState(false);
  const [adminLogin, setAdminLogin] = useState(false);
  const [providers, setProviders] = useState<AuthProvidersInfo | null>(null);

  useEffect(() => {
    if (native && !connectedUrl) {
      setProviders(null);
      return;
    }
    let cancelled = false;
    apiGet<AuthProvidersInfo>("/api/v1/auth/providers")
      .then((res) => {
        if (!cancelled) {
          setProviders(res);
        }
      })
      .catch(() => {
        if (!cancelled) setProviders(null);
      });
    return () => {
      cancelled = true;
    };
  }, [native, connectedUrl]);

  const handleTestAndSaveServer = async () => {
    setTestingServer(true);
    setServerError(null);
    setServerLatency(null);
    const res = await testServerConnection(serverInput);
    setTestingServer(false);
    if (res.ok) {
      setServerUrl(res.url);
      setServerInput(res.url);
      setConnectedUrl(res.url);
      setServerLatency(res.latencyMs);
      toast(`Connected to server (${res.latencyMs}ms)`, "success");
    } else {
      setServerError(res.error ?? "Could not reach server");
    }
  };

  const startExternal = async (path: string) => {
    clearExternalError();
    setError(null);
    if (native && !connectedUrl) {
      setError("Connect to your Anvil server URL above first.");
      return;
    }
    await startExternalLogin(path);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    clearExternalError();
    if (native && !connectedUrl) {
      setError("Connect to your Anvil server URL above first.");
      return;
    }
    try {
      if (view === "login") {
        await login(email.trim(), password);
        toast("Welcome back!", "success");
      } else {
        const pending = await register(email.trim(), password, displayName.trim());
        if (pending) setConfirm(pending);
        else toast("Account created!", "success");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed");
    }
  };

  const displayedError = error ?? externalError;
  const google = providers?.google;
  const authentik = providers?.authentik;
  // Servers from before 0.51.0 do not say who may register
  const localRegister = providers?.registration_enabled ?? true;
  const canRegister = localRegister || Boolean(google?.register) || Boolean(authentik?.enabled && authentik.register);
  const view = canRegister ? mode : "login";
  const showGoogle = Boolean(google?.enabled && (view === "login" || google.register));
  const showAuthentik = Boolean(authentik?.enabled && (view === "login" || authentik.register));
  const localLogin = providers?.local_enabled ?? true;
  const showForm = view === "register" ? localRegister : localLogin || adminLogin;
  // Both apps come back through the same link; servers know it as "android"
  const platform = isNativeApp() ? "android" : "web";

  return (
    <div className="min-h-screen bg-canvas flex flex-col items-center justify-center px-4 py-12 safe-pt safe-pb">
      <div className="w-full max-w-sm space-y-6">
        {/* Brand header */}
        <div className="flex flex-col items-center gap-3.5 text-center">
          <BrandLogo className="w-16 h-16" />
          <BrandWordmark size="lg" />
        </div>

        {/* Server URL Card (shown in the apps) */}
        {native && (
          <Card className="p-4 space-y-3 bg-well border-ink/40">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-ink">
                <Server className="w-4 h-4 text-ink" />
                Server URL
              </div>
              {connectedUrl && (
                <span className="inline-flex items-center gap-1 text-xs font-mono text-ink-soft">
                  <CheckCircle2 className="w-3 h-3" />
                  {serverLatency !== null ? `${serverLatency}ms` : "Ready"}
                </span>
              )}
            </div>
            <div className="space-y-2">
              <Input
                value={serverInput}
                onChange={(e) => setServerInput(e.target.value)}
                placeholder="https://fitness.yourdomain.com or http://192.168.1.50:3000"
                className="font-mono text-xs bg-black"
                autoCapitalize="none"
                autoCorrect="off"
              />
              {serverError && (
                <div className="rounded-lg bg-danger/10 border border-danger/30 px-2.5 py-1.5 text-xs text-danger">
                  {serverError}
                </div>
              )}
              <Button
                type="button"
                size="sm"
                variant="secondary"
                className="w-full"
                onClick={handleTestAndSaveServer}
                disabled={testingServer}
              >
                {testingServer ? "Testing /health..." : "Test & Save Server"}
              </Button>
            </div>
          </Card>
        )}

        <Card className="p-6 space-y-5 bg-well border-ink/10">
          {confirm ? (
            <ConfirmEmailForm {...confirm} onBack={() => setConfirm(null)} />
          ) : forgot ? (
            <ForgotPasswordForm
              initialEmail={email.trim()}
              onDone={(changedFor) => {
                setForgot(false);
                setError(null);
                if (changedFor) {
                  setEmail(changedFor);
                  setPassword("");
                }
              }}
            />
          ) : (
            <>
              {canRegister && (
                <div className="grid grid-cols-2 gap-1 rounded-xl bg-canvas p-1 border border-ink/[0.08]">
                  <button
                    type="button"
                    onClick={() => {
                      setMode("login");
                      setError(null);
                      clearExternalError();
                    }}
                    className={`py-2 text-xs font-semibold rounded-lg cursor-pointer transition-colors ${
                      view === "login" ? "bg-primary text-on-primary" : "text-ink-muted hover:text-ink"
                    }`}
                  >
                    Sign In
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMode("register");
                      setError(null);
                      clearExternalError();
                    }}
                    className={`py-2 text-xs font-semibold rounded-lg cursor-pointer transition-colors ${
                      view === "register" ? "bg-primary text-on-primary" : "text-ink-muted hover:text-ink"
                    }`}
                  >
                    Create Account
                  </button>
                </div>
              )}

              {(showGoogle || showAuthentik) && (
                <div className="space-y-2.5">
                  {showGoogle && (
                    <Button
                      type="button"
                      variant="secondary"
                      className="w-full"
                      onClick={() => void startExternal(`/api/v1/auth/google/start?platform=${platform}`)}
                    >
                      <GoogleIcon className="h-4.5 w-4.5" /> Continue with Google
                    </Button>
                  )}
                  {showAuthentik && (
                    <Button
                      type="button"
                      variant="secondary"
                      className="w-full"
                      onClick={() => void startExternal(`/api/v1/auth/authentik/start?platform=${platform}${view === "register" ? "&mode=register" : ""}`)}
                    >
                      <ShieldCheck className="w-4 h-4" />
                      {view === "register" ? "Sign up with Authentik" : authentik?.label || "Sign in with Authentik"}
                    </Button>
                  )}
                  {showForm && (
                    <div className="flex items-center gap-3 pt-1 text-xs text-ink-muted">
                      <span className="h-px flex-1 bg-ink/[0.12]" />
                      <span>or with email</span>
                      <span className="h-px flex-1 bg-ink/[0.12]" />
                    </div>
                  )}
                </div>
              )}

              {!showForm && displayedError && (
                <div className="rounded-lg bg-danger/10 border border-danger/30 px-3 py-2 text-xs text-danger">{displayedError}</div>
              )}

              {showForm && <form onSubmit={handleSubmit} className="space-y-3.5">
                {view === "register" && (
                  <div>
                    <Label>Display Name</Label>
                    <Input
                      required
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="Alex Rivera"
                      className="bg-canvas"
                    />
                  </div>
                )}
                <div>
                  <Label>Email</Label>
                  <Input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    autoComplete="email"
                    className="bg-canvas"
                  />
                </div>
                <div>
                  <Label>Password</Label>
                  <Input
                    type="password"
                    required
                    minLength={view === "register" ? 8 : 1}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={view === "register" ? "Min 8 characters" : "••••••••"}
                    autoComplete={view === "login" ? "current-password" : "new-password"}
                    className="bg-canvas"
                  />
                </div>

                {displayedError && (
                  <div className="rounded-lg bg-danger/10 border border-danger/30 px-3 py-2 text-xs text-danger">
                    {displayedError}
                  </div>
                )}

                <Button type="submit" className="w-full" disabled={loading}>
                  {loading
                    ? "Please wait..."
                    : view === "login"
                    ? "Sign In"
                    : "Create Account"}
                </Button>
              </form>}

              {showForm && view === "login" && providers?.password_reset && (
                <button type="button" onClick={() => setForgot(true)} className="w-full py-2 text-center text-xs text-ink-muted underline cursor-pointer">
                  Forgot password?
                </button>
              )}

              {!showForm && view === "login" && (
                <button type="button" onClick={() => setAdminLogin(true)} className="w-full py-2 text-center text-xs text-ink-muted underline cursor-pointer">
                  Administrator sign-in
                </button>
              )}
            </>
          )}
        </Card>
      </div>
    </div>
  );
}
