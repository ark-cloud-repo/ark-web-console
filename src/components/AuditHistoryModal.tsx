import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Clock, RotateCcw, Sparkles, X } from "lucide-react";
import {
  type ActivityEvent,
  type CherryPickImpact,
  type GetRevisionSnapshotResponse,
  type RollbackImpact,
  SnapshotDiffState,
} from "@ark/proto/ark/v1/activity_pb";
import { Code, ConnectError } from "@connectrpc/connect";
import { activityClient, timeMachineClient } from "../api/client";
import { useClusterStore } from "../store/clusterStore";
import {
  actionBadgeColors,
  activityStatusMeta,
  formatTimestamp,
  shortRev,
} from "../utils/format";

function isUnimplementedError(err: unknown): boolean {
  return err instanceof ConnectError && err.code === Code.Unimplemented;
}

function diffBadgeMeta(diff: SnapshotDiffState): {
  label: string;
  color: string;
  bg: string;
  border: string;
} {
  switch (diff) {
    case SnapshotDiffState.MODIFIED_SINCE:
      return {
        label: "MODIFIED SINCE",
        color: "#fbbf24",
        bg: "rgba(251, 191, 36, 0.12)",
        border: "rgba(251, 191, 36, 0.35)",
      };
    case SnapshotDiffState.DELETED_SINCE:
      return {
        label: "DELETED SINCE",
        color: "#f43f5e",
        bg: "rgba(244, 63, 94, 0.14)",
        border: "rgba(244, 63, 94, 0.35)",
      };
    default:
      return {
        label: "UNCHANGED",
        color: "#38bdf8",
        bg: "rgba(56, 189, 248, 0.12)",
        border: "rgba(56, 189, 248, 0.30)",
      };
  }
}

