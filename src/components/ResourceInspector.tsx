import { useEffect, useRef, useState } from "react";
import {
  ArrowRightLeft,
  Pause,
  Play,
  RotateCw,
  Square,
  Terminal,
  X,
} from "lucide-react";
import { RuleDirection, RuleVerdict } from "@ark/proto/ark/v1/network_pb";
import { ConsoleKind, PowerAction, WorkloadKind } from "@ark/proto/ark/v1/workload_pb";
import { networkClient, workloadClient } from "../api/client";
import { PluginSlot } from "../harness/PluginSlot";
import { useClusterStore } from "../store/clusterStore";
import {
  formatMibToGib,
  nodeRoleLabel,
  volumeAccessLabel,
  volumeStatusLabel,
  workloadKindLabel,
  workloadStatusMeta,
} from "../utils/format";

export function ResourceInspector() {
  const activeTenant = useClusterStore((s) => s.activeTenant);
  const selected = useClusterStore((s) => s.selectedResource);
  const setSelected = useClusterStore((s) => s.setSelectedResource);
  const setActiveNav = useClusterStore((s) => s.setActiveNav);
  const setConsoleSession = useClusterStore((s) => s.setConsoleSession);
  const setUpgradeTargetNode = useClusterStore((s) => s.setUpgradeTargetNode);
  const workloads = useClusterStore((s) => s.workloads);
  const subnets = useClusterStore((s) => s.subnets);
  const vpcs = useClusterStore((s) => s.vpcs);
  const volumes = useClusterStore((s) => s.volumes);
  const nodes = useClusterStore((s) => s.nodes);
  const refreshAll = useClusterStore((s) => s.refreshAll);
  const applyMutationReceipt = useClusterStore((s) => s.applyMutationReceipt);

  const [migrateNode, setMigrateNode] = useState("");
  const [floatingIpInput, setFloatingIpInput] = useState("203.0.113.45");
  const [floatingWorkloadId, setFloatingWorkloadId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mountedRef = useRef(true);
  const actionSeqRef = useRef(0);
  const consoleAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      actionSeqRef.current += 1;
      consoleAbortRef.current?.abort();
      consoleAbortRef.current = null;
    };
  }, []);

  const selectedKey = selected
    ? selected.kind === "node"
      ? `node:${selected.name}`
      : `${selected.kind}:${selected.id}`
    : "";

  useEffect(() => {
    actionSeqRef.current += 1;
    consoleAbortRef.current?.abort();
    consoleAbortRef.current = null;
    setBusy(false);
    setError(null);
  }, [activeTenant, selectedKey]);

  if (!selected) return null;

  const isMutationCurrent = (startEpoch: number, startTenant: string, reqSeq: number) => {
    const st = useClusterStore.getState();
    return (
      mountedRef.current &&
      actionSeqRef.current === reqSeq &&
      !st.authRequired &&
      st.sessionEpoch === startEpoch &&
      st.activeTenant === startTenant
    );
  };

  const openConsole = async (workloadId: string, workloadName: string, kind: WorkloadKind) => {
    const startState = useClusterStore.getState();
    const startEpoch = startState.sessionEpoch;
    const startTenant = startState.activeTenant;
    const reqSeq = ++actionSeqRef.current;
    consoleAbortRef.current?.abort();
    const controller = new AbortController();
    consoleAbortRef.current = controller;
    const isCurrent = () => {
      const st = useClusterStore.getState();
      return (
        mountedRef.current &&
        !controller.signal.aborted &&
        actionSeqRef.current === reqSeq &&
        !st.authRequired &&
        st.sessionEpoch === startEpoch &&
        st.activeTenant === startTenant &&
        st.selectedResource?.kind === "workload" &&
        st.selectedResource.id === workloadId
      );
    };
    setBusy(true);
    setError(null);
    try {
      const consoleKind =
        kind === WorkloadKind.POD ? ConsoleKind.POD_EXEC : ConsoleKind.SERIAL;
      const res = await workloadClient.openConsoleTicket(
        {
          tenantId: startTenant,
          workloadId,
          kind: consoleKind,
          containerName: "",
        },
        { signal: controller.signal }
      );
      if (!isCurrent()) return;
      setConsoleSession(
        {
          workloadId,
          workloadName,
          kind: consoleKind,
          wsPath: res.wsPath,
          ticket: res.ticket,
          containerName: "",
          tenantId: startTenant,
          sessionEpoch: startEpoch,
        },
        { requireSelectedWorkloadId: workloadId }
      );
    } catch (err) {
      if (!isCurrent()) return;
      setError(err instanceof Error ? err.message : "Failed to open console ticket");
    } finally {
      if (consoleAbortRef.current === controller) {
        consoleAbortRef.current = null;
      }
      if (isMutationCurrent(startEpoch, startTenant, reqSeq)) {
        setBusy(false);
      }
    }
  };

  if (selected.kind === "workload") {
    const workload = workloads.find((w) => w.id === selected.id);
    if (!workload) return null;
    const nic = workload.spec?.nics[0];
    const status = workloadStatusMeta(workload.status);
    const otherNodes = nodes.filter((n) => n.name !== workload.nodeName);
    const targetNode = migrateNode || otherNodes[0]?.name || "";

    const handlePower = async (action: PowerAction) => {
      const startState = useClusterStore.getState();
      const startEpoch = startState.sessionEpoch;
      const startTenant = startState.activeTenant;
      const reqSeq = ++actionSeqRef.current;
      setBusy(true);
      setError(null);
      try {
        const res = await workloadClient.powerActionWorkload({
          tenantId: startTenant,
          id: workload.id,
          action,
        });
        if (!isMutationCurrent(startEpoch, startTenant, reqSeq)) return;
        applyMutationReceipt(res.receipt, undefined, startTenant);
        await refreshAll();
      } catch (err) {
        if (!isMutationCurrent(startEpoch, startTenant, reqSeq)) return;
        setError(err instanceof Error ? err.message : "Power action failed");
      } finally {
        if (isMutationCurrent(startEpoch, startTenant, reqSeq)) {
          setBusy(false);
        }
      }
    };

    const handleMigrate = async () => {
      if (!targetNode) return;
      const startState = useClusterStore.getState();
      const startEpoch = startState.sessionEpoch;
      const startTenant = startState.activeTenant;
      const reqSeq = ++actionSeqRef.current;
      setBusy(true);
      setError(null);
      try {
        const res = await workloadClient.liveMigrateWorkload({
          tenantId: startTenant,
          id: workload.id,
          targetNode,
        });
        if (!isMutationCurrent(startEpoch, startTenant, reqSeq)) return;
        applyMutationReceipt(res.receipt, undefined, startTenant);
        await refreshAll();
      } catch (err) {
        if (!isMutationCurrent(startEpoch, startTenant, reqSeq)) return;
        setError(err instanceof Error ? err.message : "Live migration failed");
      } finally {
        if (isMutationCurrent(startEpoch, startTenant, reqSeq)) {
          setBusy(false);
        }
      }
    };

    return (
      <div className="flex h-full flex-col justify-between p-4">
        <div className="space-y-4">
          <div className="flex items-start justify-between border-b border-[#27272a] pb-3">
            <div>
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-medium uppercase tracking-wider text-[#71717a]">
                  Inspector
                </span>
                <span className="mono-telemetry rounded-[4px] border border-[#8b5cf6]/40 bg-[#8b5cf6]/15 px-1.5 py-0.5 text-[10px] text-[#a78bfa]">
                  {workloadKindLabel(workload.kind)}
                </span>
              </div>
              <h2 className="mt-1 text-[14px] font-semibold text-[#fafafa]">
                {workload.name}
              </h2>
            </div>
            <button
              type="button"
              aria-label="Close Inspector"
              onClick={() => setSelected(null)}
              className="rounded-[4px] border border-[#27272a] bg-[#09090b] p-1 text-[#a1a1aa] hover:border-[#3f3f46] hover:text-[#fafafa]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          {error ? (
            <div className="rounded-[4px] border border-[#f43f5e]/40 bg-[#f43f5e]/10 px-2.5 py-1.5 text-[11px] text-[#f43f5e]">
              {error}
            </div>
          ) : null}

          <div className="rounded-[4px] border border-[#27272a] bg-[#09090b] p-3 space-y-2 text-[12px]">
            <div className="flex items-center justify-between">
              <span className="text-[#a1a1aa]">Status</span>
              <span
                className="inline-flex items-center gap-1.5 rounded-[4px] border px-2 py-0.5 text-[11px]"
                style={{
                  color: status.color,
                  backgroundColor: status.bg,
                  borderColor: status.border,
                }}
              >
                <span
                  className="h-1.5 w-1.5 rounded-full"
                  style={{ backgroundColor: status.color }}
                />
                {status.label}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[#a1a1aa]">IPv4 Address</span>
              <span className="mono-telemetry text-[#fafafa]">
                {nic?.ipAddress || "—"}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[#a1a1aa]">Floating IP</span>
              <span className="mono-telemetry text-[#a78bfa]">
                {nic?.floatingIp || "—"}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[#a1a1aa]">MAC Address</span>
              <span className="mono-telemetry text-[#fafafa]">
                {nic?.macAddress || "—"}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[#a1a1aa]">VLAN ID</span>
              <span className="mono-telemetry text-[#fafafa]">
                {nic?.vlanId ? `vlan-${nic.vlanId}` : "—"}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[#a1a1aa]">Compute Spec</span>
              <span className="mono-telemetry text-[#fafafa]">
                {workload.spec?.vcpu ?? 0} vCPU ·{" "}
                {workload.spec ? formatMibToGib(workload.spec.memoryMib) : "0 GiB"}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[#a1a1aa]">Revision</span>
              <span className="mono-telemetry text-[#38bdf8]">
                #{workload.revision?.id || "—"}
              </span>
            </div>
          </div>

          <div className="rounded-[4px] border border-[#27272a] bg-[#09090b] p-3 space-y-2">
            <div className="text-[11px] font-medium uppercase tracking-wider text-[#a1a1aa]">
              Live Telemetry
            </div>
            <div className="grid grid-cols-2 gap-2 text-[11px]">
              <div>
                <div className="text-[#71717a]">CPU Usage</div>
                <div className="mono-telemetry text-[#fafafa]">
                  {(workload.telemetry?.cpuPercent ?? 0).toFixed(1)}%
                </div>
              </div>
              <div>
                <div className="text-[#71717a]">Memory Used</div>
                <div className="mono-telemetry text-[#fafafa]">
                  {workload.telemetry
                    ? formatMibToGib(workload.telemetry.memoryUsedMib)
                    : "0 GiB"}
                </div>
              </div>
              <div>
                <div className="text-[#71717a]">Disk IOPS</div>
                <div className="mono-telemetry text-[#fafafa]">
                  {(workload.telemetry?.diskIops ?? 0n).toString()} IOPS
                </div>
              </div>
              <div>
                <div className="text-[#71717a]">Net RX / TX</div>
                <div className="mono-telemetry text-[#38bdf8]">
                  {Math.round(Number(workload.telemetry?.netRxBps ?? 0n) / 1000)} /{" "}
                  {Math.round(Number(workload.telemetry?.netTxBps ?? 0n) / 1000)} kbps
                </div>
              </div>
            </div>
          </div>

          <div className="rounded-[4px] border border-[#27272a] bg-[#09090b] p-3 space-y-2 text-[12px]">
            <div className="text-[11px] font-medium uppercase tracking-wider text-[#a1a1aa]">
              Resource Relations
            </div>
            <div className="flex flex-wrap gap-1.5">
              {workload.relations?.subnetId ? (
                <button
                  type="button"
                  onClick={() => {
                    setActiveNav("networks");
                    setSelected({ kind: "subnet", id: workload.relations!.subnetId });
                  }}
                  className="mono-telemetry rounded-[4px] border border-[#27272a] bg-[#18181b] px-2 py-1 text-[11px] text-[#a78bfa] hover:border-[#3f3f46]"
                >
                  subnet:{workload.relations.subnetId}
                </button>
              ) : null}
              {workload.relations?.nodeId || workload.nodeName ? (
                <button
                  type="button"
                  onClick={() => {
                    setActiveNav("nodes");
                    setSelected({
                      kind: "node",
                      name: workload.relations?.nodeId || workload.nodeName,
                    });
                  }}
                  className="mono-telemetry rounded-[4px] border border-[#27272a] bg-[#18181b] px-2 py-1 text-[11px] text-[#38bdf8] hover:border-[#3f3f46]"
                >
                  node:{workload.relations?.nodeId || workload.nodeName}
                </button>
              ) : null}
              {(workload.relations?.volumeIds ?? []).map((vid) => (
                <button
                  key={vid}
                  type="button"
                  onClick={() => {
                    setActiveNav("storage");
                    setSelected({ kind: "volume", id: vid });
                  }}
                  className="mono-telemetry rounded-[4px] border border-[#27272a] bg-[#18181b] px-2 py-1 text-[11px] text-[#fafafa] hover:border-[#3f3f46]"
                >
                  vol:{vid}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handlePower(PowerAction.START)}
              className="inline-flex items-center gap-1 rounded-[4px] border border-[#27272a] bg-[#09090b] px-2 py-1 text-[11px] text-[#fafafa] hover:border-[#3f3f46]"
            >
              <Play className="h-3 w-3 text-[#38bdf8]" />
              Start
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handlePower(PowerAction.PAUSE)}
              className="inline-flex items-center gap-1 rounded-[4px] border border-[#27272a] bg-[#09090b] px-2 py-1 text-[11px] text-[#fafafa] hover:border-[#3f3f46]"
            >
              <Pause className="h-3 w-3 text-[#fbbf24]" />
              Pause
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handlePower(PowerAction.RESTART)}
              className="inline-flex items-center gap-1 rounded-[4px] border border-[#27272a] bg-[#09090b] px-2 py-1 text-[11px] text-[#fafafa] hover:border-[#3f3f46]"
            >
              <RotateCw className="h-3 w-3 text-[#a78bfa]" />
              Restart
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handlePower(PowerAction.STOP)}
              className="inline-flex items-center gap-1 rounded-[4px] border border-[#27272a] bg-[#09090b] px-2 py-1 text-[11px] text-[#fafafa] hover:border-[#3f3f46]"
            >
              <Square className="h-3 w-3 text-[#f43f5e]" />
              Stop
            </button>
          </div>

          {workload.kind === WorkloadKind.VM && otherNodes.length > 0 ? (
            <div className="rounded-[4px] border border-[#27272a] bg-[#09090b] p-2.5">
              <label
                htmlFor="migrate-target-select"
                className="mb-1 block text-[11px] uppercase tracking-wider text-[#a1a1aa]"
              >
                Migration Target Node
              </label>
              <select
                id="migrate-target-select"
                value={targetNode}
                onChange={(e) => setMigrateNode(e.target.value)}
                className="mono-telemetry h-7 w-full rounded-[4px] border border-[#27272a] bg-[#18181b] px-2 text-[11px] text-[#fafafa]"
              >
                {otherNodes.map((n) => (
                  <option key={n.name} value={n.name}>
                    {n.name} ({n.internalIp})
                  </option>
                ))}
              </select>
            </div>
          ) : null}

          <PluginSlot
            slot="inspector-tab"
            targetDomain="workload"
            resourceContext={{
              id: workload.id,
              name: workload.name,
              ip: nic?.ipAddress,
              vlanId: nic?.vlanId,
            }}
          />
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2 border-t border-[#27272a] pt-3">
          <button
            type="button"
            disabled={busy || workload.kind !== WorkloadKind.VM || !targetNode}
            onClick={() => void handleMigrate()}
            className="inline-flex h-8 items-center justify-center gap-1.5 rounded-[4px] border border-[#27272a] bg-[#1f1f23] px-3 text-[12px] font-medium text-[#fafafa] hover:border-[#3f3f46] disabled:opacity-40"
          >
            <ArrowRightLeft className="h-3.5 w-3.5 text-[#e879f9]" />
            <span>Live Migrate</span>
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void openConsole(workload.id, workload.name, workload.kind)}
            className="inline-flex h-8 items-center justify-center gap-1.5 rounded-[4px] bg-[#8b5cf6] px-3 text-[12px] font-medium text-[#fafafa] hover:bg-[#a78bfa] disabled:opacity-50"
          >
            <Terminal className="h-3.5 w-3.5" />
            <span>Open Console</span>
          </button>
        </div>
      </div>
    );
  }

  if (selected.kind === "subnet") {
    const subnet = subnets.find((s) => s.id === selected.id);
    if (!subnet) return null;
    const parentVpc = vpcs.find((v) => v.id === subnet.vpcId);
    const attachedWorkloads = workloads.filter((w) => w.relations?.subnetId === subnet.id);
    const chosenWorkloadId = floatingWorkloadId || attachedWorkloads[0]?.id || "";

    const handleAttachFloatingIp = async () => {
      if (!chosenWorkloadId || !floatingIpInput.trim()) return;
      const startState = useClusterStore.getState();
      const startEpoch = startState.sessionEpoch;
      const startTenant = startState.activeTenant;
      const reqSeq = ++actionSeqRef.current;
      setBusy(true);
      setError(null);
      try {
        const res = await networkClient.attachFloatingIp({
          tenantId: startTenant,
          workloadId: chosenWorkloadId,
          nicName: "eth0",
          floatingIp: floatingIpInput.trim(),
        });
        if (!isMutationCurrent(startEpoch, startTenant, reqSeq)) return;
        applyMutationReceipt(res.receipt, undefined, startTenant);
        await refreshAll();
      } catch (err) {
        if (!isMutationCurrent(startEpoch, startTenant, reqSeq)) return;
        setError(err instanceof Error ? err.message : "Failed to attach floating IP");
      } finally {
        if (isMutationCurrent(startEpoch, startTenant, reqSeq)) {
          setBusy(false);
        }
      }
    };

    const handleToggleNat = async () => {
      const startState = useClusterStore.getState();
      const startEpoch = startState.sessionEpoch;
      const startTenant = startState.activeTenant;
      const reqSeq = ++actionSeqRef.current;
      setBusy(true);
      setError(null);
      try {
        const res = await networkClient.updateSubnet({
          tenantId: startTenant,
          id: subnet.id,
          natOutgoing: !subnet.natOutgoing,
          securityRules: subnet.securityRules,
        });
        if (!isMutationCurrent(startEpoch, startTenant, reqSeq)) return;
        applyMutationReceipt(res.receipt, undefined, startTenant);
        await refreshAll();
      } catch (err) {
        if (!isMutationCurrent(startEpoch, startTenant, reqSeq)) return;
        setError(err instanceof Error ? err.message : "Failed to update subnet");
      } finally {
        if (isMutationCurrent(startEpoch, startTenant, reqSeq)) {
          setBusy(false);
        }
      }
    };

    return (
      <div className="flex h-full flex-col p-4 space-y-4">
        <div className="flex items-start justify-between border-b border-[#27272a] pb-3">
          <div>
            <div className="text-[11px] font-medium uppercase tracking-wider text-[#71717a]">
              Subnet Inspector
            </div>
            <h2 className="mt-1 text-[14px] font-semibold text-[#fafafa]">
              {subnet.name}
            </h2>
          </div>
          <button
            type="button"
            aria-label="Close Inspector"
            onClick={() => setSelected(null)}
            className="rounded-[4px] border border-[#27272a] bg-[#09090b] p-1 text-[#a1a1aa] hover:border-[#3f3f46] hover:text-[#fafafa]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        {error ? (
          <div className="rounded-[4px] border border-[#f43f5e]/40 bg-[#f43f5e]/10 px-2.5 py-1.5 text-[11px] text-[#f43f5e]">
            {error}
          </div>
        ) : null}

        <div className="rounded-[4px] border border-[#27272a] bg-[#09090b] p-3 space-y-2 text-[12px]">
          <div className="flex items-center justify-between">
            <span className="text-[#a1a1aa]">VPC</span>
            <span className="mono-telemetry text-[#fafafa]">
              {parentVpc?.name ?? subnet.vpcId}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-[#a1a1aa]">CIDR Block</span>
            <span className="mono-telemetry text-[#fafafa]">{subnet.cidrBlock}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-[#a1a1aa]">Gateway IP</span>
            <span className="mono-telemetry text-[#fafafa]">{subnet.gatewayIp}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-[#a1a1aa]">VLAN / MTU</span>
            <span className="mono-telemetry text-[#fafafa]">
              VLAN {subnet.vlanId} · {subnet.mtu}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-[#a1a1aa]">IP Pool Usage</span>
            <span className="mono-telemetry text-[#38bdf8]">
              {subnet.allocatedIps} / {subnet.totalIps}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-[#a1a1aa]">NAT Outgoing</span>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleToggleNat()}
              className="mono-telemetry rounded-[4px] border border-[#27272a] bg-[#18181b] px-2 py-0.5 text-[11px] text-[#a78bfa] hover:border-[#3f3f46]"
            >
              {subnet.natOutgoing ? "ENABLED" : "DISABLED"}
            </button>
          </div>
        </div>

        <div className="rounded-[4px] border border-[#27272a] bg-[#09090b] p-3 space-y-2">
          <div className="text-[11px] font-medium uppercase tracking-wider text-[#a1a1aa]">
            Security Rules ({subnet.securityRules.length})
          </div>
          {subnet.securityRules.length === 0 ? (
            <div className="text-[11px] text-[#71717a]">No custom security rules.</div>
          ) : (
            <ul className="space-y-1.5">
              {subnet.securityRules.map((rule) => (
                <li
                  key={rule.id}
                  className="rounded-[4px] border border-[#27272a] bg-[#18181b] px-2.5 py-1.5 text-[11px]"
                >
                  <div className="flex items-center justify-between">
                    <span className="mono-telemetry font-medium text-[#fafafa]">
                      {rule.direction === RuleDirection.INGRESS ? "INGRESS" : "EGRESS"} ·{" "}
                      {rule.protocol.toUpperCase()} {rule.portRange}
                    </span>
                    <span
                      className="mono-telemetry"
                      style={{
                        color:
                          rule.verdict === RuleVerdict.ALLOW ? "#38bdf8" : "#f43f5e",
                      }}
                    >
                      {rule.verdict === RuleVerdict.ALLOW ? "ALLOW" : "DENY"}
                    </span>
                  </div>
                  <div className="mono-telemetry mt-0.5 text-[#a1a1aa]">
                    {rule.cidr} — {rule.description}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="rounded-[4px] border border-[#27272a] bg-[#09090b] p-3 space-y-2">
          <div className="text-[11px] font-medium uppercase tracking-wider text-[#a1a1aa]">
            Floating IP Assignment
          </div>
          <select
            aria-label="Target Workload for Floating IP"
            value={chosenWorkloadId}
            onChange={(e) => setFloatingWorkloadId(e.target.value)}
            className="mono-telemetry h-7 w-full rounded-[4px] border border-[#27272a] bg-[#18181b] px-2 text-[11px] text-[#fafafa]"
          >
            {attachedWorkloads.length === 0 ? (
              <option value="">No workloads attached</option>
            ) : (
              attachedWorkloads.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name} ({w.spec?.nics[0]?.ipAddress ?? "—"})
                </option>
              ))
            )}
          </select>
          <div className="flex gap-2">
            <input
              type="text"
              aria-label="Floating IP Address"
              value={floatingIpInput}
              onChange={(e) => setFloatingIpInput(e.target.value)}
              className="mono-telemetry h-7 flex-1 rounded-[4px] border border-[#27272a] bg-[#18181b] px-2 text-[11px] text-[#fafafa]"
            />
            <button
              type="button"
              disabled={busy || !chosenWorkloadId}
              onClick={() => void handleAttachFloatingIp()}
              className="h-7 rounded-[4px] bg-[#8b5cf6] px-2.5 text-[11px] font-medium text-[#fafafa] hover:bg-[#a78bfa] disabled:opacity-40"
            >
              Attach FIP
            </button>
          </div>
        </div>

        <PluginSlot
          slot="inspector-tab"
          targetDomain="subnet"
          resourceContext={{
            id: subnet.id,
            name: subnet.name,
            cidr: subnet.cidrBlock,
            vlanId: subnet.vlanId,
          }}
        />
      </div>
    );
  }

  if (selected.kind === "volume") {
    const volume = volumes.find((v) => v.id === selected.id);
    if (!volume) return null;
    const status = volumeStatusLabel(volume.status);
    return (
      <div className="flex h-full flex-col p-4 space-y-4">
        <div className="flex items-start justify-between border-b border-[#27272a] pb-3">
          <div>
            <div className="text-[11px] font-medium uppercase tracking-wider text-[#71717a]">
              Volume Inspector
            </div>
            <h2 className="mt-1 text-[14px] font-semibold text-[#fafafa]">
              {volume.name}
            </h2>
          </div>
          <button
            type="button"
            aria-label="Close Inspector"
            onClick={() => setSelected(null)}
            className="rounded-[4px] border border-[#27272a] bg-[#09090b] p-1 text-[#a1a1aa] hover:border-[#3f3f46] hover:text-[#fafafa]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="rounded-[4px] border border-[#27272a] bg-[#09090b] p-3 space-y-2 text-[12px]">
          <div className="flex items-center justify-between">
            <span className="text-[#a1a1aa]">Pool</span>
            <span className="mono-telemetry text-[#fafafa]">{volume.poolName}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-[#a1a1aa]">Capacity</span>
            <span className="mono-telemetry text-[#fafafa]">
              {volume.sizeGib.toString()} GiB
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-[#a1a1aa]">Access Mode</span>
            <span className="mono-telemetry text-[#a78bfa]">
              {volumeAccessLabel(volume.accessMode)}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-[#a1a1aa]">Status</span>
            <span className="mono-telemetry" style={{ color: status.color }}>
              {status.label}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-[#a1a1aa]">Attached Workload</span>
            <span className="mono-telemetry text-[#38bdf8]">
              {volume.attachedWorkloadId || "Unattached"}
            </span>
          </div>
        </div>

        <PluginSlot
          slot="inspector-tab"
          targetDomain="volume"
          resourceContext={{ id: volume.id, name: volume.name }}
        />
      </div>
    );
  }

  const node = nodes.find((n) => n.name === selected.name);
  if (!node) return null;
  return (
    <div className="flex h-full flex-col justify-between p-4">
      <div className="space-y-4">
        <div className="flex items-start justify-between border-b border-[#27272a] pb-3">
          <div>
            <div className="text-[11px] font-medium uppercase tracking-wider text-[#71717a]">
              Node Inspector
            </div>
            <h2 className="mt-1 text-[14px] font-semibold text-[#fafafa]">
              {node.name}
            </h2>
          </div>
          <button
            type="button"
            aria-label="Close Inspector"
            onClick={() => setSelected(null)}
            className="rounded-[4px] border border-[#27272a] bg-[#09090b] p-1 text-[#a1a1aa] hover:border-[#3f3f46] hover:text-[#fafafa]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="rounded-[4px] border border-[#27272a] bg-[#09090b] p-3 space-y-2 text-[12px]">
          <div className="flex items-center justify-between">
            <span className="text-[#a1a1aa]">Internal IP</span>
            <span className="mono-telemetry text-[#fafafa]">{node.internalIp}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-[#a1a1aa]">Talos OS</span>
            <span className="mono-telemetry text-[#fafafa]">{node.talosVersion}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-[#a1a1aa]">Kubernetes</span>
            <span className="mono-telemetry text-[#fafafa]">{node.k8sVersion}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-[#a1a1aa]">Active Boot Slot</span>
            <span className="mono-telemetry text-[#38bdf8]">Slot {node.activeSlot}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-[#a1a1aa]">Roles</span>
            <span className="mono-telemetry text-[#a78bfa]">
              {node.roles.map(nodeRoleLabel).join(", ")}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-[#a1a1aa]">CPU / Memory</span>
            <span className="mono-telemetry text-[#fafafa]">
              {node.cpuUsedPercent.toFixed(0)}% of {node.cpuCores}c ·{" "}
              {formatMibToGib(node.memoryUsedMib)} / {formatMibToGib(node.memoryTotalMib)}
            </span>
          </div>
        </div>
      </div>

      <button
        type="button"
        onClick={() => setUpgradeTargetNode(node.name)}
        className="h-8 w-full rounded-[4px] bg-[#8b5cf6] px-3 text-[12px] font-medium text-[#fafafa] hover:bg-[#a78bfa]"
      >
        Upgrade Node
      </button>
    </div>
  );
}
