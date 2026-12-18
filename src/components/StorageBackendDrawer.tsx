import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Code, ConnectError } from "@connectrpc/connect";
import { create } from "@bufbuild/protobuf";
import { ShieldAlert, X } from "lucide-react";
import type { Node } from "@ark/proto/ark/v1/node_pb";
import type { StoragePool } from "@ark/proto/ark/v1/storage_pb";
import {
  type LocalPathNodeEntry,
  LocalPathNodeEntrySchema,
  type StorageBackend,
  StorageBackendKind,
  StorageBackendStatus,
} from "@ark/proto/ark/v1/storage_admin_pb";
import { storageAdminClient } from "../api/client";
import { useClusterStore } from "../store/clusterStore";
import { syncFieldAria } from "../utils/formA11y";

const DNS_1123_LABEL_RE = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;
const DEFAULT_NON_LISTED_NODE = "DEFAULT_PATH_FOR_NON_LISTED_NODES";
const FORBIDDEN_SYSTEM_PREFIXES = [
  "/var/lib/etcd",
  "/var/lib/kubelet",
  "/var/lib/containerd",
  "/var/lib/cni",
  "/var/lib/openvswitch",
  "/var/lib/ovs-config",
  "/var/lib/rook",
];

const DEFAULT_POOL_NAME_BY_KIND: Record<StorageBackendKind, string> = {
  [StorageBackendKind.UNSPECIFIED]: "pool-01",
  [StorageBackendKind.NFS]: "nfs-archive",
  [StorageBackendKind.ISCSI]: "san-block",
  [StorageBackendKind.LOCAL_PATH]: "local-fast",
  [StorageBackendKind.LONGHORN]: "longhorn-rwx",
  [StorageBackendKind.ROOK_CEPH]: "ceph-nvme-block",
};

interface LocalPathRow {
  rowId: number;
  node: string;
  path: string;
  locked: boolean;
}

export interface StorageBackendDrawerProps {
  open: boolean;
  mode: "create" | "edit";
  initialBackendKind: StorageBackendKind;
  editPool: StoragePool | null;
  backends: StorageBackend[];
  pools: StoragePool[];
  nodes: Node[];
  singleNodeCluster: boolean;
  suppressEscape?: boolean;
  onClose: () => void;
}

const STORAGE_ERROR_ALLOWLIST: Array<[RegExp, string]> = [
  [/POOL_NAME_HAS_ORPHAN_PVCS/i, "POOL_NAME_HAS_ORPHAN_PVCS: orphaned PVCs still reference this pool name."],
  [/POOL_QUIESCENCE_VERIFICATION_UNSUPPORTED/i, "POOL_QUIESCENCE_VERIFICATION_UNSUPPORTED: cluster API server quiescence metrics unavailable."],
  [/APISERVER_PVC_WRITE_INDETERMINATE/i, "APISERVER_PVC_WRITE_INDETERMINATE: indeterminate PVC writes detected during fence check."],
  [/APISERVER_INFLIGHT/i, "APISERVER_INFLIGHT: PVC operations are still in flight on the API server."],
  [/PROTECTED_SYSTEM_POOL/i, "PROTECTED_SYSTEM_POOL: system-protected storage pool cannot be modified or deleted."],
  [/CANNOT_DELETE_DEFAULT_POOL/i, "CANNOT_DELETE_DEFAULT_POOL: switch the default storage pool before deleting this pool."],
  [/POOL_HAS_ACTIVE_PVCS/i, "POOL_HAS_ACTIVE_PVCS: pool still has active or terminating PVCs."],
  [/BACKEND_HAS_ACTIVE_POOLS/i, "BACKEND_HAS_ACTIVE_POOLS: remove pools using this backend before disabling it."],
  [/BACKEND_HAS_ACTIVE_PVCS/i, "BACKEND_HAS_ACTIVE_PVCS: active PVCs prevent disabling this backend."],
  [/BACKEND_IN_USE/i, "BACKEND_IN_USE: storage backend is still in use."],
  [/POOL_ALREADY_EXISTS/i, "POOL_ALREADY_EXISTS: a storage pool with this name already exists."],
  [/POOL_NAME_TOMBSTONED/i, "POOL_NAME_TOMBSTONED: retired storage pool name cannot be reused."],
  [/POOL_TOMBSTONED/i, "POOL_TOMBSTONED: retired storage pool name cannot be reused."],
  [/DISK_STABLE_ID_UNAVAILABLE/i, "DISK_STABLE_ID_UNAVAILABLE: disk lacks a unique hardware WWN or serial identifier under /dev/disk/by-id/."],
  [/DISK_BY_PATH_FORBIDDEN/i, "DISK_BY_PATH_FORBIDDEN: slot-based /dev/disk/by-path or bus_path selectors are forbidden."],
  [/DISK_VERIFICATION_UNAVAILABLE/i, "DISK_VERIFICATION_UNAVAILABLE: live node disk probe is unreachable for pre-commit verification."],
  [/DISK_IDENTITY_CHANGED/i, "DISK_IDENTITY_CHANGED: disk identity, hardware serial/WWN, or size changed before apply; operation aborted."],
  [/DISK_OS_PROTECTED/i, "DISK_OS_PROTECTED: OS, EFI, STATE, EPHEMERAL, or sole node disk is protected."],
  [/DISK_NOT_FREE_RAW/i, "DISK_NOT_FREE_RAW: disk is partitioned, formatted, mounted, or no longer free raw."],
  [/DISK_ALREADY_CLAIMED/i, "DISK_ALREADY_CLAIMED: disk is already claimed by another storage pool or workload."],
  [/DISK_SIZE_MISMATCH/i, "DISK_SIZE_MISMATCH: disk capacity no longer matches pre-flight verification."],
  [/DISK_REPORT_STALE/i, "DISK_REPORT_STALE: disk telemetry is stale; refresh and re-run read-only pre-flight."],
  [/TALOS_PATCH_FAILED/i, "TALOS_PATCH_FAILED: in-cluster Talos live disk mount patch failed."],
  [/BACKEND_NOT_READY/i, "BACKEND_NOT_READY: target storage backend is not Ready."],
  [/NFS_ENDPOINT_BLOCKED/i, "NFS_ENDPOINT_BLOCKED: NFS server endpoint is blocked by cluster SSRF policy."],
  [/SSRF_BLOCKED/i, "SSRF_BLOCKED: storage endpoint targets a blocked or cluster-internal address."],
  [/INVALID_MOUNT_OPTION/i, "INVALID_MOUNT_OPTION: one or more NFS mount options are unsupported."],
  [/INVALID_LOCAL_PATH/i, "INVALID_LOCAL_PATH: local path must be an absolute path under /var/lib/ or /var/mnt/."],
  [/FORBIDDEN_SYSTEM_PATH/i, "FORBIDDEN_SYSTEM_PATH: path is reserved for Talos or Kubernetes system state."],
  [/BOUND_PATH_LOCKED/i, "BOUND_PATH_LOCKED: bound PVCs prevent removing an active local path."],
  [/POOL_DRAINING/i, "POOL_DRAINING: pool is draining and cannot accept changes."],
  [/UNAUTHENTICATED/i, "UNAUTHENTICATED: operator session expired; sign in again."],
  [/PERMISSION_DENIED/i, "PERMISSION_DENIED: you do not have permission for this storage operation."],
  [/UNIMPLEMENTED/i, "UNIMPLEMENTED: storage admin API unavailable on current control plane."],
  [/Storage admin API unavailable/i, "Storage admin API unavailable on current control plane."],
];

