import { useEffect, useId, useRef, useState } from "react";
import { RotateCcw, X } from "lucide-react";
import type { ActivityEvent, RollbackImpact } from "@ark/proto/ark/v1/activity_pb";
import { activityClient } from "../api/client";
import { useClusterStore } from "../store/clusterStore";
import {
  actionBadgeColors,
  activityStatusMeta,
  formatTimestamp,
  shortRev,
} from "../utils/format";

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

  const [selectedActivityId, setSelectedActivityId] = useState<string | null>(null);
  const [impact, setImpact] = useState<RollbackImpact | null>(null);
  const [simulating, setSimulating] = useState(false);
  const [rollingBack, setRollingBack] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      if (!selectedActivityId && activities.length > 0) {
        setSelectedActivityId(activities[0].id);
      }
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open, activities, selectedActivityId]);

  const selectedActivity: ActivityEvent | undefined =
    activities.find((a) => a.id === selectedActivityId) ?? activities[0];

  const handleSimulate = async (activityId: string) => {
    setSelectedActivityId(activityId);
    setSimulating(true);
    setError(null);
    setImpact(null);
    try {
      const res = await activityClient.simulateRollback({
        tenantId: activeTenant,
        activityId,
      });
      setImpact(res.impact ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Rollback simulation failed");
    } finally {
      setSimulating(false);
    }
  };

  const handleExecuteRollback = async (activityId: string) => {
    setRollingBack(true);
    setError(null);
    try {
      const res = await activityClient.executeRollback({
        tenantId: activeTenant,
        activityId,
      });
      applyMutationReceipt(
        res.revision ? { revision: res.revision, activityId: res.rollbackEvent?.id ?? "" } as never : undefined,
        res.rollbackEvent
      );
      setImpact(null);
      await refreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Rollback execution failed");
    } finally {
      setRollingBack(false);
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
          <div className="flex items-center gap-2.5">
            <h1 id={titleId} className="text-[13px] font-semibold text-[#fafafa]">
              Audit History & Rollback
            </h1>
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
                        onClick={() => void handleExecuteRollback(selectedActivity.id)}
                        className="mt-2 flex h-8 w-full items-center justify-center gap-1.5 rounded-[4px] bg-[#f43f5e] px-3 text-[12px] font-medium text-[#fafafa] hover:opacity-90 disabled:opacity-40"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>
                          {rollingBack
                            ? "Executing Rollback..."
                            : `Rollback Before #${selectedActivity.revisionId}`}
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
      </div>
    </dialog>
  );
}
