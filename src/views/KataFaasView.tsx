import { useEffect, useState } from "react";
import { Play, Plus, Trash2 } from "lucide-react";
import { WatchEventType } from "@ark/proto/ark/v1/common_pb";
import {
  type FaasFunction,
  FaasFunctionPhase,
  PluginStatus,
} from "@ark/proto/ark/v1/plugin_pb";
import { faasClient } from "../api/client";
import { useClusterStore } from "../store/clusterStore";

function phaseLabel(phase: FaasFunctionPhase): { label: string; color: string } {
  switch (phase) {
    case FaasFunctionPhase.READY:
      return { label: "Ready", color: "text-[#38bdf8]" };
    case FaasFunctionPhase.COLD_STARTING:
      return { label: "Cold Starting", color: "text-[#fbbf24]" };
    case FaasFunctionPhase.SCALING_DOWN:
      return { label: "Scaling Down", color: "text-[#fbbf24]" };
    case FaasFunctionPhase.DEGRADED:
      return { label: "Degraded", color: "text-[#f43f5e]" };
    default:
      return { label: "Idle (0/1)", color: "text-[#a1a1aa]" };
  }
}

export function KataFaasView() {
  const plugins = useClusterStore((s) => s.plugins);
  const setActiveNav = useClusterStore((s) => s.setActiveNav);
  const [functions, setFunctions] = useState<FaasFunction[]>([]);
  const [selectedName, setSelectedName] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState("");
  const [image, setImage] = useState("ghcr.io/ark-cloud-repo/faas-echo:v1");
  const [runtimeClassName, setRuntimeClassName] = useState("kata");
  const [idleTtlSeconds, setIdleTtlSeconds] = useState(60);
  const [maxConcurrency, setMaxConcurrency] = useState(10);
  const [payloadText, setPayloadText] = useState(`{"event":"ping"}`);
  const [invokeOut, setInvokeOut] = useState<{
    statusCode: number;
    durationMs: number;
    coldStarted: boolean;
    body: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const plugin = plugins.find((p) => p.id === "faas-kata");
  const isActive = plugin?.status === PluginStatus.ACTIVE;

  useEffect(() => {
    if (!isActive) return;
    const controller = new AbortController();
    void (async () => {
      try {
        const res = await faasClient.listFaasFunctions({}, { signal: controller.signal });
        if (!controller.signal.aborted) {
          setFunctions(res.functions);
          if (res.functions.length > 0) {
            setSelectedName((cur) => cur ?? res.functions[0].name);
          }
        }
      } catch (err) {
        if (!controller.signal.aborted) {
          setError(err instanceof Error ? err.message : "Failed to list functions");
        }
      }
    })();

    void (async () => {
      while (!controller.signal.aborted) {
        try {
          for await (const msg of faasClient.watchFaasFunctions({}, { signal: controller.signal })) {
            if (controller.signal.aborted) break;
            if (msg.eventType === WatchEventType.DELETE && msg.deletedName) {
              setFunctions((prev) => prev.filter((f) => f.name !== msg.deletedName));
            } else if (msg.function) {
              const incoming = msg.function;
              setFunctions((prev) => {
                const exists = prev.some((f) => f.name === incoming.name);
                const next = exists
                  ? prev.map((f) => (f.name === incoming.name ? incoming : f))
                  : [...prev, incoming];
                next.sort((a, b) => a.name.localeCompare(b.name));
                return next;
              });
              setSelectedName((cur) => cur ?? incoming.name);
            }
          }
        } catch {
          if (controller.signal.aborted) break;
        }
        await new Promise((resolve) => setTimeout(resolve, 3000));
      }
    })();

    return () => controller.abort();
  }, [isActive]);

  const selected = functions.find((f) => f.name === selectedName) ?? functions[0] ?? null;

  const handleCreate = async () => {
    if (!name.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const res = await faasClient.createFaasFunction({
        name: name.trim(),
        image: image.trim(),
        runtimeClassName,
        idleTtlSeconds,
        maxConcurrency,
      });
      if (res.function) {
        const created = res.function;
        setFunctions((prev) => {
          const next = [...prev.filter((f) => f.name !== created.name), created];
          next.sort((a, b) => a.name.localeCompare(b.name));
          return next;
        });
        setSelectedName(created.name);
      }
      setName("");
      setShowCreate(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create function");
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (fnName: string) => {
    setBusy(true);
    setError(null);
    try {
      await faasClient.deleteFaasFunction({ name: fnName });
      setFunctions((prev) => prev.filter((f) => f.name !== fnName));
      if (selectedName === fnName) setSelectedName(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete function");
    } finally {
      setBusy(false);
    }
  };

  const handleInvoke = async () => {
    if (!selected) return;
    setBusy(true);
    setError(null);
    try {
      const encoder = new TextEncoder();
      const decoder = new TextDecoder();
      const res = await faasClient.invokeFaasFunction({
        name: selected.name,
        payload: encoder.encode(payloadText),
        contentType: "application/json",
        timeoutMs: 45000,
      });
      setInvokeOut({
        statusCode: res.statusCode,
        durationMs: res.durationMs,
        coldStarted: res.coldStarted,
        body: decoder.decode(res.body),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Invoke failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex h-full min-w-0">
      <div className="flex min-w-0 flex-1 flex-col gap-4 overflow-y-auto p-4">
        <div className="flex items-center justify-between border-b border-[#27272a] pb-3">
          <div>
            <h1 className="text-[16px] font-semibold text-[#fafafa]">Kata FaaS</h1>
            <p className="mt-0.5 text-[12px] text-[#a1a1aa]">
              Scale-to-zero MicroVM-isolated serverless functions powered by Kata Containers.
            </p>
          </div>
          <button
            type="button"
            data-testid="faas-new-btn"
            disabled={!isActive}
            onClick={() => setShowCreate((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-[4px] bg-[#8b5cf6] px-3 py-1.5 text-[12px] font-medium text-[#fafafa] hover:bg-[#a78bfa] disabled:opacity-40"
          >
            <Plus className="h-3.5 w-3.5" />
            New Function
          </button>
        </div>

        {!isActive ? (
          <div className="flex items-center justify-between rounded-[4px] border border-[#fbbf24]/40 bg-[#18181b] px-3 py-2.5 text-[12px] text-[#fbbf24]">
            <span>faas-kata is not active yet. Enable it in Extension catalog.</span>
            <button
              type="button"
              onClick={() => setActiveNav("extension:catalog")}
              className="rounded-[4px] border border-[#27272a] bg-[#09090b] px-2.5 py-1 text-[11px] text-[#fafafa]"
            >
              Open Catalog
            </button>
          </div>
        ) : null}

        {error ? (
          <div
            data-testid="faas-error-banner"
            className="rounded-[4px] border border-[#f43f5e] bg-[#18181b] px-3 py-2 text-[12px] text-[#f43f5e]"
          >
            {error}
          </div>
        ) : null}

        {showCreate ? (
          <div className="grid grid-cols-5 gap-2 rounded-[4px] border border-[#27272a] bg-[#18181b] p-3">
            <input
              type="text"
              data-testid="faas-name-input"
              placeholder="function-name"
              value={name}
              onChange={(ev) => setName(ev.target.value)}
              className="mono-telemetry h-8 rounded-[4px] border border-[#27272a] bg-[#09090b] px-2 text-[12px] text-[#fafafa]"
            />
            <input
              type="text"
              placeholder="OCI image"
              value={image}
              onChange={(ev) => setImage(ev.target.value)}
              className="mono-telemetry col-span-2 h-8 rounded-[4px] border border-[#27272a] bg-[#09090b] px-2 text-[12px] text-[#fafafa]"
            />
            <select
              value={runtimeClassName}
              onChange={(ev) => setRuntimeClassName(ev.target.value)}
              className="mono-telemetry h-8 rounded-[4px] border border-[#27272a] bg-[#09090b] px-2 text-[12px] text-[#fafafa]"
            >
              <option value="kata">kata</option>
              <option value="kata-clh">kata-clh</option>
              <option value="kata-qemu">kata-qemu</option>
            </select>
            <button
              type="button"
              data-testid="faas-create-submit-btn"
              disabled={busy || !name.trim()}
              onClick={() => void handleCreate()}
              className="rounded-[4px] bg-[#8b5cf6] px-3 text-[12px] font-medium text-[#fafafa] hover:bg-[#a78bfa] disabled:opacity-40"
            >
              Create
            </button>
            <div className="col-span-5 flex items-center gap-3 text-[11px] text-[#a1a1aa]">
              <label className="flex items-center gap-1.5">
                Idle TTL (s)
                <input
                  type="number"
                  value={idleTtlSeconds}
                  onChange={(ev) => setIdleTtlSeconds(Number(ev.target.value) || 60)}
                  className="mono-telemetry h-7 w-20 rounded-[4px] border border-[#27272a] bg-[#09090b] px-2 text-[11px] text-[#fafafa]"
                />
              </label>
              <label className="flex items-center gap-1.5">
                Max Concurrency
                <input
                  type="number"
                  value={maxConcurrency}
                  onChange={(ev) => setMaxConcurrency(Number(ev.target.value) || 10)}
                  className="mono-telemetry h-7 w-20 rounded-[4px] border border-[#27272a] bg-[#09090b] px-2 text-[11px] text-[#fafafa]"
                />
              </label>
            </div>
          </div>
        ) : null}

        <div className="table-region">
          <div className="border-b border-[#27272a] px-3 py-2 text-[11px] font-medium uppercase tracking-wider text-[#a1a1aa]">
            Functions
          </div>
          <table className="ark-table">
            <thead>
              <tr>
                <th scope="col">Function</th>
                <th scope="col">Replicas</th>
                <th scope="col">RuntimeClass</th>
                <th scope="col">Handler</th>
                <th scope="col">Cold Starts</th>
                <th scope="col">Coalesced</th>
                <th scope="col">Phase</th>
                <th scope="col">Action</th>
              </tr>
            </thead>
            <tbody>
              {functions.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-5 text-center text-[12px] text-[#71717a]">
                    No functions deployed.
                  </td>
                </tr>
              ) : (
                functions.map((fn) => {
                  const pMeta = phaseLabel(fn.phase);
                  const isSelected = selected?.name === fn.name;
                  return (
                    <tr
                      key={fn.name}
                      onClick={() => setSelectedName(fn.name)}
                      className={`cursor-pointer ${
                        isSelected ? "bg-[#1f1f23]" : "hover:bg-[#1f1f23]"
                      }`}
                    >
                      <td className="mono-telemetry font-medium text-[#a78bfa]">
                        {fn.name}
                      </td>
                      <td className="mono-telemetry text-[#fafafa]">
                        {fn.readyReplicas}/{fn.maxReplicas || 1}
                      </td>
                      <td className="mono-telemetry text-[#a1a1aa]">
                        {fn.runtimeClassName}
                      </td>
                      <td className="mono-telemetry text-[#38bdf8]">
                        {fn.resolvedRuntimeHandler || "kata"}
                      </td>
                      <td className="mono-telemetry text-[#fafafa]">
                        {fn.coldStarts.toString()}
                      </td>
                      <td className="mono-telemetry text-[#a1a1aa]">
                        {fn.coalescedWaits.toString()}
                      </td>
                      <td className={`text-[11px] ${pMeta.color}`}>{pMeta.label}</td>
                      <td onClick={(ev) => ev.stopPropagation()}>
                        <button
                          type="button"
                          disabled={busy}
                          aria-label={`Delete ${fn.name}`}
                          onClick={() => void handleDelete(fn.name)}
                          className="rounded-[4px] border border-[#27272a] bg-[#09090b] p-1 text-[#a1a1aa] hover:text-[#f43f5e] disabled:opacity-40"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <div className="rounded-[4px] border border-[#fbbf24]/30 bg-[#18181b] px-3 py-2 text-[11px] text-[#fbbf24]">
          Talos v1.9.5: Both <span className="mono-telemetry">kata</span>,{" "}
          <span className="mono-telemetry">kata-clh</span>, and{" "}
          <span className="mono-telemetry">kata-qemu</span> use the{" "}
          <span className="mono-telemetry">kata</span> containerd handler by default.
        </div>

        <div
          data-testid="faas-invoke-panel"
          className="rounded-[4px] border border-[#27272a] bg-[#18181b] p-3"
        >
          <div className="mb-2 flex items-center justify-between">
            <span className="text-[12px] font-medium text-[#fafafa]">
              Invoke Function{" "}
              {selected ? (
                <span className="mono-telemetry ml-2 text-[#a78bfa]">
                  POST /invoke/{selected.name}
                </span>
              ) : null}
            </span>
            <button
              type="button"
              data-testid="faas-invoke-btn"
              disabled={!selected || busy}
              onClick={() => void handleInvoke()}
              className="inline-flex items-center gap-1.5 rounded-[4px] bg-[#8b5cf6] px-3 py-1 text-[12px] font-medium text-[#fafafa] hover:bg-[#a78bfa] disabled:opacity-40"
            >
              <Play className="h-3 w-3" />
              Invoke Function
            </button>
          </div>
          <textarea
            rows={3}
            value={payloadText}
            onChange={(ev) => setPayloadText(ev.target.value)}
            className="mono-telemetry w-full rounded-[4px] border border-[#27272a] bg-[#09090b] p-2 text-[11px] text-[#fafafa]"
          />
          {invokeOut ? (
            <div className="mt-2 rounded-[4px] border border-[#27272a] bg-[#09090b] p-2.5">
              <div className="mb-1.5 flex items-center justify-between text-[11px]">
                <span className="mono-telemetry text-[#38bdf8]">
                  HTTP {invokeOut.statusCode}
                </span>
                <span
                  data-testid="faas-invoke-latency"
                  className={`mono-telemetry ${
                    invokeOut.coldStarted ? "text-[#fbbf24]" : "text-[#38bdf8]"
                  }`}
                >
                  {invokeOut.coldStarted ? "Cold start 0 → 1" : "Warm"} ·{" "}
                  {invokeOut.durationMs} ms
                </span>
              </div>
              <pre className="mono-telemetry overflow-x-auto text-[11px] text-[#fafafa]">
                {invokeOut.body}
              </pre>
            </div>
          ) : null}
        </div>
      </div>

      {selected ? (
        <aside className="w-[300px] shrink-0 space-y-3 border-l border-[#27272a] bg-[#18181b] p-4">
          <div>
            <div className="text-[10px] font-medium uppercase tracking-wider text-[#a78bfa]">
              Function details
            </div>
            <div className="mono-telemetry mt-1 text-[15px] font-semibold text-[#fafafa]">
              {selected.name}
            </div>
          </div>
          <div className="space-y-2 border-t border-[#27272a] pt-3 text-[12px]">
            {[
              ["RuntimeClass", selected.runtimeClassName],
              ["Resolved handler", selected.resolvedRuntimeHandler || "kata"],
              ["Replicas", `${selected.readyReplicas} / ${selected.maxReplicas || 1}`],
              ["Active requests", String(selected.activeRequests)],
              ["Idle TTL", `${selected.idleTtlSeconds} s`],
              ["Cold starts", selected.coldStarts.toString()],
              ["Coalesced waits", selected.coalescedWaits.toString()],
            ].map(([label, val]) => (
              <div key={label} className="flex items-center justify-between">
                <span className="text-[#a1a1aa]">{label}</span>
                <span className="mono-telemetry text-[#fafafa]">{val}</span>
              </div>
            ))}
          </div>
          {selected.statusDetail ? (
            <div className="rounded-[4px] border border-[#27272a] bg-[#09090b] p-2.5 text-[11px] text-[#a1a1aa]">
              {selected.statusDetail}
            </div>
          ) : null}
        </aside>
      ) : null}
    </div>
  );
}
