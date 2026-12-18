import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import {
  AlertTriangle,
  HardDrive,
  Layers,
  Lock,
  RefreshCw,
  Server,
  ShieldCheck,
} from "lucide-react";
import type { Timestamp } from "@bufbuild/protobuf/wkt";
import type { StoragePool } from "@ark/proto/ark/v1/storage_pb";
import {
  DiskClaimPhase,
  DiskClassification,
  DiskTransport,
  HciProvisionTarget,
  type NodeDisk,
} from "@ark/proto/ark/v1/storage_admin_pb";
import { storageAdminClient } from "../api/client";
import { useClusterStore } from "../store/clusterStore";
import { formatBytesGiB } from "../utils/format";
import { formatSafeStorageError } from "./StorageBackendDrawer";

const POOL_NAME_RE = /^[a-z0-9]([a-z0-9-]{0,43}[a-z0-9])?$/;
const MIN_HCI_DISK_BYTES = 1073741824n;
const STALE_DISK_THRESHOLD_MS = 120_000;

export interface NodeDisksPanelProps {
  onModalOpenChange?: (open: boolean) => void;
}

interface DiskEligibility {
  selectable: boolean;
  reason: string;
  badgeLabel: string;
  badgeTone: "blue" | "red" | "amber" | "zinc";
}

interface PreflightResult {
  nodeName: string;
  disks: NodeDisk[];
  target: HciProvisionTarget;
  poolName: string;
  setDefault: boolean;
  verifiedAtMs: number;
}

interface GuidedPatchInfo {
  devPath: string;
  stableId: string;
  yaml: string;
  command: string;
}

interface PartialFailureInfo {
  succeeded: NodeDisk[];
  failed: NodeDisk;
  message: string;
}

interface NodeIdentityCounts {
  stableIdCounts: Map<string, number>;
  wwnCounts: Map<string, number>;
  serialCounts: Map<string, number>;
}

interface PlanSignature {
  nodeName: string;
  target: HciProvisionTarget;
  poolName: string;
  setDefault: boolean;
  stableIds: string[];
}

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function rotr32(x: number, n: number): number {
  return ((x >>> n) | (x << (32 - n))) >>> 0;
}

