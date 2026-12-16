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

const DEFAULT_TENANT_ID = "prod-core";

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

export interface DraftCartEntry {
  localId: string;
  operation: TransactionOperation;
}

export interface CommitTransactionOptions {
  mode?: TransactionMode;
  tenantId?: string;
  expectedHeadRevisionId?: string;
  ghostDraftId?: string;
  ghostConfirmed?: boolean;
  fromDraftQueue?: boolean;
  submittedLocalIds?: string[];
}

export interface TenantCartState {
  draftComment: string;
  draftEntries: DraftCartEntry[];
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
}

export interface TransactionState extends TenantCartState {
  mode: TransactionMode;
  cartOpen: boolean;
  activeTenantId: string;
  cartsByTenant: Record<string, TenantCartState>;
  setActiveTenant: (tenantId: string) => void;
  setMode: (mode: TransactionMode) => void;
  setCartOpen: (open: boolean) => void;
  resetSession: () => void;
  setDraftComment: (comment: string, tenantId?: string) => void;
  addToDraft: (op: TransactionOperation, tenantId?: string) => boolean;
  removeFromDraft: (operationId: string, tenantId?: string) => void;
  clearDraft: (tenantId?: string) => void;
  clearValidation: (tenantId?: string) => void;
  stageGhostBlueprint: (
    resp: CompileIntentResponse,
    tenantId?: string,
    opts?: { replaceExistingGhost?: boolean }
  ) => boolean;
  getConflictingGhostDraftId: (nextGhostId: string, tenantId?: string) => string | null;
  setGhostConfirmed: (confirmed: boolean, tenantId?: string) => void;
  clearGhostDraft: (tenantId?: string) => void;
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

const cartValidationSeqByTenant: Record<string, number> = {};
let draftEntrySeq = 0;
let txSessionEpoch = 0;

function nextDraftLocalId(): string {
  draftEntrySeq += 1;
  return `draft-entry-${draftEntrySeq}`;
}

function emptyTenantCart(): TenantCartState {
  return {
    draftComment: "",
    draftEntries: [],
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
  };
}

function normalizeTenantId(tenantId?: string, fallback = DEFAULT_TENANT_ID): string {
  const trimmed = tenantId?.trim();
  return trimmed || fallback;
}

function projectCartFields(cart: TenantCartState): TenantCartState {
  return {
    draftComment: cart.draftComment,
    draftEntries: cart.draftEntries,
    draftQueue: cart.draftQueue,
    cartVersion: cart.cartVersion,
    validatedCartVersion: cart.validatedCartVersion,
    validatedTenantId: cart.validatedTenantId,
    validating: cart.validating,
    committing: cart.committing,
    lastValidation: cart.lastValidation,
    expectedHeadRevisionId: cart.expectedHeadRevisionId,
    executionOrderIds: cart.executionOrderIds,
    activeGhostDraft: cart.activeGhostDraft,
    lastError: cart.lastError,
  };
}

function findCrossTenantOp(
  ops: readonly TransactionOperation[],
  expectedTenant: string
): TransactionOperation | undefined {
  return ops.find((op) => {
    const opTenant = op.tenantId?.trim();
    return Boolean(opTenant && opTenant !== expectedTenant);
  });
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

const initialCart = emptyTenantCart();

export const useTransactionStore = createStore<TransactionState>((set, get) => {
  const applyTenantUpdate = (
    tenantId: string | undefined,
    updater: (cart: TenantCartState) => TenantCartState,
    extraState?: Partial<Pick<TransactionState, "mode" | "cartOpen">>
  ) =>
    set((state) => {
      const key = normalizeTenantId(tenantId, state.activeTenantId);
      const currentCart = state.cartsByTenant[key] ?? emptyTenantCart();
      const nextCart = updater(currentCart);
      const nextCarts = {
        ...state.cartsByTenant,
        [key]: nextCart,
      };
      const projected = key === state.activeTenantId ? projectCartFields(nextCart) : {};
      return {
        ...extraState,
        cartsByTenant: nextCarts,
        ...projected,
      };
    });

  return {
    mode: TransactionMode.IMMEDIATE,
    cartOpen: false,
    activeTenantId: DEFAULT_TENANT_ID,
    cartsByTenant: {
      [DEFAULT_TENANT_ID]: initialCart,
    },
    ...projectCartFields(initialCart),

    setActiveTenant: (tenantId) =>
      set((state) => {
        const nextTenant = normalizeTenantId(tenantId, DEFAULT_TENANT_ID);
        if (nextTenant === state.activeTenantId) {
          return state;
        }
        const nextCart = state.cartsByTenant[nextTenant] ?? emptyTenantCart();
        return {
          activeTenantId: nextTenant,
          cartsByTenant: state.cartsByTenant[nextTenant]
            ? state.cartsByTenant
            : { ...state.cartsByTenant, [nextTenant]: nextCart },
          ...projectCartFields(nextCart),
        };
      }),

    setMode: (mode) => set({ mode }),
    setCartOpen: (open) => set({ cartOpen: open }),
  resetSession: () => {
    txSessionEpoch += 1;
    for (const k of Object.keys(cartValidationSeqByTenant)) {
      delete cartValidationSeqByTenant[k];
    }
    const fresh = emptyTenantCart();
    set({
      mode: TransactionMode.IMMEDIATE,
      cartOpen: false,
      activeTenantId: DEFAULT_TENANT_ID,
      cartsByTenant: { [DEFAULT_TENANT_ID]: fresh },
      ...projectCartFields(fresh),
    });
  },

    setDraftComment: (comment, tenantId) =>
      applyTenantUpdate(tenantId, (cart) => ({
        ...cart,
        draftComment: comment,
      })),

    addToDraft: (op, tenantId) => {
      const state = get();
      const explicitTarget = tenantId?.trim() || "";
      const opTenant = op.tenantId?.trim() || "";
      const targetTenant = explicitTarget || opTenant || state.activeTenantId;
      if (explicitTarget && opTenant && explicitTarget !== opTenant) {
        applyTenantUpdate(targetTenant, (cart) => ({
          ...cart,
          lastError: `Cross-tenant draft op blocked (${opTenant} != ${explicitTarget}).`,
        }));
        return false;
      }
      const normalizedOp = opTenant
        ? op
        : create(TransactionOperationSchema, {
            ...op,
            tenantId: targetTenant,
          });
      applyTenantUpdate(targetTenant, (cart) => {
        const nextEntries = [
          ...cart.draftEntries,
          { localId: nextDraftLocalId(), operation: normalizedOp },
        ];
        return {
          ...cart,
          draftEntries: nextEntries,
          draftQueue: nextEntries.map((entry) => entry.operation),
          cartVersion: cart.cartVersion + 1,
          validatedCartVersion: null,
          validatedTenantId: "",
          expectedHeadRevisionId: "",
          executionOrderIds: [],
          activeGhostDraft: cart.activeGhostDraft
            ? {
                ...cart.activeGhostDraft,
                ghostConfirmed: false,
                needsRevalidation: true,
                headRevisionId: "",
              }
            : null,
          lastValidation: null,
          lastError: null,
        };
      });
      return true;
    },

    removeFromDraft: (operationOrLocalId, tenantId) =>
      applyTenantUpdate(tenantId, (cart) => {
        const matchByLocalId = cart.draftEntries.some(
          (entry) => entry.localId === operationOrLocalId
        );
        const nextEntries = matchByLocalId
          ? cart.draftEntries.filter((entry) => entry.localId !== operationOrLocalId)
          : cart.draftEntries.filter(
              (entry) => entry.operation.operationId !== operationOrLocalId
            );
        const nextQueue = nextEntries.map((entry) => entry.operation);
        const hasGhostOps = nextQueue.some((item) => Boolean(item.sourceGhostDraftId));
        const nextGhost =
          nextQueue.length === 0 || (cart.activeGhostDraft && !hasGhostOps)
            ? null
            : cart.activeGhostDraft
              ? {
                  ...cart.activeGhostDraft,
                  ghostConfirmed: false,
                  needsRevalidation: true,
                  headRevisionId: "",
                }
              : null;
        return {
          ...cart,
          draftEntries: nextEntries,
          draftQueue: nextQueue,
          cartVersion: cart.cartVersion + 1,
          validatedCartVersion: null,
          validatedTenantId: "",
          expectedHeadRevisionId: "",
          executionOrderIds: [],
          activeGhostDraft: nextGhost,
          lastValidation: null,
          lastError: null,
        };
      }),

    clearDraft: (tenantId) =>
      applyTenantUpdate(tenantId, (cart) => ({
        ...cart,
        draftEntries: [],
        draftQueue: [],
        draftComment: "",
        cartVersion: cart.cartVersion + 1,
        validatedCartVersion: null,
        validatedTenantId: "",
        executionOrderIds: [],
        expectedHeadRevisionId: "",
        activeGhostDraft: null,
        lastValidation: null,
        lastError: null,
      })),

    clearValidation: (tenantId) =>
      applyTenantUpdate(tenantId, (cart) => ({
        ...cart,
        lastValidation: null,
        validatedCartVersion: null,
        validatedTenantId: "",
        expectedHeadRevisionId: "",
        lastError: null,
      })),

    getConflictingGhostDraftId: (nextGhostId, tenantId) => {
      const trimmed = nextGhostId.trim();
      if (!trimmed) return null;
      const state = get();
      const targetTenant = normalizeTenantId(tenantId, state.activeTenantId);
      const cart = state.cartsByTenant[targetTenant] ?? emptyTenantCart();
      const existingIds = new Set<string>();
      const activeId = cart.activeGhostDraft?.ghostDraftId?.trim();
      if (activeId) {
        existingIds.add(activeId);
      }
      for (const op of cart.draftQueue) {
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

    stageGhostBlueprint: (resp, tenantId, opts) => {
      const state = get();
      const targetTenant = normalizeTenantId(tenantId, state.activeTenantId);
      const ghostId = resp.ghostPreview?.ghostDraftId?.trim() ?? "";
      if (!ghostId || resp.operations.length === 0 || !resp.validation?.valid) {
        applyTenantUpdate(targetTenant, (cart) => ({
          ...cart,
          lastError:
            resp.validation?.results.find((r) => !r.passed)?.errorMessage ||
            "Ghost blueprint failed dry-run validation or is missing ghost_draft_id",
        }));
        return false;
      }

      const mismatch = findCrossTenantOp(resp.operations, targetTenant);
      if (mismatch) {
        applyTenantUpdate(targetTenant, (cart) => ({
          ...cart,
          lastError: `Cross-tenant Ghost operation blocked (${mismatch.tenantId} != ${targetTenant}).`,
        }));
        return false;
      }

      const conflictingId = get().getConflictingGhostDraftId(ghostId, targetTenant);
      if (conflictingId && !opts?.replaceExistingGhost) {
        applyTenantUpdate(targetTenant, (cart) => ({
          ...cart,
          lastError: `Draft cart already contains Ghost blueprint ${conflictingId}; replace it or keep current cart before staging ${ghostId}.`,
        }));
        return false;
      }

      const targetCart = state.cartsByTenant[targetTenant] ?? emptyTenantCart();
      const baseEntries = opts?.replaceExistingGhost
        ? targetCart.draftEntries.filter(
            (entry) => !entry.operation.sourceGhostDraftId?.trim()
          )
        : targetCart.draftEntries;
      const existingIds = new Set(baseEntries.map((entry) => entry.operation.operationId));
      const stampedEntries: DraftCartEntry[] = resp.operations.map((op) => {
        let nextId = op.operationId || crypto.randomUUID();
        if (existingIds.has(nextId)) {
          nextId = `${nextId}-${crypto.randomUUID().slice(0, 8)}`;
        }
        existingIds.add(nextId);
        const normalizedOp = create(TransactionOperationSchema, {
          ...op,
          operationId: nextId,
          tenantId: op.tenantId?.trim() || targetTenant,
          sourceGhostDraftId: ghostId,
        });
        return {
          localId: nextDraftLocalId(),
          operation: normalizedOp,
        };
      });

      const hadExisting = baseEntries.length > 0;
      const mergedEntries = [...baseEntries, ...stampedEntries];
      const mergedQueue = mergedEntries.map((entry) => entry.operation);
      const nextVersion = targetCart.cartVersion + 1;
      const initialHead =
        resp.ghostPreview?.headRevisionId || resp.validation?.headRevisionId || "";

      applyTenantUpdate(
        targetTenant,
        (cart) => ({
          ...cart,
          draftComment: cart.draftComment || resp.comment || "Jev Ghost Blueprint",
          draftEntries: mergedEntries,
          draftQueue: mergedQueue,
          cartVersion: nextVersion,
          lastValidation: hadExisting ? null : (resp.validation ?? null),
          expectedHeadRevisionId: hadExisting ? "" : initialHead,
          validatedCartVersion: hadExisting ? null : nextVersion,
          validatedTenantId: hadExisting ? "" : targetTenant,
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
        }),
        targetTenant === state.activeTenantId
          ? { mode: TransactionMode.STAGED, cartOpen: true }
          : undefined
      );
      return true;
    },

    setGhostConfirmed: (confirmed, tenantId) =>
      applyTenantUpdate(tenantId, (cart) => ({
        ...cart,
        activeGhostDraft: cart.activeGhostDraft
          ? { ...cart.activeGhostDraft, ghostConfirmed: confirmed }
          : null,
      })),

    clearGhostDraft: (tenantId) =>
      applyTenantUpdate(tenantId, (cart) => ({
        ...cart,
        activeGhostDraft: null,
      })),

    validateSingleOperation: async (ops, comment = "", modeOverride) => {
      const reqMode = modeOverride ?? get().mode;
      return transactionClient.validateTransaction({
        mode: reqMode,
        comment,
        operations: ops,
        ghostDraftId: "",
      });
    },

    validateOperations: async (ops, comment = "", modeOverride, tenantId) => {
      const startEpoch = txSessionEpoch;
      const state = get();
      const targetTenant = normalizeTenantId(tenantId, state.activeTenantId);
      const mismatch = findCrossTenantOp(ops, targetTenant);
      if (ops.length === 0 || mismatch) {
        const message = mismatch
          ? `Cross-tenant operation blocked: ${mismatch.targetName || mismatch.operationId} belongs to tenant "${mismatch.tenantId}", expected "${targetTenant}".`
          : "No operations in Draft Cart to validate.";
        applyTenantUpdate(targetTenant, (cart) => ({
          ...cart,
          validating: false,
          lastError: message,
        }));
        throw new Error(message);
      }

      const reqSeq =
        (cartValidationSeqByTenant[targetTenant] =
          (cartValidationSeqByTenant[targetTenant] ?? 0) + 1);
      const startCart = state.cartsByTenant[targetTenant] ?? emptyTenantCart();
      const startVersion = startCart.cartVersion;
      const activeGhost = startCart.activeGhostDraft;
      applyTenantUpdate(targetTenant, (cart) => ({
        ...cart,
        validating: true,
        lastError: null,
      }));
      const reqMode = modeOverride ?? get().mode;
      try {
        const response = await transactionClient.validateTransaction({
          mode: reqMode,
          comment,
          operations: ops,
          ghostDraftId: activeGhost?.ghostDraftId ?? "",
        });
        if (txSessionEpoch !== startEpoch) {
          return response;
        }
        const latestCart = get().cartsByTenant[targetTenant] ?? emptyTenantCart();
        if (
          reqSeq !== cartValidationSeqByTenant[targetTenant] ||
          latestCart.cartVersion !== startVersion
        ) {
          if (reqSeq === cartValidationSeqByTenant[targetTenant]) {
            applyTenantUpdate(targetTenant, (cart) => ({
              ...cart,
              validating: false,
            }));
          }
          return response;
        }
        const validWithHead = response.valid && Boolean(response.headRevisionId);
        applyTenantUpdate(targetTenant, (cart) => {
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
          return {
            ...cart,
            validating: false,
            lastValidation: response,
            expectedHeadRevisionId: validWithHead ? response.headRevisionId : "",
            validatedCartVersion: validWithHead ? startVersion : null,
            validatedTenantId: validWithHead ? targetTenant : "",
            executionOrderIds: response.executionOrderIds,
            activeGhostDraft: nextGhost,
          };
        });
        return response;
      } catch (err) {
        if (txSessionEpoch !== startEpoch) {
          throw err;
        }
        const message = err instanceof Error ? err.message : "Validation request failed";
        if (reqSeq === cartValidationSeqByTenant[targetTenant]) {
          applyTenantUpdate(targetTenant, (cart) => ({
            ...cart,
            validating: false,
            lastError: message,
          }));
        }
        throw err;
      }
    },

    commitTransaction: async (ops, comment = "", opts) => {
      const startEpoch = txSessionEpoch;
      const state = get();
      const targetTenant = normalizeTenantId(opts?.tenantId, state.activeTenantId);
      const targetCart = state.cartsByTenant[targetTenant] ?? emptyTenantCart();
      const mismatch = findCrossTenantOp(ops, targetTenant);
      if (ops.length === 0 || mismatch) {
        const message = mismatch
          ? `Cross-tenant commit blocked: ${mismatch.targetName || mismatch.operationId} belongs to tenant "${mismatch.tenantId}", expected "${targetTenant}".`
          : "No operations to commit.";
        applyTenantUpdate(targetTenant, (cart) => ({
          ...cart,
          committing: false,
          lastError: message,
        }));
        throw new Error(message);
      }
      if (
        opts?.fromDraftQueue &&
        targetCart.validatedTenantId &&
        targetCart.validatedTenantId !== targetTenant
      ) {
        const message = `Draft validation belongs to tenant "${targetCart.validatedTenantId}", not "${targetTenant}".`;
        applyTenantUpdate(targetTenant, (cart) => ({
          ...cart,
          committing: false,
          lastError: message,
        }));
        throw new Error(message);
      }

      applyTenantUpdate(targetTenant, (cart) => ({
        ...cart,
        committing: true,
        lastError: null,
      }));
      const submittedLocalIdSet = new Set<string>(opts?.submittedLocalIds ?? []);
      if (submittedLocalIdSet.size === 0 && opts?.fromDraftQueue) {
        for (const op of ops) {
          let matched = targetCart.draftEntries.find(
            (entry) => !submittedLocalIdSet.has(entry.localId) && entry.operation === op
          );
          if (!matched) {
            matched = targetCart.draftEntries.find(
              (entry) =>
                !submittedLocalIdSet.has(entry.localId) &&
                entry.operation.operationId === op.operationId
            );
          }
          if (matched) {
            submittedLocalIdSet.add(matched.localId);
          }
        }
      }
      const reqMode = opts?.mode ?? state.mode;
      const expectedHead =
        opts?.expectedHeadRevisionId ??
        (reqMode === TransactionMode.STAGED ? targetCart.expectedHeadRevisionId : "");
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
        if (txSessionEpoch !== startEpoch) {
          return response;
        }
        if (opts?.fromDraftQueue) {
          const isActive = get().activeTenantId === targetTenant;
          let nextCartOpen: boolean | undefined;
          applyTenantUpdate(targetTenant, (cur) => {
            const remainingEntries = cur.draftEntries.filter(
              (entry) => !submittedLocalIdSet.has(entry.localId)
            );
            const remaining = remainingEntries.map((entry) => entry.operation);
            if (remaining.length === 0) {
              if (isActive) nextCartOpen = false;
              return {
                ...cur,
                committing: false,
                draftEntries: [],
                draftQueue: [],
                draftComment: "",
                cartVersion: cur.cartVersion + 1,
                validatedCartVersion: null,
                validatedTenantId: "",
                executionOrderIds: [],
                expectedHeadRevisionId: "",
                activeGhostDraft: null,
                lastValidation: null,
              };
            }
            const activeId = cur.activeGhostDraft?.ghostDraftId?.trim() ?? "";
            const keepsGhost =
              Boolean(activeId) &&
              remaining.some((op) => op.sourceGhostDraftId?.trim() === activeId);
            if (isActive) nextCartOpen = true;
            return {
              ...cur,
              committing: false,
              draftEntries: remainingEntries,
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
            };
          });
          if (nextCartOpen !== undefined && get().activeTenantId === targetTenant) {
            set({ cartOpen: nextCartOpen });
          }
        } else {
          applyTenantUpdate(targetTenant, (cur) => ({
            ...cur,
            committing: false,
          }));
        }
        return response;
      } catch (err) {
        if (txSessionEpoch !== startEpoch) {
          throw err;
        }
        const message = err instanceof Error ? err.message : "Transaction commit failed";
        applyTenantUpdate(targetTenant, (cur) => ({
          ...cur,
          committing: false,
          lastError: message,
        }));
        throw err;
      }
    },
  };
});
