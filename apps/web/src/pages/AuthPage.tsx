import { useState } from "react";
import { CheckCircle2, Flame, Server } from "lucide-react";
import { useAuthStore } from "../stores/auth-store";
import {
  getServerUrl,
  isNativeApp,
  resolveApiUrl,
  setServerUrl,
  testServerConnection,
} from "../lib/platform";
import { Button, Card, Input, Label, useToast } from "../components/ui/primitives";

export function AuthPage() {
  const { login, register, loading } = useAuthStore();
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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (native && !connectedUrl) {
      setError("Connect to your IronSpark homeserver URL above first.");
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

  return (
    <div className="min-h-screen bg-[#0B0E14] flex flex-col items-center justify-center px-4 py-12 safe-pt safe-pb">
      <div className="w-full max-w-sm space-y-5">
        <div className="text-center space-y-2">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-gradient-to-br from-[#2563EB] to-[#10B981] flex items-center justify-center shadow-xl shadow-[#2563EB]/25">
            <Flame className="w-6 h-6 text-white" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-white">IronSpark</h1>
          <p className="text-xs text-[#9CA3AF]">
            Self-hosted nutrition, AI meal logging &amp; Hevy-style strength training.
          </p>
        </div>

        {/* Self-Hosted Server Connection Card (shown in Android APK) */}
        {native && (
          <Card className="p-4 space-y-3 border-[#3B82F6]/30">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-white">
                <Server className="w-4 h-4 text-[#60A5FA]" />
                Self-Hosted Server URL
              </div>
              {connectedUrl && (
                <span className="inline-flex items-center gap-1 text-[10px] font-mono text-[#34D399]">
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
                className="font-mono text-xs"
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

        <Card className="p-6 space-y-5">
          <div className="grid grid-cols-2 gap-1 rounded-xl bg-[#0B0E14] p-1 border border-white/[0.06]">
            <button
              type="button"
              onClick={() => {
                setMode("login");
                setError(null);
              }}
              className={`py-2 text-xs font-semibold rounded-lg cursor-pointer transition-colors ${
                mode === "login" ? "bg-[#2563EB] text-white" : "text-[#9CA3AF] hover:text-white"
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode("register");
                setError(null);
              }}
              className={`py-2 text-xs font-semibold rounded-lg cursor-pointer transition-colors ${
                mode === "register" ? "bg-[#2563EB] text-white" : "text-[#9CA3AF] hover:text-white"
              }`}
            >
              Create Account
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-3.5">
            {mode === "register" && (
              <div>
                <Label>Display Name</Label>
                <Input
                  required
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Alex Rivera"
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
              />
            </div>

            {error && (
              <div className="rounded-lg bg-[#F43F5E]/10 border border-[#F43F5E]/30 px-3 py-2 text-xs text-[#FDA4AF]">
                {error}
              </div>
            )}

            <Button type="submit" className="w-full" disabled={loading}>
              {loading
                ? "Please wait..."
                : mode === "login"
                ? "Sign In"
                : "Create Account"}
            </Button>
          </form>
        </Card>

        <div className="text-center text-[11px] text-[#6B7280]">
          OpenAPI 3.1 Docs available at{" "}
          <a
            href={resolveApiUrl("/api/docs")}
            target={native ? "_blank" : undefined}
            rel={native ? "noreferrer" : undefined}
            className="text-[#60A5FA] hover:underline"
          >
            /api/docs
          </a>
        </div>
      </div>
    </div>
  );
}
