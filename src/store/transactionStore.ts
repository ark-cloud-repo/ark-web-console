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
  stageGhostBlueprint: (resp: CompileIntentResponse) => void;
  setGhostConfirmed: (confirmed: boolean) => void;
  clearGhostDraft: () => void;
  validateOperations: (
    ops: TransactionOperation[],
    comment?: string,
    modeOverride?: TransactionMode
  ) => Promise<ValidateTransactionResponse>;
  commitTransaction: (
    ops: TransactionOperation[],
    comment?: string,
    opts?: CommitTransactionOptions
  ) => Promise<CommitTransactionResponse>;
}

export function buildTransactionOperation(params: {
  operationId?: string;
  action: OperationAction;
  kind: ResourceKind;
  tenantId: string;
  targetName: string;
  spec: JsonObject;
  expectedResourceRevisionId?: string;
  partialNicRewire?: boolean;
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
  });
}

export const useTransactionStore = createStore<TransactionState>((set, get) => ({
  mode: TransactionMode.IMMEDIATE,
  cartOpen: false,
  draftComment: "",
  draftQueue: [],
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
      activeGhostDraft: null,
      lastValidation: null,
      lastError: null,
    })),

  removeFromDraft: (operationId) =>
    set((state) => ({
      draftQueue: state.draftQueue.filter((item) => item.operationId !== operationId),
      executionOrderIds: state.executionOrderIds.filter((id) => id !== operationId),
      activeGhostDraft: null,
      lastValidation: null,
      lastError: null,
    })),

  clearDraft: () =>
    set({
      draftQueue: [],
      draftComment: "",
      executionOrderIds: [],
      expectedHeadRevisionId: "",
      activeGhostDraft: null,
      lastValidation: null,
      lastError: null,
    }),

  clearValidation: () => set({ lastValidation: null, lastError: null }),

  stageGhostBlueprint: (resp) =>
    set({
      mode: TransactionMode.STAGED,
      cartOpen: true,
      draftComment: resp.comment || "Jev Ghost Blueprint",
      draftQueue: [...resp.operations],
      lastValidation: resp.validation ?? null,
      expectedHeadRevisionId:
        resp.ghostPreview?.headRevisionId || resp.validation?.headRevisionId || "",
      executionOrderIds: resp.validation?.executionOrderIds ?? [],
      activeGhostDraft: resp.ghostPreview
        ? {
            ghostDraftId: resp.ghostPreview.ghostDraftId,
            operationsDigest: resp.ghostPreview.operationsDigest,
            headRevisionId:
              resp.ghostPreview.headRevisionId || resp.validation?.headRevisionId || "",
            decisionSummary: resp.ghostPreview.decisionSummary,
            engineSource: resp.engineSource,
            modelId: resp.modelId,
            fallbackReason: resp.fallbackReason,
            ghostConfirmed: false,
          }
        : null,
      lastError: null,
    }),

  setGhostConfirmed: (confirmed) =>
    set((state) => ({
      activeGhostDraft: state.activeGhostDraft
        ? { ...state.activeGhostDraft, ghostConfirmed: confirmed }
        : null,
    })),

  clearGhostDraft: () => set({ activeGhostDraft: null }),

  validateOperations: async (ops, comment = "", modeOverride) => {
    set({ validating: true, lastError: null });
    const reqMode = modeOverride ?? get().mode;
    try {
      const response = await transactionClient.validateTransaction({
        mode: reqMode,
        comment,
        operations: ops,
      });
      set({
        validating: false,
        lastValidation: response,
        expectedHeadRevisionId: response.headRevisionId || get().expectedHeadRevisionId,
        executionOrderIds: response.executionOrderIds,
      });
      return response;
    } catch (err) {
      const message = err instanceof Error ? err.message : "Validation request failed";
      set({ validating: false, lastError: message });
      throw err;
    }
  },

  commitTransaction: async (ops, comment = "", opts) => {
    set({ committing: true, lastError: null });
    const state = get();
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
        set({
          committing: false,
          draftQueue: [],
          draftComment: "",
          executionOrderIds: [],
          expectedHeadRevisionId: "",
          activeGhostDraft: null,
          lastValidation: null,
          cartOpen: false,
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
