import { useEffect, useState } from "react";
import { CheckCircle2, Server, ShieldCheck } from "lucide-react";
import { useAuthStore, type AuthProvidersInfo } from "../stores/auth-store";
import { apiGet } from "../lib/api";
import {
  getServerUrl,
  isNativeAndroid,
  isNativeApp,
  resolveApiUrl,
  setServerUrl,
  testServerConnection,
} from "../lib/platform";
import { AppUpdater } from "../lib/updater";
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
          if (!res.registration_enabled && mode === "register") {
            setMode("login");
          }
        }
      })
      .catch(() => {
        if (!cancelled) setProviders(null);
      });
    return () => {
      cancelled = true;
    };
  }, [native, connectedUrl, mode]);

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

  const handleAuthentikLogin = async () => {
    clearExternalError();
    setError(null);
    if (native && !connectedUrl) {
      setError("Connect to your IronSpark server URL above first.");
      return;
    }
    const platform = isNativeAndroid() ? "android" : "web";
    const startUrl = resolveApiUrl(`/api/v1/auth/authentik/start?platform=${platform}`);
    if (isNativeAndroid()) {
      try {
        await AppUpdater.openExternalUrl({ url: startUrl });
      } catch {
        window.open(startUrl, "_blank");
      }
    } else {
      window.location.href = startUrl;
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    clearExternalError();
    if (native && !connectedUrl) {
      setError("Connect to your IronSpark server URL above first.");
      return;
    }
    try {
      if (mode === "login") {
        await login(email.trim(), password);
        toast("Welcome back!", "success");
      } else {
        await register(email.trim(), password, displayName.trim());
        toast("Account created!", "success");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed");
    }
  };

  const displayedError = error ?? externalError;
  const registrationEnabled = providers?.registration_enabled ?? true;
  const authentikEnabled = providers?.authentik?.enabled ?? false;
  const authentikLabel = providers?.authentik?.label || "Sign in with Authentik";

  return (
    <div className="min-h-screen bg-[#000000] flex flex-col items-center justify-center px-4 py-12 safe-pt safe-pb">
      <div className="w-full max-w-sm space-y-6">
        {/* Clean Brand Header — Hevy-palette logo + cool display title only */}
        <div className="flex flex-col items-center gap-3.5 text-center">
          <BrandLogo className="w-16 h-16" />
          <BrandWordmark size="lg" />
        </div>

        {/* Server URL Card (shown in Android APK) */}
        {native && (
          <Card className="p-4 space-y-3 bg-[#0B0E14] border-[#1780EA]/30">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-white">
                <Server className="w-4 h-4 text-[#1780EA]" />
                Server URL
              </div>
              {connectedUrl && (
                <span className="inline-flex items-center gap-1 text-[10px] font-mono text-[#60A5FA]">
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
                <div className="rounded-lg bg-[#F43F5E]/10 border border-[#F43F5E]/30 px-2.5 py-1.5 text-[11px] text-[#FDA4AF]">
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

        <Card className="p-6 space-y-5 bg-[#0B0E14] border-white/10">
          {authentikEnabled && (
            <div className="space-y-4">
              <Button
                type="button"
                className="w-full bg-[#1780EA] hover:bg-[#1E8BFF] text-white font-semibold"
                onClick={handleAuthentikLogin}
              >
                <ShieldCheck className="w-4 h-4" />
                {authentikLabel}
              </Button>
              <div className="relative flex items-center gap-3 text-[11px] uppercase tracking-wider text-[#6B7280]">
                <span className="h-px flex-1 bg-white/[0.08]" />
                <span>or email</span>
                <span className="h-px flex-1 bg-white/[0.08]" />
              </div>
            </div>
          )}

          {registrationEnabled && (
            <div className="grid grid-cols-2 gap-1 rounded-xl bg-black p-1 border border-white/[0.08]">
              <button
                type="button"
                onClick={() => {
                  setMode("login");
                  setError(null);
                  clearExternalError();
                }}
                className={`py-2 text-xs font-semibold rounded-lg cursor-pointer transition-colors ${
                  mode === "login" ? "bg-[#1780EA] text-white" : "text-[#9CA3AF] hover:text-white"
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
                  mode === "register" ? "bg-[#1780EA] text-white" : "text-[#9CA3AF] hover:text-white"
                }`}
              >
                Create Account
              </button>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-3.5">
            {mode === "register" && registrationEnabled && (
              <div>
                <Label>Display Name</Label>
                <Input
                  required
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Alex Rivera"
                  className="bg-black"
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
                className="bg-black"
              />
            </div>
            <div>
              <Label>Password</Label>
              <Input
                type="password"
                required
                minLength={mode === "register" ? 8 : 1}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={mode === "register" ? "Min 8 characters" : "••••••••"}
                autoComplete={mode === "login" ? "current-password" : "new-password"}
                className="bg-black"
              />
            </div>

            {displayedError && (
              <div className="rounded-lg bg-[#F43F5E]/10 border border-[#F43F5E]/30 px-3 py-2 text-xs text-[#FDA4AF]">
                {displayedError}
              </div>
            )}

            <Button type="submit" className="w-full" variant={authentikEnabled ? "secondary" : "primary"} disabled={loading}>
              {loading
                ? "Please wait..."
                : mode === "login"
                ? "Sign In"
                : "Create Account"}
            </Button>
          </form>
        </Card>
      </div>
    </div>
  );
}
