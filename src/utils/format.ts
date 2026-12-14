import type { Timestamp } from "@bufbuild/protobuf/wkt";
import { ActionType, WorkloadStatus } from "@ark/proto/ark/v1/common_pb";
import { ActivityStatus } from "@ark/proto/ark/v1/activity_pb";
import { NodeRole, UpgradePhase } from "@ark/proto/ark/v1/node_pb";
import { VolumeAccessMode, VolumeStatus } from "@ark/proto/ark/v1/storage_pb";
import { OperationAction, ResourceKind } from "@ark/proto/ark/v1/transaction_pb";
import { WorkloadKind } from "@ark/proto/ark/v1/workload_pb";

export function shortRev(id: string): string {
  const trimmed = id.trim();
  if (!trimmed) return "0000000";
  return trimmed.slice(0, 7);
}

export function formatTimestamp(ts?: Timestamp): string {
  if (!ts) return "—";
  const millis = Number(ts.seconds) * 1000 + Math.floor(ts.nanos / 1_000_000);
  if (!Number.isFinite(millis) || millis <= 0) return "—";
  const d = new Date(millis);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(
    d.getUTCHours()
  )}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
}

export function formatBytesGiB(bytes: bigint): string {
  const gib = Number(bytes) / (1024 * 1024 * 1024);
  if (gib >= 1024) {
    return `${(gib / 1024).toFixed(2)} TiB`;
  }
  return `${gib.toFixed(0)} GiB`;
}

export function formatMibToGib(mib: bigint): string {
  const gib = Number(mib) / 1024;
  return gib >= 1 ? `${gib.toFixed(gib % 1 === 0 ? 0 : 1)} GiB` : `${mib.toString()} MiB`;
}

export function workloadKindLabel(kind: WorkloadKind): string {
  switch (kind) {
    case WorkloadKind.VM:
      return "KVM";
    case WorkloadKind.POD:
      return "POD";
    default:
      return "UNK";
  }
}

export function workloadStatusMeta(status: WorkloadStatus): {
  label: string;
  color: string;
  bg: string;
  border: string;
} {
  switch (status) {
    case WorkloadStatus.RUNNING:
      return {
        label: "Running",
        color: "#38bdf8",
        bg: "rgba(56, 189, 248, 0.10)",
        border: "rgba(56, 189, 248, 0.30)",
      };
    case WorkloadStatus.LIVE_MIGRATING:
      return {
        label: "Live Migrating",
        color: "#e879f9",
        bg: "rgba(232, 121, 249, 0.12)",
        border: "rgba(232, 121, 249, 0.35)",
      };
    case WorkloadStatus.PROVISIONING:
      return {
        label: "Provisioning",
        color: "#fbbf24",
        bg: "rgba(251, 191, 36, 0.12)",
        border: "rgba(251, 191, 36, 0.35)",
      };
    case WorkloadStatus.RECONCILING:
      return {
        label: "Reconciling",
        color: "#fbbf24",
        bg: "rgba(251, 191, 36, 0.12)",
        border: "rgba(251, 191, 36, 0.35)",
      };
    case WorkloadStatus.DEGRADED:
      return {
        label: "Degraded",
        color: "#f43f5e",
        bg: "rgba(244, 63, 94, 0.14)",
        border: "rgba(244, 63, 94, 0.35)",
      };
    case WorkloadStatus.REVERTING:
      return {
        label: "Reverting",
        color: "#f43f5e",
        bg: "rgba(244, 63, 94, 0.14)",
        border: "rgba(244, 63, 94, 0.35)",
      };
    case WorkloadStatus.PAUSED:
      return {
        label: "Paused",
        color: "#a1a1aa",
        bg: "rgba(161, 161, 170, 0.10)",
        border: "rgba(161, 161, 170, 0.30)",
      };
    case WorkloadStatus.STOPPED:
      return {
        label: "Stopped",
        color: "#71717a",
        bg: "rgba(113, 113, 122, 0.10)",
        border: "rgba(113, 113, 122, 0.30)",
      };
    default:
      return {
        label: "Unknown",
        color: "#71717a",
        bg: "rgba(113, 113, 122, 0.10)",
        border: "rgba(113, 113, 122, 0.30)",
      };
  }
}

export function activityStatusMeta(status: ActivityStatus): {
  label: string;
  color: string;
  bg: string;
  border: string;
} {
  switch (status) {
    case ActivityStatus.APPLIED:
      return {
        label: "Applied",
        color: "#38bdf8",
        bg: "rgba(56, 189, 248, 0.12)",
        border: "rgba(56, 189, 248, 0.30)",
      };
    case ActivityStatus.RECONCILING:
      return {
        label: "Reconciling",
        color: "#fbbf24",
        bg: "rgba(251, 191, 36, 0.12)",
        border: "rgba(251, 191, 36, 0.30)",
      };
    case ActivityStatus.AUTO_REVERTED:
      return {
        label: "Auto-Reverted",
        color: "#f43f5e",
        bg: "rgba(244, 63, 94, 0.14)",
        border: "rgba(244, 63, 94, 0.35)",
      };
    case ActivityStatus.ROLLED_BACK:
      return {
        label: "Rolled Back",
        color: "#f43f5e",
        bg: "rgba(244, 63, 94, 0.14)",
        border: "rgba(244, 63, 94, 0.35)",
      };
    case ActivityStatus.DEGRADED:
      return {
        label: "Degraded",
        color: "#fbbf24",
        bg: "rgba(251, 191, 36, 0.12)",
        border: "rgba(251, 191, 36, 0.30)",
      };
    default:
      return {
        label: "Unknown",
        color: "#a1a1aa",
        bg: "rgba(161, 161, 170, 0.10)",
        border: "rgba(161, 161, 170, 0.25)",
      };
  }
}

