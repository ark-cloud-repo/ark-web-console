import { useEffect, useId, useRef, useState } from "react";
import { AlertTriangle, X } from "lucide-react";
import {
  UpgradeMode,
  UpgradePhase,
  type UpgradePlan,
  type UpgradeStatusEvent,
} from "@ark/proto/ark/v1/node_pb";
import { nodeClient } from "../api/client";
import { useClusterStore } from "../store/clusterStore";
import { upgradePhaseLabel } from "../utils/format";

function suggestNextTalosVersion(currentRaw?: string): string {
  const match = currentRaw?.match(/v(\d+)\.(\d+)\.(\d+)/);
  if (!match) return "v1.9.4";
  const major = Number.parseInt(match[1], 10);
  const minor = Number.parseInt(match[2], 10);
  const patch = Number.parseInt(match[3], 10);
  if (major < 1 || (major === 1 && minor < 9) || (major === 1 && minor === 9 && patch < 4)) {
    return "v1.9.4";
  }
  return `v${major}.${minor}.${patch + 1}`;
}

export function SingleNodeUpgradeModal() {
  const targetNode = useClusterStore((s) => s.upgradeTargetNode);
  const setTargetNode = useClusterStore((s) => s.setUpgradeTargetNode);
  const nodes = useClusterStore((s) => s.nodes);
  const refreshAll = useClusterStore((s) => s.refreshAll);

  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [versionDraft, setVersionDraft] = useState<{ node: string; version: string } | null>(null);
  const currentNode = targetNode ? nodes.find((n) => n.name === targetNode) : undefined;
  const effectiveTargetVersion =
    targetNode && versionDraft?.node === targetNode
      ? versionDraft.version
      : suggestNextTalosVersion(currentNode?.talosVersion);
  const [planRecord, setPlanRecord] = useState<{
    nodeName: string;
    targetVersion: string;
    plan: UpgradePlan;
  } | null>(null);
  const plan =
    planRecord &&
    planRecord.nodeName === targetNode &&
    planRecord.targetVersion === effectiveTargetVersion
      ? planRecord.plan
      : null;
  const [loadingPlan, setLoadingPlan] = useState(false);
  const [confirmedShutdown, setConfirmedShutdown] = useState(false);
  const [liveEvent, setLiveEvent] = useState<UpgradeStatusEvent | null>(null);
  const [upgrading, setUpgrading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const watchAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (targetNode) {
      if (!dialog.open) {
        dialog.showModal();
      }
      let active = true;
      setPlanRecord(null);
      setConfirmedShutdown(false);
      setLiveEvent(null);
      setError(null);
      if (!effectiveTargetVersion.trim()) {
        setLoadingPlan(false);
        return;
      }
      setLoadingPlan(true);
      void nodeClient
        .planNodeUpgrade({
          name: targetNode,
          targetTalosVersion: effectiveTargetVersion,
        })
        .then((res) => {
          if (!active) return;
          setPlanRecord(
            res.plan
              ? {
                  nodeName: targetNode,
                  targetVersion: effectiveTargetVersion,
                  plan: res.plan,
                }
              : null
          );
        })
        .catch((err) => {
          if (!active) return;
          setPlanRecord(null);
          setError(err instanceof Error ? err.message : "Failed to plan upgrade");
        })
        .finally(() => {
          if (!active) return;
          setLoadingPlan(false);
        });
      return () => {
        active = false;
      };
    } else {
      setPlanRecord(null);
      setLoadingPlan(false);
      if (dialog.open) {
        dialog.close();
      }
    }
  }, [targetNode, effectiveTargetVersion]);

  useEffect(() => {
    return () => {
      watchAbortRef.current?.abort();
    };
  }, []);

  const handleClose = () => {
    watchAbortRef.current?.abort();
    setUpgrading(false);
    setLoadingPlan(false);
    setPlanRecord(null);
    setError(null);
    setVersionDraft(null);
    setTargetNode(null);
  };

  const handleStartUpgrade = async () => {
    if (
      !targetNode ||
      !planRecord ||
      planRecord.nodeName !== targetNode ||
      planRecord.targetVersion !== effectiveTargetVersion
    ) {
      return;
    }
    const currentPlan = planRecord.plan;
    if (currentPlan.requiresShutdownConfirmation && !confirmedShutdown) return;

    setUpgrading(true);
    setError(null);
    try {
      const started = await nodeClient.startNodeUpgrade({
        name: targetNode,
        targetTalosVersion: currentPlan.targetTalosVersion,
        planDigest: currentPlan.planDigest,
        confirmVmShutdown: confirmedShutdown,
      });

      const controller = new AbortController();
      watchAbortRef.current?.abort();
      watchAbortRef.current = controller;

      for await (const msg of nodeClient.watchNodeUpgrade(
        { upgradeId: started.upgradeId },
        { signal: controller.signal }
      )) {
        if (controller.signal.aborted) break;
        if (msg.event) {
          setLiveEvent(msg.event);
          if (
            msg.event.phase === UpgradePhase.DONE ||
            msg.event.phase === UpgradePhase.ROLLED_BACK
          ) {
            setUpgrading(false);
            await refreshAll();
            break;
          }
        }
      }
    } catch (err) {
      if (!(err instanceof DOMException && err.name === "AbortError")) {
        setError(err instanceof Error ? err.message : "Node upgrade failed");
      }
      setUpgrading(false);
    }
  };

  const requiresGate =
    plan?.requiresShutdownConfirmation ||
    plan?.mode === UpgradeMode.SINGLE_NODE_SAFE_SHUTDOWN;
  const canStart =
    !!plan &&
    planRecord?.nodeName === targetNode &&
    planRecord?.targetVersion === effectiveTargetVersion &&
    !loadingPlan &&
    !upgrading &&
    (!requiresGate || confirmedShutdown);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onClose={() => {
        if (dialogRef.current) dialogRef.current.returnValue = "";
        handleClose();
      }}
      className="w-[680px] max-w-[95vw]"
    >
      <div className="flex flex-col">
        <div className="flex h-11 items-center justify-between border-b border-[#27272a] bg-[#1f1f23] px-4">
          <div className="flex items-center gap-2">
            <span className="h-2 w-2 rounded-full bg-[#38bdf8]" />
            <h1 id={titleId} className="text-[13px] font-semibold text-[#fafafa]">
              Single-Node Safe Upgrade —{" "}
              <span className="mono-telemetry text-[#a78bfa]">{targetNode ?? ""}</span>
            </h1>
          </div>
          <form method="dialog">
            <button
              type="submit"
              value="close"
              aria-label="Close Upgrade Modal"
              className="rounded-[4px] border border-[#27272a] bg-[#09090b] p-1 text-[#a1a1aa] hover:border-[#3f3f46] hover:text-[#fafafa]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </form>
        </div>

        <div className="space-y-3 p-4">
          <div className="flex items-center justify-between gap-3">
            <label
              htmlFor="upgrade-target-ver"
              className="text-[11px] font-medium uppercase tracking-wider text-[#a1a1aa]"
            >
              Target Talos Version
            </label>
            <input
              id="upgrade-target-ver"
              type="text"
              value={effectiveTargetVersion}
              disabled={upgrading}
              onChange={(e) => {
                if (targetNode) {
                  setVersionDraft({ node: targetNode, version: e.target.value });
                }
              }}
              className="mono-telemetry h-7 w-40 rounded-[4px] border border-[#27272a] bg-[#09090b] px-2.5 text-[12px] text-[#fafafa]"
            />
          </div>

          {error ? (
            <div className="rounded-[4px] border border-[#f43f5e]/50 bg-[#f43f5e]/10 px-3 py-2 text-[12px] text-[#f43f5e]">
              {error}
            </div>
          ) : null}

          {loadingPlan ? (
            <div className="mono-telemetry rounded-[4px] border border-[#27272a] bg-[#09090b] px-3 py-4 text-[12px] text-[#fbbf24]">
              Computing Talos A/B Upgrade Plan...
            </div>
          ) : plan ? (
            <>
              {requiresGate ? (
                <div
                  data-testid="single-node-warning"
                  className="flex items-start gap-2.5 rounded-[4px] border border-[#fbbf24]/50 bg-[#fbbf24]/10 px-3 py-2 text-[12px] text-[#fbbf24]"
                >
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <div>
                    <div className="font-medium">
                      Single-Node Mode Detected: Live Migration unavailable.
                    </div>
                    <div className="text-[11px] text-[#fbbf24]/90">
                      Running VMs ({plan.impactedVmNames.join(", ") || "none"}) and{" "}
                      {plan.impactedPodCount} Pods will gracefully quiesce during A/B
                      reboot.
                    </div>
                  </div>
                </div>
              ) : (
                <div className="rounded-[4px] border border-[#38bdf8]/40 bg-[#38bdf8]/10 px-3 py-2 text-[12px] text-[#38bdf8]">
                  Multi-Node Live Migration Ready: {plan.impactedVmNames.length} VMs will
                  live-migrate before reboot.
                </div>
              )}

              <div className="grid grid-cols-3 gap-2 rounded-[4px] border border-[#27272a] bg-[#09090b] p-2.5 text-[11px]">
                <div>
                  <div className="text-[#71717a]">TARGET STAGING</div>
                  <div className="mono-telemetry mt-0.5 text-[#38bdf8]">
                    Slot {plan.currentSlot} → Slot {plan.targetSlot} ({plan.targetTalosVersion})
                  </div>
                </div>
                <div>
                  <div className="text-[#71717a]">IMPACTED WORKLOADS</div>
                  <div className="mono-telemetry mt-0.5 text-[#fafafa]">
                    <span className="text-[#f43f5e]">
                      {plan.impactedVmNames.length} VMs
                    </span>{" "}
                    · {plan.impactedPodCount} Pods
                  </div>
                </div>
                <div>
                  <div className="text-[#71717a]">PLAN DIGEST</div>
                  <div className="mono-telemetry mt-0.5 truncate text-[#a78bfa]">
                    {plan.planDigest}
                  </div>
                </div>
              </div>

              <ol className="space-y-1.5">
                {plan.steps.map((step) => {
                  const isActive =
                    liveEvent && liveEvent.activeStep === step.order;
                  const isDone =
                    liveEvent &&
                    (liveEvent.activeStep > step.order ||
                      liveEvent.phase === UpgradePhase.DONE);
                  return (
                    <li
                      key={step.order}
                      className={`flex items-center justify-between rounded-[4px] border px-3 py-2 text-[12px] ${
                        isActive
                          ? "border-[#8b5cf6] bg-[#1f1f23]"
                          : "border-[#27272a] bg-[#09090b]"
                      }`}
                    >
                      <div className="min-w-0 pr-3">
                        <div className="font-medium text-[#fafafa]">
                          {step.order}. {step.title}
                        </div>
                        <div className="mono-telemetry truncate text-[11px] text-[#a1a1aa]">
                          {step.detail}
                        </div>
                      </div>
                      <span
                        className="mono-telemetry shrink-0 rounded-[4px] border px-2 py-0.5 text-[10px]"
                        style={{
                          color: isDone
                            ? "#38bdf8"
                            : isActive
                              ? "#fbbf24"
                              : "#a78bfa",
                          borderColor: isDone
                            ? "rgba(56, 189, 248, 0.35)"
                            : isActive
                              ? "rgba(251, 191, 36, 0.4)"
                              : "#27272a",
                        }}
                      >
                        {isDone ? "DONE" : isActive ? "RUNNING" : step.status || "READY"}
                      </span>
                    </li>
                  );
                })}
              </ol>

              {liveEvent ? (
                <div
                  data-testid="upgrade-live-phase"
                  className="mono-telemetry flex items-center justify-between rounded-[4px] border border-[#38bdf8]/40 bg-[#09090b] px-3 py-2 text-[11px]"
                >
                  <span className="text-[#38bdf8]">
                    Phase: {upgradePhaseLabel(liveEvent.phase)} — {liveEvent.message}
                  </span>
                  {liveEvent.bootloaderRolledBack ? (
                    <span className="text-[#f43f5e]">Bootloader Auto-Rolled Back</span>
                  ) : null}
                </div>
              ) : null}

              {requiresGate ? (
                <label className="flex cursor-pointer items-center gap-2 rounded-[4px] border border-[#27272a] bg-[#09090b] px-3 py-2 text-[12px] text-[#fafafa]">
                  <input
                    type="checkbox"
                    checked={confirmedShutdown}
                    disabled={upgrading}
                    onChange={(e) => setConfirmedShutdown(e.target.checked)}
                    className="h-4 w-4 rounded-[4px]"
                  />
                  <span>
                    I confirm all running VMs may be gracefully shut down
                  </span>
                </label>
              ) : null}
            </>
          ) : null}
        </div>

        <div className="flex items-center justify-between border-t border-[#27272a] bg-[#1f1f23] px-4 py-3">
          <span className="mono-telemetry text-[11px] text-[#71717a]">
            Kernel rollback trigger: GRUB_FALLBACK_ON_PANIC=1
          </span>
          <div className="flex items-center gap-2">
            <form method="dialog">
              <button
                type="submit"
                value="cancel"
                autoFocus
                className="h-8 rounded-[4px] border border-[#27272a] bg-[#09090b] px-3 text-[12px] font-medium text-[#fafafa] hover:border-[#3f3f46]"
              >
                Cancel
              </button>
            </form>
            <button
              type="button"
              disabled={!canStart}
              onClick={() => void handleStartUpgrade()}
              className="h-8 rounded-[4px] bg-[#8b5cf6] px-3.5 text-[12px] font-medium text-[#fafafa] hover:bg-[#a78bfa] disabled:opacity-40"
            >
              {upgrading ? "Upgrading..." : "Confirm & Start Upgrade"}
            </button>
          </div>
        </div>
      </div>
    </dialog>
  );
}
