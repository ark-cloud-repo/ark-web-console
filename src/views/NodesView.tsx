import { useId, useState } from "react";
import { ArrowUpCircle, Plus } from "lucide-react";
import { type Node, NodeRole } from "@ark/proto/ark/v1/node_pb";
import { nodeClient } from "../api/client";
import { AddNodeModal } from "../components/AddNodeModal";
import { useClusterStore } from "../store/clusterStore";
import { formatMibToGib, nodeRoleLabel } from "../utils/format";

const TOGGLEABLE_ROLES: NodeRole[] = [
  NodeRole.CONTROLLER,
  NodeRole.COMPUTE,
  NodeRole.STORAGE,
  NodeRole.NETWORK_GW,
];

export function NodesView() {
  const nodes = useClusterStore((s) => s.nodes);
  const singleNodeCluster = useClusterStore((s) => s.singleNodeCluster);
  const selectedResource = useClusterStore((s) => s.selectedResource);
  const setSelectedResource = useClusterStore((s) => s.setSelectedResource);
  const setUpgradeTargetNode = useClusterStore((s) => s.setUpgradeTargetNode);
  const refreshAll = useClusterStore((s) => s.refreshAll);
  const applyMutationReceipt = useClusterStore((s) => s.applyMutationReceipt);

  const [busyNode, setBusyNode] = useState<string | null>(null);
  const [roleError, setRoleError] = useState<string | null>(null);
  const [addNodeOpen, setAddNodeOpen] = useState(false);
  const tableHeadingId = useId();

  const handleToggleRole = async (node: Node, role: NodeRole) => {
    const hasRole = node.roles.includes(role);
    const nextRoles = hasRole
      ? node.roles.filter((r) => r !== role)
      : [...node.roles, role];
    setBusyNode(node.name);
    setRoleError(null);
    try {
      const res = await nodeClient.updateNodeRoles({
        name: node.name,
        roles: nextRoles,
      });
      applyMutationReceipt(res.receipt);
      await refreshAll();
    } catch (err) {
      setRoleError(err instanceof Error ? err.message : "Failed to update node roles");
    } finally {
      setBusyNode(null);
    }
  };

  return (
    <div className="flex flex-col gap-3 p-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <h1
            id={tableHeadingId}
            className="text-[13px] font-semibold uppercase tracking-wider text-[#fafafa]"
          >
            Nodes — Talos OS Cluster
          </h1>
          <span className="mono-telemetry rounded-[4px] border border-[#27272a] bg-[#18181b] px-2 py-0.5 text-[11px] text-[#a1a1aa]">
            {singleNodeCluster || nodes.length <= 1 ? "Single-Node Mode" : "Multi-Node HA"}
          </span>
        </div>

        <button
          type="button"
          onClick={() => setAddNodeOpen(true)}
          className="inline-flex h-7 items-center gap-1.5 rounded-[4px] bg-[#8b5cf6] px-3 text-[12px] font-medium text-[#fafafa] hover:bg-[#a78bfa]"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>Add Node</span>
        </button>
      </div>

      {roleError ? (
        <div className="rounded-[4px] border border-[#f43f5e]/50 bg-[#f43f5e]/10 px-3 py-2 text-[12px] text-[#f43f5e]">
          {roleError}
        </div>
      ) : null}

      <div
        tabIndex={0}
        role="region"
        aria-labelledby={tableHeadingId}
        className="table-region"
      >
        <table className="ark-table">
          <thead>
            <tr>
              <th scope="col">Node</th>
              <th scope="col">Internal IP</th>
              <th scope="col">Talos / K8s</th>
              <th scope="col">Slot</th>
              <th scope="col">Role Labels</th>
              <th scope="col">CPU / Memory</th>
              <th scope="col">Workloads</th>
              <th scope="col">Status</th>
              <th scope="col">Upgrade</th>
            </tr>
          </thead>
          <tbody>
            {nodes.length === 0 ? (
              <tr>
                <td colSpan={9} className="py-8 text-center text-[#71717a]">
                  No Talos nodes registered.
                </td>
              </tr>
            ) : (
              nodes.map((node) => {
                const selected =
                  selectedResource?.kind === "node" && selectedResource.name === node.name;
                return (
                  <tr
                    key={node.name}
                    onClick={() =>
                      setSelectedResource({ kind: "node", name: node.name })
                    }
                    className={`cursor-pointer ${
                      selected ? "bg-[#1f1f23]" : "hover:bg-[#1f1f23]/60"
                    }`}
                  >
                    <td className="font-medium text-[#fafafa]">{node.name}</td>
                    <td className="mono-telemetry text-[#fafafa]">{node.internalIp}</td>
                    <td className="mono-telemetry text-[#a1a1aa]">
                      {node.talosVersion} · {node.k8sVersion}
                    </td>
                    <td className="mono-telemetry text-[#38bdf8]">
                      Slot {node.activeSlot || "A"}
                    </td>
                    <td>
                      <div className="flex flex-wrap items-center gap-1 py-0.5">
                        {TOGGLEABLE_ROLES.map((role) => {
                          const checked = node.roles.includes(role);
                          return (
                            <label
                              key={role}
                              onClick={(e) => e.stopPropagation()}
                              className="mono-telemetry inline-flex cursor-pointer items-center gap-1 rounded-[4px] border border-[#27272a] bg-[#09090b] px-1.5 py-0.5 text-[10px] text-[#fafafa]"
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                disabled={busyNode === node.name}
                                onChange={() => void handleToggleRole(node, role)}
                                className="h-3 w-3"
                              />
                              <span>{nodeRoleLabel(role)}</span>
                            </label>
                          );
                        })}
                      </div>
                    </td>
                    <td className="mono-telemetry text-[#fafafa]">
                      {node.cpuUsedPercent.toFixed(0)}% ({node.cpuCores}c) ·{" "}
                      {formatMibToGib(node.memoryUsedMib)} /{" "}
                      {formatMibToGib(node.memoryTotalMib)}
                    </td>
                    <td className="mono-telemetry text-[#a1a1aa]">
                      {node.runningVms} VM · {node.runningPods} Pod
                    </td>
                    <td>
                      <span
                        className="inline-flex items-center gap-1.5 text-[11px]"
                        style={{
                          color: node.cordoned
                            ? "#fbbf24"
                            : node.ready
                              ? "#38bdf8"
                              : "#f43f5e",
                        }}
                      >
                        <span
                          className="h-1.5 w-1.5 rounded-full"
                          style={{
                            backgroundColor: node.cordoned
                              ? "#fbbf24"
                              : node.ready
                                ? "#38bdf8"
                                : "#f43f5e",
                          }}
                        />
                        {node.cordoned ? "Cordoned" : node.ready ? "Ready" : "NotReady"}
                      </span>
                    </td>
                    <td>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setUpgradeTargetNode(node.name);
                        }}
                        className="inline-flex items-center gap-1 whitespace-nowrap rounded-[4px] border border-[#8b5cf6]/50 bg-[#8b5cf6]/15 px-2 py-0.5 text-[11px] font-medium text-[#a78bfa] hover:bg-[#8b5cf6] hover:text-[#fafafa]"
                      >
                        <ArrowUpCircle className="h-3 w-3" />
                        <span>Upgrade Node</span>
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      <AddNodeModal open={addNodeOpen} onClose={() => setAddNodeOpen(false)} />
    </div>
  );
}