function sha256Hex(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const bitLen = bytes.length * 8;
  const totalLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(totalLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(totalLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(totalLen - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);
  for (let offset = 0; offset < totalLen; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr32(w[i - 15], 7) ^ rotr32(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr32(w[i - 2], 17) ^ rotr32(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i += 1) {
      const S1 = rotr32(e, 6) ^ rotr32(e, 11) ^ rotr32(e, 25);
      const ch = ((e & f) ^ (~e & g)) >>> 0;
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = rotr32(a, 2) ^ rotr32(a, 13) ^ rotr32(a, 22);
      const maj = ((a & b) ^ (a & c) ^ (b & c)) >>> 0;
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((v) => v.toString(16).padStart(8, "0"))
    .join("");
}

function timestampToMs(ts?: Timestamp): number {
  if (!ts) return 0;
  const ms = Number(ts.seconds) * 1000 + Math.floor((ts.nanos ?? 0) / 1_000_000);
  return Number.isFinite(ms) && ms > 0 ? ms : 0;
}

const PLACEHOLDER_TOKENS = new Set([
  "unknown",
  "none",
  "null",
  "n/a",
  "na",
  "default",
  "generic",
  "unassigned",
  "invalid",
  "placeholder",
]);

function isPlaceholderValue(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed || /\s/.test(trimmed)) return true;
  const lower = trimmed.toLowerCase();
  if (PLACEHOLDER_TOKENS.has(lower)) return true;
  const stripped = lower.replace(/[-.:_]/g, "");
  return /^[0fx]+$/.test(stripped);
}

function isPriority1HardwareStableId(suffix: string): boolean {
  const lower = suffix.toLowerCase();
  if (/^wwn-0x[0-9a-f]{8,}$/.test(lower)) {
    return !/^wwn-0x0+$/.test(lower);
  }
  if (/^nvme-eui\.[0-9a-f]{16,}$/.test(lower)) {
    return !/^nvme-eui\.0+$/.test(lower);
  }
  if (/^nvme-uuid\.[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(lower)) {
    return !/^nvme-uuid\.0+(-0+)*$/.test(lower);
  }
  return false;
}

function isPriority2HardwareStableId(suffix: string): boolean {
  if (!/^(nvme|scsi|ata|virtio|usb|mmc)-[A-Za-z0-9.+:_-]+_[A-Za-z0-9.+:-]+$/i.test(suffix)) {
    return false;
  }
  const sep = suffix.lastIndexOf("_");
  if (sep < 0) return false;
  const serialSuffix = suffix.slice(sep + 1);
  return serialSuffix.length >= 3 && !isPlaceholderValue(serialSuffix);
}

function isValidHardwareWwn(wwn: string): boolean {
  const trimmed = wwn.trim();
  if (!trimmed || isPlaceholderValue(trimmed)) return false;
  const match = /^(?:0x|naa\.|eui\.|t10\.|uuid\.)?([0-9a-fA-F-]{8,})$/i.exec(trimmed);
  if (!match) return false;
  const body = match[1];
  if (isPlaceholderValue(body)) return false;
  return /[1-9a-fA-F]/.test(body);
}

function isValidHardwareSerial(serial: string): boolean {
  const trimmed = serial.trim();
  if (trimmed.length < 3) return false;
  if (/\s/.test(trimmed) || trimmed.includes("/") || trimmed.includes("..")) return false;
  return !isPlaceholderValue(trimmed);
}

export function isValidHardwareStableId(stableId: string): boolean {
  const trimmed = stableId.trim();
  if (!trimmed.startsWith("/dev/disk/by-id/")) return false;
  if (/\s/.test(trimmed)) return false;
  if (trimmed.includes("by-path") || trimmed.includes("bus_path") || trimmed.includes("..")) {
    return false;
  }
  const suffix = trimmed.slice("/dev/disk/by-id/".length);
  if (!suffix || suffix.includes("/") || suffix.includes("-part")) return false;
  return isPriority1HardwareStableId(suffix) || isPriority2HardwareStableId(suffix);
}

function buildNodeIdentityCounts(disks: NodeDisk[]): NodeIdentityCounts {
  const stableIdCounts = new Map<string, number>();
  const wwnCounts = new Map<string, number>();
  const serialCounts = new Map<string, number>();
  for (const d of disks) {
    const sid = d.stableId.trim();
    if (sid) {
      stableIdCounts.set(sid, (stableIdCounts.get(sid) ?? 0) + 1);
    }
    const wwn = d.wwn.trim().toLowerCase();
    if (wwn) {
      wwnCounts.set(wwn, (wwnCounts.get(wwn) ?? 0) + 1);
    }
    const serial = d.serial.trim().toLowerCase();
    if (serial) {
      serialCounts.set(serial, (serialCounts.get(serial) ?? 0) + 1);
    }
  }
  return { stableIdCounts, wwnCounts, serialCounts };
}

function diskProvisionKey(nodeName: string, stableId: string): string {
  return `${nodeName}::${stableId}`;
}

function planMatchesPreflight(preflight: PreflightResult, plan: PlanSignature): boolean {
  if (
    preflight.nodeName !== plan.nodeName ||
    preflight.target !== plan.target ||
    preflight.poolName !== plan.poolName ||
    preflight.setDefault !== plan.setDefault ||
    preflight.disks.length !== plan.stableIds.length
  ) {
    return false;
  }
  const preIds = new Set(preflight.disks.map((d) => d.stableId));
  if (preIds.size !== plan.stableIds.length) return false;
  return plan.stableIds.every((id) => preIds.has(id));
}

function poolMatchesHciTarget(pool: StoragePool, target: HciProvisionTarget): boolean {
  const lowerDriver = pool.csiDriver.toLowerCase();
  const backendId = pool.backendId.toLowerCase();
  switch (target) {
    case HciProvisionTarget.LOCAL_PATH:
      return backendId === "local-path" || lowerDriver.includes("local-path");
    case HciProvisionTarget.LONGHORN:
      return backendId === "longhorn" || lowerDriver.includes("longhorn");
    case HciProvisionTarget.ROOK_CEPH:
      return (
        backendId === "rook-ceph" ||
        lowerDriver.includes("ceph") ||
        lowerDriver.includes("rook")
      );
    default:
      return false;
  }
}

function evaluateDiskEligibility(
  disk: NodeDisk,
  nodeDisksForNode: NodeDisk[],
  nowMs: number,
  inventoryError: string | null,
  alreadyProvisionedIds: Set<string>,
  identityCounts: NodeIdentityCounts
): DiskEligibility {
  if (
    disk.classification === DiskClassification.OS_PROTECTED ||
    nodeDisksForNode.length <= 1
  ) {
    return {
      selectable: false,
      reason: "OS, EFI, STATE, EPHEMERAL, or sole node disk is protected.",
      badgeLabel: "OS DISK · PROTECTED",
      badgeTone: "red",
    };
  }
  if (disk.classification === DiskClassification.MOUNTED_ARK) {
    return {
      selectable: false,
      reason: "Disk is already mounted for Ark storage.",
      badgeLabel: "MOUNTED",
      badgeTone: "zinc",
    };
  }
  if (disk.classification === DiskClassification.IN_USE) {
    return {
      selectable: false,
      reason: "Disk is currently in use or holds existing partitions or filesystems.",
      badgeLabel: "IN USE",
      badgeTone: "amber",
    };
  }
  if (disk.claimPhase === DiskClaimPhase.DEGRADED) {
    return {
      selectable: false,
      reason: "Disk claim is degraded due to identity mismatch or provisioning error.",
      badgeLabel: "DEGRADED",
      badgeTone: "red",
    };
  }
  if (
    alreadyProvisionedIds.has(diskProvisionKey(disk.nodeName, disk.stableId)) ||
    (disk.claimPhase !== DiskClaimPhase.UNCLAIMED &&
      disk.claimPhase !== DiskClaimPhase.UNSPECIFIED) ||
    Boolean(disk.claimedBy.trim())
  ) {
    const label =
      disk.claimPhase === DiskClaimPhase.AWAITING_TALOS_MOUNT
        ? "AWAITING MOUNT"
        : disk.claimPhase === DiskClaimPhase.PROVISIONING
          ? "PROVISIONING"
          : "CLAIMED";
    return {
      selectable: false,
      reason: "Disk is already claimed or provisioned and locked against reformat.",
      badgeLabel: label,
      badgeTone: "amber",
    };
  }
  if (disk.classification !== DiskClassification.FREE_RAW) {
    return {
      selectable: false,
      reason: "Only FREE RAW unclaimed disks can be provisioned.",
      badgeLabel: "LOCKED",
      badgeTone: "zinc",
    };
  }
  if (
    disk.partitionCount > 0 ||
    Boolean(disk.filesystem.trim()) ||
    Boolean(disk.mountpoint.trim())
  ) {
    return {
      selectable: false,
      reason: "Disk has partitions, filesystem signatures, or an active mount point.",
      badgeLabel: "IN USE",
      badgeTone: "amber",
    };
  }
  const trimmedStableId = disk.stableId.trim();
  const trimmedWwn = disk.wwn.trim();
  const trimmedSerial = disk.serial.trim();
  const suffix = trimmedStableId.startsWith("/dev/disk/by-id/")
    ? trimmedStableId.slice("/dev/disk/by-id/".length)
    : "";
  const isPriority1 = isPriority1HardwareStableId(suffix);
  const duplicateStableId = (identityCounts.stableIdCounts.get(trimmedStableId) ?? 0) !== 1;
  const invalidWwn =
    Boolean(trimmedWwn) &&
    (!isValidHardwareWwn(trimmedWwn) ||
      (identityCounts.wwnCounts.get(trimmedWwn.toLowerCase()) ?? 0) !== 1);
  const invalidPriority2Serial =
    !isPriority1 &&
    (!isValidHardwareSerial(trimmedSerial) ||
      (identityCounts.serialCounts.get(trimmedSerial.toLowerCase()) ?? 0) !== 1 ||
      !suffix.toLowerCase().endsWith(`_${trimmedSerial.toLowerCase()}`));
  if (
    !isValidHardwareStableId(trimmedStableId) ||
    duplicateStableId ||
    invalidWwn ||
    invalidPriority2Serial
  ) {
    return {
      selectable: false,
      reason:
        "Missing, placeholder, or duplicate hardware /dev/disk/by-id WWN/EUI/NGUID or unique serial (bus_path and by-path are forbidden).",
      badgeLabel: "UNIDENTIFIABLE",
      badgeTone: "red",
    };
  }
  if (disk.sizeBytes < MIN_HCI_DISK_BYTES) {
    return {
      selectable: false,
      reason: "Disk capacity must be at least 1 GiB for HCI pool provisioning.",
      badgeLabel: "TOO SMALL",
      badgeTone: "zinc",
    };
  }
  const obsMs = timestampToMs(disk.observedAt);
  if (obsMs <= 0 || nowMs - obsMs > STALE_DISK_THRESHOLD_MS) {
    return {
      selectable: false,
      reason: "Disk inventory timestamp is missing or stale (>120s); refresh disks.",
      badgeLabel: "STALE",
      badgeTone: "amber",
    };
  }
  if (inventoryError) {
    return {
      selectable: false,
      reason: "Disk probe reported an inventory error; refresh before selecting.",
      badgeLabel: "LOCKED",
      badgeTone: "amber",
    };
  }
  return {
    selectable: true,
    reason: "Eligible FREE RAW disk with verified unique hardware identifier.",
    badgeLabel: "FREE RAW",
    badgeTone: "blue",
  };
}

function validateDiskForLiveProvision(
  verifiedDisk: NodeDisk,
  poolName: string,
  target: HciProvisionTarget,
  liveState: {
    storagePools: StoragePool[];
    nodeDisks: NodeDisk[];
    nodeDisksError: string | null;
  },
  provisionedKeys: Set<string>,
  nowMs: number
): string | null {
  const livePool = liveState.storagePools.find((p) => p.name === poolName) ?? null;
  if (livePool?.draining) {
    return `Target pool '${livePool.name}' is draining.`;
  }
  if (livePool && !poolMatchesHciTarget(livePool, target)) {
    return `Target pool '${livePool.name}' belongs to a different storage backend.`;
  }
  const liveNodeDisks = liveState.nodeDisks.filter((d) => d.nodeName === verifiedDisk.nodeName);
  const liveCounts = buildNodeIdentityCounts(liveNodeDisks);
  const matches = liveNodeDisks.filter((d) => d.stableId === verifiedDisk.stableId);
  if (matches.length !== 1) {
    return matches.length === 0
      ? `DISK_IDENTITY_CHANGED: Disk ${verifiedDisk.devPath} (${verifiedDisk.stableId}) disappeared from node inventory.`
      : `DISK_IDENTITY_CHANGED: Duplicate hardware identifier ${verifiedDisk.stableId} detected on node ${verifiedDisk.nodeName}.`;
  }
  const liveMatch = matches[0];
  if (
    liveMatch.devPath !== verifiedDisk.devPath ||
    liveMatch.sizeBytes !== verifiedDisk.sizeBytes ||
    liveMatch.wwn !== verifiedDisk.wwn ||
    liveMatch.serial !== verifiedDisk.serial
  ) {
    return `DISK_IDENTITY_CHANGED: Disk ${verifiedDisk.devPath} (${verifiedDisk.stableId}) identity or capacity changed after pre-flight.`;
  }
  const elig = evaluateDiskEligibility(
    liveMatch,
    liveNodeDisks,
    nowMs,
    liveState.nodeDisksError,
    provisionedKeys,
    liveCounts
  );
  if (!elig.selectable) {
    return `Disk ${liveMatch.devPath} is no longer eligible: ${elig.reason}`;
  }
  return null;
}

function deterministicMountPreview(stableId: string): string {
  return `/var/mnt/ark-${sha256Hex(stableId).slice(0, 8)}`;
}

function transportLabel(transport: DiskTransport): string {
  switch (transport) {
    case DiskTransport.NVME:
      return "NVMe";
    case DiskTransport.SSD:
      return "SSD";
    case DiskTransport.HDD:
      return "HDD";
    case DiskTransport.VIRTIO:
      return "VirtIO";
    case DiskTransport.SCSI:
      return "SCSI";
    default:
      return "Block";
  }
}

function badgeStyle(tone: "blue" | "red" | "amber" | "zinc"): { color: string; bg: string } {
  switch (tone) {
    case "blue":
      return { color: "#38bdf8", bg: "#112737" };
    case "red":
      return { color: "#ff8597", bg: "#32151f" };
    case "amber":
      return { color: "#fbbf24", bg: "#322918" };
    case "zinc":
    default:
      return { color: "#a1a1aa", bg: "#27272a" };
  }
}

function defaultPoolForTarget(target: HciProvisionTarget): string {
  switch (target) {
    case HciProvisionTarget.ROOK_CEPH:
      return "ceph-nvme-block";
    case HciProvisionTarget.LOCAL_PATH:
      return "local-fast";
    case HciProvisionTarget.LONGHORN:
    default:
      return "longhorn-rwx";
  }
}

export function NodeDisksPanel({ onModalOpenChange }: NodeDisksPanelProps) {
  const nodes = useClusterStore((s) => s.nodes);
  const nodeDisks = useClusterStore((s) => s.nodeDisks);
  const nodeDisksError = useClusterStore((s) => s.nodeDisksError);
  const nodeDisksLastObservedAt = useClusterStore((s) => s.nodeDisksLastObservedAt);
  const storagePools = useClusterStore((s) => s.storagePools);
  const talosInClusterApiAvailable = useClusterStore((s) => s.talosInClusterApiAvailable);
  const singleNodeCluster = useClusterStore((s) => s.singleNodeCluster);
  const sessionEpoch = useClusterStore((s) => s.sessionEpoch);
  const upsertNodeDisk = useClusterStore((s) => s.upsertNodeDisk);
  const setNodeDisksSnapshot = useClusterStore((s) => s.setNodeDisksSnapshot);
  const upsertStorageBackend = useClusterStore((s) => s.upsertStorageBackend);
  const upsertStoragePool = useClusterStore((s) => s.upsertStoragePool);
  const applyMutationReceipt = useClusterStore((s) => s.applyMutationReceipt);
  const refreshNodeDisks = useClusterStore((s) => s.refreshNodeDisks);
  const refreshAll = useClusterStore((s) => s.refreshAll);

  const nodeNames = useMemo(
    () =>
      Array.from(
        new Set([...nodes.map((n) => n.name), ...nodeDisks.map((d) => d.nodeName)].filter(Boolean))
      ),
    [nodes, nodeDisks]
  );

  const [selectedNode, setSelectedNode] = useState<string>("");
  const [selectedStableIds, setSelectedStableIds] = useState<string[]>([]);
  const [provisionedIds, setProvisionedIds] = useState<Set<string>>(() => new Set());
  const [mode, setMode] = useState<"mount" | "ceph">("mount");
  const [mountTarget, setMountTarget] = useState<HciProvisionTarget>(HciProvisionTarget.LONGHORN);
  const [poolName, setPoolName] = useState<string>("longhorn-rwx");
  const [setDefault, setSetDefault] = useState<boolean>(false);
  const [ackChecked, setAckChecked] = useState<boolean>(false);
  const [preflightRunning, setPreflightRunning] = useState<boolean>(false);
  const [preflightState, setPreflightState] = useState<PreflightResult | null>(null);
  const [preflightError, setPreflightError] = useState<string | null>(null);
  const [confirmModalOpen, setConfirmModalOpen] = useState<boolean>(false);
  const [provisioning, setProvisioning] = useState<boolean>(false);
  const [partialFailure, setPartialFailure] = useState<PartialFailureInfo | null>(null);
  const [guidedPatches, setGuidedPatches] = useState<GuidedPatchInfo[]>([]);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const mountedRef = useRef(true);
  const ackCheckedRef = useRef(false);
  const preflightSeqRef = useRef(0);
  const provisionSeqRef = useRef(0);
  const provisioningRef = useRef(false);
  const cancelBtnRef = useRef<HTMLButtonElement | null>(null);
  const confirmBtnRef = useRef<HTMLButtonElement | null>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);

  const updateAckChecked = (next: boolean) => {
    ackCheckedRef.current = next;
    setAckChecked(next);
  };

  useEffect(() => {
    preflightSeqRef.current += 1;
    provisionSeqRef.current += 1;
    provisioningRef.current = false;
    setProvisioning(false);
    setPreflightRunning(false);
    setProvisionedIds(new Set());
    setSelectedStableIds([]);
    ackCheckedRef.current = false;
    setAckChecked(false);
    setPreflightState(null);
    setPreflightError(null);
    setConfirmModalOpen(false);
    setPartialFailure(null);
    setGuidedPatches([]);
  }, [sessionEpoch]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      preflightSeqRef.current += 1;
      provisionSeqRef.current += 1;
      provisioningRef.current = false;
    };
  }, []);

  useEffect(() => {
    onModalOpenChange?.(confirmModalOpen);
  }, [confirmModalOpen, onModalOpenChange]);

  useEffect(() => {
    if (!selectedNode && nodeNames.length > 0) {
      setSelectedNode(nodeNames[0]);
    } else if (selectedNode && nodeNames.length > 0 && !nodeNames.includes(selectedNode)) {
      preflightSeqRef.current += 1;
      setPreflightRunning(false);
      setSelectedNode(nodeNames[0]);
      setSelectedStableIds([]);
      ackCheckedRef.current = false;
      setAckChecked(false);
      setPreflightState(null);
      setPreflightError(null);
      setConfirmModalOpen(false);
    }
  }, [nodeNames, selectedNode]);

  useEffect(() => {
    setNowMs(Date.now());
  }, [nodeDisks, nodeDisksLastObservedAt]);

  useEffect(() => {
    if (!confirmModalOpen) return;
    cancelBtnRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !provisioningRef.current) {
        event.preventDefault();
        setConfirmModalOpen(false);
        const trigger = returnFocusRef.current;
        returnFocusRef.current = null;
        if (trigger && trigger.isConnected) {
          queueMicrotask(() => trigger.focus());
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [confirmModalOpen]);

  const activeTarget =
    mode === "ceph" ? HciProvisionTarget.ROOK_CEPH : mountTarget;

  const activeNodeName = selectedNode || nodeNames[0] || "";
  const activeNodeObj = nodes.find((n) => n.name === activeNodeName) ?? null;

  const nodeDisksForNode = useMemo(
    () => nodeDisks.filter((d) => d.nodeName === activeNodeName),
    [nodeDisks, activeNodeName]
  );

  const identityCounts = useMemo(
    () => buildNodeIdentityCounts(nodeDisksForNode),
    [nodeDisksForNode]
  );

  const eligibilityMap = useMemo(() => {
    const map = new Map<NodeDisk, DiskEligibility>();
    for (const disk of nodeDisksForNode) {
      map.set(
        disk,
        evaluateDiskEligibility(
          disk,
          nodeDisksForNode,
          nowMs,
          nodeDisksError,
          provisionedIds,
          identityCounts
        )
      );
    }
    return map;
  }, [nodeDisksForNode, nowMs, nodeDisksError, provisionedIds, identityCounts]);

  const selectedDisks = useMemo(
    () =>
      nodeDisksForNode.filter(
        (d) =>
          selectedStableIds.includes(d.stableId) &&
          Boolean(eligibilityMap.get(d)?.selectable)
      ),
    [nodeDisksForNode, selectedStableIds, eligibilityMap]
  );

  useEffect(() => {
    const validIds = new Set(
      nodeDisksForNode
        .filter((d) => eligibilityMap.get(d)?.selectable)
        .map((d) => d.stableId)
    );
    if (selectedStableIds.some((id) => !validIds.has(id))) {
      setSelectedStableIds((prev) => prev.filter((id) => validIds.has(id)));
      if (!provisioningRef.current && !confirmModalOpen) {
        preflightSeqRef.current += 1;
        setPreflightRunning(false);
        ackCheckedRef.current = false;
        setAckChecked(false);
        setPreflightState(null);
        setPreflightError(null);
      }
    }
  }, [nodeDisksForNode, eligibilityMap, selectedStableIds, confirmModalOpen]);

  const readyNodesCount = nodes.filter((n) => n.ready).length;
  const haThreeReplicaEligible = !singleNodeCluster && readyNodesCount >= 3;

  const trimmedPoolName = poolName.trim();
  const existingTargetPool = storagePools.find((p) => p.name === trimmedPoolName) ?? null;
  const poolValidationError = !trimmedPoolName
    ? "Target storage pool name is required."
    : !POOL_NAME_RE.test(trimmedPoolName)
      ? "Pool name must be a lowercase DNS-1123 label (<= 45 chars)."
      : existingTargetPool?.draining
        ? `Target pool '${existingTargetPool.name}' is draining.`
        : existingTargetPool && !poolMatchesHciTarget(existingTargetPool, activeTarget)
          ? `Target pool '${existingTargetPool.name}' belongs to a different storage backend.`
          : null;

  const setDefaultDisabled = Boolean(existingTargetPool?.defaultPool);

  const currentPlan: PlanSignature = {
    nodeName: activeNodeName,
    target: activeTarget,
    poolName: trimmedPoolName,
    setDefault: setDefault && !setDefaultDisabled,
    stableIds: selectedDisks.map((d) => d.stableId),
  };
  const currentPlanRef = useRef<PlanSignature>(currentPlan);
  currentPlanRef.current = currentPlan;

  const preflightMatchesCurrentPlan = Boolean(
    preflightState &&
      ackChecked &&
      planMatchesPreflight(preflightState, currentPlan)
  );

  const cancelPreflight = (clearAck: boolean) => {
    preflightSeqRef.current += 1;
    setPreflightRunning(false);
    setPreflightState(null);
    setPreflightError(null);
    setConfirmModalOpen(false);
    if (clearAck) {
      updateAckChecked(false);
    }
  };

  const handleSelectNode = (nextNode: string) => {
    if (nextNode === selectedNode) return;
    provisionSeqRef.current += 1;
    cancelPreflight(true);
    setSelectedNode(nextNode);
    setSelectedStableIds([]);
    setPartialFailure(null);
    setGuidedPatches([]);
  };

  const handleToggleDisk = (stableId: string, checked: boolean) => {
    setSelectedStableIds((prev) => {
      if (checked) {
        return prev.includes(stableId) ? prev : [...prev, stableId];
      }
      return prev.filter((id) => id !== stableId);
    });
    setPartialFailure(null);
    cancelPreflight(true);
  };

  const handleModeChange = (nextMode: "mount" | "ceph") => {
    setMode(nextMode);
    const nextTarget =
      nextMode === "ceph" ? HciProvisionTarget.ROOK_CEPH : mountTarget;
    setPoolName(defaultPoolForTarget(nextTarget));
    setSetDefault(false);
    cancelPreflight(true);
  };

  const handleMountTargetChange = (nextTarget: HciProvisionTarget) => {
    setMountTarget(nextTarget);
    setPoolName(defaultPoolForTarget(nextTarget));
    setSetDefault(false);
    cancelPreflight(true);
  };

  const handleRefreshDisks = async () => {
    setRefreshing(true);
    cancelPreflight(true);
    try {
      await refreshNodeDisks(activeNodeName);
    } finally {
      if (mountedRef.current) {
        setRefreshing(false);
      }
    }
  };

  const handleRunPreflight = async () => {
    if (
      selectedDisks.length === 0 ||
      !ackCheckedRef.current ||
      poolValidationError ||
      preflightRunning ||
      provisioningRef.current
    ) {
      return;
    }
    const reqSeq = ++preflightSeqRef.current;
    const startEpoch = useClusterStore.getState().sessionEpoch;
    const capturedNode = activeNodeName;
    const capturedSelection = selectedDisks;
    const capturedTarget = activeTarget;
    const capturedPool = trimmedPoolName;
    const capturedSetDefault = setDefault && !setDefaultDisabled;

    setPreflightRunning(true);
    setPreflightError(null);
    setPreflightState(null);
    setPartialFailure(null);

    try {
      const res = await storageAdminClient.listNodeDisks({ nodeName: capturedNode });
      if (
        !mountedRef.current ||
        preflightSeqRef.current !== reqSeq ||
        !ackCheckedRef.current ||
        useClusterStore.getState().sessionEpoch !== startEpoch
      ) {
        return;
      }
      setNodeDisksSnapshot(res.disks, {
        talosInClusterApiAvailable: res.talosInClusterApiAvailable,
        singleNodeCluster: res.singleNodeCluster,
        nodeName: capturedNode,
      });
      const freshNow = Date.now();
      setNowMs(freshNow);

      const freshNodeDisks = res.disks.filter((d) => d.nodeName === capturedNode);
      const freshCounts = buildNodeIdentityCounts(freshNodeDisks);

      const verified: NodeDisk[] = [];
      for (const sel of capturedSelection) {
        const matches = freshNodeDisks.filter((d) => d.stableId === sel.stableId);
        if (matches.length === 0) {
          setPreflightError(
            `DISK_IDENTITY_CHANGED: ${sel.devPath} (${sel.stableId}) disappeared during pre-flight verification.`
          );
          return;
        }
        if (matches.length > 1) {
          setPreflightError(
            `DISK_IDENTITY_CHANGED: duplicate hardware identifier ${sel.stableId} reported on node ${capturedNode}.`
          );
          return;
        }
        const fresh = matches[0];
        if (fresh.devPath !== sel.devPath) {
          setPreflightError(
            `DISK_IDENTITY_CHANGED: device path changed from ${sel.devPath} to ${fresh.devPath} during pre-flight.`
          );
          return;
        }
        if (fresh.sizeBytes !== sel.sizeBytes) {
          setPreflightError(
            `DISK_SIZE_MISMATCH: ${fresh.devPath} capacity changed from ${formatBytesGiB(sel.sizeBytes)} to ${formatBytesGiB(fresh.sizeBytes)}.`
          );
          return;
        }
        if (fresh.wwn !== sel.wwn || fresh.serial !== sel.serial) {
          setPreflightError(
            `DISK_IDENTITY_CHANGED: ${fresh.devPath} hardware WWN or serial changed during pre-flight.`
          );
          return;
        }
        const elig = evaluateDiskEligibility(
          fresh,
          freshNodeDisks,
          freshNow,
          null,
          provisionedIds,
          freshCounts
        );
        if (!elig.selectable) {
          setPreflightError(`Pre-flight blocked ${fresh.devPath}: ${elig.reason}`);
          return;
        }
        verified.push(fresh);
      }

      setPreflightState({
        nodeName: capturedNode,
        disks: verified,
        target: capturedTarget,
        poolName: capturedPool,
        setDefault: capturedSetDefault,
        verifiedAtMs: freshNow,
      });
    } catch (err) {
      if (
        !mountedRef.current ||
        preflightSeqRef.current !== reqSeq ||
        !ackCheckedRef.current ||
        useClusterStore.getState().sessionEpoch !== startEpoch
      ) {
        return;
      }
      setPreflightError(
        formatSafeStorageError(err, "Read-only disk pre-flight verification failed.")
      );
    } finally {
      if (mountedRef.current && preflightSeqRef.current === reqSeq) {
        setPreflightRunning(false);
      }
    }
  };

  const closeConfirmModal = () => {
    if (provisioningRef.current) return;
    setConfirmModalOpen(false);
    const trigger = returnFocusRef.current;
    returnFocusRef.current = null;
    if (trigger && trigger.isConnected) {
      queueMicrotask(() => trigger.focus());
    }
  };

  const handleModalTabTrap = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Tab") return;
    const cancelBtn = cancelBtnRef.current;
    const confirmBtn = confirmBtnRef.current;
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

  const handleConfirmProvision = async () => {
    const plan = preflightState;
    if (!plan || provisioningRef.current) return;
    if (!ackCheckedRef.current || !planMatchesPreflight(plan, currentPlanRef.current)) {
      cancelPreflight(true);
      setPreflightError("Plan or acknowledgment changed; re-run pre-flight verification.");
      return;
    }

    const completedKeys = new Set(provisionedIds);
    const liveState = useClusterStore.getState();
    const initialNow = Date.now();
    for (const verifiedDisk of plan.disks) {
      const preErr = validateDiskForLiveProvision(
        verifiedDisk,
        plan.poolName,
        plan.target,
        liveState,
        completedKeys,
        initialNow
      );
      if (preErr) {
        cancelPreflight(true);
        setPreflightError(preErr);
        return;
      }
    }

    const reqSeq = ++provisionSeqRef.current;
    const startEpoch = liveState.sessionEpoch;
    const isCurrent = () =>
      mountedRef.current &&
      provisionSeqRef.current === reqSeq &&
      useClusterStore.getState().sessionEpoch === startEpoch;

    provisioningRef.current = true;
    setProvisioning(true);
    setPreflightError(null);
    setPartialFailure(null);

    const succeededDisks: NodeDisk[] = [];
    const collectedPatches: GuidedPatchInfo[] = [];

    for (let i = 0; i < plan.disks.length; i += 1) {
      const disk = plan.disks[i];
      const isLast = i === plan.disks.length - 1;
      const iterState = useClusterStore.getState();
      const iterErr = validateDiskForLiveProvision(
        disk,
        plan.poolName,
        plan.target,
        iterState,
        completedKeys,
        Date.now()
      );
      if (iterErr) {
        provisioningRef.current = false;
        setProvisioning(false);
        setConfirmModalOpen(false);
        setPreflightState(null);
        updateAckChecked(false);
        if (collectedPatches.length > 0) {
          setGuidedPatches(collectedPatches);
        }
        if (succeededDisks.length > 0) {
          setPartialFailure({
            succeeded: succeededDisks,
            failed: disk,
            message: iterErr,
          });
        } else {
          setPreflightError(iterErr);
        }
        void refreshNodeDisks(plan.nodeName);
        void refreshAll();
        return;
      }
      try {
        const res = await storageAdminClient.provisionNodeDisk({
          nodeName: disk.nodeName,
          devPath: disk.devPath,
          stableId: disk.stableId,
          target: plan.target,
          poolName: plan.poolName,
          setDefault: isLast && plan.setDefault,
          expectedSizeBytes: disk.sizeBytes,
        });
        if (!isCurrent()) {
          provisioningRef.current = false;
          return;
        }
        const key = diskProvisionKey(disk.nodeName, disk.stableId);
        completedKeys.add(key);
        succeededDisks.push(disk);
        setProvisionedIds((prev) => {
          const next = new Set(prev);
          next.add(key);
          return next;
        });
        setSelectedStableIds((prev) => prev.filter((id) => id !== disk.stableId));
        if (res.disk) {
          upsertNodeDisk(res.disk);
        }
        if (res.backend) {
          upsertStorageBackend(res.backend);
        }
        if (res.pool) {
          upsertStoragePool(res.pool);
        }
        applyMutationReceipt(res.receipt);
        if (!res.talosPatchApplied && (res.guidedTalosPatchYaml || res.guidedTalosctlCommand)) {
          collectedPatches.push({
            devPath: disk.devPath,
            stableId: disk.stableId,
            yaml: res.guidedTalosPatchYaml,
            command: res.guidedTalosctlCommand,
          });
        }
      } catch (err) {
        if (!isCurrent()) {
          provisioningRef.current = false;
          return;
        }
        provisioningRef.current = false;
        setProvisioning(false);
        setConfirmModalOpen(false);
        setPreflightState(null);
        updateAckChecked(false);
        if (collectedPatches.length > 0) {
          setGuidedPatches(collectedPatches);
        }
        setPartialFailure({
          succeeded: succeededDisks,
          failed: disk,
          message: formatSafeStorageError(err, "Failed to provision node disk."),
        });
        void refreshNodeDisks(plan.nodeName);
        void refreshAll();
        return;
      }
    }

    if (!isCurrent()) {
      provisioningRef.current = false;
      return;
    }
    provisioningRef.current = false;
    setProvisioning(false);
    setConfirmModalOpen(false);
    setSelectedStableIds([]);
    setPreflightState(null);
    updateAckChecked(false);
    setGuidedPatches(collectedPatches);
    void refreshNodeDisks(plan.nodeName);
    void refreshAll();
  };

  const physicalCount = nodeDisksForNode.length;
  const osProtectedBytes = nodeDisksForNode
    .filter((d) => d.classification === DiskClassification.OS_PROTECTED || physicalCount <= 1)
    .reduce((acc, d) => acc + d.sizeBytes, 0n);
  const freeRawBytes = nodeDisksForNode
    .filter((d) => eligibilityMap.get(d)?.selectable)
    .reduce((acc, d) => acc + d.sizeBytes, 0n);
  const mountedOrInUseBytes = nodeDisksForNode
    .filter(
      (d) =>
        d.classification === DiskClassification.MOUNTED_ARK ||
        d.classification === DiskClassification.IN_USE
    )
    .reduce((acc, d) => acc + d.sizeBytes, 0n);

  const modalBlockedReason = (() => {
    if (!confirmModalOpen || !preflightState) return null;
    if (provisioning) return null;
    const liveState = { storagePools, nodeDisks, nodeDisksError };
    for (const verifiedDisk of preflightState.disks) {
      const err = validateDiskForLiveProvision(
        verifiedDisk,
        preflightState.poolName,
        preflightState.target,
        liveState,
        provisionedIds,
        nowMs
      );
      if (err) {
        return err;
      }
    }
    if (!ackChecked || !planMatchesPreflight(preflightState, currentPlan)) {
      return "Plan or acknowledgment changed after pre-flight; re-run pre-flight.";
    }
    return null;
  })();

  return (
    <div data-testid="storage-node-disks-panel" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[4px] border border-[#27272a] bg-[#18181b] p-3.5">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <Server className="h-4 w-4 text-[#a1a1aa]" />
            <label htmlFor="node-disk-selector" className="sr-only">
              Select Node
            </label>
            <select
              id="node-disk-selector"
              data-testid="node-disk-selector"
              value={activeNodeName}
              onChange={(e) => handleSelectNode(e.target.value)}
              className="mono-telemetry h-8 rounded-[4px] border border-[#3f3f46] bg-[#09090b] px-2.5 text-[12px] font-semibold text-[#fafafa]"
            >
              {nodeNames.length === 0 ? (
                <option value="">No nodes available</option>
              ) : (
                nodeNames.map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))
              )}
            </select>
          </div>

          {activeNodeObj ? (
            <div className="flex flex-wrap items-center gap-2">
              <span
                className="mono-telemetry inline-flex items-center gap-1.5 rounded-[4px] px-1.5 py-0.5 text-[10px] font-semibold"
                style={
                  activeNodeObj.ready
                    ? { color: "#38bdf8", backgroundColor: "#112737" }
                    : { color: "#ff8597", backgroundColor: "#32151f" }
                }
              >
                <span
                  className="inline-block h-1.5 w-1.5 rounded-full"
                  style={{ backgroundColor: activeNodeObj.ready ? "#38bdf8" : "#f43f5e" }}
                />
                {activeNodeObj.ready ? "Ready" : "NotReady"}
              </span>
              {activeNodeObj.talosVersion ? (
                <span className="mono-telemetry text-[11px] text-[#a1a1aa]">
                  Talos {activeNodeObj.talosVersion}
                </span>
              ) : null}
            </div>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span
            data-testid="node-disks-replica-badge"
            className="mono-telemetry inline-flex items-center gap-1.5 rounded-[4px] px-2 py-1 text-[10px] font-semibold"
            style={
              haThreeReplicaEligible
                ? { color: "#38bdf8", backgroundColor: "#112737" }
                : { color: "#fbbf24", backgroundColor: "#322918" }
            }
          >
            <span
              className="inline-block h-1.5 w-1.5 rounded-full"
              style={{ backgroundColor: haThreeReplicaEligible ? "#38bdf8" : "#fbbf24" }}
            />
            {haThreeReplicaEligible
              ? `HA 3 replicas eligible (${readyNodesCount} nodes)`
              : "Single-node lab · 1 replica"}
          </span>
          {!haThreeReplicaEligible ? (
            <span className="text-[11px] text-[#a1a1aa]">HA requires 3 storage nodes</span>
          ) : null}
          <button
            type="button"
            data-testid="refresh-node-disks-btn"
            disabled={refreshing || !activeNodeName}
            onClick={() => void handleRefreshDisks()}
            className="inline-flex h-7 items-center gap-1.5 rounded-[4px] border border-[#3f3f46] bg-[#09090b] px-2.5 text-[11px] font-medium text-[#fafafa] hover:border-[#a78bfa] disabled:opacity-50"
          >
            <RefreshCw className="h-3 w-3" />
            <span>{refreshing ? "Refreshing..." : "Refresh Disks"}</span>
          </button>
        </div>
      </div>

      {nodeDisksError ? (
        <div
          role="alert"
          data-testid="node-disks-error"
          className="rounded-[4px] border border-[#f43f5e]/50 bg-[#32151f] px-3 py-2 text-[12px] text-[#ff8597]"
        >
          {formatSafeStorageError(nodeDisksError, "Failed to load node disks.")}
        </div>
      ) : null}

      <div className="grid grid-cols-2 overflow-hidden rounded-[4px] border border-[#27272a] bg-[#18181b] md:grid-cols-4">
        <div className="border-b border-r border-[#27272a] p-3.5 md:border-b-0">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-[#a1a1aa]">
            Physical disks
          </div>
          <div className="mono-telemetry mt-1.5 text-[22px] font-semibold text-[#fafafa]">
            {String(physicalCount).padStart(2, "0")}
          </div>
        </div>
        <div className="border-b border-[#27272a] p-3.5 md:border-b-0 md:border-r">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-[#a1a1aa]">
            OS protected
          </div>
          <div className="mono-telemetry mt-1.5 text-[22px] font-semibold text-[#f43f5e]">
            {formatBytesGiB(osProtectedBytes)}
          </div>
        </div>
        <div className="border-r border-[#27272a] p-3.5">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-[#a1a1aa]">
            Free raw
          </div>
          <div className="mono-telemetry mt-1.5 text-[22px] font-semibold text-[#38bdf8]">
            {formatBytesGiB(freeRawBytes)}
          </div>
        </div>
        <div className="p-3.5">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-[#a1a1aa]">
            Mounted / In use
          </div>
          <div className="mono-telemetry mt-1.5 text-[22px] font-semibold text-[#fafafa]">
            {formatBytesGiB(mountedOrInUseBytes)}
          </div>
        </div>
      </div>

      <div className="table-region">
        <div className="flex items-center justify-between border-b border-[#27272a] px-3 py-2">
          <h2 className="text-[11px] font-medium uppercase tracking-wider text-[#a1a1aa]">
            Physical block devices ({nodeDisksForNode.length})
          </h2>
          {nodeDisksLastObservedAt ? (
            <span className="mono-telemetry text-[10px] text-[#71717a]">
              Last observed: {new Date(nodeDisksLastObservedAt).toISOString().slice(11, 19)} UTC
            </span>
          ) : null}
        </div>
        <table className="ark-table">
          <thead>
            <tr>
              <th scope="col" className="w-10">
                <span className="sr-only">Select</span>
              </th>
              <th scope="col">Device / Hardware ID</th>
              <th scope="col">Model</th>
              <th scope="col">Capacity</th>
              <th scope="col">Classification</th>
              <th scope="col">Mount point</th>
              <th scope="col">Owner</th>
            </tr>
          </thead>
          <tbody>
            {nodeDisksForNode.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-6 text-center text-[#71717a]">
                  No block device telemetry reported for {activeNodeName || "this node"}.
                </td>
              </tr>
            ) : (
              nodeDisksForNode.map((disk, idx) => {
                const elig = eligibilityMap.get(disk) ?? {
                  selectable: false,
                  reason: "Unavailable",
                  badgeLabel: "LOCKED",
                  badgeTone: "zinc" as const,
                };
                const style = badgeStyle(elig.badgeTone);
                const checked =
                  elig.selectable && selectedStableIds.includes(disk.stableId);
                const rowKey = `${disk.nodeName}:${disk.devPath}:${disk.stableId}:${idx}`;
                const testSlug = disk.devPath.replace(/[^a-z0-9_-]/gi, "_");
                const isOsProtected =
                  disk.classification === DiskClassification.OS_PROTECTED ||
                  physicalCount <= 1;

                return (
                  <tr
                    key={rowKey}
                    data-testid={`node-disk-row-${testSlug}`}
                    className={checked ? "bg-[#251d36]" : "hover:bg-[#1f1f23]/60"}
                  >
                    <td>
                      {elig.selectable ? (
                        <input
                          type="checkbox"
                          data-testid={`select-disk-${testSlug}`}
                          aria-label={`Select ${disk.devPath}`}
                          checked={checked}
                          onChange={(e) =>
                            handleToggleDisk(disk.stableId, e.target.checked)
                          }
                          className="h-4 w-4 accent-[#8b5cf6]"
                        />
                      ) : (
                        <span
                          tabIndex={0}
                          title={elig.reason}
                          data-testid={`locked-disk-${testSlug}`}
                          className={`inline-flex items-center ${
                            elig.badgeTone === "red" ? "text-[#f43f5e]" : "text-[#71717a]"
                          }`}
                        >
                          <Lock className="h-3.5 w-3.5" aria-label={elig.reason} />
                        </span>
                      )}
                    </td>
                    <td>
                      <div className="mono-telemetry font-semibold text-[#fafafa]">
                        {disk.devPath}
                      </div>
                      <div className="mono-telemetry text-[11px] text-[#a1a1aa]">
                        {disk.stableId || "no hardware /dev/disk/by-id"}
                      </div>
                      {disk.busPath ? (
                        <div className="mono-telemetry text-[10px] text-[#71717a]">
                          slot (display only): {disk.busPath}
                        </div>
                      ) : null}
                    </td>
                    <td>
                      <div className="text-[#fafafa]">{disk.model || "Block Device"}</div>
                      <div className="mono-telemetry text-[10px] text-[#71717a]">
                        {transportLabel(disk.transport)}
                        {disk.serial ? ` · SN ${disk.serial}` : ""}
                      </div>
                    </td>
                    <td className="mono-telemetry text-[#fafafa]">
                      {formatBytesGiB(disk.sizeBytes)}
                    </td>
                    <td>
                      <span
                        title={elig.reason}
                        className="mono-telemetry inline-flex items-center gap-1 rounded-[4px] px-1.5 py-0.5 text-[10px] font-semibold"
                        style={{ color: style.color, backgroundColor: style.bg }}
                      >
                        {elig.badgeLabel}
                      </span>
                    </td>
                    <td className="mono-telemetry text-[#a1a1aa]">
                      {isOsProtected && !disk.mountpoint
                        ? "STATE · EPHEMERAL"
                        : disk.mountpoint || "—"}
                    </td>
                    <td>
                      <div className="text-[#fafafa]">
                        {isOsProtected
                          ? disk.claimedBy || "Talos"
                          : disk.claimedBy || "Unclaimed"}
                      </div>
                      {disk.claimPhase !== DiskClaimPhase.UNSPECIFIED &&
                      disk.claimPhase !== DiskClaimPhase.UNCLAIMED ? (
                        <div className="mono-telemetry text-[10px] text-[#fbbf24]">
                          {DiskClaimPhase[disk.claimPhase]}
                        </div>
                      ) : null}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      <div className="space-y-3 rounded-[4px] border border-[#27272a] bg-[#18181b] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-[12px] font-semibold text-[#bda5ff]">
            <HardDrive className="h-4 w-4" />
            <span data-testid="disk-selection-summary" className="mono-telemetry">
              {selectedDisks.length === 0
                ? "Select a free raw disk to continue"
                : `${selectedDisks.length} selected · ${selectedDisks
                    .map((d) => `${d.devPath} (${formatBytesGiB(d.sizeBytes)})`)
                    .join(", ")}`}
            </span>
          </div>
          <span className="text-[10px] font-semibold uppercase tracking-wider text-[#a1a1aa]">
            Disk expansion
          </span>
        </div>

        <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
          <button
            type="button"
            data-testid="disk-mode-mount-btn"
            aria-pressed={mode === "mount"}
            onClick={() => handleModeChange("mount")}
            className={`flex h-9 items-center justify-center gap-2 rounded-[4px] border px-3 text-[12px] font-semibold ${
              mode === "mount"
                ? "border-[#8b5cf6] bg-[#251d36] text-[#d4c5ff]"
                : "border-[#3f3f46] bg-[#09090b] text-[#e4e4e7] hover:border-[#a78bfa]"
            }`}
          >
            <HardDrive className="h-3.5 w-3.5" />
            <span>Mount for Local-Path / Longhorn · Talos Live Patch</span>
          </button>
          <button
            type="button"
            data-testid="disk-mode-ceph-btn"
            aria-pressed={mode === "ceph"}
            onClick={() => handleModeChange("ceph")}
            className={`flex h-9 items-center justify-center gap-2 rounded-[4px] border px-3 text-[12px] font-semibold ${
              mode === "ceph"
                ? "border-[#8b5cf6] bg-[#251d36] text-[#d4c5ff]"
                : "border-[#3f3f46] bg-[#09090b] text-[#e4e4e7] hover:border-[#a78bfa]"
            }`}
          >
            <Layers className="h-3.5 w-3.5" />
            <span>Claim Raw Disk for Rook-Ceph OSD</span>
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {mode === "mount" ? (
            <div>
              <label
                htmlFor="disk-mount-target"
                className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-[#a1a1aa]"
              >
                Target
              </label>
              <select
                id="disk-mount-target"
                data-testid="disk-mount-target-select"
                value={mountTarget}
                onChange={(e) =>
                  handleMountTargetChange(Number(e.target.value) as HciProvisionTarget)
                }
                className="mono-telemetry h-8 w-full rounded-[4px] border border-[#52525b] bg-[#09090b] px-2.5 text-[12px] text-[#fafafa]"
              >
                <option value={HciProvisionTarget.LONGHORN}>Longhorn</option>
                <option value={HciProvisionTarget.LOCAL_PATH}>Local-Path</option>
              </select>
            </div>
          ) : null}

          <div>
            <label
              htmlFor="disk-target-pool"
              className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-[#a1a1aa]"
            >
              Target Pool Name
            </label>
            <input
              id="disk-target-pool"
              data-testid="disk-target-pool-input"
              type="text"
              value={poolName}
              onChange={(e) => {
                setPoolName(e.target.value);
                cancelPreflight(true);
              }}
              className="mono-telemetry h-8 w-full rounded-[4px] border border-[#52525b] bg-[#09090b] px-2.5 text-[12px] text-[#fafafa]"
            />
            {poolValidationError ? (
              <p role="alert" className="mt-1 text-[11px] text-[#ff8597]">
                {poolValidationError}
              </p>
            ) : null}
          </div>

          {mode === "mount" && selectedDisks.length > 0 ? (
            <div data-testid="disk-mount-preview">
              <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-[#a1a1aa]">
                Deterministic mount preview
              </div>
              <div className="mono-telemetry flex min-h-[32px] flex-wrap items-center gap-2 rounded-[4px] border border-[#27272a] bg-[#09090b] px-2.5 py-1 text-[11px] text-[#38bdf8]">
                {selectedDisks.map((d) => (
                  <span key={d.stableId}>
                    {d.devPath} → {deterministicMountPreview(d.stableId)}
                  </span>
                ))}
              </div>
            </div>
          ) : null}
        </div>

        <label className="flex items-center gap-2 text-[12px] text-[#a1a1aa]">
          <input
            type="checkbox"
            data-testid="disk-set-default-checkbox"
            disabled={setDefaultDisabled}
            checked={!setDefaultDisabled && setDefault}
            onChange={(e) => {
              setSetDefault(e.target.checked);
              cancelPreflight(true);
            }}
            className="h-4 w-4 accent-[#8b5cf6]"
          />
          <span>
            Set as Default Pool
            {setDefaultDisabled ? " (target pool is already default)" : ""}
          </span>
        </label>

        {mode === "mount" && !talosInClusterApiAvailable ? (
          <div
            data-testid="talos-guided-notice"
            className="rounded-[4px] border border-[#62491c] bg-[#251f12] px-3 py-2 text-[12px] text-[#fcd477]"
          >
            In-cluster Talos API is disabled on this cluster. Provisioning will commit the pool
            and return a hardware-ID <code className="mono-telemetry">talosctl</code> live patch
            command for manual application without node OS reinstall.
          </div>
        ) : null}

        <div
          data-testid="disk-risk-banner"
          className="rounded-[4px] border border-[#62491c] bg-[#251f12] px-3 py-2 text-[12px] text-[#fcd477]"
        >
          {mode === "ceph"
            ? `Reserve only selected /dev/disk/by-id raw device(s) for Rook-Ceph OSD (${
                haThreeReplicaEligible ? "HA 3 replicas" : "Single-node lab · 1 replica"
              }). OSD creation writes to raw devices and excludes local mounts.`
            : "Applying this plan formats selected disk(s) with XFS via hardware-unique WWN/serial selector. OS and mounted devices are locked. Single-node storage has no failover."}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <label className="flex items-center gap-2 text-[12px] text-[#e4e4e7]">
            <input
              type="checkbox"
              data-testid="disk-preflight-ack"
              disabled={selectedDisks.length === 0}
              checked={ackChecked}
              onChange={(e) => {
                const next = e.target.checked;
                updateAckChecked(next);
                if (!next) {
                  cancelPreflight(false);
                }
              }}
              className="h-4 w-4 accent-[#8b5cf6]"
            />
            <span>
              I verified selected hardware disk(s) are unused. Pre-flight checks are read-only.
            </span>
          </label>

          <button
            type="button"
            data-testid="run-disk-preflight-btn"
            disabled={
              selectedDisks.length === 0 ||
              !ackChecked ||
              Boolean(poolValidationError) ||
              preflightRunning ||
              provisioning
            }
            onClick={() => void handleRunPreflight()}
            className="inline-flex h-8 items-center gap-1.5 rounded-[4px] bg-[#8b5cf6] px-3.5 text-[12px] font-semibold text-[#09090b] hover:bg-[#a78bfa] disabled:cursor-not-allowed disabled:bg-[#27272a] disabled:text-[#a1a1aa]"
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>{preflightRunning ? "Running Pre-flight..." : "Run Pre-flight"}</span>
          </button>
        </div>

        {preflightError ? (
          <div
            role="alert"
            data-testid="disk-preflight-error"
            className="rounded-[4px] border border-[#f43f5e]/50 bg-[#32151f] px-3 py-2 text-[12px] text-[#ff8597]"
          >
            {preflightError}
          </div>
        ) : null}

        {preflightState ? (
          <div
            data-testid="disk-preflight-passed"
            className="space-y-2 rounded-[4px] border border-[#214763] bg-[#101f2c] p-3 text-[12px] text-[#a6dcff]"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-semibold text-[#38bdf8]">
                Read-only pre-flight passed ({preflightState.disks.length} disk
                {preflightState.disks.length > 1 ? "s" : ""})
              </div>
              <button
                type="button"
                data-testid="open-disk-confirm-btn"
                disabled={!preflightMatchesCurrentPlan}
                onClick={(e) => {
                  if (!preflightMatchesCurrentPlan) return;
                  returnFocusRef.current = e.currentTarget;
                  setConfirmModalOpen(true);
                }}
                className="h-7 rounded-[4px] bg-[#8b5cf6] px-3 text-[11px] font-semibold text-[#09090b] hover:bg-[#a78bfa] disabled:cursor-not-allowed disabled:bg-[#27272a] disabled:text-[#a1a1aa]"
              >
                Review & Confirm Provisioning
              </button>
            </div>
            <div className="mono-telemetry space-y-1 text-[11px]">
              <div>
                Node: {preflightState.nodeName} · Target: {HciProvisionTarget[preflightState.target]}{" "}
                · Pool: {preflightState.poolName}
              </div>
              {preflightState.disks.map((d) => (
                <div key={d.stableId}>
                  {d.devPath} · {d.stableId} · {formatBytesGiB(d.sizeBytes)} · gen{" "}
                  {d.reportGeneration.toString()}
                </div>
              ))}
            </div>
          </div>
        ) : null}

        {partialFailure ? (
          <div
            role="alert"
            data-testid="disk-partial-failure-alert"
            className="space-y-1.5 rounded-[4px] border border-[#f43f5e]/50 bg-[#32151f] p-3 text-[12px] text-[#ff8597]"
          >
            <div className="flex items-center gap-1.5 font-semibold">
              <AlertTriangle className="h-4 w-4" />
              <span>
                Provisioning halted at {partialFailure.failed.devPath} (
                {partialFailure.failed.stableId})
              </span>
            </div>
            <div>{partialFailure.message}</div>
            {partialFailure.succeeded.length > 0 ? (
              <div className="mono-telemetry text-[11px] text-[#fcd477]">
                Already provisioned (locked against automatic reformat):{" "}
                {partialFailure.succeeded
                  .map((d) => `${d.devPath} (${d.stableId})`)
                  .join(", ")}
              </div>
            ) : null}
          </div>
        ) : null}

        {guidedPatches.length > 0 ? (
          <div
            data-testid="guided-talos-patch-panel"
            className="space-y-2 rounded-[4px] border border-[#4c3779] bg-[#211b30] p-3 text-[12px] text-[#ded2ff]"
          >
            <div className="font-semibold text-[#bda5ff]">
              Guided Talos Live Patch Commands (Hardware By-ID Selector)
            </div>
            {guidedPatches.map((gp) => (
              <div
                key={gp.stableId}
                className="space-y-1 rounded-[4px] border border-[#27272a] bg-[#09090b] p-2.5"
              >
                <div className="mono-telemetry text-[11px] text-[#38bdf8]">
                  {gp.devPath} · {gp.stableId}
                </div>
                {gp.command ? (
                  <pre className="mono-telemetry overflow-x-auto text-[11px] text-[#fafafa]">
                    {gp.command}
                  </pre>
                ) : null}
                {gp.yaml ? (
                  <pre className="mono-telemetry overflow-x-auto text-[11px] text-[#a1a1aa]">
                    {gp.yaml}
                  </pre>
                ) : null}
              </div>
            ))}
          </div>
        ) : null}
      </div>

      {confirmModalOpen && preflightState ? (
        <div
          data-testid="provision-disk-confirm-modal"
          role="dialog"
          aria-modal="true"
          aria-label="Confirm HCI disk provisioning"
          onKeyDown={handleModalTabTrap}
          className="fixed inset-0 z-40 flex items-center justify-center bg-[#09090b]/80 p-4"
        >
          <div className="w-full max-w-lg rounded-[4px] border border-[#3f3f46] bg-[#18181b] p-5">
            <h3 className="text-[14px] font-semibold text-[#fafafa]">
              Confirm Destructive Disk Provisioning
            </h3>
            <p className="mt-2 text-[12px] text-[#a1a1aa]">
              This writes permanently to the verified hardware device(s) on{" "}
              <span className="mono-telemetry text-[#fafafa]">{preflightState.nodeName}</span> for{" "}
              <span className="mono-telemetry text-[#bda5ff]">
                {HciProvisionTarget[preflightState.target]}
              </span>{" "}
              pool <span className="mono-telemetry text-[#fafafa]">{preflightState.poolName}</span>.
              Formatting or OSD initialization destroys existing data on those disks and cannot be
              undone automatically.
            </p>
            <div className="mono-telemetry mt-3 space-y-1 rounded-[4px] border border-[#27272a] bg-[#09090b] p-2.5 text-[11px] text-[#fafafa]">
              {preflightState.disks.map((d) => (
                <div key={d.stableId}>
                  {d.devPath} · {d.stableId} · {formatBytesGiB(d.sizeBytes)}
                </div>
              ))}
            </div>
            {modalBlockedReason ? (
              <div
                role="alert"
                data-testid="provision-disk-modal-error"
                className="mt-3 rounded-[4px] border border-[#f43f5e]/50 bg-[#32151f] px-3 py-2 text-[12px] text-[#ff8597]"
              >
                {modalBlockedReason}
              </div>
            ) : null}
            <div className="mt-4 flex justify-end gap-2">
              <button
                ref={cancelBtnRef}
                type="button"
                disabled={provisioning}
                onClick={closeConfirmModal}
                className="h-8 rounded-[4px] border border-[#3f3f46] bg-[#09090b] px-3 text-[12px] text-[#fafafa] disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                ref={confirmBtnRef}
                type="button"
                data-testid="confirm-provision-disk-btn"
                disabled={provisioning || Boolean(modalBlockedReason)}
                onClick={() => void handleConfirmProvision()}
                className="h-8 rounded-[4px] bg-[#f43f5e] px-3.5 text-[12px] font-semibold text-[#fafafa] disabled:opacity-50"
              >
                {provisioning ? "Provisioning..." : "Confirm Provision"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
