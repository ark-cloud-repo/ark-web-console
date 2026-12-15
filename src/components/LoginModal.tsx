import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Lock } from "lucide-react";
import { loginWithPassword } from "../api/client";
import { useClusterStore } from "../store/clusterStore";

export function LoginModal() {
  const authRequired = useClusterStore((s) => s.authRequired);
  const setAuthRequired = useClusterStore((s) => s.setAuthRequired);
  const setAuthUser = useClusterStore((s) => s.setAuthUser);
  const setAuthTokenPresent = useClusterStore((s) => s.setAuthTokenPresent);

  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const usernameId = useId();
  const passwordId = useId();

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (authRequired && !dialog.open) {
      dialog.showModal();
    } else if (!authRequired && dialog.open) {
      dialog.close();
    }
  }, [authRequired]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmedUser = username.trim();
    if (!trimmedUser || !password) {
      setError("Username and password are required");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const result = await loginWithPassword(trimmedUser, password);
      setPassword("");
      setAuthUser(result.username);
      setAuthTokenPresent(true);
      setAuthRequired(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      data-testid="login-modal"
      {...({ closedby: "none" } as Record<string, string>)}
      onCancel={(e) => {
        if (authRequired) {
          e.preventDefault();
        }
      }}
      onClose={() => {
        if (dialogRef.current) dialogRef.current.returnValue = "";
      }}
      className="w-[420px] max-w-[95vw]"
    >
      <form onSubmit={(e) => void handleSubmit(e)} className="flex flex-col">
        <div className="flex h-11 items-center gap-2 border-b border-[#27272a] bg-[#1f1f23] px-4">
          <span className="flex h-5 w-5 items-center justify-center rounded-[4px] bg-[#8b5cf6]/20 text-[#a78bfa]">
            <Lock className="h-3.5 w-3.5" />
          </span>
          <h1 id={titleId} className="text-[13px] font-semibold text-[#fafafa]">
            Sign In to Ark Console
          </h1>
        </div>

        <div className="space-y-3 p-4">
          <p className="text-[12px] text-[#a1a1aa]">
            Authenticate with your cluster operator credentials to obtain a session
            token.
          </p>

          {error ? (
            <div className="rounded-[4px] border border-[#f43f5e]/50 bg-[#f43f5e]/10 px-3 py-2 text-[12px] text-[#f43f5e]">
              {error}
            </div>
          ) : null}

          <div className="space-y-1.5">
            <label
              htmlFor={usernameId}
              className="block text-[11px] font-medium uppercase tracking-wider text-[#a1a1aa]"
            >
              Username
            </label>
            <input
              id={usernameId}
              type="text"
              autoComplete="username"
              autoFocus
              required
              disabled={submitting}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="operator"
              className="mono-telemetry h-8 w-full rounded-[4px] border border-[#27272a] bg-[#09090b] px-2.5 text-[12px] text-[#fafafa] placeholder-[#71717a]"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor={passwordId}
              className="block text-[11px] font-medium uppercase tracking-wider text-[#a1a1aa]"
            >
              Password
            </label>
            <input
              id={passwordId}
              type="password"
              autoComplete="current-password"
              required
              disabled={submitting}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="mono-telemetry h-8 w-full rounded-[4px] border border-[#27272a] bg-[#09090b] px-2.5 text-[12px] text-[#fafafa] placeholder-[#71717a]"
            />
          </div>
        </div>

        <div className="flex items-center justify-end border-t border-[#27272a] bg-[#1f1f23] px-4 py-3">
          <button
            type="submit"
            disabled={submitting}
            className="h-8 rounded-[4px] bg-[#8b5cf6] px-4 text-[12px] font-medium text-[#fafafa] hover:bg-[#a78bfa] disabled:opacity-40"
          >
            {submitting ? "Signing In..." : "Sign In"}
          </button>
        </div>
      </form>
    </dialog>
  );
}