export function actionBadgeColors(actionType: ActionType): {
  color: string;
  bg: string;
  border: string;
} {
  switch (actionType) {
    case ActionType.CREATE_VM:
    case ActionType.ADD_NIC:
    case ActionType.CREATE_NETWORK:
    case ActionType.CREATE_VOLUME:
    case ActionType.ATTACH_VOLUME:
      return {
        color: "#38bdf8",
        bg: "rgba(56, 189, 248, 0.12)",
        border: "rgba(56, 189, 248, 0.30)",
      };
    case ActionType.UPDATE_VM:
    case ActionType.UPDATE_NETWORK:
    case ActionType.ATTACH_FLOATING_IP:
    case ActionType.UPDATE_SECURITY_GROUP:
    case ActionType.UPGRADE_NODE:
    case ActionType.REWIRE_NIC:
    case ActionType.CHERRY_PICK_RESTORE:
      return {
        color: "#a78bfa",
        bg: "rgba(139, 92, 246, 0.12)",
        border: "rgba(139, 92, 246, 0.35)",
      };
    case ActionType.STAGED_BATCH_COMMIT:
      return {
        color: "#38bdf8",
        bg: "rgba(56, 189, 248, 0.12)",
        border: "rgba(56, 189, 248, 0.30)",
      };
    case ActionType.DELETE_VM:
    case ActionType.REMOVE_NIC:
    case ActionType.DELETE_NETWORK:
    case ActionType.RELEASE_FLOATING_IP:
    case ActionType.DETACH_VOLUME:
    case ActionType.AUTO_REVERT:
    case ActionType.MANUAL_ROLLBACK:
      return {
        color: "#f43f5e",
        bg: "rgba(244, 63, 94, 0.14)",
        border: "rgba(244, 63, 94, 0.35)",
      };
    default:
      return {
        color: "#a1a1aa",
        bg: "rgba(161, 161, 170, 0.10)",
        border: "rgba(161, 161, 170, 0.25)",
      };
  }
}

export function volumeStatusLabel(status: VolumeStatus): { label: string; color: string } {
  switch (status) {
    case VolumeStatus.IN_USE:
      return { label: "In Use", color: "#38bdf8" };
    case VolumeStatus.BOUND:
      return { label: "Bound", color: "#a78bfa" };
    case VolumeStatus.PROVISIONING:
      return { label: "Provisioning", color: "#fbbf24" };
    case VolumeStatus.DEGRADED:
      return { label: "Degraded", color: "#f43f5e" };
    default:
      return { label: "Unknown", color: "#71717a" };
  }
}

export function volumeAccessLabel(mode: VolumeAccessMode): string {
  switch (mode) {
    case VolumeAccessMode.RWO:
      return "RWO";
    case VolumeAccessMode.RWX:
      return "RWX";
    default:
      return "—";
  }
}

export function nodeRoleLabel(role: NodeRole): string {
  switch (role) {
    case NodeRole.CONTROLLER:
      return "Controller";
    case NodeRole.COMPUTE:
      return "Compute";
    case NodeRole.STORAGE:
      return "Storage";
    case NodeRole.NETWORK_GW:
      return "Network-GW";
    default:
      return "Unknown";
  }
}

export function upgradePhaseLabel(phase: UpgradePhase): string {
  switch (phase) {
    case UpgradePhase.IDLE:
      return "Idle";
    case UpgradePhase.AWAITING_CONFIRM:
      return "Awaiting Confirmation";
    case UpgradePhase.MIGRATING_VMS:
      return "Migrating VMs";
    case UpgradePhase.DRAINING_VMS:
      return "Draining VMs (ACPI)";
    case UpgradePhase.QUIESCING_PODS:
      return "Quiescing Pods";
    case UpgradePhase.REBOOTING_AB:
      return "Rebooting A/B Slot";
    case UpgradePhase.HEALTH_CHECKING:
      return "Health Checking";
    case UpgradePhase.RESTORING:
      return "Restoring Workloads";
    case UpgradePhase.ROLLED_BACK:
      return "Rolled Back";
    case UpgradePhase.DONE:
      return "Completed";
    default:
      return "Initializing";
  }
}

export function resourceKindLabel(kind: ResourceKind): string {
  switch (kind) {
    case ResourceKind.VIRTUAL_MACHINE:
      return "VM";
    case ResourceKind.POD:
      return "POD";
    case ResourceKind.VPC:
      return "VPC";
    case ResourceKind.SUBNET:
      return "SUBNET";
    case ResourceKind.FLOATING_IP:
      return "FIP";
    case ResourceKind.VOLUME:
      return "VOLUME";
    default:
      return "RESOURCE";
  }
}

export function operationActionLabel(action: OperationAction): string {
  switch (action) {
    case OperationAction.CREATE:
      return "CREATE";
    case OperationAction.UPDATE:
      return "UPDATE";
    case OperationAction.DELETE:
      return "DELETE";
    default:
      return "OP";
  }
}
