import { create, type JsonObject } from "@bufbuild/protobuf";
import { create as createStore } from "zustand";
import {
  type CommitTransactionResponse,
  type CompileIntentResponse,
  DecisionEngineSource,
  type OperationAction,
  type ResourceKind,
  type TransactionOperation,
  TransactionMode,
  TransactionOperationSchema,
  type ValidateTransactionResponse,
} from "@ark/proto/ark/v1/transaction_pb";
import { transactionClient } from "../api/client";

export interface GhostDraftContext {
  ghostDraftId: string;
  operationsDigest: string;
  headRevisionId: string;
  decisionSummary: string;
  engineSource: DecisionEngineSource;
  modelId: string;
  fallbackReason: string;
  ghostConfirmed: boolean;
  needsRevalidation: boolean;
}

export interface CommitTransactionOptions {
  mode?: TransactionMode;
  expectedHeadRevisionId?: string;
  ghostDraftId?: string;
  ghostConfirmed?: boolean;
  fromDraftQueue?: boolean;
}

export interface TransactionState {
  mode: TransactionMode;
  cartOpen: boolean;
  draftComment: string;
  draftQueue: TransactionOperation[];
  cartVersion: number;
  validatedCartVersion: number | null;
  validatedTenantId: string;
  validating: boolean;
  committing: boolean;
  lastValidation: ValidateTransactionResponse | null;
  expectedHeadRevisionId: string;
  executionOrderIds: string[];
  activeGhostDraft: GhostDraftContext | null;
  lastError: string | null;
  setMode: (mode: TransactionMode) => void;
  setCartOpen: (open: boolean) => void;
  setDraftComment: (comment: string) => void;
  addToDraft: (op: TransactionOperation) => void;
  removeFromDraft: (operationId: string) => void;
  clearDraft: () => void;
  clearValidation: () => void;
  stageGhostBlueprint: (
    resp: CompileIntentResponse,
    tenantId?: string,
    opts?: { replaceExistingGhost?: boolean }
  ) => boolean;
  getConflictingGhostDraftId: (nextGhostId: string) => string | null;
  setGhostConfirmed: (confirmed: boolean) => void;
  clearGhostDraft: () => void;
  validateSingleOperation: (
    ops: TransactionOperation[],
    comment?: string,
    modeOverride?: TransactionMode
  ) => Promise<ValidateTransactionResponse>;
  validateOperations: (
    ops: TransactionOperation[],
    comment?: string,
    modeOverride?: TransactionMode,
    tenantId?: string
  ) => Promise<ValidateTransactionResponse>;
  commitTransaction: (
    ops: TransactionOperation[],
    comment?: string,
    opts?: CommitTransactionOptions
  ) => Promise<CommitTransactionResponse>;
}

let cartValidationSeq = 0;

export function buildTransactionOperation(params: {
  operationId?: string;
  action: OperationAction;
  kind: ResourceKind;
  tenantId: string;
  targetName: string;
  spec: JsonObject;
  expectedResourceRevisionId?: string;
  partialNicRewire?: boolean;
  sourceGhostDraftId?: string;
  patchUpdate?: boolean;
}): TransactionOperation {
  return create(TransactionOperationSchema, {
    operationId: params.operationId ?? crypto.randomUUID(),
    action: params.action,
    kind: params.kind,
    tenantId: params.tenantId,
    targetName: params.targetName,
    spec: params.spec,
    expectedResourceRevisionId: params.expectedResourceRevisionId ?? "",
    partialNicRewire: params.partialNicRewire ?? false,
    sourceGhostDraftId: params.sourceGhostDraftId ?? "",
    patchUpdate: params.patchUpdate ?? false,
  });
}

