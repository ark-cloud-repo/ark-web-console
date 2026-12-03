import { useEffect, useId, useRef, useState } from "react";
import { Check, Copy, Plus, Server, ShieldCheck, X } from "lucide-react";
import {
  type CreateJoinTokenResponse,
  NodeJoinRole,
} from "@ark/proto/ark/v1/node_pb";
import { nodeClient } from "../api/client";

interface AddNodeModalProps {
  open: boolean;
  onClose: () => void;
}

const JOIN_ROLES: Array<{
  role: NodeJoinRole;
  label: string;
  description: string;
}> = [
  {
    role: NodeJoinRole.WORKER_ONLY,
    label: "Worker Only",
    description: "Compute & storage node for 1+1 split topology",
  },
  {
    role: NodeJoinRole.MASTER_ONLY,
    label: "Master Only",
    description: "Dedicated etcd & Talos control-plane member",
  },
  {
    role: NodeJoinRole.ALL_IN_ONE,
    label: "All-in-One",
    description: "Combined control-plane and workload node",
  },
];

function buildInstallerCommand(res: CreateJoinTokenResponse): string {
  const parts = ["ark-installer", "--mode", "join"];
  if (res.joinUrl) {
    parts.push("--join-url", res.joinUrl);
  }
  if (res.token) {
    parts.push("--token", res.token);
  }
  if (res.caFingerprint) {
    parts.push("--ca-fingerprint", res.caFingerprint);
  }
  return parts.join(" ");
}

