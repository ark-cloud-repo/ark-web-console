import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Check, Layers, ShieldAlert, Sparkles, Trash2, X } from "lucide-react";
import { DecisionEngineSource, TransactionMode } from "@ark/proto/ark/v1/transaction_pb";
import { useClusterStore } from "../store/clusterStore";
import { useTransactionStore } from "../store/transactionStore";
import { operationActionLabel, resourceKindLabel } from "../utils/format";

export function DraftCartDrawer() {
  const activeTenant = useClusterStore((s) => s.activeTenant);
  const refreshAll = useClusterStore((s) => s.refreshAll);
  const applyMutationReceipt = useClusterStore((s) => s.applyMutationReceipt);

  const cartOpen = useTransactionStore((s) => s.cartOpen);
  const setCartOpen = useTransactionStore((s) => s.setCartOpen);
  const draftEntries = useTransactionStore((s) => s.draftEntries);
  const draftQueue = useTransactionStore((s) => s.draftQueue);
  const cartVersion = useTransactionStore((s) => s.cartVersion);
  const validatedCartVersion = useTransactionStore((s) => s.validatedCartVersion);
  const validatedTenantId = useTransactionStore((s) => s.validatedTenantId);
  const draftComment = useTransactionStore((s) => s.draftComment);
  const setDraftComment = useTransactionStore((s) => s.setDraftComment);
  const removeFromDraft = useTransactionStore((s) => s.removeFromDraft);
  const clearDraft = useTransactionStore((s) => s.clearDraft);
  const validateOperations = useTransactionStore((s) => s.validateOperations);
  const commitTransaction = useTransactionStore((s) => s.commitTransaction);
  const validating = useTransactionStore((s) => s.validating);
  const committing = useTransactionStore((s) => s.committing);
  const lastValidation = useTransactionStore((s) => s.lastValidation);
  const expectedHeadRevisionId = useTransactionStore((s) => s.expectedHeadRevisionId);
  const executionOrderIds = useTransactionStore((s) => s.executionOrderIds);
  const activeGhostDraft = useTransactionStore((s) => s.activeGhostDraft);
  const setGhostConfirmed = useTransactionStore((s) => s.setGhostConfirmed);
  const storeError = useTransactionStore((s) => s.lastError);

  const headingId = useId();
  const actionSeqRef = useRef(0);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    actionSeqRef.current += 1;
    setSubmitError(null);
  }, [activeTenant]);

  const orderedEntries = useMemo(() => {
    if (executionOrderIds.length === 0) return draftEntries;
    const rank = new Map<string, number>();
    executionOrderIds.forEach((id, idx) => rank.set(id, idx));
    return [...draftEntries].sort((a, b) => {
      const ra = rank.get(a.operation.operationId) ?? Number.MAX_SAFE_INTEGER;
      const rb = rank.get(b.operation.operationId) ?? Number.MAX_SAFE_INTEGER;
      return ra - rb;
    });
  }, [draftEntries, executionOrderIds]);

  if (!cartOpen) return null;

  const hasCrossTenantOp = draftQueue.some((op) => {
    const opTenant = op.tenantId?.trim();
    return Boolean(opTenant && opTenant !== activeTenant);
  });
  const hasGhostOrigin =
    Boolean(activeGhostDraft) || draftQueue.some((op) => Boolean(op.sourceGhostDraftId));
  const validationCurrent =
    !hasCrossTenantOp &&
    Boolean(lastValidation?.valid) &&
    validatedCartVersion === cartVersion &&
    Boolean(expectedHeadRevisionId) &&
    validatedTenantId === activeTenant;
  const ghostReady =
    !hasGhostOrigin ||
    Boolean(
      activeGhostDraft?.ghostDraftId &&
        !activeGhostDraft.needsRevalidation &&
        activeGhostDraft.ghostConfirmed
    );

  const handleValidate = async () => {
    if (draftQueue.length === 0) return;
    const requestTenant = activeTenant;
    const reqSeq = ++actionSeqRef.current;
    if (hasCrossTenantOp) {
      setSubmitError(`Draft Cart contains operations from another tenant (expected ${requestTenant}).`);
      return;
    }
    setSubmitError(null);
    try {
      await validateOperations(
        draftQueue,
        draftComment.trim() || `Staged batch (${draftQueue.length} ops)`,
        TransactionMode.STAGED,
        requestTenant
      );
    } catch (err) {
      if (
        useClusterStore.getState().activeTenant !== requestTenant ||
        reqSeq !== actionSeqRef.current
      ) {
        return;
      }
      setSubmitError(err instanceof Error ? err.message : "Batch validation failed");
    }
  };

  const handleCommit = async () => {
    if (draftQueue.length === 0) return;
    const requestTenant = activeTenant;
    const reqSeq = ++actionSeqRef.current;
    if (hasCrossTenantOp) {
      setSubmitError(`Cross-tenant commit blocked: operations do not match active tenant ${requestTenant}.`);
      return;
    }
    if (!validationCurrent) {
      setSubmitError("Run Validate Draft on the current batch before committing.");
      return;
    }
    if (!ghostReady) {
      setSubmitError(
        activeGhostDraft?.needsRevalidation
          ? "Re-run Validate Draft and confirm the modified Ghost Blueprint before committing."
          : "Confirm the AI Ghost Blueprint lock before committing."
      );
      return;
    }
    setSubmitError(null);
    const entriesToCommit = draftEntries;
    const opsToCommit = entriesToCommit.map((entry) => entry.operation);
    const submittedLocalIds = entriesToCommit.map((entry) => entry.localId);
    try {
      const res = await commitTransaction(
        opsToCommit,
        draftComment.trim() || `Commit staged batch (${opsToCommit.length} ops)`,
        {
          mode: TransactionMode.STAGED,
          tenantId: requestTenant,
          expectedHeadRevisionId,
          ghostDraftId: activeGhostDraft?.ghostDraftId ?? "",
          ghostConfirmed: Boolean(activeGhostDraft?.ghostConfirmed),
          fromDraftQueue: true,
          submittedLocalIds,
        }
      );
      if (
        useClusterStore.getState().activeTenant !== requestTenant ||
        reqSeq !== actionSeqRef.current
      ) {
        return;
      }
      applyMutationReceipt(res.receipt, res.activity, requestTenant);
      await refreshAll();
    } catch (err) {
      if (
        useClusterStore.getState().activeTenant !== requestTenant ||
        reqSeq !== actionSeqRef.current
      ) {
        return;
      }
      setSubmitError(err instanceof Error ? err.message : "Batch commit failed");
    }
  };

  const displayError = submitError || storeError;

  const commitDisabled =
    committing ||
    validating ||
    draftQueue.length === 0 ||
    hasCrossTenantOp ||
    !validationCurrent ||
    !ghostReady;

  return (
    <div
      data-testid="draft-cart-drawer"
      role="region"
      aria-labelledby={headingId}
      className="fixed inset-y-[36px] right-0 z-40 flex w-[460px] flex-col border-l border-[#27272a] bg-[#18181b]"
    >
      <div className="flex items-center justify-between border-b border-[#27272a] bg-[#1f1f23] px-4 py-3">
        <div className="flex items-center gap-2">
          <Layers className="h-4 w-4 text-[#a78bfa]" />
          <div>
            <h2 id={headingId} className="text-[13px] font-semibold text-[#fafafa]">
              Staged Draft Cart ({draftQueue.length})
            </h2>
            <p className="mono-telemetry text-[11px] text-[#71717a]">
              tenant: {activeTenant} · atomic topological batch
            </p>
          </div>
        </div>
        <button
          type="button"
          aria-label="Close Draft Cart"
          onClick={() => setCartOpen(false)}
          className="rounded-[4px] border border-[#27272a] bg-[#09090b] p-1 text-[#a1a1aa] hover:border-[#3f3f46] hover:text-[#fafafa]"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="flex flex-1 flex-col gap-3 overflow-y-auto p-4">
        {activeGhostDraft ? (
          <div
            data-testid="ghost-safety-card"
            className="rounded-[4px] border border-dashed border-[#e879f9] bg-[#e879f9]/10 p-3 text-[12px]"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-semibold text-[#e879f9]">
                <Sparkles className="h-3.5 w-3.5" />
                <span>
                  {activeGhostDraft.engineSource === DecisionEngineSource.GEMINI
                    ? "Gemini Decision"
                    : "Deterministic Fallback"}
                </span>
              </span>
              <span className="mono-telemetry rounded-[4px] border border-[#e879f9]/40 bg-[#09090b] px-1.5 py-0.5 text-[10px] text-[#e879f9]">
                STAGED ONLY · NO AUTO-COMMIT
              </span>
            </div>
            <div className="mono-telemetry mt-1 text-[11px] text-[#a1a1aa]">
              model: {activeGhostDraft.modelId || "deterministic-v1"} · draft:{" "}
              {activeGhostDraft.ghostDraftId.slice(0, 14)}
            </div>
            <p className="mt-1.5 text-[12px] text-[#fafafa]">
              {activeGhostDraft.decisionSummary}
            </p>
            {activeGhostDraft.needsRevalidation ? (
              <p
                data-testid="ghost-revalidation-banner"
                className="mono-telemetry mt-2 text-[11px] text-[#fbbf24]"
              >
                Re-run Validate Draft to approve modified Ghost Blueprint
              </p>
            ) : null}
            <label className="mt-2.5 flex cursor-pointer items-center gap-2 rounded-[4px] border border-[#27272a] bg-[#09090b] px-2.5 py-2 text-[11px] text-[#fafafa]">
              <input
                type="checkbox"
                data-testid="ghost-confirm-checkbox"
                disabled={
                  !activeGhostDraft.ghostDraftId ||
                  activeGhostDraft.needsRevalidation ||
                  !validationCurrent
                }
                checked={activeGhostDraft.ghostConfirmed}
                onChange={(e) => setGhostConfirmed(e.target.checked)}
              />
              <span>
                I inspected this AI Ghost Blueprint and approve staged deployment
              </span>
            </label>
          </div>
        ) : null}

        <div>
          <label
            htmlFor="draft-batch-comment"
            className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-[#a1a1aa]"
          >
            Change Summary
          </label>
          <input
            id="draft-batch-comment"
            type="text"
            placeholder="Provision isolated VPC, subnet, and app VM"
            value={draftComment}
            onChange={(e) => setDraftComment(e.target.value)}
            className="h-8 w-full rounded-[4px] border border-[#27272a] bg-[#09090b] px-2.5 text-[12px] text-[#fafafa] placeholder-[#71717a]"
          />
        </div>

        <div className="flex items-center justify-between text-[11px] uppercase tracking-wider text-[#a1a1aa]">
          <span>Execution Order ({orderedEntries.length})</span>
          {expectedHeadRevisionId ? (
            <span className="mono-telemetry text-[#a78bfa]">
              HeadLock #{expectedHeadRevisionId.slice(0, 7)}
            </span>
          ) : null}
        </div>

        {orderedEntries.length === 0 ? (
          <div className="rounded-[4px] border border-[#27272a] bg-[#09090b] px-3 py-8 text-center text-[12px] text-[#71717a]">
            Draft Cart is empty. Switch header mode to STAGED or compile via Jev AI.
          </div>
        ) : (
          <ul data-testid="draft-op-list" className="space-y-2">
            {orderedEntries.map((entry, index) => {
              const op = entry.operation;
              const opResult = lastValidation?.results.find(
                (r) => r.operationId === op.operationId
              );
              return (
                <li
                  key={entry.localId}
                  data-testid={`draft-op-${op.targetName}`}
                  className="rounded-[4px] border border-[#27272a] bg-[#09090b] p-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 truncate">
                      <span className="mono-telemetry rounded-[4px] border border-[#27272a] bg-[#18181b] px-1.5 py-0.5 text-[10px] text-[#a78bfa]">
                        #{index + 1}
                      </span>
                      <span className="mono-telemetry rounded-[4px] border border-[#8b5cf6]/40 bg-[#8b5cf6]/15 px-1.5 py-0.5 text-[10px] text-[#a78bfa]">
                        {operationActionLabel(op.action)} {resourceKindLabel(op.kind)}
                      </span>
                      <span className="mono-telemetry truncate text-[12px] font-medium text-[#fafafa]">
                        {op.targetName}
                      </span>
                    </div>
                    <button
                      type="button"
                      aria-label={`Remove ${op.targetName} from draft`}
                      disabled={committing}
                      onClick={() => removeFromDraft(entry.localId)}
                      className="rounded-[4px] border border-[#27272a] bg-[#18181b] p-1 text-[#a1a1aa] hover:border-[#f43f5e]/50 hover:text-[#f43f5e] disabled:opacity-40"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                  {opResult ? (
                    <div
                      className="mono-telemetry mt-1.5 text-[11px]"
                      style={{ color: opResult.passed ? "#38bdf8" : "#f43f5e" }}
                    >
                      {opResult.passed
                        ? `Stage ${opResult.stage || "dry-run"} OK`
                        : `${opResult.errorCode}: ${opResult.errorMessage}`}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}

        {lastValidation ? (
          <div
            data-testid="draft-validation-status"
            className="rounded-[4px] border border-[#27272a] bg-[#09090b] px-3 py-2 text-[11px]"
          >
            <div className="flex items-center justify-between">
              <span
                className="mono-telemetry font-medium"
                style={{ color: lastValidation.valid ? "#38bdf8" : "#f43f5e" }}
              >
                {lastValidation.valid ? "Batch Dry-Run Passed" : "Batch Conflict Detected"}
              </span>
              {lastValidation.timing ? (
                <span className="mono-telemetry text-[#a1a1aa]">
                  {lastValidation.timing.preflightUs}us / {lastValidation.timing.dryRunMs}ms
                </span>
              ) : null}
            </div>
          </div>
        ) : null}

        {displayError ? (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-[4px] border border-[#f43f5e]/50 bg-[#f43f5e]/10 px-3 py-2 text-[12px] text-[#f43f5e]"
          >
            <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{displayError}</span>
          </div>
        ) : null}
      </div>

      <div className="flex items-center justify-between gap-2 border-t border-[#27272a] bg-[#1f1f23] px-4 py-3">
        <button
          type="button"
          onClick={() => clearDraft(activeTenant)}
          disabled={draftQueue.length === 0 || committing}
          className="h-8 rounded-[4px] border border-[#27272a] bg-[#09090b] px-3 text-[12px] text-[#a1a1aa] hover:border-[#3f3f46] hover:text-[#fafafa] disabled:opacity-40"
        >
          Discard All
        </button>
        <div className="flex items-center gap-2">
          <button
            type="button"
            data-testid="draft-validate-btn"
            disabled={draftQueue.length === 0 || validating || committing || hasCrossTenantOp}
            onClick={() => void handleValidate()}
            className="h-8 rounded-[4px] border border-[#27272a] bg-[#09090b] px-3 text-[12px] text-[#fafafa] hover:border-[#8b5cf6] disabled:opacity-40"
          >
            {validating ? "Validating..." : "Validate Draft"}
          </button>
          <button
            type="button"
            data-testid="draft-commit-btn"
            disabled={commitDisabled}
            onClick={() => void handleCommit()}
            className="inline-flex h-8 items-center gap-1.5 rounded-[4px] bg-[#8b5cf6] px-3.5 text-[12px] font-medium text-[#fafafa] hover:bg-[#a78bfa] disabled:opacity-40"
          >
            <Check className="h-3.5 w-3.5" />
            <span>{committing ? "Committing..." : "Commit Staged Batch"}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