export const useTransactionStore = createStore<TransactionState>((set, get) => ({
  mode: TransactionMode.IMMEDIATE,
  cartOpen: false,
  draftComment: "",
  draftQueue: [],
  cartVersion: 0,
  validatedCartVersion: null,
  validatedTenantId: "",
  validating: false,
  committing: false,
  lastValidation: null,
  expectedHeadRevisionId: "",
  executionOrderIds: [],
  activeGhostDraft: null,
  lastError: null,

  setMode: (mode) => set({ mode }),
  setCartOpen: (open) => set({ cartOpen: open }),
  setDraftComment: (comment) => set({ draftComment: comment }),

  addToDraft: (op) =>
    set((state) => ({
      draftQueue: [...state.draftQueue, op],
      cartVersion: state.cartVersion + 1,
      validatedCartVersion: null,
      validatedTenantId: "",
      expectedHeadRevisionId: "",
      executionOrderIds: [],
      activeGhostDraft: state.activeGhostDraft
        ? {
            ...state.activeGhostDraft,
            ghostConfirmed: false,
            needsRevalidation: true,
            headRevisionId: "",
          }
        : null,
      lastValidation: null,
      lastError: null,
    })),

  removeFromDraft: (operationId) =>
    set((state) => {
      const nextQueue = state.draftQueue.filter((item) => item.operationId !== operationId);
      const hasGhostOps = nextQueue.some((item) => Boolean(item.sourceGhostDraftId));
      const nextGhost =
        nextQueue.length === 0 || (state.activeGhostDraft && !hasGhostOps)
          ? null
          : state.activeGhostDraft
            ? {
                ...state.activeGhostDraft,
                ghostConfirmed: false,
                needsRevalidation: true,
                headRevisionId: "",
              }
            : null;
      return {
        draftQueue: nextQueue,
        cartVersion: state.cartVersion + 1,
        validatedCartVersion: null,
        validatedTenantId: "",
        expectedHeadRevisionId: "",
        executionOrderIds: [],
        activeGhostDraft: nextGhost,
        lastValidation: null,
        lastError: null,
      };
    }),

  clearDraft: () =>
    set((state) => ({
      draftQueue: [],
      draftComment: "",
      cartVersion: state.cartVersion + 1,
      validatedCartVersion: null,
      validatedTenantId: "",
      executionOrderIds: [],
      expectedHeadRevisionId: "",
      activeGhostDraft: null,
      lastValidation: null,
      lastError: null,
    })),

  clearValidation: () =>
    set({
      lastValidation: null,
      validatedCartVersion: null,
      validatedTenantId: "",
      expectedHeadRevisionId: "",
      lastError: null,
    }),

  getConflictingGhostDraftId: (nextGhostId) => {
    const trimmed = nextGhostId.trim();
    if (!trimmed) return null;
    const state = get();
    const existingIds = new Set<string>();
    const activeId = state.activeGhostDraft?.ghostDraftId?.trim();
    if (activeId) {
      existingIds.add(activeId);
    }
    for (const op of state.draftQueue) {
      const id = op.sourceGhostDraftId?.trim();
      if (id) {
        existingIds.add(id);
      }
    }
    for (const id of existingIds) {
      if (id !== trimmed) {
        return id;
      }
    }
    return null;
  },

  stageGhostBlueprint: (resp, tenantId = "", opts) => {
    const ghostId = resp.ghostPreview?.ghostDraftId?.trim() ?? "";
    if (!ghostId || resp.operations.length === 0 || !resp.validation?.valid) {
      set({
        lastError:
          resp.validation?.results.find((r) => !r.passed)?.errorMessage ||
          "Ghost blueprint failed dry-run validation or is missing ghost_draft_id",
      });
      return false;
    }

    const state = get();
    const conflictingId = get().getConflictingGhostDraftId(ghostId);
    if (conflictingId && !opts?.replaceExistingGhost) {
      set({
        lastError: `Draft cart already contains Ghost blueprint ${conflictingId}; replace it or keep current cart before staging ${ghostId}.`,
      });
      return false;
    }

    const baseQueue = opts?.replaceExistingGhost
      ? state.draftQueue.filter((op) => !op.sourceGhostDraftId?.trim())
      : state.draftQueue;
    const existingIds = new Set(baseQueue.map((op) => op.operationId));
    const stampedOps = resp.operations.map((op) => {
      let nextId = op.operationId || crypto.randomUUID();
      if (existingIds.has(nextId)) {
        nextId = `${nextId}-${crypto.randomUUID().slice(0, 8)}`;
      }
      existingIds.add(nextId);
      return create(TransactionOperationSchema, {
        ...op,
        operationId: nextId,
        sourceGhostDraftId: ghostId,
      });
    });

    const hadExisting = baseQueue.length > 0;
    const mergedQueue = [...baseQueue, ...stampedOps];
    const nextVersion = state.cartVersion + 1;
    const initialHead =
      resp.ghostPreview?.headRevisionId || resp.validation?.headRevisionId || "";

    set({
      mode: TransactionMode.STAGED,
      cartOpen: true,
      draftComment: state.draftComment || resp.comment || "Jev Ghost Blueprint",
      draftQueue: mergedQueue,
      cartVersion: nextVersion,
      lastValidation: hadExisting ? null : (resp.validation ?? null),
      expectedHeadRevisionId: hadExisting ? "" : initialHead,
      validatedCartVersion: hadExisting ? null : nextVersion,
      validatedTenantId: hadExisting ? "" : tenantId,
      executionOrderIds: hadExisting ? [] : (resp.validation?.executionOrderIds ?? []),
      activeGhostDraft: {
        ghostDraftId: ghostId,
        operationsDigest: resp.ghostPreview?.operationsDigest ?? "",
        headRevisionId: hadExisting ? "" : initialHead,
        decisionSummary: resp.ghostPreview?.decisionSummary ?? "",
        engineSource: resp.engineSource,
        modelId: resp.modelId,
        fallbackReason: resp.fallbackReason,
        ghostConfirmed: false,
        needsRevalidation: hadExisting,
      },
      lastError: null,
    });
    return true;
  },

  setGhostConfirmed: (confirmed) =>
    set((state) => ({
      activeGhostDraft: state.activeGhostDraft
        ? { ...state.activeGhostDraft, ghostConfirmed: confirmed }
        : null,
    })),

  clearGhostDraft: () => set({ activeGhostDraft: null }),

  validateSingleOperation: async (ops, comment = "", modeOverride) => {
    const reqMode = modeOverride ?? get().mode;
    return transactionClient.validateTransaction({
      mode: reqMode,
      comment,
      operations: ops,
      ghostDraftId: "",
    });
  },

  validateOperations: async (ops, comment = "", modeOverride, tenantId = "") => {
    const reqSeq = ++cartValidationSeq;
    const startVersion = get().cartVersion;
    const activeGhost = get().activeGhostDraft;
    set({ validating: true, lastError: null });
    const reqMode = modeOverride ?? get().mode;
    try {
      const response = await transactionClient.validateTransaction({
        mode: reqMode,
        comment,
        operations: ops,
        ghostDraftId: activeGhost?.ghostDraftId ?? "",
      });
      if (reqSeq !== cartValidationSeq || get().cartVersion !== startVersion) {
        if (reqSeq === cartValidationSeq) {
          set({ validating: false });
        }
        return response;
      }
      const nextGhost = activeGhost
        ? {
            ...activeGhost,
            ghostDraftId: response.ghostDraftId || activeGhost.ghostDraftId,
            operationsDigest: response.operationsDigest || activeGhost.operationsDigest,
            headRevisionId: response.valid ? response.headRevisionId : "",
            needsRevalidation: !response.valid,
            ghostConfirmed: false,
          }
        : null;
      const validWithHead = response.valid && Boolean(response.headRevisionId);
      set({
        validating: false,
        lastValidation: response,
        expectedHeadRevisionId: validWithHead ? response.headRevisionId : "",
        validatedCartVersion: validWithHead ? startVersion : null,
        validatedTenantId: validWithHead ? tenantId : "",
        executionOrderIds: response.executionOrderIds,
        activeGhostDraft: nextGhost,
      });
      return response;
    } catch (err) {
      const message = err instanceof Error ? err.message : "Validation request failed";
      if (reqSeq === cartValidationSeq) {
        set({ validating: false, lastError: message });
      }
      throw err;
    }
  },

  commitTransaction: async (ops, comment = "", opts) => {
    set({ committing: true, lastError: null });
    const state = get();
    const submittedIds = new Set(ops.map((op) => op.operationId));
    const reqMode = opts?.mode ?? state.mode;
    const expectedHead =
      opts?.expectedHeadRevisionId ??
      (reqMode === TransactionMode.STAGED ? state.expectedHeadRevisionId : "");
    const ghostId = opts?.ghostDraftId ?? "";
    const ghostConfirmed = opts?.ghostConfirmed ?? false;
    try {
      const response = await transactionClient.commitTransaction({
        mode: reqMode,
        comment,
        operations: ops,
        expectedHeadRevisionId: expectedHead,
        ghostDraftId: ghostId,
        ghostConfirmed,
      });
      if (opts?.fromDraftQueue) {
        set((cur) => {
          const remaining = cur.draftQueue.filter((op) => !submittedIds.has(op.operationId));
          if (remaining.length === 0) {
            return {
              committing: false,
              draftQueue: [],
              draftComment: "",
              cartVersion: cur.cartVersion + 1,
              validatedCartVersion: null,
              validatedTenantId: "",
              executionOrderIds: [],
              expectedHeadRevisionId: "",
              activeGhostDraft: null,
              lastValidation: null,
              cartOpen: false,
            };
          }
          const activeId = cur.activeGhostDraft?.ghostDraftId?.trim() ?? "";
          const keepsGhost =
            Boolean(activeId) &&
            remaining.some((op) => op.sourceGhostDraftId?.trim() === activeId);
          return {
            committing: false,
            draftQueue: remaining,
            cartVersion: cur.cartVersion + 1,
            validatedCartVersion: null,
            validatedTenantId: "",
            executionOrderIds: [],
            expectedHeadRevisionId: "",
            lastValidation: null,
            activeGhostDraft:
              keepsGhost && cur.activeGhostDraft
                ? {
                    ...cur.activeGhostDraft,
                    headRevisionId: "",
                    ghostConfirmed: false,
                    needsRevalidation: true,
                  }
                : null,
            cartOpen: true,
          };
        });
      } else {
        set({ committing: false });
      }
      return response;
    } catch (err) {
      const message = err instanceof Error ? err.message : "Transaction commit failed";
      set({ committing: false, lastError: message });
      throw err;
    }
  },
}));