const STORAGE_STATUS_ALLOWLIST: Array<[RegExp, string]> = [
  [/^Active$/i, "Active"],
  [/^Ready$/i, "Ready"],
  [/^Standby$/i, "Standby"],
  [/^Activating$/i, "Activating"],
  [/^Activating CSI controller$/i, "Activating CSI controller"],
  [/^Suspending$/i, "Suspending"],
  [/^Suspending CSI controller$/i, "Suspending CSI controller"],
  [/^Degraded$/i, "Degraded"],
  [/^CSI controller degraded$/i, "CSI controller degraded"],
  [/^Waiting for CSI pods$/i, "Waiting for CSI pods"],
  [/^Waiting for Flux reconciliation$/i, "Waiting for Flux reconciliation"],
  [/^Awaiting driver$/i, "Awaiting driver"],
  [/^OSD unavailable$/i, "OSD unavailable"],
];

const NFS_BOOLEAN_MOUNT_OPTIONS = new Set([
  "hard",
  "soft",
  "noatime",
  "nodiratime",
  "relatime",
  "nolock",
  "noresvport",
  "tcp",
  "rw",
  "ro",
]);

const NFS_VERSION_VALUES = new Set(["3", "4", "4.0", "4.1", "4.2"]);
const NFS_LOOKUPCACHE_VALUES = new Set(["all", "positive", "none"]);
const NFS_SEC_VALUES = new Set(["sys", "krb5", "krb5i", "krb5p"]);

function safeDefaultBackendStatus(status?: StorageBackendStatus): string {
  switch (status) {
    case StorageBackendStatus.READY:
      return "CSI backend active";
    case StorageBackendStatus.ACTIVATING:
      return "Activating CSI controller";
    case StorageBackendStatus.SUSPENDING:
      return "Suspending CSI controller";
    case StorageBackendStatus.DEGRADED:
      return "CSI backend degraded";
    case StorageBackendStatus.STANDBY:
      return "CSI backend standby";
    default:
      return "Status unavailable";
  }
}

export function formatSafeStorageError(err: unknown, fallback: string): string {
  const raw = err instanceof Error ? err.message : typeof err === "string" ? err : "";
  for (const [pattern, msg] of STORAGE_ERROR_ALLOWLIST) {
    if (pattern.test(raw)) {
      return msg;
    }
  }
  if (err instanceof ConnectError) {
    switch (err.code) {
      case Code.Unimplemented:
        return "Storage admin API unavailable on current control plane.";
      case Code.Unauthenticated:
        return "UNAUTHENTICATED: operator session expired; sign in again.";
      case Code.PermissionDenied:
        return "PERMISSION_DENIED: you do not have permission for this storage operation.";
      case Code.AlreadyExists:
        return "Storage pool already exists.";
      case Code.NotFound:
        return "Requested storage pool or backend was not found.";
      case Code.Unavailable:
        return "Storage backend or cluster API is temporarily unavailable.";
      case Code.DeadlineExceeded:
        return "Storage operation timed out while waiting for cluster state.";
      default:
        return fallback;
    }
  }
  return fallback;
}

export function formatSafeStorageStatus(raw: string, status?: StorageBackendStatus): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    return "";
  }
  for (const [pattern, msg] of STORAGE_ERROR_ALLOWLIST) {
    if (pattern.test(trimmed)) {
      return msg;
    }
  }
  for (const [pattern, msg] of STORAGE_STATUS_ALLOWLIST) {
    if (pattern.test(trimmed)) {
      return msg;
    }
  }
  const podCountMatch = /^(\d+)\/(\d+)\s+CSI pods ready$/i.exec(trimmed);
  if (podCountMatch) {
    return `${podCountMatch[1]}/${podCountMatch[2]} CSI pods ready`;
  }
  return safeDefaultBackendStatus(status);
}

export function normalizeLocalPath(raw: string): string {
  const collapsed = raw.trim().replace(/\/+/g, "/");
  if (collapsed.length > 1 && collapsed.endsWith("/")) {
    return collapsed.slice(0, -1);
  }
  return collapsed;
}

export function validateLocalPath(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) {
    return "Local node path is required.";
  }
  if (/\s/.test(trimmed)) {
    return "Local path cannot contain whitespace.";
  }
  if (!trimmed.startsWith("/")) {
    return "Local path must be an absolute path.";
  }
  if (trimmed.split("/").some((seg) => seg === "." || seg === "..")) {
    return "Local path cannot contain '.' or '..' traversal segments.";
  }
  const normalized = normalizeLocalPath(trimmed);
  for (const forbidden of FORBIDDEN_SYSTEM_PREFIXES) {
    if (normalized === forbidden || normalized.startsWith(`${forbidden}/`)) {
      return `Path '${normalized}' is reserved for Talos/Kubernetes system state.`;
    }
  }
  if (!normalized.startsWith("/var/lib/") && !normalized.startsWith("/var/mnt/")) {
    return "Local path must live under /var/lib/... or /var/mnt/...";
  }
  if (normalized.split("/").filter(Boolean).length < 3) {
    return "Specify a dedicated subdirectory under /var/lib/ or /var/mnt/.";
  }
  return null;
}

export function validateNfsExportPath(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) {
    return "NFS export path is required.";
  }
  if (/\s/.test(trimmed)) {
    return "NFS export path cannot contain whitespace.";
  }
  if (!trimmed.startsWith("/")) {
    return "NFS export path must start with '/'.";
  }
  if (trimmed.split("/").some((seg) => seg === "." || seg === "..")) {
    return "NFS export path cannot contain '.' or '..' segments.";
  }
  return null;
}

export function validateNfsMountOptions(raw: string): { options: string[]; error: string | null } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { options: [], error: null };
  }
  const parts = trimmed.split(",");
  const options: string[] = [];
  const seenKeys = new Set<string>();
  for (const part of parts) {
    const token = part.trim();
    if (!token) {
      return { options: [], error: "NFS mount options cannot contain empty entries." };
    }
    if (/\s/.test(token)) {
      return { options: [], error: "NFS mount options cannot contain whitespace." };
    }
    const eqIdx = token.indexOf("=");
    if (eqIdx === -1) {
      if (!NFS_BOOLEAN_MOUNT_OPTIONS.has(token)) {
        return { options: [], error: `Unsupported NFS mount option '${token}'.` };
      }
      if (seenKeys.has(token)) {
        return { options: [], error: `Duplicate NFS mount option '${token}'.` };
      }
      seenKeys.add(token);
      options.push(token);
      continue;
    }
    const key = token.slice(0, eqIdx);
    const val = token.slice(eqIdx + 1);
    let keyGroup = key;
    let valid = false;
    switch (key) {
      case "nfsvers":
      case "vers":
        keyGroup = "nfsvers";
        valid = NFS_VERSION_VALUES.has(val);
        break;
      case "proto":
        valid = val === "tcp";
        break;
      case "rsize":
      case "wsize": {
        if (/^\d+$/.test(val)) {
          const num = Number.parseInt(val, 10);
          valid = num >= 4096 && num <= 1048576;
        }
        break;
      }
      case "timeo": {
        if (/^\d+$/.test(val)) {
          const num = Number.parseInt(val, 10);
          valid = num >= 1 && num <= 6000;
        }
        break;
      }
      case "retrans": {
        if (/^\d+$/.test(val)) {
          const num = Number.parseInt(val, 10);
          valid = num >= 1 && num <= 100;
        }
        break;
      }
      case "actimeo": {
        if (/^\d+$/.test(val)) {
          const num = Number.parseInt(val, 10);
          valid = num >= 0 && num <= 3600;
        }
        break;
      }
      case "nconnect": {
        if (/^\d+$/.test(val)) {
          const num = Number.parseInt(val, 10);
          valid = num >= 1 && num <= 16;
        }
        break;
      }
      case "lookupcache":
        valid = NFS_LOOKUPCACHE_VALUES.has(val);
        break;
      case "sec":
        valid = NFS_SEC_VALUES.has(val);
        break;
      default:
        valid = false;
        break;
    }
    if (!valid) {
      return { options: [], error: `Unsupported NFS mount option '${token}'.` };
    }
    if (seenKeys.has(keyGroup)) {
      return { options: [], error: `Duplicate NFS mount option '${key}'.` };
    }
    seenKeys.add(keyGroup);
    options.push(token);
  }
  return { options, error: null };
}