export function AuditHistoryModal() {
  const open = useClusterStore((s) => s.auditModalOpen);
  const setOpen = useClusterStore((s) => s.setAuditModalOpen);
  const activeTenant = useClusterStore((s) => s.activeTenant);
  const activities = useClusterStore((s) => s.activities);
  const refreshAll = useClusterStore((s) => s.refreshAll);
  const applyMutationReceipt = useClusterStore((s) => s.applyMutationReceipt);

  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const tableHeadingId = useId();

  const [auditTab, setAuditTab] = useState<"log" | "timemachine">("log");
  const [selectedActivityId, setSelectedActivityId] = useState<string | null>(null);
  const [impact, setImpact] = useState<RollbackImpact | null>(null);
  const [simulating, setSimulating] = useState(false);
  const [rollingBack, setRollingBack] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [sliderIndex, setSliderIndex] = useState(0);
  const [snapshot, setSnapshot] = useState<GetRevisionSnapshotResponse | null>(null);
  const [loadingSnapshot, setLoadingSnapshot] = useState(false);
  const [cherryPickImpact, setCherryPickImpact] = useState<CherryPickImpact | null>(null);
  const [simulatingCherryPick, setSimulatingCherryPick] = useState(false);
  const [executingCherryPick, setExecutingCherryPick] = useState(false);
  const [restoreUnavailable, setRestoreUnavailable] = useState(false);

  const snapshotAbortRef = useRef<AbortController | null>(null);
  const snapshotSeqRef = useRef(0);
  const simAbortRef = useRef<AbortController | null>(null);
  const simSeqRef = useRef(0);
  const rollbackSeqRef = useRef(0);
  const execSeqRef = useRef(0);

  const orderedTimeline = useMemo(
    () => [...activities].reverse(),
    [activities]
  );

  const selectedTimelineEntry = orderedTimeline[sliderIndex] ?? null;
  const selectedRevId = selectedTimelineEntry?.revisionId ?? "";

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      if (!selectedActivityId && activities.length > 0) {
        setSelectedActivityId(activities[0].id);
      }
      if (orderedTimeline.length > 0) {
        const defaultIdx = Math.max(0, orderedTimeline.length - 1);
        setSliderIndex(defaultIdx);
      }
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open, activities, selectedActivityId, orderedTimeline.length]);

  useEffect(() => {
    setRestoreUnavailable(false);
    rollbackSeqRef.current += 1;
    execSeqRef.current += 1;
    setSimulating(false);
    setRollingBack(false);
    setExecutingCherryPick(false);
    setImpact(null);
    setCherryPickImpact(null);
    setError(null);
    setSelectedActivityId(null);
  }, [activeTenant]);

  useEffect(() => {
    setRestoreUnavailable(false);
  }, [open]);

  useEffect(() => {
    snapshotAbortRef.current?.abort();
    simAbortRef.current?.abort();
    const reqSeq = ++snapshotSeqRef.current;
    simSeqRef.current++;
    setCherryPickImpact(null);
    setSimulatingCherryPick(false);
    setSnapshot(null);
    setError(null);

    if (!open || auditTab !== "timemachine" || !selectedRevId) {
      setLoadingSnapshot(false);
      return;
    }

    const controller = new AbortController();
    snapshotAbortRef.current = controller;
    setLoadingSnapshot(true);

    void (async () => {
      try {
        const res = await activityClient.getRevisionSnapshot(
          {
            tenantId: activeTenant,
            revisionId: selectedRevId,
          },
          { signal: controller.signal }
        );
        if (controller.signal.aborted || reqSeq !== snapshotSeqRef.current) {
          return;
        }
        setSnapshot(res);
      } catch (err) {
        if (controller.signal.aborted || reqSeq !== snapshotSeqRef.current) {
          return;
        }
        if (isUnimplementedError(err)) {
          setRestoreUnavailable(true);
          setCherryPickImpact(null);
          setError("Time-Machine restore service is not enabled on the connected control plane.");
          return;
        }
        setError(err instanceof Error ? err.message : "Failed to load point-in-time state");
      } finally {
        if (!controller.signal.aborted && reqSeq === snapshotSeqRef.current) {
          setLoadingSnapshot(false);
        }
      }
    })();

    return () => {
      controller.abort();
      simAbortRef.current?.abort();
    };
  }, [open, auditTab, activeTenant, selectedRevId]);

  const selectedActivity: ActivityEvent | undefined =
    activities.find((a) => a.id === selectedActivityId) ?? activities[0];

  const handleSimulate = async (activityId: string) => {
    const requestTenant = activeTenant;
    const reqSeq = ++rollbackSeqRef.current;
    setSelectedActivityId(activityId);
    setSimulating(true);
    setError(null);
    setImpact(null);
    try {
      const res = await activityClient.simulateRollback({
        tenantId: requestTenant,
        activityId,
      });
      if (
        useClusterStore.getState().activeTenant !== requestTenant ||
        reqSeq !== rollbackSeqRef.current
      ) {
        return;
      }
      setImpact(res.impact ?? null);
    } catch (err) {
      if (
        useClusterStore.getState().activeTenant !== requestTenant ||
        reqSeq !== rollbackSeqRef.current
      ) {
        return;
      }
      setError(err instanceof Error ? err.message : "Rollback simulation failed");
    } finally {
      if (reqSeq === rollbackSeqRef.current) {
        setSimulating(false);
      }
    }
  };

  const handleExecuteRollback = async (activityId: string) => {
    const requestTenant = activeTenant;
    const reqSeq = ++rollbackSeqRef.current;
    setRollingBack(true);
    setError(null);
    try {
      const res = await activityClient.executeRollback({
        tenantId: requestTenant,
        activityId,
      });
      if (
        useClusterStore.getState().activeTenant !== requestTenant ||
        reqSeq !== rollbackSeqRef.current
      ) {
        return;
      }
      applyMutationReceipt(
        res.revision ? { revision: res.revision, activityId: res.rollbackEvent?.id ?? "" } as never : undefined,
        res.rollbackEvent,
        requestTenant
      );
      setImpact(null);
      await refreshAll();
    } catch (err) {
      if (
        useClusterStore.getState().activeTenant !== requestTenant ||
        reqSeq !== rollbackSeqRef.current
      ) {
        return;
      }
      setError(err instanceof Error ? err.message : "Rollback execution failed");
    } finally {
      if (reqSeq === rollbackSeqRef.current) {
        setRollingBack(false);
      }
    }
  };

  const handleSimulateCherryPick = async (resourceKind: string, targetName: string) => {
    if (restoreUnavailable || !selectedRevId || !snapshot || snapshot.revisionId !== selectedRevId) return;
    simAbortRef.current?.abort();
    const controller = new AbortController();
    simAbortRef.current = controller;
    const reqSeq = ++simSeqRef.current;
    const reqRev = selectedRevId;
    setSimulatingCherryPick(true);
    setError(null);
    setCherryPickImpact(null);
    try {
      const res = await timeMachineClient.simulateCherryPickRestore(
        {
          tenantId: activeTenant,
          sourceRevisionId: reqRev,
          resourceKind,
          targetName,
        },
        { signal: controller.signal }
      );
      if (controller.signal.aborted || reqSeq !== simSeqRef.current) {
        return;
      }
      setCherryPickImpact(res.impact ?? null);
    } catch (err) {
      if (controller.signal.aborted || reqSeq !== simSeqRef.current) {
        return;
      }
      if (isUnimplementedError(err)) {
        setRestoreUnavailable(true);
        setCherryPickImpact(null);
        setError("Time-Machine restore service is not enabled on the connected control plane.");
        return;
      }
      setError(err instanceof Error ? err.message : "Restore simulation failed");
    } finally {
      if (!controller.signal.aborted && reqSeq === simSeqRef.current) {
        setSimulatingCherryPick(false);
      }
    }
  };

  const restoreReady =
    !restoreUnavailable &&
    Boolean(selectedRevId) &&
    Boolean(snapshot && snapshot.revisionId === selectedRevId) &&
    Boolean(
      cherryPickImpact &&
        cherryPickImpact.safeDryRunPassed &&
        cherryPickImpact.sourceRevisionId === selectedRevId
    ) &&
    !loadingSnapshot &&
    !simulatingCherryPick &&
    !executingCherryPick;

  const handleExecuteCherryPick = async () => {
    if (!restoreReady || !cherryPickImpact) return;
    const requestTenant = activeTenant;
    const reqSeq = ++execSeqRef.current;
    setExecutingCherryPick(true);
    setError(null);
    try {
      const res = await timeMachineClient.executeCherryPickRestore({
        tenantId: requestTenant,
        sourceRevisionId: cherryPickImpact.sourceRevisionId,
        expectedHeadRevisionId: cherryPickImpact.headRevisionId,
        resourceKind: cherryPickImpact.resourceKind,
        targetName: cherryPickImpact.targetName,
      });
      if (
        useClusterStore.getState().activeTenant !== requestTenant ||
        reqSeq !== execSeqRef.current
      ) {
        return;
      }
      applyMutationReceipt(res.receipt, res.restoreEvent, requestTenant);
      setCherryPickImpact(null);
      await refreshAll();
    } catch (err) {
      if (
        useClusterStore.getState().activeTenant !== requestTenant ||
        reqSeq !== execSeqRef.current
      ) {
        return;
      }
      if (isUnimplementedError(err)) {
        setRestoreUnavailable(true);
        setCherryPickImpact(null);
        setError("Time-Machine restore service is not enabled on the connected control plane.");
        return;
      }
      setError(err instanceof Error ? err.message : "Resource restore failed");
    } finally {
      if (reqSeq === execSeqRef.current) {
        setExecutingCherryPick(false);
      }
    }
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onClose={() => {
        if (dialogRef.current) dialogRef.current.returnValue = "";
        setOpen(false);
        setImpact(null);
        setError(null);
      }}
      className="w-[1040px] max-w-[95vw]"
    >
      <div className="flex max-h-[85vh] flex-col">
        <div className="flex h-11 shrink-0 items-center justify-between border-b border-[#27272a] bg-[#1f1f23] px-4">
          <div className="flex items-center gap-3">
            <h1 id={titleId} className="text-[13px] font-semibold text-[#fafafa]">
              Audit History & Rollback
            </h1>
            <div
              role="tablist"
              aria-label="Audit View Mode"
              className="inline-flex rounded-[4px] border border-[#27272a] bg-[#09090b] p-0.5"
            >
              <button
                type="button"
                role="tab"
                aria-selected={auditTab === "log"}
                data-testid="audit-tab-log"
                onClick={() => setAuditTab("log")}
                className={`rounded-[4px] px-2 py-0.5 text-[11px] font-medium ${
                  auditTab === "log"
                    ? "bg-[#8b5cf6] text-[#fafafa]"
                    : "text-[#a1a1aa] hover:text-[#fafafa]"
                }`}
              >
                Activity Log
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={auditTab === "timemachine"}
                data-testid="audit-tab-timemachine"
                onClick={() => setAuditTab("timemachine")}
                className={`inline-flex items-center gap-1 rounded-[4px] px-2 py-0.5 text-[11px] font-medium ${
                  auditTab === "timemachine"
                    ? "bg-[#8b5cf6] text-[#fafafa]"
                    : "text-[#a1a1aa] hover:text-[#fafafa]"
                }`}
              >
                <Clock className="h-3 w-3" />
                <span>Visual Time-Machine</span>
              </button>
            </div>
            <span className="mono-telemetry rounded-[4px] border border-[#27272a] bg-[#09090b] px-2 py-0.5 text-[11px] text-[#a78bfa]">
              {activeTenant}
            </span>
          </div>
          <form method="dialog">
            <button
              type="submit"
              value="close"
              autoFocus
              aria-label="Close Audit History"
              className="rounded-[4px] border border-[#27272a] bg-[#09090b] p-1 text-[#a1a1aa] hover:border-[#3f3f46] hover:text-[#fafafa]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </form>
        </div>

        {auditTab === "timemachine" ? (
          <div
            data-testid="timemachine-panel"
            className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4"
          >
            <div className="rounded-[4px] border border-[#27272a] bg-[#09090b] p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-[11px] font-medium uppercase tracking-wider text-[#a1a1aa]">
                    Point-in-Time Scrubber
                  </div>
                  {orderedTimeline[sliderIndex] ? (
                    <div className="mt-0.5 text-[12px] font-medium text-[#fafafa]">
                      #{shortRev(orderedTimeline[sliderIndex].revisionId)} ·{" "}
                      {orderedTimeline[sliderIndex].title} (
                      {orderedTimeline[sliderIndex].actor})
                    </div>
                  ) : null}
                </div>
                <span className="mono-telemetry text-[11px] text-[#a78bfa]">
                  Checkpoint {sliderIndex + 1} / {Math.max(orderedTimeline.length, 1)}
                </span>
              </div>
              <input
                type="range"
                aria-label="Timeline Revision Slider"
                data-testid="timemachine-slider"
                min={0}
                max={Math.max(0, orderedTimeline.length - 1)}
                value={sliderIndex}
                onChange={(e) => {
                  const next = Number.parseInt(e.target.value, 10) || 0;
                  setSliderIndex(next);
                }}
                className="mt-3 w-full accent-[#8b5cf6]"
              />
            </div>

            {restoreUnavailable ? (
              <div
                data-testid="timemachine-unavailable-banner"
                className="rounded-[4px] border border-[#fbbf24]/40 bg-[#fbbf24]/10 px-3 py-2 text-[11px] text-[#fbbf24]"
              >
                Single-resource Time-Machine restore is unavailable on the current backend deployment.
              </div>
            ) : null}

            {error ? (
              <div className="rounded-[4px] border border-[#f43f5e]/40 bg-[#f43f5e]/10 px-3 py-2 text-[11px] text-[#f43f5e]">
                {error}
              </div>
            ) : null}

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1.35fr_1fr]">
              <div className="space-y-2">
                <div className="text-[11px] font-medium uppercase tracking-wider text-[#a1a1aa]">
                  Resources at Checkpoint ({snapshot?.resources.length ?? 0})
                </div>
                {loadingSnapshot ? (
                  <div className="rounded-[4px] border border-[#27272a] bg-[#09090b] py-8 text-center text-[12px] text-[#fbbf24]">
                    Loading point-in-time topology...
                  </div>
                ) : !snapshot || snapshot.resources.length === 0 ? (
                  <div className="rounded-[4px] border border-[#27272a] bg-[#09090b] py-8 text-center text-[12px] text-[#71717a]">
                    No managed resources captured at this checkpoint.
                  </div>
                ) : (
                  snapshot.resources.map((entry) => {
                    const diffMeta = diffBadgeMeta(entry.diffVsHead);
                    return (
                      <div
                        key={`${entry.kind}-${entry.id}`}
                        data-testid={`snapshot-resource-${entry.name}`}
                        className="rounded-[4px] border border-[#27272a] bg-[#09090b] p-3"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="mono-telemetry rounded-[4px] border border-[#27272a] bg-[#18181b] px-1.5 py-0.5 text-[10px] text-[#a78bfa]">
                              {entry.kind}
                            </span>
                            <span className="text-[12px] font-semibold text-[#fafafa]">
                              {entry.name}
                            </span>
                            <span
                              className="mono-telemetry rounded-[4px] border px-1.5 py-0.5 text-[10px]"
                              style={{
                                color: diffMeta.color,
                                backgroundColor: diffMeta.bg,
                                borderColor: diffMeta.border,
                              }}
                            >
                              {diffMeta.label}
                            </span>
                          </div>
                          {entry.diffVsHead !== SnapshotDiffState.UNCHANGED ? (
                            <button
                              type="button"
                              data-testid={`cherrypick-sim-${entry.name}`}
                              disabled={simulatingCherryPick || restoreUnavailable}
                              onClick={() =>
                                void handleSimulateCherryPick(entry.kind, entry.name)
                              }
                              className="rounded-[4px] border border-[#8b5cf6] bg-[#8b5cf6]/15 px-2 py-0.5 text-[11px] font-medium text-[#fafafa] hover:bg-[#8b5cf6]"
                            >
                              Preview Restore
                            </button>
                          ) : null}
                        </div>
                        <div className="mt-1 text-[11px] text-[#a1a1aa]">{entry.summary}</div>
                        {entry.deltasVsHead.length > 0 ? (
                          <div className="mt-2 space-y-1 border-t border-[#27272a] pt-1.5">
                            {entry.deltasVsHead.map((d) => (
                              <div
                                key={d.field}
                                className="mono-telemetry flex items-center justify-between text-[11px]"
                              >
                                <span className="text-[#a1a1aa]">{d.field}</span>
                                <span>
                                  <span className="text-[#f43f5e]">
                                    {d.beforeValue || "∅"}
                                  </span>{" "}
                                  <span className="text-[#71717a]">→</span>{" "}
                                  <span className="text-[#38bdf8]">
                                    {d.afterValue || "∅"}
                                  </span>
                                </span>
                              </div>
                            ))}
                          </div>
                        ) : null}
                      </div>
                    );
                  })
                )}
              </div>

              <div
                data-testid="cherrypick-impact-panel"
                className="flex flex-col gap-3 rounded-[4px] border border-[#27272a] bg-[#09090b] p-3"
              >
                <div className="flex items-center gap-2 border-b border-[#27272a] pb-2">
                  <Sparkles className="h-3.5 w-3.5 text-[#a78bfa]" />
                  <span className="text-[11px] font-medium uppercase tracking-wider text-[#a1a1aa]">
                    Single-Resource Restore Plan
                  </span>
                </div>

                {cherryPickImpact ? (
                  <>
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-semibold text-[#fafafa]">
                        {cherryPickImpact.targetName}
                      </span>
                      <span
                        className="mono-telemetry"
                        style={{
                          color: cherryPickImpact.safeDryRunPassed
                            ? "#38bdf8"
                            : "#f43f5e",
                        }}
                      >
                        {cherryPickImpact.safeDryRunPassed
                          ? "Safe Dry-Run Passed"
                          : cherryPickImpact.conflictCode || "Blocked"}
                      </span>
                    </div>

                    {cherryPickImpact.deltas.length > 0 ? (
                      <div className="space-y-1 rounded-[4px] border border-[#27272a] bg-[#18181b] p-2">
                        {cherryPickImpact.deltas.map((d) => (
                          <div
                            key={d.field}
                            className="mono-telemetry flex items-center justify-between text-[11px]"
                          >
                            <span className="text-[#a1a1aa]">{d.field}</span>
                            <span>
                              <span className="text-[#f43f5e]">
                                {d.beforeValue || "∅"}
                              </span>{" "}
                              <span className="text-[#71717a]">→</span>{" "}
                              <span className="text-[#38bdf8]">
                                {d.afterValue || "∅"}
                              </span>
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : null}

                    {cherryPickImpact.effects.length > 0 ? (
                      <ul className="list-disc space-y-1 pl-4 text-[11px] text-[#a1a1aa]">
                        {cherryPickImpact.effects.map((eff) => (
                          <li key={eff}>{eff}</li>
                        ))}
                      </ul>
                    ) : null}

                    {cherryPickImpact.blockerReason ? (
                      <div className="rounded-[4px] border border-[#f43f5e]/40 bg-[#f43f5e]/10 px-2.5 py-2 text-[11px] text-[#f43f5e]">
                        {cherryPickImpact.blockerReason}
                      </div>
                    ) : null}

                    <button
                      type="button"
                      data-testid="cherrypick-exec-btn"
                      disabled={!restoreReady}
                      onClick={() => void handleExecuteCherryPick()}
                      className="mt-auto flex h-8 w-full items-center justify-center gap-1.5 rounded-[4px] bg-[#8b5cf6] px-3 text-[12px] font-medium text-[#fafafa] hover:bg-[#a78bfa] disabled:opacity-40"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>
                        {executingCherryPick
                          ? "Restoring Resource..."
                          : "Restore Resource Only"}
                      </span>
                    </button>
                  </>
                ) : (
                  <div className="py-10 text-center text-[12px] text-[#71717a]">
                    Scrub to any earlier checkpoint and select Preview Restore on a modified resource.
                  </div>
                )}
              </div>
            </div>
          </div>
        ) : (
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-y-auto p-4 lg:grid-cols-[1.25fr_1fr]">
          <div className="flex min-h-0 flex-col gap-2">
            <div
              tabIndex={0}
              role="region"
              aria-labelledby={tableHeadingId}
              className="table-region max-h-[58vh]"
            >
              <h2 id={tableHeadingId} className="sr-only">
                Audit Log Table
              </h2>
              <table className="ark-table">
                <thead>
                  <tr>
                    <th scope="col">Rev #</th>
                    <th scope="col">Time</th>
                    <th scope="col">Actor & IP</th>
                    <th scope="col">Action Summary</th>
                    <th scope="col">Status</th>
                    <th scope="col">Details</th>
                    <th scope="col">Rollback</th>
                  </tr>
                </thead>
                <tbody>
                  {activities.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-6 text-center text-[#71717a]">
                        No activity events recorded for {activeTenant}.
                      </td>
                    </tr>
                  ) : (
                    activities.map((ev) => {
                      const status = activityStatusMeta(ev.status);
                      const isSelected = selectedActivity?.id === ev.id;
                      return (
                        <tr
                          key={ev.id}
                          onClick={() => {
                            setSelectedActivityId(ev.id);
                            setImpact(null);
                          }}
                          className={`cursor-pointer ${
                            isSelected ? "bg-[#1f1f23]" : "hover:bg-[#1f1f23]/60"
                          }`}
                        >
                          <td className="mono-telemetry text-[#a78bfa]" title={ev.revisionId}>
                            #{shortRev(ev.revisionId)}
                          </td>
                          <td className="mono-telemetry text-[#a1a1aa]">
                            {formatTimestamp(ev.occurredAt)}
                          </td>
                          <td className="mono-telemetry text-[#fafafa]">
                            {ev.actor} ({ev.sourceIp || "local"})
                          </td>
                          <td className="font-medium text-[#fafafa]">{ev.title}</td>
                          <td>
                            <span
                              className="inline-flex items-center gap-1 rounded-[4px] border px-1.5 py-0.5 text-[10px]"
                              style={{
                                color: status.color,
                                backgroundColor: status.bg,
                                borderColor: status.border,
                              }}
                            >
                              {status.label}
                            </span>
                          </td>
                          <td>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleSimulate(ev.id);
                              }}
                              className="rounded-[4px] border border-[#27272a] bg-[#09090b] px-2 py-0.5 text-[11px] text-[#fafafa] hover:border-[#3f3f46]"
                            >
                              Inspect
                            </button>
                          </td>
                          <td>
                            <button
                              type="button"
                              disabled={rollingBack}
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleSimulate(ev.id);
                              }}
                              className="inline-flex items-center gap-1 rounded-[4px] border border-[#f43f5e]/40 bg-[#f43f5e]/10 px-2 py-0.5 text-[11px] text-[#f43f5e] hover:bg-[#f43f5e]/20"
                            >
                              <RotateCcw className="h-3 w-3" />
                              Preview
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="flex flex-col gap-3 rounded-[4px] border border-[#27272a] bg-[#09090b] p-3">
            {selectedActivity ? (
              <>
                <div className="flex items-start justify-between border-b border-[#27272a] pb-2">
                  <div>
                    <div className="mono-telemetry text-[11px] text-[#a78bfa]" title={selectedActivity.revisionId}>
                      Revision #{shortRev(selectedActivity.revisionId)}
                    </div>
                    <div className="text-[13px] font-semibold text-[#fafafa]">
                      {selectedActivity.title}
                    </div>
                    <div className="mono-telemetry text-[11px] text-[#71717a]">
                      {selectedActivity.actor} · {selectedActivity.sourceIp || "control-plane"} ·{" "}
                      {formatTimestamp(selectedActivity.occurredAt)}
                    </div>
                  </div>
                  {selectedActivity.timing ? (
                    <span className="mono-telemetry rounded-[4px] border border-[#27272a] bg-[#18181b] px-2 py-0.5 text-[10px] text-[#38bdf8]">
                      {selectedActivity.timing.preflightUs}µs / {selectedActivity.timing.dryRunMs}ms
                    </span>
                  ) : null}
                </div>

                {selectedActivity.failureReason ? (
                  <div className="rounded-[4px] border border-[#f43f5e]/40 bg-[#f43f5e]/10 px-2.5 py-2 text-[11px] text-[#f43f5e]">
                    {selectedActivity.failureReason}
                  </div>
                ) : null}

                <div>
                  <div className="mb-1.5 text-[11px] font-medium uppercase tracking-wider text-[#a1a1aa]">
                    Applied Changes
                  </div>
                  <ul className="space-y-2">
                    {selectedActivity.actions.map((item, idx) => {
                      const badge = actionBadgeColors(item.actionType);
                      return (
                        <li
                          key={`${item.targetName}-${idx}`}
                          className="rounded-[4px] border border-[#27272a] bg-[#18181b] p-2.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span
                              className="mono-telemetry rounded-[4px] border px-1.5 py-0.5 text-[10px] font-medium"
                              style={{
                                color: badge.color,
                                backgroundColor: badge.bg,
                                borderColor: badge.border,
                              }}
                            >
                              {item.badgeLabel || item.targetKind}
                            </span>
                            <span className="mono-telemetry text-[11px] text-[#fafafa]">
                              {item.targetName}
                            </span>
                          </div>
                          <div className="mt-1 text-[12px] text-[#fafafa]">
                            {item.summary}
                          </div>
                          {item.deltas.length > 0 ? (
                            <div className="mt-2 space-y-1 border-t border-[#27272a] pt-1.5">
                              {item.deltas.map((delta) => (
                                <div
                                  key={delta.field}
                                  className="mono-telemetry flex items-center justify-between text-[11px]"
                                >
                                  <span className="text-[#a1a1aa]">{delta.field}</span>
                                  <span>
                                    <span className="text-[#f43f5e]">
                                      {delta.beforeValue || "∅"}
                                    </span>{" "}
                                    <span className="text-[#71717a]">→</span>{" "}
                                    <span className="text-[#38bdf8]">
                                      {delta.afterValue || "∅"}
                                    </span>
                                  </span>
                                </div>
                              ))}
                            </div>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                </div>

                <div className="mt-auto border-t border-[#27272a] pt-3">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-[11px] font-medium uppercase tracking-wider text-[#a1a1aa]">
                      Rollback Impact Preview
                    </span>
                    <button
                      type="button"
                      disabled={simulating}
                      onClick={() => void handleSimulate(selectedActivity.id)}
                      className="rounded-[4px] border border-[#27272a] bg-[#18181b] px-2 py-0.5 text-[11px] text-[#fafafa] hover:border-[#3f3f46]"
                    >
                      {simulating ? "Simulating..." : "Simulate Rollback"}
                    </button>
                  </div>

                  {error ? (
                    <div className="mb-2 rounded-[4px] border border-[#f43f5e]/40 bg-[#f43f5e]/10 px-2.5 py-1.5 text-[11px] text-[#f43f5e]">
                      {error}
                    </div>
                  ) : null}

                  {impact ? (
                    <div className="space-y-2 rounded-[4px] border border-[#27272a] bg-[#18181b] p-2.5 text-[11px]">
                      <div className="flex items-center justify-between">
                        <span className="mono-telemetry text-[#a1a1aa]" title={impact.targetRevisionId}>
                          Target Rev #{shortRev(impact.targetRevisionId)}
                        </span>
                        <span
                          className="mono-telemetry"
                          style={{
                            color: impact.safeDryRunPassed ? "#38bdf8" : "#f43f5e",
                          }}
                        >
                          {impact.safeDryRunPassed ? "Dry-Run Passed" : "Blocked"}
                        </span>
                      </div>
                      {impact.teardownEffects.length > 0 ? (
                        <div>
                          <div className="text-[#f43f5e]">Teardown Effects:</div>
                          <ul className="mono-telemetry mt-0.5 list-disc pl-4 text-[#fafafa]">
                            {impact.teardownEffects.map((e) => (
                              <li key={e}>{e}</li>
                            ))}
                          </ul>
                        </div>
                      ) : null}
                      {impact.restoreEffects.length > 0 ? (
                        <div>
                          <div className="text-[#38bdf8]">Restore Effects:</div>
                          <ul className="mono-telemetry mt-0.5 list-disc pl-4 text-[#fafafa]">
                            {impact.restoreEffects.map((e) => (
                              <li key={e}>{e}</li>
                            ))}
                          </ul>
                        </div>
                      ) : null}
                      {impact.blockerReason ? (
                        <div className="text-[#f43f5e]">{impact.blockerReason}</div>
                      ) : null}

                      <button
                        type="button"
                        disabled={rollingBack || !impact.safeDryRunPassed}
                        title={selectedActivity.revisionId}
                        onClick={() => void handleExecuteRollback(selectedActivity.id)}
                        className="mt-2 flex h-8 w-full items-center justify-center gap-1.5 rounded-[4px] bg-[#f43f5e] px-3 text-[12px] font-medium text-[#fafafa] hover:opacity-90 disabled:opacity-40"
                      >
                        <RotateCcw className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">
                          {rollingBack
                            ? "Executing Rollback..."
                            : `Rollback Before #${shortRev(selectedActivity.revisionId)}`}
                        </span>
                      </button>
                    </div>
                  ) : (
                    <div className="text-[11px] text-[#71717a]">
                      Run Simulate Rollback to inspect teardown and restore impact.
                    </div>
                  )}
                </div>
              </>
            ) : (
              <div className="py-12 text-center text-[12px] text-[#71717a]">
                Select an audit revision to inspect semantic actions.
              </div>
            )}
          </div>
        </div>
        )}
      </div>
    </dialog>
  );
}
