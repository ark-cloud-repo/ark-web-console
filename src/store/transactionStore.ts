import { create } from "@bufbuild/protobuf";
import { create as createStore } from "zustand";
import {
  type CommitTransactionResponse,
  type OperationAction,
  type ResourceKind,
  type TransactionOperation,
  TransactionMode,
  TransactionOperationSchema,
  type ValidateTransactionResponse,
} from "@ark/proto/ark/v1/transaction_pb";
import type { JsonObject } from "@bufbuild/protobuf";
import { transactionClient } from "../api/client";

export interface TransactionState {
  draftQueue: TransactionOperation[];
  validating: boolean;
  committing: boolean;
  lastValidation: ValidateTransactionResponse | null;
  lastError: string | null;
  addToDraft: (op: TransactionOperation) => void;
  removeFromDraft: (operationId: string) => void;
  clearDraft: () => void;
  clearValidation: () => void;
  validateOperations: (
    ops: TransactionOperation[],
    comment?: string
  ) => Promise<ValidateTransactionResponse>;
  commitTransaction: (
    ops: TransactionOperation[],
    comment?: string
  ) => Promise<CommitTransactionResponse>;
}

export function buildTransactionOperation(params: {
  operationId?: string;
  action: OperationAction;
  kind: ResourceKind;
  tenantId: string;
  targetName: string;
  spec: JsonObject;
}): TransactionOperation {
  return create(TransactionOperationSchema, {
    operationId: params.operationId ?? crypto.randomUUID(),
    action: params.action,
    kind: params.kind,
    tenantId: params.tenantId,
    targetName: params.targetName,
    spec: params.spec,
  });
}

export const useTransactionStore = createStore<TransactionState>((set) => ({
  draftQueue: [],
  validating: false,
  committing: false,
  lastValidation: null,
  lastError: null,

  addToDraft: (op) =>
    set((state) => ({
      draftQueue: [...state.draftQueue, op],
    })),

  removeFromDraft: (operationId) =>
    set((state) => ({
      draftQueue: state.draftQueue.filter((item) => item.operationId !== operationId),
    })),

  clearDraft: () => set({ draftQueue: [] }),

  clearValidation: () => set({ lastValidation: null, lastError: null }),

  validateOperations: async (ops, comment = "") => {
    set({ validating: true, lastError: null });
    try {
      const response = await transactionClient.validateTransaction({
        mode: TransactionMode.IMMEDIATE,
        comment,
        operations: ops,
      });
      set({ validating: false, lastValidation: response });
      return response;
    } catch (err) {
      const message = err instanceof Error ? err.message : "Validation request failed";
      set({ validating: false, lastError: message });
      throw err;
    }
  },

  commitTransaction: async (ops, comment = "") => {
    set({ committing: true, lastError: null });
    try {
      const response = await transactionClient.commitTransaction({
        mode: TransactionMode.IMMEDIATE,
        comment,
        operations: ops,
      });
      set({ committing: false });
      return response;
    } catch (err) {
      const message = err instanceof Error ? err.message : "Transaction commit failed";
      set({ committing: false, lastError: message });
      throw err;
    }
  },
}));