function backendLabel(kind: StorageBackendKind): string {
  switch (kind) {
    case StorageBackendKind.NFS:
      return "NFS";
    case StorageBackendKind.ISCSI:
      return "iSCSI / SAN";
    case StorageBackendKind.LOCAL_PATH:
      return "Local Path";
    case StorageBackendKind.LONGHORN:
      return "Longhorn HCI";
    case StorageBackendKind.ROOK_CEPH:
      return "Rook-Ceph HCI";
    default:
      return "Storage";
  }
}

function inferKindFromPool(pool: StoragePool | null, backends: StorageBackend[]): StorageBackendKind {
  if (!pool) return StorageBackendKind.NFS;
  const matched = backends.find((b) => b.id === pool.backendId || b.csiDriver === pool.csiDriver);
  if (matched && matched.kind !== StorageBackendKind.UNSPECIFIED) {
    return matched.kind;
  }
  const lower = pool.csiDriver.toLowerCase();
  if (lower.includes("local-path")) return StorageBackendKind.LOCAL_PATH;
  if (lower.includes("nfs")) return StorageBackendKind.NFS;
  if (lower.includes("iscsi") || lower.includes("democratic")) return StorageBackendKind.ISCSI;
  if (lower.includes("longhorn")) return StorageBackendKind.LONGHORN;
  if (lower.includes("ceph") || lower.includes("rook")) return StorageBackendKind.ROOK_CEPH;
  return StorageBackendKind.NFS;
}

function buildInitialLocalRows(
  mode: "create" | "edit",
  editPool: StoragePool | null,
  backends: StorageBackend[],
  nodes: Node[],
  nextId: () => number
): LocalPathRow[] {
  const defaultNode = nodes[0]?.name || DEFAULT_NON_LISTED_NODE;
  if (mode === "edit") {
    const localBackend = backends.find((b) => b.kind === StorageBackendKind.LOCAL_PATH);
    const lockExisting = (editPool?.boundPvcCount ?? 0) > 0;
    const rows: LocalPathRow[] = [];
    for (const entry of localBackend?.localPathMap ?? []) {
      for (const p of entry.paths) {
        rows.push({
          rowId: nextId(),
          node: entry.node || DEFAULT_NON_LISTED_NODE,
          path: p,
          locked: lockExisting,
        });
      }
    }
    if (rows.length > 0) {
      return rows;
    }
  }
  return [{ rowId: nextId(), node: defaultNode, path: "/var/mnt/local-path", locked: false }];
}

