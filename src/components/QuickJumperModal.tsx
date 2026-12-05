import { useEffect, useId, useMemo, useRef, useState } from "react";
import { CornerDownLeft, Search, Sparkles } from "lucide-react";
import {
  type CompileIntentResponse,
  DecisionEngineSource,
} from "@ark/proto/ark/v1/transaction_pb";
import { intentClient } from "../api/client";
import { type CoreNav, useClusterStore } from "../store/clusterStore";
import { useTransactionStore } from "../store/transactionStore";
import { operationActionLabel, resourceKindLabel } from "../utils/format";

interface JumpItem {
  id: string;
  category: string;
  label: string;
  detail: string;
  action: () => void;
}

export function QuickJumperModal() {
  const open = useClusterStore((s) => s.quickJumperOpen);
  const setOpen = useClusterStore((s) => s.setQuickJumperOpen);
  const setActiveNav = useClusterStore((s) => s.setActiveNav);
  const setSelectedResource = useClusterStore((s) => s.setSelectedResource);
  const workloads = useClusterStore((s) => s.workloads);
  const subnets = useClusterStore((s) => s.subnets);
  const volumes = useClusterStore((s) => s.volumes);
  const nodes = useClusterStore((s) => s.nodes);
  const plugins = useClusterStore((s) => s.plugins);
  const activeTenant = useClusterStore((s) => s.activeTenant);
  const stageGhostBlueprint = useTransactionStore((s) => s.stageGhostBlueprint);
  const getConflictingGhostDraftId = useTransactionStore((s) => s.getConflictingGhostDraftId);
  const draftQueue = useTransactionStore((s) => s.draftQueue);
  const activeGhostDraft = useTransactionStore((s) => s.activeGhostDraft);

  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const compileSeqRef = useRef(0);
  const promptGenRef = useRef(0);
  const compilingRef = useRef(false);
  const titleId = useId();
  const [cmdkMode, setCmdkMode] = useState<"jump" | "jev">("jump");
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [jevPrompt, setJevPrompt] = useState("");
  const [compiling, setCompiling] = useState(false);
  const [compileError, setCompileError] = useState<string | null>(null);
  const [ghostResponse, setGhostResponse] = useState<CompileIntentResponse | null>(null);
  const [ghostResponseTenant, setGhostResponseTenant] = useState<string>("");
  const [ghostResponseSeq, setGhostResponseSeq] = useState<number>(0);
  const [ghostResponsePromptGen, setGhostResponsePromptGen] = useState<number>(0);

  const invalidateJevState = () => {
    compileSeqRef.current += 1;
    compilingRef.current = false;
    setCompiling(false);
    setGhostResponse(null);
    setGhostResponseTenant("");
    setGhostResponseSeq(0);
    setGhostResponsePromptGen(0);
    setCompileError(null);
  };

  const candidateGhostId = ghostResponse?.ghostPreview?.ghostDraftId?.trim() ?? "";
  const conflictingGhostId = useMemo(
    () =>
      candidateGhostId
        ? getConflictingGhostDraftId(candidateGhostId, activeTenant)
        : null,
    [activeGhostDraft, activeTenant, candidateGhostId, draftQueue, getConflictingGhostDraftId]
  );

  useEffect(() => {
    promptGenRef.current += 1;
    invalidateJevState();
  }, [activeTenant]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      setCmdkMode("jump");
      setQuery("");
      setActiveIndex(0);
      promptGenRef.current += 1;
      invalidateJevState();
      dialog.showModal();
      inputRef.current?.focus();
    } else if (!open && dialog.open) {
      promptGenRef.current += 1;
      invalidateJevState();
      dialog.close();
    }
  }, [open]);

  const handleCompileIntent = async () => {
    const trimmed = jevPrompt.trim();
    if (!trimmed || compilingRef.current) return;
    const compileTenant = activeTenant;
    const reqSeq = ++compileSeqRef.current;
    const reqPromptGen = promptGenRef.current;
    compilingRef.current = true;
    setCompiling(true);
    setCompileError(null);
    setGhostResponse(null);
    setGhostResponseTenant("");
    setGhostResponseSeq(0);
    setGhostResponsePromptGen(0);
    const isCurrent = () =>
      useClusterStore.getState().activeTenant === compileTenant &&
      compileSeqRef.current === reqSeq &&
      promptGenRef.current === reqPromptGen &&
      useClusterStore.getState().quickJumperOpen;
    try {
      const res = await intentClient.compileIntent({
        tenantId: compileTenant,
        prompt: trimmed,
      });
      if (!isCurrent()) {
        return;
      }
      if (!res.validation?.valid || !res.ghostPreview?.ghostDraftId) {
        const failedMsg =
          res.validation?.results.find((r) => !r.passed)?.errorMessage ||
          "Ghost compile failed dry-run validation or did not issue ghost_draft_id";
        setCompileError(failedMsg);
      }
      setGhostResponse(res);
      setGhostResponseTenant(compileTenant);
      setGhostResponseSeq(reqSeq);
      setGhostResponsePromptGen(reqPromptGen);
    } catch (err) {
      if (isCurrent()) {
        setCompileError(err instanceof Error ? err.message : "Failed to compile intent");
      }
    } finally {
      if (compileSeqRef.current === reqSeq) {
        compilingRef.current = false;
        setCompiling(false);
      }
    }
  };

  const isLatestGhost = Boolean(
    ghostResponse &&
      !compiling &&
      ghostResponseTenant === activeTenant &&
      ghostResponseSeq === compileSeqRef.current &&
      ghostResponsePromptGen === promptGenRef.current &&
      ghostResponse.ghostPreview?.ghostDraftId &&
      ghostResponse.validation?.valid &&
      ghostResponse.operations.length > 0
  );

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || "closedBy" in HTMLDialogElement.prototype) return;

    const outside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return (
        e.clientX < r.left ||
        e.clientX > r.right ||
        e.clientY < r.top ||
        e.clientY > r.bottom
      );
    };

    let pressedOutside = false;
    const onDown = (e: PointerEvent) => {
      pressedOutside = outside(e);
    };
    const onUp = (e: PointerEvent) => {
      if (pressedOutside && outside(e)) {
        dialog.close();
      }
    };

    dialog.addEventListener("pointerdown", onDown);
    dialog.addEventListener("pointerup", onUp);
    return () => {
      dialog.removeEventListener("pointerdown", onDown);
      dialog.removeEventListener("pointerup", onUp);
    };
  }, []);

  const items = useMemo<JumpItem[]>(() => {
    const navItems: JumpItem[] = (
      [
        ["workloads", "Workloads View", "Virtual Machines & Pods"],
        ["networks", "Networks View", "VPCs & Subnets"],
        ["storage", "Storage View", "CSI Pools, Volumes & Snapshots"],
        ["nodes", "Nodes View", "Talos Nodes & Role Labels"],
      ] as [CoreNav, string, string][]
    ).map(([nav, label, detail]) => ({
      id: `nav:${nav}`,
      category: "VIEW",
      label,
      detail,
      action: () => {
        setActiveNav(nav);
        setSelectedResource(null);
      },
    }));

    const pluginItems: JumpItem[] = plugins.flatMap((p) =>
      (p.uiHooks?.sidebarMenu ?? []).map((hook) => ({
        id: `ext:${hook.id}`,
        category: "EXT",
        label: hook.label,
        detail: p.id,
        action: () => {
          setActiveNav(`extension:${hook.id}`);
          setSelectedResource(null);
        },
      }))
    );

    const workloadItems: JumpItem[] = workloads.map((w) => ({
      id: `wl:${w.id}`,
      category: w.kind === 1 ? "VM" : "POD",
      label: w.name,
      detail: `${w.spec?.nics[0]?.ipAddress || "no-ip"} · ${w.nodeName}`,
      action: () => {
        setActiveNav("workloads");
        setSelectedResource({ kind: "workload", id: w.id });
      },
    }));

    const subnetItems: JumpItem[] = subnets.map((s) => ({
      id: `sub:${s.id}`,
      category: "SUBNET",
      label: s.name,
      detail: `${s.cidrBlock} · VLAN ${s.vlanId} · GW ${s.gatewayIp}`,
      action: () => {
        setActiveNav("networks");
        setSelectedResource({ kind: "subnet", id: s.id });
      },
    }));

    const volumeItems: JumpItem[] = volumes.map((v) => ({
      id: `vol:${v.id}`,
      category: "VOL",
      label: v.name,
      detail: `${v.poolName} · ${v.sizeGib.toString()} GiB`,
      action: () => {
        setActiveNav("storage");
        setSelectedResource({ kind: "volume", id: v.id });
      },
    }));

    const nodeItems: JumpItem[] = nodes.map((n) => ({
      id: `node:${n.name}`,
      category: "NODE",
      label: n.name,
      detail: `${n.internalIp} · Talos ${n.talosVersion} · Slot ${n.activeSlot}`,
      action: () => {
        setActiveNav("nodes");
        setSelectedResource({ kind: "node", name: n.name });
      },
    }));

    return [
      ...navItems,
      ...pluginItems,
      ...workloadItems,
      ...subnetItems,
      ...volumeItems,
      ...nodeItems,
    ];
  }, [
    workloads,
    subnets,
    volumes,
    nodes,
    plugins,
    setActiveNav,
    setSelectedResource,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items.slice(0, 14);
    return items
      .filter(
        (item) =>
          item.label.toLowerCase().includes(q) ||
          item.detail.toLowerCase().includes(q) ||
          item.category.toLowerCase().includes(q)
      )
      .slice(0, 14);
  }, [items, query]);

  const executeItem = (item: JumpItem | undefined) => {
    if (!item) return;
    item.action();
    setOpen(false);
  };

  return (
    <dialog
      ref={dialogRef}
      {...({ closedby: "any" } as Record<string, string>)}
      aria-labelledby={titleId}
      onClose={() => {
        if (dialogRef.current) dialogRef.current.returnValue = "";
        setOpen(false);
      }}
      className="mt-[12vh] w-[580px] max-w-[92vw]"
    >
      <div className="flex flex-col">
        <h1 id={titleId} className="sr-only">
          Quick Navigator & Jev AI Compiler
        </h1>
        <div className="flex items-center justify-between border-b border-[#27272a] bg-[#1f1f23] px-3 py-1.5">
          <div role="tablist" aria-label="Command Palette Mode" className="inline-flex gap-1">
            <button
              type="button"
              role="tab"
              aria-selected={cmdkMode === "jump"}
              data-testid="cmdk-mode-jump"
              onClick={() => {
                setCmdkMode("jump");
                promptGenRef.current += 1;
                invalidateJevState();
              }}
              className={`rounded-[4px] px-2 py-0.5 text-[11px] font-medium ${
                cmdkMode === "jump"
                  ? "bg-[#8b5cf6] text-[#fafafa]"
                  : "text-[#a1a1aa] hover:text-[#fafafa]"
              }`}
            >
              Quick Jump
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={cmdkMode === "jev"}
              data-testid="cmdk-mode-jev"
              onClick={() => setCmdkMode("jev")}
              className={`inline-flex items-center gap-1 rounded-[4px] px-2 py-0.5 text-[11px] font-medium ${
                cmdkMode === "jev"
                  ? "bg-[#e879f9]/25 text-[#e879f9]"
                  : "text-[#a1a1aa] hover:text-[#fafafa]"
              }`}
            >
              <Sparkles className="h-3 w-3" />
              <span>Jev Blueprint AI</span>
            </button>
          </div>
          <kbd className="mono-telemetry rounded-[4px] border border-[#27272a] bg-[#09090b] px-1.5 py-0.5 text-[10px] text-[#71717a]">
            ESC
          </kbd>
        </div>

        {cmdkMode === "jev" ? (
          <div data-testid="jev-compiler-panel" className="flex flex-col gap-3 p-3">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 shrink-0 text-[#e879f9]" />
              <input
                type="text"
                aria-label="Jev Blueprint Prompt"
                data-testid="jev-prompt-input"
                placeholder="Create 4 vCPU 8GB VM app-01 in subnet sub-prod..."
                value={jevPrompt}
                onChange={(e) => {
                  setJevPrompt(e.target.value);
                  promptGenRef.current += 1;
                  invalidateJevState();
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    if (!compilingRef.current && jevPrompt.trim()) {
                      void handleCompileIntent();
                    }
                  }
                }}
                className="mono-telemetry h-9 flex-1 rounded-[4px] border border-[#27272a] bg-[#09090b] px-2.5 text-[12px] text-[#fafafa] placeholder-[#71717a]"
              />
              <button
                type="button"
                data-testid="jev-compile-btn"
                disabled={compiling || !jevPrompt.trim()}
                onClick={() => void handleCompileIntent()}
                className="h-9 rounded-[4px] bg-[#8b5cf6] px-3 text-[12px] font-medium text-[#fafafa] hover:bg-[#a78bfa] disabled:opacity-40"
              >
                {compiling ? "Compiling..." : "Compile Ghost Blueprint"}
              </button>
            </div>

            {compileError ? (
              <div className="rounded-[4px] border border-[#f43f5e]/50 bg-[#f43f5e]/10 px-3 py-2 text-[11px] text-[#f43f5e]">
                {compileError}
              </div>
            ) : null}

            {ghostResponse ? (
              <div
                data-testid="jev-ghost-preview"
                className="rounded-[4px] border border-dashed border-[#e879f9] bg-[#e879f9]/10 p-3 text-[12px]"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-[#e879f9]">
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>
                      {ghostResponse.engineSource === DecisionEngineSource.GEMINI
                        ? "Gemini Decision Engine"
                        : "Deterministic Offline Fallback"}
                    </span>
                  </span>
                  <span className="mono-telemetry rounded-[4px] border border-[#e879f9]/40 bg-[#09090b] px-1.5 py-0.5 text-[10px] text-[#e879f9]">
                    STAGED ONLY · NO AUTO-COMMIT
                  </span>
                </div>
                <div className="mono-telemetry mt-1 text-[11px] text-[#a1a1aa]">
                  model: {ghostResponse.modelId || "deterministic-v1"} ·{" "}
                  {ghostResponse.validation?.valid ? "Dry-Run Passed" : "Needs Review"}
                </div>
                {ghostResponse.ghostPreview?.decisionSummary ? (
                  <p className="mt-1.5 text-[12px] text-[#fafafa]">
                    {ghostResponse.ghostPreview.decisionSummary}
                  </p>
                ) : null}
                <ul className="mt-2 space-y-1">
                  {ghostResponse.operations.map((op) => (
                    <li
                      key={op.operationId}
                      className="mono-telemetry flex items-center justify-between rounded-[4px] border border-[#27272a] bg-[#09090b] px-2.5 py-1.5 text-[11px] text-[#fafafa]"
                    >
                      <span className="text-[#a78bfa]">
                        {operationActionLabel(op.action)} {resourceKindLabel(op.kind)}
                      </span>
                      <span>{op.targetName}</span>
                    </li>
                  ))}
                </ul>
                {conflictingGhostId ? (
                  <div className="mt-3 space-y-2">
                    <div
                      data-testid="jev-ghost-conflict-banner"
                      className="rounded-[4px] border border-[#f59e0b]/50 bg-[#f59e0b]/10 px-2.5 py-2 text-[11px] text-[#f59e0b]"
                    >
                      Cart already holds Ghost draft <span className="mono-telemetry">{conflictingGhostId}</span>. Replacing removes only that prior Ghost draft while keeping ordinary staged ops.
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        data-testid="jev-keep-cart-btn"
                        onClick={() => {
                          setGhostResponse(null);
                          setOpen(false);
                        }}
                        className="flex h-8 flex-1 items-center justify-center rounded-[4px] border border-[#27272a] bg-[#09090b] px-3 text-[12px] text-[#fafafa] hover:border-[#3f3f46]"
                      >
                        Keep Current Cart
                      </button>
                      <button
                        type="button"
                        data-testid="jev-replace-ghost-btn"
                        disabled={!isLatestGhost}
                        onClick={() => {
                          if (!isLatestGhost || !ghostResponse) return;
                          if (
                            stageGhostBlueprint(ghostResponse, activeTenant, {
                              replaceExistingGhost: true,
                            })
                          ) {
                            setOpen(false);
                          }
                        }}
                        className="flex h-8 flex-1 items-center justify-center rounded-[4px] bg-[#8b5cf6] px-3 text-[12px] font-medium text-[#fafafa] hover:bg-[#a78bfa] disabled:opacity-40"
                      >
                        Replace Existing Ghost Draft
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    data-testid="jev-stage-btn"
                    disabled={!isLatestGhost}
                    onClick={() => {
                      if (!isLatestGhost || !ghostResponse) return;
                      if (stageGhostBlueprint(ghostResponse, activeTenant)) {
                        setOpen(false);
                      }
                    }}
                    className="mt-3 flex h-8 w-full items-center justify-center gap-1.5 rounded-[4px] bg-[#8b5cf6] px-3 text-[12px] font-medium text-[#fafafa] hover:bg-[#a78bfa] disabled:opacity-40"
                  >
                    Stage Ghost Blueprint to Draft Cart
                  </button>
                )}
              </div>
            ) : (
              <div className="px-1 py-4 text-center text-[11px] text-[#71717a]">
                Natural-language intents compile strictly into STAGED Ghost Blueprints for operator confirmation.
              </div>
            )}
          </div>
        ) : (
        <>
        <div className="flex h-11 items-center gap-2 border-b border-[#27272a] bg-[#18181b] px-3">
          <Search className="h-4 w-4 shrink-0 text-[#a78bfa]" />
          <input
            ref={inputRef}
            type="search"
            autoFocus
            aria-label="Jump to view, VM, Pod, Subnet, IP, Volume, or Node"
            placeholder="Jump to VM, Pod, Subnet, IP, Volume, or Node..."
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setActiveIndex((i) =>
                  filtered.length === 0 ? 0 : (i + 1) % filtered.length
                );
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setActiveIndex((i) =>
                  filtered.length === 0
                    ? 0
                    : (i - 1 + filtered.length) % filtered.length
                );
              } else if (e.key === "Enter") {
                e.preventDefault();
                executeItem(filtered[activeIndex]);
              }
            }}
            className="mono-telemetry flex-1 bg-transparent text-[13px] text-[#fafafa] placeholder-[#71717a] focus:outline-none"
          />
        </div>

        <ul className="max-h-[340px] overflow-y-auto p-1.5">
          {filtered.length === 0 ? (
            <li className="px-3 py-6 text-center text-[12px] text-[#71717a]">
              No matching resources for "{query}".
            </li>
          ) : (
            filtered.map((item, idx) => {
              const selected = idx === activeIndex;
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => executeItem(item)}
                    className={`flex w-full items-center justify-between rounded-[4px] px-2.5 py-2 text-left text-[12px] ${
                      selected
                        ? "bg-[#1f1f23] text-[#fafafa]"
                        : "text-[#a1a1aa] hover:bg-[#1f1f23]"
                    }`}
                  >
                    <span className="flex items-center gap-2.5 truncate">
                      <span className="mono-telemetry w-14 shrink-0 rounded-[4px] border border-[#27272a] bg-[#09090b] py-0.5 text-center text-[10px] text-[#a78bfa]">
                        {item.category}
                      </span>
                      <span className="font-medium text-[#fafafa]">{item.label}</span>
                      <span className="mono-telemetry truncate text-[11px] text-[#71717a]">
                        {item.detail}
                      </span>
                    </span>
                    {selected ? (
                      <CornerDownLeft className="h-3.5 w-3.5 shrink-0 text-[#a78bfa]" />
                    ) : null}
                  </button>
                </li>
              );
            })
          )}
        </ul>
        </>
        )}
      </div>
    </dialog>
  );
}
