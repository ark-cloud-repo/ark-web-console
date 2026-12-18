import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent as ReactKeyboardEvent } from "react";
import {
  Box,
  Camera,
  FolderTree,
  HardDrive,
  Layers,
  Network,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { VolumeAccessMode, type StoragePool } from "@ark/proto/ark/v1/storage_pb";
import {
  type StorageBackend,
  StorageBackendKind,
  StorageBackendStatus,
} from "@ark/proto/ark/v1/storage_admin_pb";
import { OperationAction, ResourceKind, TransactionMode } from "@ark/proto/ark/v1/transaction_pb";
import { storageAdminClient, storageClient } from "../api/client";
import {
  formatSafeStorageError,
  formatSafeStorageStatus,
  StorageBackendDrawer,
} from "../components/StorageBackendDrawer";
import { NodeDisksPanel } from "../components/NodeDisksPanel";
import { useClusterStore } from "../store/clusterStore";
import {
  buildTransactionOperation,
  useTransactionStore,
} from "../store/transactionStore";
import { syncFieldAria } from "../utils/formA11y";
import {
  formatBytesGiB,
  formatTimestamp,
  volumeAccessLabel,
  volumeStatusLabel,
} from "../utils/format";

type StorageTab = "volumes" | "backends" | "disks";

function classifyCsiBackend(driver: string): string {
  const lower = driver.toLowerCase();
  if (lower.includes("local-path") || lower.includes("hostpath")) return "Local";
  if (lower.includes("longhorn")) return "Longhorn";
  if (lower.includes("ceph") || lower.includes("rook")) return "Ceph";
  if (lower.includes("nfs")) return "NFS";
  if (
    lower.includes("iscsi") ||
    lower.includes("democratic-csi") ||
    lower.includes("san") ||
    lower.includes("fc") ||
    lower.includes("trident") ||
    lower.includes("powerstore") ||
    lower.includes("purestorage") ||
    lower.includes("synology")
  ) {
    return "iSCSI / SAN";
  }
  return driver || "CSI";
}

function backendKindIcon(kind: StorageBackendKind) {
  switch (kind) {
    case StorageBackendKind.LOCAL_PATH:
      return <FolderTree className="h-3.5 w-3.5 text-[#a1a1aa]" />;
    case StorageBackendKind.NFS:
      return <Network className="h-3.5 w-3.5 text-[#a1a1aa]" />;
    case StorageBackendKind.ISCSI:
      return <HardDrive className="h-3.5 w-3.5 text-[#a1a1aa]" />;
    case StorageBackendKind.LONGHORN:
      return <Layers className="h-3.5 w-3.5 text-[#a1a1aa]" />;
    case StorageBackendKind.ROOK_CEPH:
      return <Box className="h-3.5 w-3.5 text-[#a1a1aa]" />;
    default:
      return <HardDrive className="h-3.5 w-3.5 text-[#a1a1aa]" />;
  }
}

function backendStatusMeta(status: StorageBackendStatus): {
  label: string;
  color: string;
  bg: string;
} {
  switch (status) {
    case StorageBackendStatus.READY:
      return { label: "ACTIVE", color: "#38bdf8", bg: "#112737" };
    case StorageBackendStatus.ACTIVATING:
      return { label: "ACTIVATING", color: "#fbbf24", bg: "#322918" };
    case StorageBackendStatus.SUSPENDING:
      return { label: "SUSPENDING", color: "#fbbf24", bg: "#322918" };
    case StorageBackendStatus.DEGRADED:
      return { label: "DEGRADED", color: "#ff8597", bg: "#32151f" };
    case StorageBackendStatus.STANDBY:
    default:
      return { label: "STANDBY", color: "#a1a1aa", bg: "#27272a" };
  }
}

function findPoolBackend(pool: StoragePool, backends: StorageBackend[]): StorageBackend | undefined {
  if (pool.backendId) {
    return backends.find((b) => b.id === pool.backendId);
  }
  return backends.find((b) => b.csiDriver === pool.csiDriver);
}

function isPoolBackendReady(pool: StoragePool, backends: StorageBackend[]): boolean {
  const matched = findPoolBackend(pool, backends);
  return Boolean(matched && matched.status === StorageBackendStatus.READY);
}

function pickPreferredVolumePoolName(
  pools: StoragePool[],
  matching: StoragePool[]
): string {
  const nonDrainingAll = pools.filter((p) => !p.draining);
  const nonDrainingMatching = matching.filter((p) => !p.draining);
  const defaultPool = nonDrainingAll.find((p) => p.defaultPool);
  if (defaultPool) return defaultPool.name;
  if (nonDrainingMatching.length > 0) return nonDrainingMatching[0].name;
  if (nonDrainingAll.length > 0) return nonDrainingAll[0].name;
  return "";
}

function isPoolBackendKind(
  pool: StoragePool,
  backends: StorageBackend[],
  kind: StorageBackendKind
): boolean {
  const matched = findPoolBackend(pool, backends);
  if (matched) return matched.kind === kind;
  const lower = pool.csiDriver.toLowerCase();
  if (kind === StorageBackendKind.LOCAL_PATH) {
    return lower.includes("local-path") || pool.name === "local-path";
  }
  if (kind === StorageBackendKind.NFS) {
    return lower.includes("nfs");
  }
  return false;
}

export function StorageView() {
  const activeTenant = useClusterStore((s) => s.activeTenant);
  const storagePools = useClusterStore((s) => s.storagePools);
  const storageBackends = useClusterStore((s) => s.storageBackends);
  const storageBackendsError = useClusterStore((s) => s.storageBackendsError);
  const reconcilingDefaultPool = useClusterStore((s) => s.reconcilingDefaultPool);
  const volumes = useClusterStore((s) => s.volumes);
  const snapshots = useClusterStore((s) => s.snapshots);
  const nodes = useClusterStore((s) => s.nodes);
  const singleNodeCluster = useClusterStore((s) => s.singleNodeCluster);
  const selectedResource = useClusterStore((s) => s.selectedResource);
  const setSelectedResource = useClusterStore((s) => s.setSelectedResource);
  const createVolumeOpen = useClusterStore((s) => s.createVolumeOpen);
  const setCreateVolumeOpen = useClusterStore((s) => s.setCreateVolumeOpen);
  const addSnapshot = useClusterStore((s) => s.addSnapshot);
  const upsertStorageBackend = useClusterStore((s) => s.upsertStorageBackend);
  const upsertStoragePool = useClusterStore((s) => s.upsertStoragePool);
  const removeStoragePool = useClusterStore((s) => s.removeStoragePool);
  const setReconcilingDefaultPool = useClusterStore((s) => s.setReconcilingDefaultPool);
  const refreshAll = useClusterStore((s) => s.refreshAll);
  const applyMutationReceipt = useClusterStore((s) => s.applyMutationReceipt);

  const txMode = useTransactionStore((s) => s.mode);
  const addToDraft = useTransactionStore((s) => s.addToDraft);
  const setCartOpen = useTransactionStore((s) => s.setCartOpen);
  const validateSingleOperation = useTransactionStore((s) => s.validateSingleOperation);
  const commitTransaction = useTransactionStore((s) => s.commitTransaction);
  const validating = useTransactionStore((s) => s.validating);
  const committing = useTransactionStore((s) => s.committing);

  const [activeTab, setActiveTab] = useState<StorageTab>("volumes");
  const [csiAdapter, setCsiAdapter] = useState<string>("All");
  const [volName, setVolName] = useState("");
  const [poolName, setPoolName] = useState("");
  const [sizeGib, setSizeGib] = useState("100");
  const [accessMode, setAccessMode] = useState<VolumeAccessMode>(VolumeAccessMode.RWO);
  const [validationNote, setValidationNote] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [backendDrawerOpen, setBackendDrawerOpen] = useState(false);
  const [backendDrawerMode, setBackendDrawerMode] = useState<"create" | "edit">("create");
  const [backendDrawerKind, setBackendDrawerKind] = useState<StorageBackendKind>(
    StorageBackendKind.NFS
  );
  const [editPoolTarget, setEditPoolTarget] = useState<StoragePool | null>(null);

  const [inFlightBackends, setInFlightBackends] = useState<Record<string, boolean>>({});
  const [setDefaultTarget, setSetDefaultTarget] = useState<StoragePool | null>(null);
  const [deletePoolTarget, setDeletePoolTarget] = useState<StoragePool | null>(null);
  const [disableBackendTarget, setDisableBackendTarget] = useState<StorageBackend | null>(null);
  const [diskConfirmOpen, setDiskConfirmOpen] = useState(false);
  const [modalSubmitting, setModalSubmitting] = useState(false);

  const volTableId = useId();
  const snapTableId = useId();
  const drawerHeadingId = useId();
  const mountedRef = useRef(true);
  const validationSeqRef = useRef(0);
  const submitSeqRef = useRef(0);
  const actionSeqRef = useRef(0);
  const modalSeqRef = useRef(0);
  const modalSubmittingRef = useRef(false);
  const backendActionSeqRef = useRef(0);
  const inFlightBackendRefs = useRef<Map<string, number>>(new Map());
  const prevCreateVolumeOpenRef = useRef(false);
  const cancelModalBtnRef = useRef<HTMLButtonElement | null>(null);
  const confirmModalBtnRef = useRef<HTMLButtonElement | null>(null);
  const modalReturnFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      validationSeqRef.current += 1;
      submitSeqRef.current += 1;
      actionSeqRef.current += 1;
      modalSeqRef.current += 1;
      backendActionSeqRef.current += 1;
      modalSubmittingRef.current = false;
      inFlightBackendRefs.current.clear();
    };
  }, []);

  useEffect(() => {
    validationSeqRef.current += 1;
    submitSeqRef.current += 1;
    setValidationNote(null);
  }, [createVolumeOpen, activeTenant]);

  useEffect(() => {
    actionSeqRef.current += 1;
    setActionError(null);
  }, [activeTenant]);

  const anyModalOpen = Boolean(
    setDefaultTarget || deletePoolTarget || disableBackendTarget || diskConfirmOpen
  );

  useEffect(() => {
    if (!anyModalOpen) return;
    cancelModalBtnRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeConfirmModal();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [anyModalOpen]);

  const closeConfirmModal = () => {
    modalSeqRef.current += 1;
    modalSubmittingRef.current = false;
    setModalSubmitting(false);
    setSetDefaultTarget(null);
    setDeletePoolTarget(null);
    setDisableBackendTarget(null);
    const trigger = modalReturnFocusRef.current;
    modalReturnFocusRef.current = null;
    if (trigger && trigger.isConnected) {
      queueMicrotask(() => trigger.focus());
    }
  };

  const handleModalTabTrap = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Tab") return;
    const cancelBtn = cancelModalBtnRef.current;
    const confirmBtn = confirmModalBtnRef.current;
    if (!cancelBtn || !confirmBtn || confirmBtn.disabled) {
      event.preventDefault();
      cancelBtn?.focus();
      return;
    }
    if (event.shiftKey && document.activeElement === cancelBtn) {
      event.preventDefault();
      confirmBtn.focus();
    } else if (!event.shiftKey && document.activeElement === confirmBtn) {
      event.preventDefault();
      cancelBtn.focus();
    }
  };

  const backendFilters = [
    "All",
    ...Array.from(new Set(storagePools.map((p) => classifyCsiBackend(p.csiDriver)))),
  ];

  const matchingPools =
    csiAdapter === "All"
      ? storagePools
      : storagePools.filter((pool) => classifyCsiBackend(pool.csiDriver) === csiAdapter);

  const activePoolNames = new Set(matchingPools.map((p) => p.name));
  const filteredVolumes =
    csiAdapter === "All"
      ? volumes
      : volumes.filter((v) => activePoolNames.has(v.poolName));

  useEffect(() => {
    const wasOpen = prevCreateVolumeOpenRef.current;
    prevCreateVolumeOpenRef.current = createVolumeOpen;
    if (!createVolumeOpen) {
      if (!poolName) {
        const preferred = pickPreferredVolumePoolName(storagePools, matchingPools);
        if (preferred) setPoolName(preferred);
      }
      return;
    }
    if (!wasOpen) {
      const currentValid = storagePools.some((p) => p.name === poolName && !p.draining);
      if (!poolName || !currentValid) {
        setPoolName(pickPreferredVolumePoolName(storagePools, matchingPools));
      }
      return;
    }
    if (!poolName) {
      const preferred = pickPreferredVolumePoolName(storagePools, matchingPools);
      if (preferred) setPoolName(preferred);
    }
  }, [createVolumeOpen, matchingPools, storagePools, poolName]);

  const selectedVolumePool = storagePools.find((p) => p.name === poolName) ?? null;
  const isVolumePoolMissing = Boolean(poolName && !selectedVolumePool);
  const isVolumePoolDraining = Boolean(selectedVolumePool?.draining);
  const isVolumePoolInvalid = !selectedVolumePool || selectedVolumePool.draining;

  const openCreatePoolDrawer = (kind: StorageBackendKind = StorageBackendKind.NFS) => {
    setCreateVolumeOpen(false);
    setEditPoolTarget(null);
    setBackendDrawerMode("create");
    setBackendDrawerKind(kind);
    setBackendDrawerOpen(true);
  };

  const openEditPoolDrawer = (pool: StoragePool) => {
    setCreateVolumeOpen(false);
    setEditPoolTarget(pool);
    setBackendDrawerMode("edit");
    setBackendDrawerKind(
      isPoolBackendKind(pool, storageBackends, StorageBackendKind.LOCAL_PATH)
        ? StorageBackendKind.LOCAL_PATH
        : StorageBackendKind.NFS
    );
    setBackendDrawerOpen(true);
  };

  const buildVolumeOp = (tenantOverride?: string) =>
    buildTransactionOperation({
      action: OperationAction.CREATE,
      kind: ResourceKind.VOLUME,
      tenantId: tenantOverride ?? activeTenant,
      targetName: volName.trim() || "draft-volume",
      spec: {
        name: volName.trim(),
        pool_name: poolName,
        size_gib: Number.parseInt(sizeGib, 10) || 20,
        access_mode: accessMode === VolumeAccessMode.RWX ? "RWX" : "RWO",
      },
    });

  const handleBlurValidate = async () => {
    if (!volName.trim()) return;
    const op = buildVolumeOp(activeTenant);
    const resolvedPoolName = String((op.spec as { pool_name?: string })?.pool_name ?? "");
    const resolvedPool = useClusterStore
      .getState()
      .storagePools.find((p) => p.name === resolvedPoolName);
    if (!resolvedPoolName || !resolvedPool) {
      setValidationNote({
        ok: false,
        text: "Selected storage pool is unavailable. Select an active pool to continue.",
      });
      return;
    }
    if (resolvedPool.draining) {
      setValidationNote({
        ok: false,
        text: `Storage pool '${resolvedPool.name}' is draining and cannot accept new volumes.`,
      });
      return;
    }
    const requestTenant = activeTenant;
    const reqSeq = ++validationSeqRef.current;
    const isCurrent = () =>
      mountedRef.current &&
      useClusterStore.getState().activeTenant === requestTenant &&
      validationSeqRef.current === reqSeq &&
      useClusterStore.getState().createVolumeOpen;
    try {
      const res = await validateSingleOperation([op]);
      if (!isCurrent()) return;
      const failed = res.results.find((r) => !r.passed);
      if (res.valid && !failed) {
        setValidationNote({
          ok: true,
          text: `Dry-Run Passed (${res.timing?.dryRunMs ?? 11} ms)`,
        });
      } else {
        setValidationNote({
          ok: false,
          text: failed?.errorMessage ?? "Volume validation failed",
        });
      }
    } catch (err) {
      if (!isCurrent()) return;
      setValidationNote({
        ok: false,
        text: err instanceof Error ? err.message : "Validation failed",
      });
    }
  };

  const handleCreateVolume = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    if (!form.checkValidity()) {
      const firstInvalid = form.querySelector<HTMLElement>(":invalid");
      if (firstInvalid) {
        syncFieldAria(firstInvalid, true, true);
        firstInvalid.focus();
      }
      return;
    }
    const requestTenant = activeTenant;
    const reqSeq = ++submitSeqRef.current;
    validationSeqRef.current += 1;
    const isCurrent = () =>
      mountedRef.current &&
      useClusterStore.getState().activeTenant === requestTenant &&
      submitSeqRef.current === reqSeq &&
      useClusterStore.getState().createVolumeOpen;
    try {
      const op = buildVolumeOp(requestTenant);
      const resolvedPoolName = String((op.spec as { pool_name?: string })?.pool_name ?? "");
      const resolvedPool = useClusterStore
        .getState()
        .storagePools.find((p) => p.name === resolvedPoolName);
      if (!resolvedPoolName || !resolvedPool) {
        setValidationNote({
          ok: false,
          text: "Selected storage pool is unavailable. Select an active pool to continue.",
        });
        return;
      }
      if (resolvedPool.draining) {
        setValidationNote({
          ok: false,
          text: `Storage pool '${resolvedPool.name}' is draining and cannot accept new volumes.`,
        });
        return;
      }
      if (txMode === TransactionMode.STAGED) {
        addToDraft(op, requestTenant);
        setVolName("");
        setValidationNote(null);
        setCreateVolumeOpen(false);
        setCartOpen(true);
        return;
      }
      const res = await commitTransaction(
        [op],
        `Create volume ${volName.trim()}`,
        { tenantId: requestTenant }
      );
      if (!isCurrent()) return;
      applyMutationReceipt(res.receipt, res.activity, requestTenant);
      await refreshAll();
      if (!isCurrent()) return;
      setVolName("");
      setValidationNote(null);
      setCreateVolumeOpen(false);
    } catch (err) {
      if (!isCurrent()) return;
      setValidationNote({
        ok: false,
        text: err instanceof Error ? err.message : "Volume creation failed",
      });
    }
  };

  const handleSnapshot = async (volumeId: string, volumeName: string) => {
    setActionError(null);
    const requestTenant = activeTenant;
    const reqSeq = ++actionSeqRef.current;
    const isCurrent = () =>
      mountedRef.current &&
      useClusterStore.getState().activeTenant === requestTenant &&
      actionSeqRef.current === reqSeq;
    try {
      const snapName = `${volumeName}-snap-${Date.now().toString(36).slice(-4)}`;
      const res = await storageClient.createSnapshot({
        tenantId: requestTenant,
        volumeId,
        name: snapName,
      });
      if (!isCurrent()) return;
      if (res.snapshot) addSnapshot(res.snapshot);
      applyMutationReceipt(res.receipt, undefined, requestTenant);
      await refreshAll();
    } catch (err) {
      if (!isCurrent()) return;
      setActionError(err instanceof Error ? err.message : "Snapshot failed");
    }
  };

  const handleDeleteVolume = async (id: string) => {
    setActionError(null);
    const requestTenant = activeTenant;
    const reqSeq = ++actionSeqRef.current;
    const isCurrent = () =>
      mountedRef.current &&
      useClusterStore.getState().activeTenant === requestTenant &&
      actionSeqRef.current === reqSeq;
    try {
      const res = await storageClient.deleteVolume({ tenantId: requestTenant, id });
      if (!isCurrent()) return;
      applyMutationReceipt(res.receipt, undefined, requestTenant);
      if (selectedResource?.kind === "volume" && selectedResource.id === id) {
        setSelectedResource(null);
      }
      await refreshAll();
    } catch (err) {
      if (!isCurrent()) return;
      setActionError(err instanceof Error ? err.message : "Delete volume failed");
    }
  };

  const handleSetBackendEnabled = async (backendId: string, enabled: boolean) => {
    if (inFlightBackendRefs.current.has(backendId)) return;
    const reqSeq = ++backendActionSeqRef.current;
    inFlightBackendRefs.current.set(backendId, reqSeq);
    setInFlightBackends((prev) => ({ ...prev, [backendId]: true }));
    setActionError(null);
    const startEpoch = useClusterStore.getState().sessionEpoch;
    try {
      const res = await storageAdminClient.setStorageBackendEnabled({ backendId, enabled });
      if (!mountedRef.current || useClusterStore.getState().sessionEpoch !== startEpoch) {
        return;
      }
      if (res.backend) {
        upsertStorageBackend(res.backend);
      }
      applyMutationReceipt(res.receipt);
      void refreshAll();
    } catch (err) {
      if (!mountedRef.current || useClusterStore.getState().sessionEpoch !== startEpoch) {
        return;
      }
      setActionError(formatSafeStorageError(err, "Failed to update CSI backend state."));
    } finally {
      if (inFlightBackendRefs.current.get(backendId) === reqSeq) {
        inFlightBackendRefs.current.delete(backendId);
        if (mountedRef.current) {
          setInFlightBackends((prev) => {
            const next = { ...prev };
            delete next[backendId];
            return next;
          });
        }
      }
    }
  };

  const handleConfirmSetDefault = async () => {
    if (!setDefaultTarget || modalSubmittingRef.current) return;
    const liveState = useClusterStore.getState();
    const liveTarget = liveState.storagePools.find((p) => p.name === setDefaultTarget.name);
    const backendReady = liveTarget
      ? isPoolBackendReady(liveTarget, liveState.storageBackends)
      : false;
    if (
      !liveTarget ||
      liveTarget.defaultPool ||
      liveTarget.draining ||
      Boolean(liveState.reconcilingDefaultPool) ||
      !backendReady
    ) {
      setActionError("Target pool is no longer eligible to become default.");
      closeConfirmModal();
      return;
    }
    const targetName = liveTarget.name;
    const reqSeq = ++modalSeqRef.current;
    const startEpoch = useClusterStore.getState().sessionEpoch;
    const isCurrent = () =>
      mountedRef.current &&
      modalSeqRef.current === reqSeq &&
      useClusterStore.getState().sessionEpoch === startEpoch;

    modalSubmittingRef.current = true;
    setModalSubmitting(true);
    setActionError(null);
    try {
      const res = await storageAdminClient.setDefaultStoragePool({ name: targetName });
      if (!isCurrent()) return;
      if (res.defaultPool) {
        upsertStoragePool(res.defaultPool);
        if (!res.defaultPool.defaultPool) {
          setReconcilingDefaultPool(targetName);
        }
      } else {
        setReconcilingDefaultPool(targetName);
      }
      applyMutationReceipt(res.receipt);
      void refreshAll();
      closeConfirmModal();
    } catch (err) {
      if (!isCurrent()) return;
      setActionError(formatSafeStorageError(err, "Failed to switch default storage pool."));
      closeConfirmModal();
    }
  };

  const handleConfirmDeletePool = async () => {
    if (!deletePoolTarget || modalSubmittingRef.current) return;
    const liveTarget = useClusterStore
      .getState()
      .storagePools.find((p) => p.name === deletePoolTarget.name);
    if (
      !liveTarget ||
      liveTarget.name === "local-path" ||
      liveTarget.defaultPool ||
      liveTarget.boundPvcCount > 0 ||
      liveTarget.draining
    ) {
      setActionError("Pool cannot be deleted while default, protected, draining, or in use.");
      closeConfirmModal();
      return;
    }
    const targetName = liveTarget.name;
    const reqSeq = ++modalSeqRef.current;
    const startEpoch = useClusterStore.getState().sessionEpoch;
    const isCurrent = () =>
      mountedRef.current &&
      modalSeqRef.current === reqSeq &&
      useClusterStore.getState().sessionEpoch === startEpoch;

    modalSubmittingRef.current = true;
    setModalSubmitting(true);
    setActionError(null);
    try {
      const res = await storageAdminClient.deleteStoragePool({ name: targetName });
      if (!isCurrent()) return;
      removeStoragePool(targetName);
      applyMutationReceipt(res.receipt);
      void refreshAll();
      closeConfirmModal();
    } catch (err) {
      if (!isCurrent()) return;
      setActionError(formatSafeStorageError(err, "Failed to delete storage pool."));
      closeConfirmModal();
    }
  };

  const handleConfirmDisableBackend = async () => {
    if (!disableBackendTarget || modalSubmittingRef.current) return;
    const liveState = useClusterStore.getState();
    const liveBackend = liveState.storageBackends.find((b) => b.id === disableBackendTarget.id);
    const hasBoundPvcs =
      !liveBackend ||
      liveBackend.boundPvcCount > 0 ||
      liveState.storagePools.some(
        (p) =>
          (p.backendId === liveBackend.id || p.csiDriver === liveBackend.csiDriver) &&
          p.boundPvcCount > 0
      );
    if (
      !liveBackend ||
      liveBackend.systemProtected ||
      hasBoundPvcs ||
      liveBackend.poolCount > 0 ||
      liveBackend.status === StorageBackendStatus.SUSPENDING
    ) {
      setActionError("CSI backend cannot be disabled while protected, suspending, or in use.");
      closeConfirmModal();
      return;
    }
    const backendId = liveBackend.id;
    const reqSeq = ++modalSeqRef.current;
    const startEpoch = useClusterStore.getState().sessionEpoch;
    const isCurrent = () =>
      mountedRef.current &&
      modalSeqRef.current === reqSeq &&
      useClusterStore.getState().sessionEpoch === startEpoch;

    modalSubmittingRef.current = true;
    setModalSubmitting(true);
    setActionError(null);
    try {
      const res = await storageAdminClient.setStorageBackendEnabled({
        backendId,
        enabled: false,
      });
      if (!isCurrent()) return;
      if (res.backend) {
        upsertStorageBackend(res.backend);
      }
      applyMutationReceipt(res.receipt);
      void refreshAll();
      closeConfirmModal();
    } catch (err) {
      if (!isCurrent()) return;
      setActionError(formatSafeStorageError(err, "Failed to disable CSI backend."));
      closeConfirmModal();
    }
  };

  const currentDefaultPoolName = storagePools.find((p) => p.defaultPool)?.name ?? "none";

  const activityItems: Array<{ id: string; tag: string; color: string; bg: string; text: string }> = [
    ...storageBackends
      .filter(
        (b) =>
          b.status === StorageBackendStatus.DEGRADED ||
          b.status === StorageBackendStatus.ACTIVATING ||
          b.status === StorageBackendStatus.SUSPENDING
      )
      .map((b) => {
        const meta = backendStatusMeta(b.status);
        return {
          id: `backend-${b.id}`,
          tag: meta.label,
          color: meta.color,
          bg: meta.bg,
          text: `${b.displayName} · ${
            b.statusDetail
              ? formatSafeStorageStatus(b.statusDetail, b.status)
              : `${b.readyPods}/${b.desiredPods} CSI pods ready`
          }`,
        };
      }),
    ...storagePools
      .filter((p) => p.draining || (reconcilingDefaultPool === p.name && !p.defaultPool))
      .map((p) => ({
        id: `pool-${p.name}`,
        tag: p.draining ? "DRAINING" : "RECONCILING",
        color: "#fbbf24",
        bg: "#322918",
        text: p.draining
          ? `${p.name} · Draining pool storage class`
          : `${p.name} · Switching default pool from ${currentDefaultPoolName}`,
      })),
  ];

  const renderPoolCapacityText = (pool: StoragePool): { text: string; pct: number; degraded: boolean } => {
    const matchedBackend = findPoolBackend(pool, storageBackends);
    const degraded = matchedBackend?.status === StorageBackendStatus.DEGRADED;
    if (pool.totalBytes > 0n) {
      const pct = Math.round((Number(pool.usedBytes) / Number(pool.totalBytes)) * 100);
      return {
        text: `${formatBytesGiB(pool.usedBytes)} / ${formatBytesGiB(pool.totalBytes)} (${pct}%)`,
        pct,
        degraded,
      };
    }
    if (
      matchedBackend &&
      matchedBackend.status !== StorageBackendStatus.READY &&
      matchedBackend.status !== StorageBackendStatus.UNSPECIFIED
    ) {
      return { text: "Awaiting driver", pct: 0, degraded };
    }
    return { text: "Capacity unavailable", pct: 0, degraded };
  };

  return (
    <div className="flex flex-col gap-4 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-[13px] font-semibold uppercase tracking-wider text-[#fafafa]">
            Storage — Volumes & Snapshots
          </h1>
          {activeTab === "disks" ? (
            <span className="mono-telemetry rounded-[4px] bg-[#302445] px-1.5 py-0.5 text-[10px] font-semibold text-[#bda5ff]">
              STAGE 2 · HCI
            </span>
          ) : null}
          {activeTab === "volumes" ? (
            <div
              role="group"
              aria-label="Active CSI Adapter"
              className="flex items-center gap-1 rounded-[4px] border border-[#27272a] bg-[#18181b] p-0.5"
            >
              {backendFilters.map((adapter) => (
                <button
                  key={adapter}
                  type="button"
                  aria-pressed={csiAdapter === adapter}
                  onClick={() => setCsiAdapter(adapter)}
                  className={`rounded-[4px] px-2.5 py-1 text-[11px] font-medium ${
                    csiAdapter === adapter
                      ? "bg-[#8b5cf6] text-[#fafafa]"
                      : "text-[#a1a1aa] hover:text-[#fafafa]"
                  }`}
                >
                  {adapter}
                </button>
              ))}
            </div>
          ) : null}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            data-testid="add-storage-pool-btn"
            onClick={() => openCreatePoolDrawer(StorageBackendKind.NFS)}
            className="inline-flex h-7 items-center gap-1.5 rounded-[4px] border border-[#3f3f46] bg-[#18181b] px-3 text-[12px] font-medium text-[#fafafa] hover:border-[#a78bfa]"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add Storage Pool</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setBackendDrawerOpen(false);
              setCreateVolumeOpen(true);
            }}
            className="inline-flex h-7 items-center gap-1.5 rounded-[4px] bg-[#8b5cf6] px-3 text-[12px] font-medium text-[#fafafa] hover:bg-[#a78bfa]"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>New Volume</span>
          </button>
        </div>
      </div>

      <div
        role="tablist"
        aria-label="Storage Sections"
        className="flex items-center gap-2 border-b border-[#27272a] pb-2"
      >
        <button
          type="button"
          role="tab"
          data-testid="storage-tab-volumes"
          aria-selected={activeTab === "volumes"}
          onClick={() => setActiveTab("volumes")}
          className={`h-7 rounded-[4px] border px-3 text-[12px] font-medium ${
            activeTab === "volumes"
              ? "border-[#8b5cf6] bg-[#251d36] text-[#d4c5ff]"
              : "border-[#27272a] bg-[#18181b] text-[#a1a1aa] hover:text-[#fafafa]"
          }`}
        >
          Volumes & Snapshots
        </button>
        <button
          type="button"
          role="tab"
          data-testid="storage-tab-backends"
          aria-selected={activeTab === "backends"}
          onClick={() => setActiveTab("backends")}
          className={`h-7 rounded-[4px] border px-3 text-[12px] font-medium ${
            activeTab === "backends"
              ? "border-[#8b5cf6] bg-[#251d36] text-[#d4c5ff]"
              : "border-[#27272a] bg-[#18181b] text-[#a1a1aa] hover:text-[#fafafa]"
          }`}
        >
          Backends & Pools
        </button>
        <button
          type="button"
          role="tab"
          data-testid="storage-tab-disks"
          aria-selected={activeTab === "disks"}
          onClick={() => setActiveTab("disks")}
          className={`h-7 rounded-[4px] border px-3 text-[12px] font-medium ${
            activeTab === "disks"
              ? "border-[#8b5cf6] bg-[#251d36] text-[#d4c5ff]"
              : "border-[#27272a] bg-[#18181b] text-[#a1a1aa] hover:text-[#fafafa]"
          }`}
        >
          Node Disks
        </button>
      </div>

      {actionError ? (
        <div
          role="alert"
          data-testid="storage-action-error"
          className="rounded-[4px] border border-[#f43f5e]/50 bg-[#32151f] px-3 py-2 text-[12px] text-[#ff8597]"
        >
          {actionError}
        </div>
      ) : null}

      {activeTab === "volumes" ? (
        <>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            {(csiAdapter === "All" ? storagePools : matchingPools).map((pool) => {
              const cap = renderPoolCapacityText(pool);
              return (
                <div
                  key={pool.name}
                  className="rounded-[4px] border border-[#27272a] bg-[#18181b] p-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <span className="mono-telemetry text-[12px] font-medium text-[#fafafa]">
                        {pool.name}
                      </span>
                      {pool.defaultPool ? (
                        <span className="rounded-[4px] bg-[#8b5cf6]/20 px-1.5 py-0.5 text-[10px] font-medium text-[#a78bfa]">
                          DEFAULT
                        </span>
                      ) : null}
                      {pool.draining ? (
                        <span className="rounded-[4px] bg-[#322918] px-1.5 py-0.5 text-[10px] font-medium text-[#fbbf24]">
                          DRAINING
                        </span>
                      ) : null}
                    </div>
                    <span className="mono-telemetry text-[10px] text-[#38bdf8]">
                      {pool.supportsRwx ? "RWX" : "RWO"}
                    </span>
                  </div>
                  <div className="mono-telemetry mt-1 text-[11px] text-[#a1a1aa]">
                    {pool.totalBytes > 0n
                      ? `${pool.csiDriver} · ${cap.text}`
                      : `${pool.csiDriver} · ${cap.text}`}
                  </div>
                  <div className="mt-2 h-1 w-full rounded-[4px] bg-[#09090b]">
                    <div
                      className="h-full rounded-[4px]"
                      style={{
                        width: `${Math.min(100, cap.pct)}%`,
                        backgroundColor: cap.degraded ? "#f43f5e" : "#38bdf8",
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          <div
            tabIndex={0}
            role="region"
            aria-labelledby={volTableId}
            className="table-region"
          >
            <div className="border-b border-[#27272a] px-3 py-2">
              <h2
                id={volTableId}
                className="text-[11px] font-medium uppercase tracking-wider text-[#a1a1aa]"
              >
                Persistent Volumes ({filteredVolumes.length})
              </h2>
            </div>
            <table className="ark-table">
              <thead>
                <tr>
                  <th scope="col">Name</th>
                  <th scope="col">Pool</th>
                  <th scope="col">Size</th>
                  <th scope="col">Access Mode</th>
                  <th scope="col">Attached To</th>
                  <th scope="col">Status</th>
                  <th scope="col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredVolumes.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-6 text-center text-[#71717a]">
                      No volumes found for {csiAdapter}.
                    </td>
                  </tr>
                ) : (
                  filteredVolumes.map((vol) => {
                    const status = volumeStatusLabel(vol.status);
                    const selected =
                      selectedResource?.kind === "volume" && selectedResource.id === vol.id;
                    return (
                      <tr
                        key={vol.id}
                        onClick={() => setSelectedResource({ kind: "volume", id: vol.id })}
                        className={`cursor-pointer ${
                          selected ? "bg-[#1f1f23]" : "hover:bg-[#1f1f23]/60"
                        }`}
                      >
                        <td className="font-medium text-[#fafafa]">{vol.name}</td>
                        <td className="mono-telemetry text-[#a1a1aa]">{vol.poolName}</td>
                        <td className="mono-telemetry text-[#fafafa]">
                          {vol.sizeGib.toString()} GiB
                        </td>
                        <td className="mono-telemetry text-[#a78bfa]">
                          {volumeAccessLabel(vol.accessMode)}
                        </td>
                        <td className="mono-telemetry text-[#38bdf8]">
                          {vol.attachedWorkloadId || "—"}
                        </td>
                        <td>
                          <span className="mono-telemetry text-[11px]" style={{ color: status.color }}>
                            {status.label}
                          </span>
                        </td>
                        <td>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              title="Create Snapshot"
                              aria-label={`Snapshot ${vol.name}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleSnapshot(vol.id, vol.name);
                              }}
                              className="rounded-[4px] border border-[#27272a] bg-[#09090b] p-1 text-[#a1a1aa] hover:border-[#3f3f46] hover:text-[#38bdf8]"
                            >
                              <Camera className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              title="Delete Volume"
                              aria-label={`Delete ${vol.name}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleDeleteVolume(vol.id);
                              }}
                              className="rounded-[4px] border border-[#27272a] bg-[#09090b] p-1 text-[#a1a1aa] hover:border-[#f43f5e]/50 hover:text-[#f43f5e]"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          <div
            tabIndex={0}
            role="region"
            aria-labelledby={snapTableId}
            className="table-region"
          >
            <div className="border-b border-[#27272a] px-3 py-2">
              <h2
                id={snapTableId}
                className="text-[11px] font-medium uppercase tracking-wider text-[#a1a1aa]"
              >
                Volume Snapshots ({snapshots.length})
              </h2>
            </div>
            <table className="ark-table">
              <thead>
                <tr>
                  <th scope="col">Snapshot Name</th>
                  <th scope="col">Source Volume</th>
                  <th scope="col">Restore Size</th>
                  <th scope="col">Ready</th>
                  <th scope="col">Created</th>
                </tr>
              </thead>
              <tbody>
                {snapshots.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-5 text-center text-[#71717a]">
                      No snapshots taken in current session.
                    </td>
                  </tr>
                ) : (
                  snapshots.map((snap) => (
                    <tr key={snap.id}>
                      <td className="mono-telemetry text-[#fafafa]">{snap.name}</td>
                      <td className="mono-telemetry text-[#a1a1aa]">{snap.volumeId}</td>
                      <td className="mono-telemetry text-[#fafafa]">
                        {snap.restoreSizeGib.toString()} GiB
                      </td>
                      <td
                        className="mono-telemetry"
                        style={{ color: snap.ready ? "#38bdf8" : "#fbbf24" }}
                      >
                        {snap.ready ? "Ready" : "Pending"}
                      </td>
                      <td className="mono-telemetry text-[#a1a1aa]">
                        {formatTimestamp(snap.createdAt)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </>
      ) : activeTab === "disks" ? (
        <NodeDisksPanel onModalOpenChange={setDiskConfirmOpen} />
      ) : (
        <div data-testid="storage-backends-pools-panel" className="space-y-4">
          {storageBackendsError ? (
            <div
              role="alert"
              data-testid="storage-backends-error"
              className="rounded-[4px] border border-[#f43f5e]/50 bg-[#32151f] px-3 py-2 text-[12px] text-[#ff8597]"
            >
              {formatSafeStorageError(storageBackendsError, "Failed to load storage backends.")}
            </div>
          ) : null}

          <div>
            <h2 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-[#a1a1aa]">
              CSI Backends / {String(storageBackends.length).padStart(2, "0")}
            </h2>
            {storageBackends.length === 0 ? (
              <div className="rounded-[4px] border border-[#27272a] bg-[#18181b] px-4 py-5 text-[12px] text-[#a1a1aa]">
                No CSI backend telemetry available yet.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
                {storageBackends.map((backend) => {
                  const statusMeta = backendStatusMeta(backend.status);
                  const isBusy = Boolean(inFlightBackends[backend.id]);
                  const hasBoundPvcs =
                    backend.boundPvcCount > 0 ||
                    storagePools.some(
                      (p) =>
                        (p.backendId === backend.id || p.csiDriver === backend.csiDriver) &&
                        p.boundPvcCount > 0
                    );
                  const disableBlockedReason = backend.systemProtected
                    ? "System-protected backend cannot be disabled"
                    : hasBoundPvcs
                      ? "Bound PVCs prevent disabling this backend"
                      : backend.poolCount > 0
                        ? "Remove pools before disabling this backend"
                        : backend.status === StorageBackendStatus.SUSPENDING
                          ? "Backend is suspending"
                          : null;

                  return (
                    <div
                      key={backend.id}
                      data-testid={`csi-backend-card-${backend.id}`}
                      className="flex flex-col justify-between gap-3 rounded-[4px] border border-[#27272a] bg-[#18181b] p-3"
                    >
                      <div className="space-y-2">
                        <div className="flex items-center gap-2 text-[12px] font-semibold text-[#fafafa]">
                          {backendKindIcon(backend.kind)}
                          <span>{backend.displayName}</span>
                        </div>
                        <div>
                          <span
                            data-testid={`csi-backend-status-${backend.id}`}
                            className="mono-telemetry inline-flex items-center gap-1.5 rounded-[4px] px-1.5 py-0.5 text-[10px] font-semibold"
                            style={{ color: statusMeta.color, backgroundColor: statusMeta.bg }}
                          >
                            <span
                              className="inline-block h-1.5 w-1.5 rounded-full"
                              style={{ backgroundColor: statusMeta.color }}
                            />
                            {statusMeta.label}
                          </span>
                        </div>
                        <div className="mono-telemetry text-[11px] text-[#a1a1aa]">
                          {backend.readyPods}/{backend.desiredPods} pods · {backend.poolCount} pools ·{" "}
                          {backend.boundPvcCount} PVCs
                        </div>
                        {backend.statusDetail ? (
                          <div className="text-[11px] text-[#a1a1aa]">
                            {formatSafeStorageStatus(backend.statusDetail, backend.status)}
                          </div>
                        ) : null}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {backend.status === StorageBackendStatus.STANDBY ? (
                          <button
                            type="button"
                            data-testid={`enable-backend-${backend.id}`}
                            disabled={isBusy}
                            onClick={() => void handleSetBackendEnabled(backend.id, true)}
                            className="h-7 flex-1 rounded-[4px] border border-[#3f3f46] bg-[#09090b] px-2.5 text-[11px] font-medium text-[#fafafa] hover:border-[#a78bfa] disabled:opacity-50"
                          >
                            {isBusy ? "Enabling..." : "Enable"}
                          </button>
                        ) : null}

                        {backend.status === StorageBackendStatus.DEGRADED ? (
                          <button
                            type="button"
                            data-testid={`retry-backend-${backend.id}`}
                            disabled={isBusy}
                            onClick={() => void handleSetBackendEnabled(backend.id, true)}
                            className="h-7 flex-1 rounded-[4px] border border-[#f43f5e]/50 bg-[#32151f] px-2.5 text-[11px] font-medium text-[#ff8597] hover:border-[#f43f5e] disabled:opacity-50"
                          >
                            {isBusy ? "Retrying..." : "Retry Enable"}
                          </button>
                        ) : null}

                        {backend.status === StorageBackendStatus.ACTIVATING ? (
                          <button
                            type="button"
                            data-testid={`activating-backend-${backend.id}`}
                            disabled
                            className="h-7 flex-1 rounded-[4px] border border-[#27272a] bg-[#09090b] px-2.5 text-[11px] font-medium text-[#fbbf24] opacity-70"
                          >
                            Activating...
                          </button>
                        ) : null}

                        {backend.status === StorageBackendStatus.SUSPENDING ? (
                          <button
                            type="button"
                            disabled
                            className="h-7 flex-1 rounded-[4px] border border-[#27272a] bg-[#09090b] px-2.5 text-[11px] font-medium text-[#fbbf24] opacity-70"
                          >
                            Suspending...
                          </button>
                        ) : null}

                        {backend.status === StorageBackendStatus.READY ? (
                          <button
                            type="button"
                            data-testid={`manage-backend-${backend.id}`}
                            onClick={() => openCreatePoolDrawer(backend.kind)}
                            className="h-7 flex-1 rounded-[4px] border border-[#3f3f46] bg-[#09090b] px-2.5 text-[11px] font-medium text-[#fafafa] hover:border-[#a78bfa]"
                          >
                            {backend.kind === StorageBackendKind.NFS ||
                            backend.kind === StorageBackendKind.ISCSI
                              ? "Configure"
                              : "Manage"}
                          </button>
                        ) : null}

                        {!backend.systemProtected &&
                        backend.status === StorageBackendStatus.READY ? (
                          <span
                            tabIndex={disableBlockedReason ? 0 : undefined}
                            title={disableBlockedReason ?? "Disable CSI backend"}
                          >
                            <button
                              type="button"
                              data-testid={`disable-backend-${backend.id}`}
                              disabled={Boolean(disableBlockedReason) || isBusy}
                              onClick={(e) => {
                                modalReturnFocusRef.current = e.currentTarget;
                                setDisableBackendTarget(backend);
                              }}
                              className="h-7 rounded-[4px] border border-[#27272a] bg-[#09090b] px-2 text-[11px] text-[#a1a1aa] hover:border-[#f43f5e]/50 hover:text-[#f43f5e] disabled:cursor-not-allowed disabled:opacity-45"
                            >
                              Disable
                            </button>
                          </span>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div>
            <h2 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-[#a1a1aa]">
              Storage Pools / {String(storagePools.length).padStart(2, "0")}
            </h2>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {storagePools.map((pool) => {
                const cap = renderPoolCapacityText(pool);
                const backendReady = isPoolBackendReady(pool, storageBackends);
                const isReconcilingDefault =
                  reconcilingDefaultPool === pool.name && !pool.defaultPool;
                const setDefaultDisabledReason = pool.defaultPool
                  ? "Already the default pool"
                  : pool.draining
                    ? "Cannot set a draining pool as default"
                    : reconcilingDefaultPool
                      ? `Default switch to ${reconcilingDefaultPool} is still reconciling`
                      : !backendReady
                        ? "Backend must be Ready before switching default"
                        : null;
                const isLocalPath = isPoolBackendKind(
                  pool,
                  storageBackends,
                  StorageBackendKind.LOCAL_PATH
                );
                const isNfs = isPoolBackendKind(
                  pool,
                  storageBackends,
                  StorageBackendKind.NFS
                );
                const deleteDisabledReason =
                  pool.name === "local-path"
                    ? "System protected pool cannot be deleted"
                    : pool.defaultPool
                      ? "Switch default pool before deleting"
                      : pool.boundPvcCount > 0
                        ? "Bound PVCs prevent deletion"
                        : pool.draining
                          ? "Pool is already draining"
                          : null;

                return (
                  <div
                    key={pool.name}
                    data-testid={`storage-pool-card-${pool.name}`}
                    className="flex flex-col gap-3 rounded-[4px] border border-[#27272a] bg-[#18181b] p-3.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <HardDrive className="h-3.5 w-3.5 text-[#a1a1aa]" />
                        <span className="mono-telemetry text-[12px] font-semibold text-[#fafafa]">
                          {pool.name}
                        </span>
                        {pool.defaultPool ? (
                          <span className="rounded-[4px] bg-[#302445] px-1.5 py-0.5 text-[10px] font-semibold text-[#bda5ff]">
                            DEFAULT
                          </span>
                        ) : null}
                        {pool.draining ? (
                          <span className="rounded-[4px] bg-[#322918] px-1.5 py-0.5 text-[10px] font-semibold text-[#fbbf24]">
                            DRAINING
                          </span>
                        ) : null}
                        {isReconcilingDefault ? (
                          <span
                            data-testid={`pool-reconciling-${pool.name}`}
                            className="rounded-[4px] bg-[#322918] px-1.5 py-0.5 text-[10px] font-semibold text-[#fbbf24]"
                          >
                            RECONCILING
                          </span>
                        ) : null}
                      </div>
                      <span className="mono-telemetry rounded-[4px] bg-[#27272a] px-1.5 py-0.5 text-[10px] text-[#38bdf8]">
                        {pool.supportsRwx ? "RWX" : "RWO"}
                      </span>
                    </div>

                    <div className="mono-telemetry text-[11px] text-[#a1a1aa]">
                      {pool.csiDriver} · {pool.reclaimPolicy || "Retain"}
                    </div>

                    <div>
                      <div
                        data-testid={`storage-pool-capacity-${pool.name}`}
                        className="mono-telemetry flex items-center justify-between text-[11px]"
                      >
                        <span className="text-[#fafafa]">{cap.text}</span>
                        <span className="text-[#a1a1aa]">{pool.boundPvcCount} PVCs</span>
                      </div>
                      <div className="mt-1.5 h-1 w-full rounded-[4px] bg-[#09090b]">
                        <div
                          className="h-full rounded-[4px]"
                          style={{
                            width: `${Math.min(100, cap.pct)}%`,
                            backgroundColor: cap.degraded ? "#f43f5e" : "#38bdf8",
                          }}
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        tabIndex={setDefaultDisabledReason ? 0 : undefined}
                        title={setDefaultDisabledReason ?? `Set ${pool.name} as default`}
                      >
                        <button
                          type="button"
                          data-testid={`set-default-pool-${pool.name}`}
                          disabled={Boolean(setDefaultDisabledReason) || modalSubmitting}
                          onClick={(e) => {
                            modalReturnFocusRef.current = e.currentTarget;
                            setSetDefaultTarget(pool);
                          }}
                          className="h-7 rounded-[4px] border border-[#3f3f46] bg-[#09090b] px-2.5 text-[11px] font-medium text-[#fafafa] hover:border-[#a78bfa] disabled:cursor-not-allowed disabled:opacity-45"
                        >
                          Set Default
                        </button>
                      </span>

                      {isLocalPath || isNfs ? (
                        <button
                          type="button"
                          data-testid={`edit-pool-${pool.name}`}
                          disabled={pool.draining}
                          onClick={() => openEditPoolDrawer(pool)}
                          className="h-7 rounded-[4px] border border-[#3f3f46] bg-[#09090b] px-2.5 text-[11px] font-medium text-[#fafafa] hover:border-[#a78bfa] disabled:cursor-not-allowed disabled:opacity-45"
                        >
                          {isLocalPath ? "Edit Paths" : "Edit"}
                        </button>
                      ) : null}

                      <span
                        className="ml-auto"
                        tabIndex={0}
                        title={deleteDisabledReason ?? `Delete empty pool ${pool.name}`}
                      >
                        <button
                          type="button"
                          data-testid={`delete-pool-${pool.name}`}
                          disabled={Boolean(deleteDisabledReason) || modalSubmitting}
                          onClick={(e) => {
                            modalReturnFocusRef.current = e.currentTarget;
                            setDeletePoolTarget(pool);
                          }}
                          className="h-7 rounded-[4px] border border-[#27272a] bg-[#09090b] px-2.5 text-[11px] font-medium text-[#f43f5e] hover:border-[#f43f5e]/50 disabled:cursor-not-allowed disabled:text-[#71717a] disabled:opacity-45"
                        >
                          Delete
                        </button>
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div>
            <h2 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-[#a1a1aa]">
              Backend Activity
            </h2>
            <div className="space-y-2 rounded-[4px] border border-[#27272a] bg-[#18181b] p-3">
              {activityItems.length === 0 ? (
                <div className="text-[12px] text-[#a1a1aa]">
                  All active storage backends healthy.
                </div>
              ) : (
                activityItems.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-2 text-[12px]"
                  >
                    <div className="flex items-center gap-2">
                      <span
                        className="mono-telemetry rounded-[4px] px-1.5 py-0.5 text-[10px] font-semibold"
                        style={{ color: item.color, backgroundColor: item.bg }}
                      >
                        {item.tag}
                      </span>
                      <span className="text-[#fafafa]">{item.text}</span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {createVolumeOpen ? (
        <div
          data-testid="create-volume-drawer"
          role="region"
          aria-labelledby={drawerHeadingId}
          className="fixed inset-y-[36px] right-0 z-30 flex w-[420px] flex-col border-l border-[#27272a] bg-[#18181b]"
        >
          <div className="flex items-center justify-between border-b border-[#27272a] px-4 py-3">
            <h2 id={drawerHeadingId} className="text-[13px] font-semibold text-[#fafafa]">
              New Volume ({csiAdapter})
            </h2>
            <button
              type="button"
              aria-label="Close volume drawer"
              onClick={() => setCreateVolumeOpen(false)}
              className="rounded-[4px] border border-[#27272a] bg-[#09090b] p-1 text-[#a1a1aa] hover:text-[#fafafa]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <form
            noValidate
            onSubmit={(e) => void handleCreateVolume(e)}
            className="flex flex-1 flex-col justify-between p-4"
          >
            <div className="space-y-3">
              <div>
                <label
                  htmlFor="vol-name"
                  className="mb-1 block text-[11px] uppercase tracking-wider text-[#a1a1aa]"
                >
                  Volume Name
                </label>
                <input
                  id="vol-name"
                  type="text"
                  required
                  aria-invalid="false"
                  placeholder="pvc-pg-data-02"
                  value={volName}
                  onChange={(e) => {
                    setVolName(e.target.value);
                    syncFieldAria(e.currentTarget, false);
                  }}
                  onBlur={(e) => {
                    syncFieldAria(e.currentTarget, true);
                    void handleBlurValidate();
                  }}
                  className="mono-telemetry h-8 w-full rounded-[4px] border border-[#27272a] bg-[#09090b] px-2.5 text-[12px] text-[#fafafa]"
                />
              </div>

              <div>
                <label
                  htmlFor="vol-pool"
                  className="mb-1 block text-[11px] uppercase tracking-wider text-[#a1a1aa]"
                >
                  Storage Pool
                </label>
                <select
                  id="vol-pool"
                  value={poolName}
                  onChange={(e) => {
                    setPoolName(e.target.value);
                    setValidationNote(null);
                  }}
                  className="mono-telemetry h-8 w-full rounded-[4px] border border-[#27272a] bg-[#09090b] px-2 text-[12px] text-[#fafafa]"
                >
                  {isVolumePoolMissing ? (
                    <option value={poolName} disabled>
                      {poolName} (Unavailable — select another pool)
                    </option>
                  ) : null}
                  {storagePools.length === 0 && !poolName ? (
                    <option value="" disabled>
                      No available storage pools
                    </option>
                  ) : null}
                  {storagePools.map((p) => (
                    <option key={p.name} value={p.name} disabled={p.draining}>
                      {p.name} ({p.csiDriver}){p.draining ? " — Draining" : ""}
                    </option>
                  ))}
                </select>
                {isVolumePoolInvalid ? (
                  <p
                    role="alert"
                    data-testid="vol-pool-error"
                    className="mt-1 text-[11px] text-[#ff8597]"
                  >
                    {isVolumePoolMissing
                      ? `Selected storage pool ${poolName} is unavailable. Choose an active pool.`
                      : isVolumePoolDraining
                        ? `Selected storage pool ${poolName} is draining and cannot accept new volumes.`
                        : "No active storage pools are available."}
                  </p>
                ) : null}
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label
                    htmlFor="vol-size"
                    className="mb-1 block text-[11px] uppercase tracking-wider text-[#a1a1aa]"
                  >
                    Size (GiB)
                  </label>
                  <input
                    id="vol-size"
                    type="number"
                    min={1}
                    max={65536}
                    required
                    aria-invalid="false"
                    value={sizeGib}
                    onChange={(e) => setSizeGib(e.target.value)}
                    onBlur={() => void handleBlurValidate()}
                    className="mono-telemetry h-8 w-full rounded-[4px] border border-[#27272a] bg-[#09090b] px-2.5 text-[12px] text-[#fafafa]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="vol-mode"
                    className="mb-1 block text-[11px] uppercase tracking-wider text-[#a1a1aa]"
                  >
                    Access Mode
                  </label>
                  <select
                    id="vol-mode"
                    value={accessMode}
                    onChange={(e) =>
                      setAccessMode(Number(e.target.value) as VolumeAccessMode)
                    }
                    className="mono-telemetry h-8 w-full rounded-[4px] border border-[#27272a] bg-[#09090b] px-2 text-[12px] text-[#fafafa]"
                  >
                    <option value={VolumeAccessMode.RWO}>RWO (ReadWriteOnce)</option>
                    <option value={VolumeAccessMode.RWX}>RWX (ReadWriteMany)</option>
                  </select>
                </div>
              </div>

              <div
                data-testid="volume-validation-banner"
                className="min-h-[38px] rounded-[4px] border border-[#27272a] bg-[#09090b] px-3 py-2 text-[12px]"
              >
                {validating ? (
                  <span className="mono-telemetry text-[#fbbf24]">Validating...</span>
                ) : validationNote ? (
                  <span
                    className="mono-telemetry"
                    style={{ color: validationNote.ok ? "#38bdf8" : "#f43f5e" }}
                  >
                    {validationNote.text}
                  </span>
                ) : (
                  <span className="text-[#71717a]">
                    Blur field to run CSI capacity validation.
                  </span>
                )}
              </div>
            </div>

            <div className="flex justify-end gap-2 border-t border-[#27272a] pt-3">
              <button
                type="button"
                onClick={() => setCreateVolumeOpen(false)}
                className="h-8 rounded-[4px] border border-[#27272a] bg-[#09090b] px-3 text-[12px] text-[#a1a1aa]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={committing || isVolumePoolInvalid}
                className="h-8 rounded-[4px] bg-[#8b5cf6] px-3.5 text-[12px] font-medium text-[#fafafa] hover:bg-[#a78bfa] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {txMode === TransactionMode.STAGED
                  ? "Stage to Draft Cart"
                  : committing
                    ? "Committing..."
                    : "Create Volume"}
              </button>
            </div>
          </form>
        </div>
      ) : null}

      <StorageBackendDrawer
        open={backendDrawerOpen}
        mode={backendDrawerMode}
        initialBackendKind={backendDrawerKind}
        editPool={editPoolTarget}
        backends={storageBackends}
        pools={storagePools}
        nodes={nodes}
        singleNodeCluster={singleNodeCluster}
        suppressEscape={anyModalOpen}
        onClose={() => setBackendDrawerOpen(false)}
      />

      {setDefaultTarget ? (() => {
        const modalLivePool =
          storagePools.find((p) => p.name === setDefaultTarget.name) ?? null;
        const modalBlockedReason = !modalLivePool
          ? "Target pool is no longer present."
          : modalLivePool.defaultPool
            ? "Target pool is already the default pool."
            : modalLivePool.draining
              ? "Target pool is draining."
              : reconcilingDefaultPool
                ? `Default switch to ${reconcilingDefaultPool} is still reconciling.`
                : !isPoolBackendReady(modalLivePool, storageBackends)
                  ? "Target storage backend is not Ready."
                  : null;
        return (
        <div
          data-testid="set-default-confirm-modal"
          role="dialog"
          aria-modal="true"
          aria-label="Confirm default storage pool switch"
          onKeyDown={handleModalTabTrap}
          className="fixed inset-0 z-40 flex items-center justify-center bg-[#09090b]/80 p-4"
        >
          <div className="w-full max-w-md rounded-[4px] border border-[#3f3f46] bg-[#18181b] p-5">
            <h3 className="text-[14px] font-semibold text-[#fafafa]">
              Switch Default Storage Pool
            </h3>
            <p className="mt-2 text-[12px] text-[#a1a1aa]">
              Switch cluster default from{" "}
              <span className="mono-telemetry text-[#fafafa]">{currentDefaultPoolName}</span> to{" "}
              <span className="mono-telemetry text-[#bda5ff]">{setDefaultTarget.name}</span>?
            </p>
            <p className="mt-2 text-[12px] text-[#a1a1aa]">
              Existing PVCs stay in place. Only new claims without an explicit pool will use{" "}
              <span className="mono-telemetry text-[#fafafa]">{setDefaultTarget.name}</span>.
            </p>
            {modalBlockedReason ? (
              <div
                role="alert"
                data-testid="set-default-modal-error"
                className="mt-3 rounded-[4px] border border-[#f43f5e]/50 bg-[#32151f] px-3 py-2 text-[12px] text-[#ff8597]"
              >
                {modalBlockedReason}
              </div>
            ) : null}
            <div className="mt-4 flex justify-end gap-2">
              <button
                ref={cancelModalBtnRef}
                type="button"
                onClick={closeConfirmModal}
                className="h-8 rounded-[4px] border border-[#3f3f46] bg-[#09090b] px-3 text-[12px] text-[#fafafa]"
              >
                Cancel
              </button>
              <button
                ref={confirmModalBtnRef}
                type="button"
                data-testid="confirm-set-default-btn"
                disabled={modalSubmitting || Boolean(modalBlockedReason)}
                onClick={() => void handleConfirmSetDefault()}
                className="h-8 rounded-[4px] bg-[#8b5cf6] px-3.5 text-[12px] font-semibold text-[#09090b] hover:bg-[#a78bfa] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {modalSubmitting ? "Switching..." : "Confirm Switch"}
              </button>
            </div>
          </div>
        </div>
        );
      })() : null}

      {deletePoolTarget ? (
        <div
          data-testid="delete-pool-confirm-modal"
          role="dialog"
          aria-modal="true"
          aria-label="Confirm storage pool deletion"
          onKeyDown={handleModalTabTrap}
          className="fixed inset-0 z-40 flex items-center justify-center bg-[#09090b]/80 p-4"
        >
          <div className="w-full max-w-md rounded-[4px] border border-[#3f3f46] bg-[#18181b] p-5">
            <h3 className="text-[14px] font-semibold text-[#fafafa]">
              Delete Empty Storage Pool
            </h3>
            <p className="mt-2 text-[12px] text-[#a1a1aa]">
              Drain, verify zero active PVCs across all API servers, and permanently retire{" "}
              <span className="mono-telemetry text-[#fafafa]">{deletePoolTarget.name}</span>?
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                ref={cancelModalBtnRef}
                type="button"
                onClick={closeConfirmModal}
                className="h-8 rounded-[4px] border border-[#3f3f46] bg-[#09090b] px-3 text-[12px] text-[#fafafa]"
              >
                Cancel
              </button>
              <button
                ref={confirmModalBtnRef}
                type="button"
                data-testid="confirm-delete-pool-btn"
                disabled={modalSubmitting}
                onClick={() => void handleConfirmDeletePool()}
                className="h-8 rounded-[4px] bg-[#f43f5e] px-3.5 text-[12px] font-semibold text-[#fafafa] disabled:opacity-50"
              >
                {modalSubmitting ? "Deleting..." : "Confirm Delete"}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {disableBackendTarget ? (
        <div
          data-testid="disable-backend-confirm-modal"
          role="dialog"
          aria-modal="true"
          aria-label="Confirm CSI backend disable"
          onKeyDown={handleModalTabTrap}
          className="fixed inset-0 z-40 flex items-center justify-center bg-[#09090b]/80 p-4"
        >
          <div className="w-full max-w-md rounded-[4px] border border-[#3f3f46] bg-[#18181b] p-5">
            <h3 className="text-[14px] font-semibold text-[#fafafa]">
              Disable CSI Backend
            </h3>
            <p className="mt-2 text-[12px] text-[#a1a1aa]">
              Suspend{" "}
              <span className="mono-telemetry text-[#fafafa]">
                {disableBackendTarget.displayName}
              </span>{" "}
              and scale down its CSI controllers?
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                ref={cancelModalBtnRef}
                type="button"
                onClick={closeConfirmModal}
                className="h-8 rounded-[4px] border border-[#3f3f46] bg-[#09090b] px-3 text-[12px] text-[#fafafa]"
              >
                Cancel
              </button>
              <button
                ref={confirmModalBtnRef}
                type="button"
                data-testid="confirm-disable-backend-btn"
                disabled={modalSubmitting}
                onClick={() => void handleConfirmDisableBackend()}
                className="h-8 rounded-[4px] bg-[#f43f5e] px-3.5 text-[12px] font-semibold text-[#fafafa] disabled:opacity-50"
              >
                {modalSubmitting ? "Disabling..." : "Confirm Disable"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