export function StorageBackendDrawer({
  open,
  mode,
  initialBackendKind,
  editPool,
  backends,
  pools,
  nodes,
  singleNodeCluster,
  suppressEscape = false,
  onClose,
}: StorageBackendDrawerProps) {
  const upsertStorageBackend = useClusterStore((s) => s.upsertStorageBackend);
  const upsertStoragePool = useClusterStore((s) => s.upsertStoragePool);
  const setReconcilingDefaultPool = useClusterStore((s) => s.setReconcilingDefaultPool);
  const applyMutationReceipt = useClusterStore((s) => s.applyMutationReceipt);
  const refreshAll = useClusterStore((s) => s.refreshAll);

  const headingId = useId();
  const mountedRef = useRef(true);
  const submittingRef = useRef(false);
  const submitSeqRef = useRef(0);
  const rowSeqRef = useRef(1);
  const chapPasswordRef = useRef<HTMLInputElement | null>(null);
  const iscsiConfigYamlRef = useRef<HTMLTextAreaElement | null>(null);
  const initialEditLocalPairsRef = useRef<Set<string>>(new Set());
  const initialEditNfsRef = useRef<{ server: string; share: string; mountOptions: string } | null>(
    null
  );

  const nextRowId = () => {
    const id = rowSeqRef.current;
    rowSeqRef.current += 1;
    return id;
  };

  const [backendKind, setBackendKind] = useState<StorageBackendKind>(initialBackendKind);
  const [poolName, setPoolName] = useState(DEFAULT_POOL_NAME_BY_KIND[initialBackendKind]);
  const [reclaimPolicy, setReclaimPolicy] = useState<"Retain" | "Delete">("Retain");
  const [setDefault, setSetDefault] = useState(false);

  const [nfsServer, setNfsServer] = useState("192.168.200.40");
  const [nfsShare, setNfsShare] = useState("/mnt/tank/archive");
  const [nfsOptions, setNfsOptions] = useState("nfsvers=4.1,hard");

  const [iscsiDriverType, setIscsiDriverType] = useState("iscsi");
  const [iscsiPortal, setIscsiPortal] = useState("192.168.200.50:3260");
  const [iscsiIqn, setIscsiIqn] = useState("iqn.2026-12.lab:storage");
  const [iscsiFsType, setIscsiFsType] = useState("ext4");
  const [iscsiChapUser, setIscsiChapUser] = useState("");

  const [localRows, setLocalRows] = useState<LocalPathRow[]>(() =>
    buildInitialLocalRows(mode, editPool, backends, nodes, nextRowId)
  );

  const [longhornReplicas, setLonghornReplicas] = useState(singleNodeCluster ? "1" : "3");
  const [longhornMigratable, setLonghornMigratable] = useState(true);
  const [longhornSelector, setLonghornSelector] = useState("");

  const [cephReplicas, setCephReplicas] = useState(singleNodeCluster ? "1" : "3");
  const [cephEnableFsRwx, setCephEnableFsRwx] = useState(true);

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const clearSensitiveInputs = () => {
    if (chapPasswordRef.current) {
      chapPasswordRef.current.value = "";
    }
    if (iscsiConfigYamlRef.current) {
      iscsiConfigYamlRef.current.value = "";
    }
  };

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      submitSeqRef.current += 1;
      submittingRef.current = false;
      clearSensitiveInputs();
    };
  }, []);

  useEffect(() => {
    if (!open) {
      clearSensitiveInputs();
      submitSeqRef.current += 1;
      submittingRef.current = false;
      initialEditLocalPairsRef.current = new Set();
      initialEditNfsRef.current = null;
      setSubmitting(false);
      setFormError(null);
      return;
    }

    submitSeqRef.current += 1;
    submittingRef.current = false;
    setSubmitting(false);
    setFormError(null);
    clearSensitiveInputs();

    if (mode === "edit" && editPool) {
      const inferred = inferKindFromPool(editPool, backends);
      const localBackend = backends.find((b) => b.kind === StorageBackendKind.LOCAL_PATH);
      const baselinePairs = new Set<string>();
      for (const entry of localBackend?.localPathMap ?? []) {
        const nodeKey = entry.node || DEFAULT_NON_LISTED_NODE;
        for (const p of entry.paths) {
          baselinePairs.add(`${nodeKey}::${normalizeLocalPath(p)}`);
        }
      }
      initialEditLocalPairsRef.current = baselinePairs;
      const initOpts =
        editPool.parameters?.mountOptions ?? editPool.parameters?.mount_options ?? "nfsvers=4.1,hard";
      initialEditNfsRef.current = {
        server: (editPool.parameters?.server ?? "").trim(),
        share: (editPool.parameters?.share ?? "").trim(),
        mountOptions: initOpts.trim(),
      };
      setBackendKind(inferred);
      setPoolName(editPool.name);
      setReclaimPolicy(editPool.reclaimPolicy === "Delete" ? "Delete" : "Retain");
      setSetDefault(editPool.defaultPool);
      setNfsServer(editPool.parameters?.server ?? "");
      setNfsShare(editPool.parameters?.share ?? "");
      setNfsOptions(initOpts);
      setLocalRows(buildInitialLocalRows("edit", editPool, backends, nodes, nextRowId));
      return;
    }

    initialEditLocalPairsRef.current = new Set();
    initialEditNfsRef.current = null;
    const kind =
      initialBackendKind === StorageBackendKind.UNSPECIFIED
        ? StorageBackendKind.NFS
        : initialBackendKind;
    setBackendKind(kind);
    const baseName = DEFAULT_POOL_NAME_BY_KIND[kind] || "storage-pool";
    const taken = new Set(pools.map((p) => p.name));
    setPoolName(taken.has(baseName) ? `${baseName}-02` : baseName);
    setReclaimPolicy("Retain");
    setSetDefault(false);
    setNfsServer("192.168.200.40");
    setNfsShare("/mnt/tank/archive");
    setNfsOptions("nfsvers=4.1,hard");
    setIscsiDriverType("iscsi");
    setIscsiPortal("192.168.200.50:3260");
    setIscsiIqn("iqn.2026-12.lab:storage");
    setIscsiFsType("ext4");
    setIscsiChapUser("");
    setLocalRows(buildInitialLocalRows("create", null, backends, nodes, nextRowId));
    setLonghornReplicas(singleNodeCluster ? "1" : "3");
    setLonghornMigratable(true);
    setLonghornSelector("");
    setCephReplicas(singleNodeCluster ? "1" : "3");
    setCephEnableFsRwx(true);
  }, [open, mode, initialBackendKind, editPool?.name, singleNodeCluster]);

  useEffect(() => {
    if (!open || suppressEscape) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        clearSensitiveInputs();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, suppressEscape, onClose]);

  if (!open) return null;

  const currentDefaultPool = pools.find((p) => p.defaultPool)?.name ?? "none";
  const targetBackend = backends.find((b) => b.kind === backendKind);
  const willActivateBackend =
    mode === "create" && targetBackend?.status === StorageBackendStatus.STANDBY;
  const trimmedPoolName = poolName.trim();

  const liveEditPool =
    mode === "edit" && editPool
      ? pools.find((p) => p.name === editPool.name) ?? null
      : null;
  const liveLocalBackend = backends.find((b) => b.kind === StorageBackendKind.LOCAL_PATH);
  const editHasLiveBoundPvcs =
    mode === "edit" &&
    ((liveEditPool?.boundPvcCount ?? editPool?.boundPvcCount ?? 0) > 0 ||
      (liveLocalBackend?.boundPvcCount ?? 0) > 0);
  const liveServerLocalPairs = new Set<string>();
  for (const entry of liveLocalBackend?.localPathMap ?? []) {
    const nodeKey = entry.node || DEFAULT_NON_LISTED_NODE;
    for (const p of entry.paths) {
      liveServerLocalPairs.add(`${nodeKey}::${normalizeLocalPath(p)}`);
    }
  }
  const isRowLocked = (row: LocalPathRow): boolean => {
    if (row.locked) return true;
    if (!editHasLiveBoundPvcs) return false;
    const key = `${row.node.trim() || DEFAULT_NON_LISTED_NODE}::${normalizeLocalPath(row.path)}`;
    return liveServerLocalPairs.has(key);
  };

  const handleKindChange = (nextKind: StorageBackendKind) => {
    clearSensitiveInputs();
    setIscsiChapUser("");
    setFormError(null);
    setBackendKind(nextKind);
    if (mode === "create") {
      const baseName = DEFAULT_POOL_NAME_BY_KIND[nextKind] || "storage-pool";
      const taken = new Set(pools.map((p) => p.name));
      setPoolName(taken.has(baseName) ? `${baseName}-02` : baseName);
    }
  };

  const handleAddLocalRow = () => {
    setFormError(null);
    const defaultNode = nodes[0]?.name || DEFAULT_NON_LISTED_NODE;
    setLocalRows((prev) => [...prev, { rowId: nextRowId(), node: defaultNode, path: "", locked: false }]);
  };

  const handleRemoveLocalRow = (rowId: number) => {
    setFormError(null);
    setLocalRows((prev) => {
      const target = prev.find((r) => r.rowId === rowId);
      if (target && isRowLocked(target)) return prev;
      if (prev.length <= 1) return prev;
      return prev.filter((r) => r.rowId !== rowId);
    });
  };

  const buildLocalPathEntries = (): { entries: LocalPathNodeEntry[]; error: string | null } => {
    if (localRows.length === 0) {
      return { entries: [], error: "Add at least one node local path." };
    }
    const byNode = new Map<string, string[]>();
    const seenPairs = new Set<string>();
    for (const row of localRows) {
      const nodeKey = row.node.trim() || DEFAULT_NON_LISTED_NODE;
      const err = validateLocalPath(row.path);
      if (err) {
        return { entries: [], error: err };
      }
      const normPath = normalizeLocalPath(row.path);
      const pairKey = `${nodeKey}::${normPath}`;
      if (seenPairs.has(pairKey)) {
        return { entries: [], error: `Duplicate path '${normPath}' on node '${nodeKey}'.` };
      }
      seenPairs.add(pairKey);
      const list = byNode.get(nodeKey) ?? [];
      list.push(normPath);
      byNode.set(nodeKey, list);
    }
    return {
      entries: Array.from(byNode.entries()).map(([node, paths]) =>
        create(LocalPathNodeEntrySchema, { node, paths })
      ),
      error: null,
    };
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submittingRef.current) return;

    const form = event.currentTarget;
    if (!form.checkValidity()) {
      const firstInvalid = form.querySelector<HTMLElement>(":invalid");
      if (firstInvalid) {
        syncFieldAria(firstInvalid, true, true);
        firstInvalid.focus();
      }
      return;
    }

    setFormError(null);
    const trimmedName = poolName.trim();

    if (mode === "create") {
      if (!DNS_1123_LABEL_RE.test(trimmedName)) {
        setFormError("Pool name must be a valid lowercase DNS-1123 label (1–63 chars).");
        return;
      }
      if (pools.some((p) => p.name === trimmedName)) {
        setFormError(`Storage pool '${trimmedName}' already exists.`);
        return;
      }
    }

    let nfsPayload: { server: string; share: string; mountOptions: string[] } | undefined;
    let localPathPayload: { nodePathMap: LocalPathNodeEntry[] } | undefined;
    let iscsiPayload:
      | {
          driverType: string;
          portal: string;
          iqn: string;
          fsType: string;
          chapUsername: string;
          chapPassword: string;
          driverConfigYaml: string;
        }
      | undefined;
    let longhornPayload:
      | { numberOfReplicas: number; migratable: boolean; diskSelector: string }
      | undefined;
    let rookCephPayload: { replicaSize: number; enableCephfsRwx: boolean } | undefined;

    if (backendKind === StorageBackendKind.NFS) {
      const serverTrimmed = nfsServer.trim();
      if (!serverTrimmed || /\s/.test(serverTrimmed) || serverTrimmed.includes("://")) {
        setFormError("Enter a valid NFS server IP or hostname (without URL scheme).");
        return;
      }
      const shareErr = validateNfsExportPath(nfsShare);
      if (shareErr) {
        setFormError(shareErr);
        return;
      }
      const optsCheck = validateNfsMountOptions(nfsOptions);
      if (optsCheck.error) {
        setFormError(optsCheck.error);
        return;
      }
      nfsPayload = {
        server: serverTrimmed,
        share: nfsShare.trim(),
        mountOptions: optsCheck.options,
      };
    } else if (backendKind === StorageBackendKind.LOCAL_PATH) {
      const built = buildLocalPathEntries();
      if (built.error) {
        setFormError(built.error);
        return;
      }
      localPathPayload = { nodePathMap: built.entries };
    } else if (backendKind === StorageBackendKind.ISCSI) {
      const portalTrimmed = iscsiPortal.trim();
      const iqnTrimmed = iscsiIqn.trim();
      if (!portalTrimmed || /\s/.test(portalTrimmed)) {
        setFormError("Target portal (host:port) is required.");
        return;
      }
      if (!/^(iqn\.|eui\.|naa\.)\S+$/i.test(iqnTrimmed)) {
        setFormError("Target IQN must start with iqn., eui., or naa.");
        return;
      }
    } else if (backendKind === StorageBackendKind.LONGHORN) {
      const rep = singleNodeCluster ? 1 : Number.parseInt(longhornReplicas, 10) || 1;
      if (rep < 1 || rep > 3) {
        setFormError("Longhorn replica count must be between 1 and 3.");
        return;
      }
      longhornPayload = {
        numberOfReplicas: rep,
        migratable: longhornMigratable,
        diskSelector: longhornSelector.trim(),
      };
    } else if (backendKind === StorageBackendKind.ROOK_CEPH) {
      const rep = singleNodeCluster ? 1 : Number.parseInt(cephReplicas, 10) || 1;
      if (rep < 1 || rep > 3) {
        setFormError("Rook-Ceph replica size must be between 1 and 3.");
        return;
      }
      rookCephPayload = {
        replicaSize: rep,
        enableCephfsRwx: cephEnableFsRwx,
      };
    }

    let submittedChapPassword = chapPasswordRef.current?.value ?? "";
    let submittedDriverConfigYaml = iscsiConfigYamlRef.current?.value ?? "";
    clearSensitiveInputs();

    if (mode === "edit" && editPool) {
      const latestState = useClusterStore.getState();
      const latestPool = latestState.storagePools.find((p) => p.name === editPool.name);
      if (!latestPool) {
        setFormError(`Storage pool '${editPool.name}' no longer exists; close and reopen to refresh.`);
        submittedChapPassword = "";
        submittedDriverConfigYaml = "";
        return;
      }
      if (latestPool.draining) {
        setFormError(`Storage pool '${editPool.name}' is draining and cannot be edited.`);
        submittedChapPassword = "";
        submittedDriverConfigYaml = "";
        return;
      }
      if (backendKind === StorageBackendKind.LOCAL_PATH && localPathPayload) {
        const latestLocalBackend = latestState.storageBackends.find(
          (b) => b.kind === StorageBackendKind.LOCAL_PATH
        );
        const latestServerPairs = new Set<string>();
        for (const entry of latestLocalBackend?.localPathMap ?? []) {
          const nodeKey = entry.node || DEFAULT_NON_LISTED_NODE;
          for (const p of entry.paths) {
            latestServerPairs.add(`${nodeKey}::${normalizeLocalPath(p)}`);
          }
        }
        const baselinePairs = initialEditLocalPairsRef.current;
        const pairsDrifted =
          latestServerPairs.size !== baselinePairs.size ||
          Array.from(baselinePairs).some((k) => !latestServerPairs.has(k));
        if (pairsDrifted) {
          setFormError(
            "Node local paths changed on the cluster while editing; close and reopen Edit Paths."
          );
          submittedChapPassword = "";
          submittedDriverConfigYaml = "";
          return;
        }
        const latestBoundCount =
          (latestPool.boundPvcCount ?? 0) > 0 || (latestLocalBackend?.boundPvcCount ?? 0) > 0;
        if (latestBoundCount) {
          const submittedPairs = new Set<string>();
          for (const entry of localPathPayload.nodePathMap) {
            const nodeKey = entry.node || DEFAULT_NON_LISTED_NODE;
            for (const p of entry.paths) {
              submittedPairs.add(`${nodeKey}::${normalizeLocalPath(p)}`);
            }
          }
          const removedLockedPath = Array.from(latestServerPairs).some((k) => !submittedPairs.has(k));
          if (removedLockedPath) {
            setFormError(
              "Bound PVCs appeared on this pool; active local paths cannot be removed. Reopen Edit Paths to refresh."
            );
            submittedChapPassword = "";
            submittedDriverConfigYaml = "";
            return;
          }
        }
      } else if (backendKind === StorageBackendKind.NFS && initialEditNfsRef.current) {
        const latestOpts =
          latestPool.parameters?.mountOptions ??
          latestPool.parameters?.mount_options ??
          "nfsvers=4.1,hard";
        const latestNfs = {
          server: (latestPool.parameters?.server ?? "").trim(),
          share: (latestPool.parameters?.share ?? "").trim(),
          mountOptions: latestOpts.trim(),
        };
        if (
          latestNfs.server !== initialEditNfsRef.current.server ||
          latestNfs.share !== initialEditNfsRef.current.share ||
          latestNfs.mountOptions !== initialEditNfsRef.current.mountOptions
        ) {
          setFormError(
            "NFS pool configuration changed on the cluster while editing; close and reopen Edit."
          );
          submittedChapPassword = "";
          submittedDriverConfigYaml = "";
          return;
        }
      }
    }

    if (backendKind === StorageBackendKind.ISCSI) {
      iscsiPayload = {
        driverType: iscsiDriverType,
        portal: iscsiPortal.trim(),
        iqn: iscsiIqn.trim(),
        fsType: iscsiFsType,
        chapUsername: iscsiChapUser.trim(),
        chapPassword: submittedChapPassword,
        driverConfigYaml: submittedDriverConfigYaml,
      };
    }

    const reqSeq = ++submitSeqRef.current;
    const startEpoch = useClusterStore.getState().sessionEpoch;
    const isCurrent = () =>
      mountedRef.current &&
      submitSeqRef.current === reqSeq &&
      useClusterStore.getState().sessionEpoch === startEpoch;

    submittingRef.current = true;
    setSubmitting(true);

    try {
      if (mode === "edit" && editPool) {
        const res = await storageAdminClient.updateStoragePool({
          name: editPool.name,
          localPath: localPathPayload,
          nfs: nfsPayload,
        });
        if (!isCurrent()) return;
        if (res.backend) upsertStorageBackend(res.backend);
        if (res.pool) upsertStoragePool(res.pool);
        applyMutationReceipt(res.receipt);
        void refreshAll();
        onClose();
        return;
      }

      const res = await storageAdminClient.createStoragePool({
        name: trimmedName,
        backendKind,
        reclaimPolicy,
        setDefault,
        nfs: nfsPayload,
        iscsi: iscsiPayload,
        localPath: localPathPayload,
        longhorn: longhornPayload,
        rookCeph: rookCephPayload,
      });
      if (!isCurrent()) return;
      if (res.backend) upsertStorageBackend(res.backend);
      if (res.pool) {
        upsertStoragePool(res.pool);
        if (setDefault && !res.pool.defaultPool) {
          setReconcilingDefaultPool(res.pool.name);
        }
      } else if (setDefault) {
        setReconcilingDefaultPool(trimmedName);
      }
      applyMutationReceipt(res.receipt);
      void refreshAll();
      onClose();
    } catch (err) {
      if (!isCurrent()) return;
      setFormError(formatSafeStorageError(err, "Storage pool operation failed."));
    } finally {
      submittedChapPassword = "";
      submittedDriverConfigYaml = "";
      if (isCurrent()) {
        submittingRef.current = false;
        setSubmitting(false);
      }
    }
  };

  const knownNodeNames = new Set(nodes.map((n) => n.name));
  const extraNodes = Array.from(
    new Set(
      localRows
        .map((r) => r.node)
        .filter((n) => n && n !== DEFAULT_NON_LISTED_NODE && !knownNodeNames.has(n))
    )
  ).map((name) => ({ value: name, label: name }));
  const nodeOptions = [
    ...nodes.map((n) => ({ value: n.name, label: n.name })),
    ...extraNodes,
    { value: DEFAULT_NON_LISTED_NODE, label: "All Other Nodes (default)" },
  ];

  const previewHeadline = `${willActivateBackend ? "Enable adapter · " : ""}${backendLabel(backendKind)} / ${
    trimmedPoolName || "<pool-name>"
  }${
    mode === "edit"
      ? " · Update configuration"
      : setDefault
        ? ` · Switch default from ${currentDefaultPool} → ${trimmedPoolName || "<pool-name>"}`
        : ` · Keep current default (${currentDefaultPool})`
  }`;

  return (
    <div
      data-testid="storage-backend-drawer"
      role="region"
      aria-labelledby={headingId}
      className="fixed inset-y-[36px] right-0 z-30 flex w-[420px] flex-col border-l border-[#3f3f46] bg-[#18181b]"
    >
      <div className="flex items-center justify-between border-b border-[#27272a] px-4 py-3">
        <div>
          <h2 id={headingId} className="text-[13px] font-semibold text-[#fafafa]">
            {mode === "edit"
              ? backendKind === StorageBackendKind.LOCAL_PATH
                ? "Edit Local Paths"
                : "Edit Storage Pool"
              : "Add Storage Backend / Pool"}
          </h2>
          <p className="mono-telemetry text-[11px] text-[#a1a1aa]">
            Storage configuration · Stage 1
          </p>
        </div>
        <button
          type="button"
          aria-label="Close storage backend drawer"
          onClick={() => {
            clearSensitiveInputs();
            onClose();
          }}
          className="rounded-[4px] border border-[#27272a] bg-[#09090b] p-1 text-[#a1a1aa] hover:border-[#3f3f46] hover:text-[#fafafa]"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <form
        noValidate
        onSubmit={(e) => void handleSubmit(e)}
        className="flex flex-1 flex-col overflow-hidden"
      >
        <div className="flex-1 space-y-3.5 overflow-y-auto p-4">
          <div>
            <label
              htmlFor="storage-backend-kind"
              className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-[#a1a1aa]"
            >
              Backend
            </label>
            <select
              id="storage-backend-kind"
              data-testid="storage-backend-kind-select"
              disabled={mode === "edit"}
              value={backendKind}
              onChange={(e) => handleKindChange(Number(e.target.value) as StorageBackendKind)}
              className="mono-telemetry h-[34px] w-full rounded-[4px] border border-[#3f3f46] bg-[#09090b] px-2.5 text-[12px] text-[#fafafa] disabled:opacity-60"
            >
              <option value={StorageBackendKind.NFS}>NFS</option>
              <option value={StorageBackendKind.ISCSI}>iSCSI / SAN</option>
              <option value={StorageBackendKind.LOCAL_PATH}>Local Path</option>
              <option value={StorageBackendKind.LONGHORN}>Longhorn HCI</option>
              <option value={StorageBackendKind.ROOK_CEPH}>Rook-Ceph HCI</option>
            </select>
          </div>

          <div>
            <label
              htmlFor="storage-pool-name"
              className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-[#a1a1aa]"
            >
              Pool Name
            </label>
            <input
              id="storage-pool-name"
              data-testid="storage-pool-name-input"
              type="text"
              required
              readOnly={mode === "edit"}
              disabled={mode === "edit"}
              aria-invalid="false"
              placeholder="nfs-archive"
              value={poolName}
              onChange={(e) => {
                setPoolName(e.target.value);
                syncFieldAria(e.currentTarget, false);
              }}
              onBlur={(e) => syncFieldAria(e.currentTarget, true)}
              className="mono-telemetry h-[34px] w-full rounded-[4px] border border-[#3f3f46] bg-[#09090b] px-2.5 text-[12px] text-[#fafafa] disabled:opacity-60"
            />
          </div>

          {backendKind === StorageBackendKind.NFS ? (
            <div className="space-y-3 border-t border-[#27272a] pt-3">
              <div>
                <label
                  htmlFor="storage-nfs-server"
                  className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-[#a1a1aa]"
                >
                  NFS Server IP / Host
                </label>
                <input
                  id="storage-nfs-server"
                  data-testid="storage-nfs-server-input"
                  type="text"
                  required
                  value={nfsServer}
                  onChange={(e) => setNfsServer(e.target.value)}
                  placeholder="192.168.200.40"
                  className="mono-telemetry h-[34px] w-full rounded-[4px] border border-[#3f3f46] bg-[#09090b] px-2.5 text-[12px] text-[#fafafa]"
                />
              </div>
              <div>
                <label
                  htmlFor="storage-nfs-share"
                  className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-[#a1a1aa]"
                >
                  Export Path
                </label>
                <input
                  id="storage-nfs-share"
                  data-testid="storage-nfs-share-input"
                  type="text"
                  required
                  value={nfsShare}
                  onChange={(e) => setNfsShare(e.target.value)}
                  placeholder="/mnt/tank/archive"
                  className="mono-telemetry h-[34px] w-full rounded-[4px] border border-[#3f3f46] bg-[#09090b] px-2.5 text-[12px] text-[#fafafa]"
                />
              </div>
              <div>
                <label
                  htmlFor="storage-nfs-options"
                  className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-[#a1a1aa]"
                >
                  Mount Options
                </label>
                <input
                  id="storage-nfs-options"
                  data-testid="storage-nfs-options-input"
                  type="text"
                  value={nfsOptions}
                  onChange={(e) => setNfsOptions(e.target.value)}
                  placeholder="nfsvers=4.1,hard"
                  className="mono-telemetry h-[34px] w-full rounded-[4px] border border-[#3f3f46] bg-[#09090b] px-2.5 text-[12px] text-[#fafafa]"
                />
              </div>
            </div>
          ) : null}

          {backendKind === StorageBackendKind.ISCSI ? (
            <div className="space-y-3 border-t border-[#27272a] pt-3">
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label
                    htmlFor="storage-iscsi-driver"
                    className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-[#a1a1aa]"
                  >
                    Driver Type
                  </label>
                  <select
                    id="storage-iscsi-driver"
                    data-testid="storage-iscsi-driver-select"
                    value={iscsiDriverType}
                    onChange={(e) => setIscsiDriverType(e.target.value)}
                    className="mono-telemetry h-[34px] w-full rounded-[4px] border border-[#3f3f46] bg-[#09090b] px-2 text-[12px] text-[#fafafa]"
                  >
                    <option value="iscsi">democratic-csi / iSCSI</option>
                    <option value="freenas-iscsi">TrueNAS / FreeNAS iSCSI</option>
                    <option value="synology-iscsi">Synology iSCSI</option>
                  </select>
                </div>
                <div>
                  <label
                    htmlFor="storage-iscsi-fs"
                    className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-[#a1a1aa]"
                  >
                    Filesystem
                  </label>
                  <select
                    id="storage-iscsi-fs"
                    value={iscsiFsType}
                    onChange={(e) => setIscsiFsType(e.target.value)}
                    className="mono-telemetry h-[34px] w-full rounded-[4px] border border-[#3f3f46] bg-[#09090b] px-2 text-[12px] text-[#fafafa]"
                  >
                    <option value="ext4">ext4</option>
                    <option value="xfs">xfs</option>
                  </select>
                </div>
              </div>
              <div>
                <label
                  htmlFor="storage-iscsi-portal"
                  className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-[#a1a1aa]"
                >
                  Target Portal
                </label>
                <input
                  id="storage-iscsi-portal"
                  data-testid="storage-iscsi-portal-input"
                  type="text"
                  required
                  value={iscsiPortal}
                  onChange={(e) => setIscsiPortal(e.target.value)}
                  placeholder="192.168.200.50:3260"
                  className="mono-telemetry h-[34px] w-full rounded-[4px] border border-[#3f3f46] bg-[#09090b] px-2.5 text-[12px] text-[#fafafa]"
                />
              </div>
              <div>
                <label
                  htmlFor="storage-iscsi-iqn"
                  className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-[#a1a1aa]"
                >
                  Target IQN
                </label>
                <input
                  id="storage-iscsi-iqn"
                  data-testid="storage-iscsi-iqn-input"
                  type="text"
                  required
                  value={iscsiIqn}
                  onChange={(e) => setIscsiIqn(e.target.value)}
                  placeholder="iqn.2026-12.lab:storage"
                  className="mono-telemetry h-[34px] w-full rounded-[4px] border border-[#3f3f46] bg-[#09090b] px-2.5 text-[12px] text-[#fafafa]"
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label
                    htmlFor="storage-iscsi-chap-user"
                    className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-[#a1a1aa]"
                  >
                    CHAP Username (Opt)
                  </label>
                  <input
                    id="storage-iscsi-chap-user"
                    data-testid="storage-iscsi-chap-user-input"
                    type="text"
                    value={iscsiChapUser}
                    onChange={(e) => setIscsiChapUser(e.target.value)}
                    placeholder="san-chap"
                    className="mono-telemetry h-[34px] w-full rounded-[4px] border border-[#3f3f46] bg-[#09090b] px-2.5 text-[12px] text-[#fafafa]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="storage-iscsi-chap-pass"
                    className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-[#a1a1aa]"
                  >
                    CHAP Secret (Opt)
                  </label>
                  <input
                    ref={chapPasswordRef}
                    id="storage-iscsi-chap-pass"
                    data-testid="storage-iscsi-chap-pass-input"
                    type="password"
                    autoComplete="new-password"
                    placeholder="K8s Secret only"
                    className="mono-telemetry h-[34px] w-full rounded-[4px] border border-[#3f3f46] bg-[#09090b] px-2.5 text-[12px] text-[#fafafa]"
                  />
                </div>
              </div>
              <div>
                <label
                  htmlFor="storage-iscsi-config"
                  className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-[#a1a1aa]"
                >
                  Driver Config YAML (Optional)
                </label>
                <textarea
                  ref={iscsiConfigYamlRef}
                  id="storage-iscsi-config"
                  data-testid="storage-iscsi-config-textarea"
                  placeholder="driver: freenas-iscsi"
                  className="mono-telemetry min-h-[54px] w-full rounded-[4px] border border-[#3f3f46] bg-[#09090b] p-2 text-[12px] text-[#fafafa]"
                />
              </div>
            </div>
          ) : null}

          {backendKind === StorageBackendKind.LOCAL_PATH ? (
            <div className="space-y-2.5 border-t border-[#27272a] pt-3">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium uppercase tracking-wider text-[#a1a1aa]">
                  Node Local Paths
                </span>
                <button
                  type="button"
                  data-testid="storage-add-local-path-btn"
                  onClick={handleAddLocalRow}
                  className="rounded-[4px] border border-[#3f3f46] bg-[#09090b] px-2 py-1 text-[11px] font-medium text-[#fafafa] hover:border-[#a78bfa]"
                >
                  + Add Path
                </button>
              </div>
              {localRows.map((row, idx) => {
                const locked = isRowLocked(row);
                return (
                <div
                  key={row.rowId}
                  data-testid={`local-path-row-${idx}`}
                  className="space-y-2 rounded-[4px] border border-[#27272a] bg-[#09090b] p-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <select
                      aria-label={`Node for path ${idx + 1}`}
                      data-testid={`local-path-node-${idx}`}
                      disabled={locked}
                      value={row.node}
                      onChange={(e) => {
                        const val = e.target.value;
                        setLocalRows((prev) =>
                          prev.map((r) => (r.rowId === row.rowId ? { ...r, node: val } : r))
                        );
                      }}
                      className="mono-telemetry h-[30px] flex-1 rounded-[4px] border border-[#3f3f46] bg-[#18181b] px-2 text-[11px] text-[#fafafa] disabled:opacity-60"
                    >
                      {nodeOptions.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                    <span
                      tabIndex={locked ? 0 : undefined}
                      title={
                        locked
                          ? "Bound PVCs prevent removing an active path"
                          : "Remove path entry"
                      }
                    >
                      <button
                        type="button"
                        data-testid={`remove-local-path-${idx}`}
                        disabled={locked || localRows.length <= 1}
                        onClick={() => handleRemoveLocalRow(row.rowId)}
                        className="h-[30px] rounded-[4px] border border-[#27272a] bg-[#18181b] px-2 text-[11px] text-[#a1a1aa] hover:border-[#f43f5e]/50 hover:text-[#f43f5e] disabled:cursor-not-allowed disabled:opacity-45"
                      >
                        Remove
                      </button>
                    </span>
                  </div>
                  <input
                    aria-label={`Local directory path ${idx + 1}`}
                    data-testid={`local-path-input-${idx}`}
                    type="text"
                    required
                    readOnly={locked}
                    disabled={locked}
                    value={row.path}
                    onChange={(e) => {
                      const val = e.target.value;
                      setLocalRows((prev) =>
                        prev.map((r) => (r.rowId === row.rowId ? { ...r, path: val } : r))
                      );
                    }}
                    placeholder="/var/mnt/fast-nvme"
                    className="mono-telemetry h-[32px] w-full rounded-[4px] border border-[#3f3f46] bg-[#18181b] px-2 text-[12px] text-[#fafafa] disabled:opacity-60"
                  />
                </div>
                );
              })}
            </div>
          ) : null}

          {backendKind === StorageBackendKind.LONGHORN ? (
            <div className="space-y-3 border-t border-[#27272a] pt-3">
              {singleNodeCluster ? (
                <div className="rounded-[4px] border border-[#62491c] bg-[#251f12] px-3 py-2 text-[11px] text-[#fcd477]">
                  Single-node cluster detected: Longhorn replicas are locked to 1 (no HA copy).
                </div>
              ) : null}
              <div>
                <label
                  htmlFor="storage-longhorn-replicas"
                  className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-[#a1a1aa]"
                >
                  Replicas
                </label>
                <select
                  id="storage-longhorn-replicas"
                  disabled={singleNodeCluster}
                  value={longhornReplicas}
                  onChange={(e) => setLonghornReplicas(e.target.value)}
                  className="mono-telemetry h-[34px] w-full rounded-[4px] border border-[#3f3f46] bg-[#09090b] px-2 text-[12px] text-[#fafafa] disabled:opacity-60"
                >
                  <option value="1">1 · Single node</option>
                  {!singleNodeCluster ? <option value="2">2 · Replicated</option> : null}
                  {!singleNodeCluster ? <option value="3">3 · HA Replicated</option> : null}
                </select>
              </div>
              <label className="flex items-center gap-2 text-[12px] text-[#fafafa]">
                <input
                  type="checkbox"
                  checked={longhornMigratable}
                  onChange={(e) => setLonghornMigratable(e.target.checked)}
                  className="h-3.5 w-3.5 accent-[#8b5cf6]"
                />
                <span>Enable RWX live migration support</span>
              </label>
              <div>
                <label
                  htmlFor="storage-longhorn-selector"
                  className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-[#a1a1aa]"
                >
                  Disk Selector (Optional)
                </label>
                <input
                  id="storage-longhorn-selector"
                  type="text"
                  value={longhornSelector}
                  onChange={(e) => setLonghornSelector(e.target.value)}
                  placeholder="nvme,fast"
                  className="mono-telemetry h-[34px] w-full rounded-[4px] border border-[#3f3f46] bg-[#09090b] px-2.5 text-[12px] text-[#fafafa]"
                />
              </div>
            </div>
          ) : null}

          {backendKind === StorageBackendKind.ROOK_CEPH ? (
            <div className="space-y-3 border-t border-[#27272a] pt-3">
              {singleNodeCluster ? (
                <div className="rounded-[4px] border border-[#62491c] bg-[#251f12] px-3 py-2 text-[11px] text-[#fcd477]">
                  Single-node cluster detected: Rook-Ceph replica size is locked to 1.
                </div>
              ) : null}
              <div>
                <label
                  htmlFor="storage-ceph-replicas"
                  className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-[#a1a1aa]"
                >
                  Replica Size
                </label>
                <select
                  id="storage-ceph-replicas"
                  disabled={singleNodeCluster}
                  value={cephReplicas}
                  onChange={(e) => setCephReplicas(e.target.value)}
                  className="mono-telemetry h-[34px] w-full rounded-[4px] border border-[#3f3f46] bg-[#09090b] px-2 text-[12px] text-[#fafafa] disabled:opacity-60"
                >
                  <option value="1">1 · Single node</option>
                  {!singleNodeCluster ? <option value="2">2 · Replicated</option> : null}
                  {!singleNodeCluster ? <option value="3">3 · HA 3x</option> : null}
                </select>
              </div>
              <label className="flex items-center gap-2 text-[12px] text-[#fafafa]">
                <input
                  type="checkbox"
                  checked={cephEnableFsRwx}
                  onChange={(e) => setCephEnableFsRwx(e.target.checked)}
                  className="h-3.5 w-3.5 accent-[#8b5cf6]"
                />
                <span>Enable CephFS RWX pool</span>
              </label>
            </div>
          ) : null}

          {mode === "create" ? (
            <div className="space-y-3 border-t border-[#27272a] pt-3">
              <div>
                <label
                  htmlFor="storage-reclaim-policy"
                  className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-[#a1a1aa]"
                >
                  Reclaim Policy
                </label>
                <select
                  id="storage-reclaim-policy"
                  data-testid="storage-reclaim-select"
                  value={reclaimPolicy}
                  onChange={(e) => setReclaimPolicy(e.target.value === "Delete" ? "Delete" : "Retain")}
                  className="mono-telemetry h-[34px] w-full rounded-[4px] border border-[#3f3f46] bg-[#09090b] px-2 text-[12px] text-[#fafafa]"
                >
                  <option value="Retain">Retain</option>
                  <option value="Delete">Delete</option>
                </select>
              </div>
              <label className="flex items-center gap-2 text-[12px] text-[#fafafa]">
                <input
                  data-testid="storage-set-default-checkbox"
                  type="checkbox"
                  checked={setDefault}
                  onChange={(e) => setSetDefault(e.target.checked)}
                  className="h-3.5 w-3.5 accent-[#8b5cf6]"
                />
                <span>Set as Default Storage Pool</span>
              </label>
            </div>
          ) : null}

          <div
            data-testid="storage-gitops-preview"
            className="rounded-[4px] border border-[#4c3779] bg-[#211b30] p-3 text-[12px] text-[#ded2ff]"
          >
            <div className="flex items-center gap-1.5 font-semibold text-[#fbbf24]">
              <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
              <span>GitOps dry-run preview</span>
            </div>
            <p className="mono-telemetry mt-1 text-[11px] text-[#fafafa]">{previewHeadline}</p>
            <p className="mt-1 text-[11px] text-[#ded2ff]">
              Existing PVCs stay in place. Review before applying.
            </p>
          </div>

          {formError ? (
            <div
              role="alert"
              data-testid="storage-drawer-error"
              className="rounded-[4px] border border-[#f43f5e]/50 bg-[#32151f] px-3 py-2 text-[12px] text-[#ff8597]"
            >
              {formError}
            </div>
          ) : null}
        </div>

        <div className="flex justify-end gap-2 border-t border-[#27272a] px-4 py-3">
          <button
            type="button"
            onClick={() => {
              clearSensitiveInputs();
              onClose();
            }}
            className="h-8 rounded-[4px] border border-[#27272a] bg-[#09090b] px-3 text-[12px] text-[#a1a1aa] hover:text-[#fafafa]"
          >
            Cancel
          </button>
          <button
            type="submit"
            data-testid="storage-drawer-submit-btn"
            disabled={submitting}
            className="h-8 rounded-[4px] bg-[#8b5cf6] px-3.5 text-[12px] font-semibold text-[#09090b] hover:bg-[#a78bfa] disabled:opacity-50"
          >
            {submitting
              ? "Applying..."
              : mode === "edit"
                ? "Save Pool Changes"
                : "Apply Pool Config"}
          </button>
        </div>
      </form>
    </div>
  );
}