export function AddNodeModal({ open, onClose }: AddNodeModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const nodeHintId = useId();

  const [selectedRole, setSelectedRole] = useState<NodeJoinRole>(
    NodeJoinRole.WORKER_ONLY
  );
  const [nodeNameHint, setNodeNameHint] = useState("");
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tokenResult, setTokenResult] = useState<CreateJoinTokenResponse | null>(
    null
  );
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      setSelectedRole(NodeJoinRole.WORKER_ONLY);
      setNodeNameHint("");
      setError(null);
      setTokenResult(null);
      setCopiedKey(null);
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  const handleCopy = async (key: string, value: string) => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((curr) => (curr === key ? null : curr));
      }, 1500);
    } catch {
      return;
    }
  };

  const handleGenerate = async () => {
    setGenerating(true);
    setError(null);
    setCopiedKey(null);
    try {
      const res = await nodeClient.createJoinToken({
        role: selectedRole,
        nodeNameHint: nodeNameHint.trim(),
        ttlSeconds: 3600,
      });
      setTokenResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to generate join token");
    } finally {
      setGenerating(false);
    }
  };

  const installerCmd = tokenResult ? buildInstallerCommand(tokenResult) : "";

  const telemetryFields = tokenResult
    ? [
        {
          key: "joinUrl",
          label: "Join URL",
          value: tokenResult.joinUrl,
          accent: "text-[#38bdf8]",
        },
        {
          key: "token",
          label: "One-Time Token",
          value: tokenResult.token,
          accent: "text-[#a78bfa]",
        },
        {
          key: "caFingerprint",
          label: "TLS CA Fingerprint",
          value: tokenResult.caFingerprint,
          accent: "text-[#fbbf24]",
        },
      ]
    : [];

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      data-testid="add-node-modal"
      onClose={() => {
        if (dialogRef.current) dialogRef.current.returnValue = "";
        onClose();
      }}
      className="w-[660px] max-w-[95vw]"
    >
      <div className="flex flex-col">
        <div className="flex h-11 items-center justify-between border-b border-[#27272a] bg-[#1f1f23] px-4">
          <div className="flex items-center gap-2">
            <span className="flex h-5 w-5 items-center justify-center rounded-[4px] bg-[#8b5cf6]/20 text-[#a78bfa]">
              <Server className="h-3.5 w-3.5" />
            </span>
            <h1 id={titleId} className="text-[13px] font-semibold text-[#fafafa]">
              Add Node to Talos Cluster
            </h1>
          </div>
          <form method="dialog">
            <button
              type="submit"
              value="close"
              aria-label="Close Add Node Modal"
              className="rounded-[4px] border border-[#27272a] bg-[#09090b] p-1 text-[#a1a1aa] hover:border-[#3f3f46] hover:text-[#fafafa]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </form>
        </div>

        <div className="space-y-4 p-4">
          <fieldset className="space-y-2">
            <legend className="text-[11px] font-medium uppercase tracking-wider text-[#a1a1aa]">
              Node Join Role
            </legend>
            <div className="grid grid-cols-3 gap-2">
              {JOIN_ROLES.map((item) => {
                const checked = selectedRole === item.role;
                return (
                  <label
                    key={item.role}
                    className={`flex cursor-pointer flex-col gap-1 rounded-[4px] border p-2.5 transition-colors ${
                      checked
                        ? "border-[#8b5cf6] bg-[#8b5cf6]/10"
                        : "border-[#27272a] bg-[#09090b] hover:border-[#3f3f46]"
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <input
                        type="radio"
                        name="node-join-role"
                        checked={checked}
                        disabled={generating}
                        onChange={() => setSelectedRole(item.role)}
                        className="h-3.5 w-3.5"
                      />
                      <span className="text-[12px] font-medium text-[#fafafa]">
                        {item.label}
                      </span>
                    </div>
                    <span className="text-[11px] leading-snug text-[#a1a1aa]">
                      {item.description}
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>

          <div className="flex items-end gap-3">
            <div className="flex-1 space-y-1">
              <label
                htmlFor={nodeHintId}
                className="block text-[11px] font-medium uppercase tracking-wider text-[#a1a1aa]"
              >
                Node Name Hint (Optional)
              </label>
              <input
                id={nodeHintId}
                type="text"
                disabled={generating}
                value={nodeNameHint}
                onChange={(e) => setNodeNameHint(e.target.value)}
                placeholder="ark-worker-02"
                className="mono-telemetry h-8 w-full rounded-[4px] border border-[#27272a] bg-[#09090b] px-2.5 text-[12px] text-[#fafafa] placeholder-[#71717a]"
              />
            </div>

            <button
              type="button"
              disabled={generating}
              onClick={() => void handleGenerate()}
              className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-[4px] bg-[#8b5cf6] px-3.5 text-[12px] font-medium text-[#fafafa] hover:bg-[#a78bfa] disabled:opacity-40"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{generating ? "Generating..." : "Generate Join Token"}</span>
            </button>
          </div>

          {error ? (
            <div className="rounded-[4px] border border-[#f43f5e]/50 bg-[#f43f5e]/10 px-3 py-2 text-[12px] text-[#f43f5e]">
              {error}
            </div>
          ) : null}

          {tokenResult ? (
            <div
              data-testid="join-token-result"
              className="space-y-2.5 rounded-[4px] border border-[#27272a] bg-[#09090b] p-3"
            >
              <div className="flex items-center justify-between border-b border-[#27272a] pb-2">
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#38bdf8]">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  <span>One-Time Cluster Join Credentials</span>
                </div>
                <span className="mono-telemetry text-[11px] text-[#a1a1aa]">
                  Expires: {tokenResult.expiresAtRfc3339 || "—"}
                </span>
              </div>

              {telemetryFields.map((field) => (
                <div
                  key={field.key}
                  className="flex items-center justify-between gap-2 rounded-[4px] border border-[#27272a] bg-[#18181b] px-2.5 py-1.5"
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-[10px] font-medium uppercase tracking-wider text-[#71717a]">
                      {field.label}
                    </div>
                    <div
                      className={`mono-telemetry truncate text-[12px] ${field.accent}`}
                    >
                      {field.value || "—"}
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label={`Copy ${field.label}`}
                    onClick={() => void handleCopy(field.key, field.value)}
                    className="inline-flex h-6 shrink-0 items-center gap-1 rounded-[4px] border border-[#27272a] bg-[#09090b] px-2 text-[11px] text-[#a1a1aa] hover:border-[#3f3f46] hover:text-[#fafafa]"
                  >
                    {copiedKey === field.key ? (
                      <>
                        <Check className="h-3 w-3 text-[#38bdf8]" />
                        <span className="text-[#38bdf8]">Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                </div>
              ))}

              <div className="space-y-1 rounded-[4px] border border-[#8b5cf6]/40 bg-[#18181b] p-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-medium uppercase tracking-wider text-[#a78bfa]">
                    Installer Join Command
                  </span>
                  <button
                    type="button"
                    aria-label="Copy Installer Command"
                    onClick={() => void handleCopy("cmd", installerCmd)}
                    className="inline-flex h-6 items-center gap-1 rounded-[4px] border border-[#27272a] bg-[#09090b] px-2 text-[11px] text-[#a1a1aa] hover:border-[#3f3f46] hover:text-[#fafafa]"
                  >
                    {copiedKey === "cmd" ? (
                      <>
                        <Check className="h-3 w-3 text-[#38bdf8]" />
                        <span className="text-[#38bdf8]">Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                </div>
                <code className="mono-telemetry block overflow-x-auto whitespace-nowrap text-[11px] text-[#fafafa]">
                  {installerCmd}
                </code>
              </div>
            </div>
          ) : null}
        </div>

        <div className="flex items-center justify-between border-t border-[#27272a] bg-[#1f1f23] px-4 py-3">
          <span className="mono-telemetry text-[11px] text-[#71717a]">
            Verify TLS CA fingerprint before joining remote nodes
          </span>
          <form method="dialog">
            <button
              type="submit"
              value="close"
              className="h-8 rounded-[4px] border border-[#27272a] bg-[#09090b] px-3 text-[12px] font-medium text-[#fafafa] hover:border-[#3f3f46]"
            >
              Close
            </button>
          </form>
        </div>
      </div>
    </dialog>
  );
}
