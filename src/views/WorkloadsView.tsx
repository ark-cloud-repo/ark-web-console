import { useEffect, useId, useMemo, useRef, useState } from "react";
import { ArrowRightLeft, Plus, Search, Terminal, Trash2 } from "lucide-react";
import { ConsoleKind, type Workload, WorkloadKind } from "@ark/proto/ark/v1/workload_pb";
import { workloadClient } from "../api/client";
import { CreateWorkloadDrawer } from "../components/CreateWorkloadDrawer";
import { useClusterStore } from "../store/clusterStore";
import {
  formatMibToGib,
  workloadKindLabel,
  workloadStatusMeta,
} from "../utils/format";

export function WorkloadsView() {
  const activeTenant = useClusterStore((s) => s.activeTenant);
  const workloads = useClusterStore((s) => s.workloads);
  const subnets = useClusterStore((s) => s.subnets);
  const nodes = useClusterStore((s) => s.nodes);
  const selectedResource = useClusterStore((s) => s.selectedResource);
  const setSelectedResource = useClusterStore((s) => s.setSelectedResource);
  const setConsoleSession = useClusterStore((s) => s.setConsoleSession);
  const setCreateWorkloadOpen = useClusterStore((s) => s.setCreateWorkloadOpen);
  const refreshAll = useClusterStore((s) => s.refreshAll);
  const applyMutationReceipt = useClusterStore((s) => s.applyMutationReceipt);

  const [kindFilter, setKindFilter] = useState<"all" | "vm" | "pod">("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [actionError, setActionError] = useState<string | null>(null);
  const mountedRef = useRef(true);
  const actionSeqRef = useRef(0);
  const consoleAbortRef = useRef<AbortController | null>(null);
  const tableHeadingId = useId();

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      actionSeqRef.current += 1;
      consoleAbortRef.current?.abort();
      consoleAbortRef.current = null;
    };
  }, []);

  useEffect(() => {
    actionSeqRef.current += 1;
    consoleAbortRef.current?.abort();
    consoleAbortRef.current = null;
    setActionError(null);
  }, [activeTenant]);

  const vmCount = workloads.filter((w) => w.kind === WorkloadKind.VM).length;
  const podCount = workloads.filter((w) => w.kind === WorkloadKind.POD).length;

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return workloads.filter((w) => {
      if (kindFilter === "vm" && w.kind !== WorkloadKind.VM) return false;
      if (kindFilter === "pod" && w.kind !== WorkloadKind.POD) return false;
      if (!q) return true;
      const ip = w.spec?.nics[0]?.ipAddress ?? "";
      return (
        w.name.toLowerCase().includes(q) ||
        w.nodeName.toLowerCase().includes(q) ||
        ip.toLowerCase().includes(q)
      );
    });
  }, [workloads, kindFilter, searchQuery]);

  const totalVcpu = workloads.reduce((acc, w) => acc + (w.spec?.vcpu ?? 0), 0);
  const totalRamMib = workloads.reduce(
    (acc, w) => acc + Number(w.spec?.memoryMib ?? 0n),
    0
  );
  const clusterVcpu = nodes.reduce((acc, n) => acc + n.cpuCores, 0) || 96;
  const clusterRamMib =
    nodes.reduce((acc, n) => acc + Number(n.memoryTotalMib), 0) || 393216;

  const resolveSubnetLabel = (workload: Workload): string => {
    const subId = workload.relations?.subnetId || workload.spec?.nics[0]?.subnetId;
    if (!subId) return "—";
    const found = subnets.find((s) => s.id === subId);
    return found ? found.name : subId;
  };

  const handleOpenConsole = async (workload: Workload) => {
    const startState = useClusterStore.getState();
    const startEpoch = startState.sessionEpoch;
    const requestTenant = startState.activeTenant;
    const reqSeq = ++actionSeqRef.current;
    consoleAbortRef.current?.abort();
    const controller = new AbortController();
    consoleAbortRef.current = controller;
    const isCurrent = () => {
      const st = useClusterStore.getState();
      return (
        mountedRef.current &&
        !controller.signal.aborted &&
        !st.authRequired &&
        st.sessionEpoch === startEpoch &&
        st.activeTenant === requestTenant &&
        actionSeqRef.current === reqSeq
      );
    };
    setActionError(null);
    try {
      const consoleKind =
        workload.kind === WorkloadKind.POD ? ConsoleKind.POD_EXEC : ConsoleKind.SERIAL;
      const res = await workloadClient.openConsoleTicket(
        {
          tenantId: requestTenant,
          workloadId: workload.id,
          kind: consoleKind,
          containerName: "",
        },
        { signal: controller.signal }
      );
      if (!isCurrent()) return;
      setConsoleSession({
        workloadId: workload.id,
        workloadName: workload.name,
        kind: consoleKind,
        wsPath: res.wsPath,
        ticket: res.ticket,
        containerName: "",
        tenantId: requestTenant,
        sessionEpoch: startEpoch,
      });
    } catch (err) {
      if (!isCurrent()) return;
      setActionError(err instanceof Error ? err.message : "Failed to open console");
    } finally {
      if (consoleAbortRef.current === controller) {
        consoleAbortRef.current = null;
      }
    }
  };

  const handleQuickMigrate = async (workload: Workload) => {
    const target = nodes.find((n) => n.name !== workload.nodeName);
    if (!target) {
      setSelectedResource({ kind: "workload", id: workload.id });
      return;
    }
    const startState = useClusterStore.getState();
    const startEpoch = startState.sessionEpoch;
    const requestTenant = startState.activeTenant;
    const reqSeq = ++actionSeqRef.current;
    const isCurrent = () => {
      const st = useClusterStore.getState();
      return (
        mountedRef.current &&
        !st.authRequired &&
        st.sessionEpoch === startEpoch &&
        st.activeTenant === requestTenant &&
        actionSeqRef.current === reqSeq
      );
    };
    setActionError(null);
    try {
      const res = await workloadClient.liveMigrateWorkload({
        tenantId: requestTenant,
        id: workload.id,
        targetNode: target.name,
      });
      if (!isCurrent()) return;
      applyMutationReceipt(res.receipt, undefined, requestTenant);
      await refreshAll();
    } catch (err) {
      if (!isCurrent()) return;
      setActionError(err instanceof Error ? err.message : "Live migration failed");
    }
  };

  const handleDelete = async (workload: Workload) => {
    const startState = useClusterStore.getState();
    const startEpoch = startState.sessionEpoch;
    const requestTenant = startState.activeTenant;
    const reqSeq = ++actionSeqRef.current;
    const isCurrent = () => {
      const st = useClusterStore.getState();
      return (
        mountedRef.current &&
        !st.authRequired &&
        st.sessionEpoch === startEpoch &&
        st.activeTenant === requestTenant &&
        actionSeqRef.current === reqSeq
      );
    };
    setActionError(null);
    try {
      const res = await workloadClient.deleteWorkload({
        tenantId: requestTenant,
        id: workload.id,
        deleteVolumes: false,
      });
      if (!isCurrent()) return;
      applyMutationReceipt(res.receipt, undefined, requestTenant);
      if (selectedResource?.kind === "workload" && selectedResource.id === workload.id) {
        setSelectedResource(null);
      }
      await refreshAll();
    } catch (err) {
      if (!isCurrent()) return;
      setActionError(err instanceof Error ? err.message : "Delete workload failed");
    }
  };

  return (
    <div className="flex flex-col gap-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3">
          <h1
            id={tableHeadingId}
            className="text-[13px] font-semibold uppercase tracking-wider text-[#fafafa]"
          >
            Workloads
          </h1>
          <span className="mono-telemetry rounded-[4px] border border-[#27272a] bg-[#18181b] px-1.5 py-0.5 text-[11px] text-[#a1a1aa]">
            {workloads.length}
          </span>
        </div>

        <button
          type="button"
          onClick={() => setCreateWorkloadOpen(true)}
          className="inline-flex h-7 items-center gap-1.5 rounded-[4px] bg-[#8b5cf6] px-3 text-[12px] font-medium text-[#fafafa] hover:bg-[#a78bfa]"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>New Workload</span>
        </button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1 rounded-[4px] border border-[#27272a] bg-[#18181b] p-0.5">
          {(
            [
              ["all", `All (${workloads.length})`],
              ["vm", `VMs (${vmCount})`],
              ["pod", `Pods (${podCount})`],
            ] as const
          ).map(([tab, label]) => (
            <button
              key={tab}
              type="button"
              onClick={() => setKindFilter(tab)}
              className={`rounded-[4px] px-2.5 py-1 text-[11px] font-medium ${
                kindFilter === tab
                  ? "bg-[#1f1f23] text-[#fafafa]"
                  : "text-[#a1a1aa] hover:text-[#fafafa]"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="relative flex items-center">
          <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-[#71717a]" />
          <input
            type="search"
            aria-label="Filter workloads"
            placeholder="Filter by name, IP, or node..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="mono-telemetry h-7 w-64 rounded-[4px] border border-[#27272a] bg-[#18181b] pl-8 pr-2.5 text-[11px] text-[#fafafa] placeholder-[#71717a]"
          />
        </div>
      </div>

      {actionError ? (
        <div className="rounded-[4px] border border-[#f43f5e]/50 bg-[#f43f5e]/10 px-3 py-2 text-[12px] text-[#f43f5e]">
          {actionError}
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
              <th scope="col">Type</th>
              <th scope="col">Name</th>
              <th scope="col">Subnet</th>
              <th scope="col">Static IP</th>
              <th scope="col">Node</th>
              <th scope="col">Specs</th>
              <th scope="col">Status</th>
              <th scope="col">Actions</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={8} className="py-8 text-center text-[#71717a]">
                  No workloads match the current filter.
                </td>
              </tr>
            ) : (
              filtered.map((w) => {
                const nic = w.spec?.nics[0];
                const status = workloadStatusMeta(w.status);
                const isSelected =
                  selectedResource?.kind === "workload" && selectedResource.id === w.id;
                return (
                  <tr
                    key={w.id}
                    onClick={() => setSelectedResource({ kind: "workload", id: w.id })}
                    className={`cursor-pointer ${
                      isSelected ? "bg-[#1f1f23]" : "hover:bg-[#1f1f23]/60"
                    }`}
                  >
                    <td>
                      <span className="mono-telemetry rounded-[4px] border border-[#8b5cf6]/40 bg-[#8b5cf6]/15 px-1.5 py-0.5 text-[10px] font-medium text-[#a78bfa]">
                        {workloadKindLabel(w.kind)}
                      </span>
                    </td>
                    <td className="font-medium text-[#fafafa]">{w.name}</td>
                    <td className="mono-telemetry text-[#a1a1aa]">
                      {resolveSubnetLabel(w)}
                    </td>
                    <td className="mono-telemetry text-[#fafafa]">
                      {nic?.ipAddress || "—"}
                    </td>
                    <td className="mono-telemetry text-[#a1a1aa]">{w.nodeName || "—"}</td>
                    <td className="mono-telemetry text-[#fafafa]">
                      {w.spec?.vcpu ?? 0} vCPU ·{" "}
                      {w.spec ? formatMibToGib(w.spec.memoryMib) : "0 GiB"}
                    </td>
                    <td>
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
                    </td>
                    <td>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          title="Open Console"
                          aria-label={`Open console for ${w.name}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleOpenConsole(w);
                          }}
                          className="rounded-[4px] border border-[#27272a] bg-[#09090b] p-1 text-[#fafafa] hover:border-[#3f3f46] hover:text-[#a78bfa]"
                        >
                          <Terminal className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          title="Live Migrate"
                          aria-label={`Migrate ${w.name}`}
                          disabled={w.kind !== WorkloadKind.VM}
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleQuickMigrate(w);
                          }}
                          className="rounded-[4px] border border-[#27272a] bg-[#09090b] p-1 text-[#a1a1aa] hover:border-[#3f3f46] hover:text-[#e879f9] disabled:opacity-30"
                        >
                          <ArrowRightLeft className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          title="Delete Workload"
                          aria-label={`Delete ${w.name}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleDelete(w);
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

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-[4px] border border-[#27272a] bg-[#18181b] p-3">
          <div className="text-[10px] font-medium uppercase tracking-wider text-[#71717a]">
            Aggregated Cores
          </div>
          <div className="mono-telemetry mt-1 text-[13px] font-semibold text-[#fafafa]">
            {totalVcpu} / {clusterVcpu} vCPU
          </div>
          <div className="mt-2 h-1 w-full rounded-[4px] bg-[#09090b]">
            <div
              className="h-full rounded-[4px] bg-[#8b5cf6]"
              style={{ width: `${Math.min(100, Math.round((totalVcpu / clusterVcpu) * 100))}%` }}
            />
          </div>
        </div>

        <div className="rounded-[4px] border border-[#27272a] bg-[#18181b] p-3">
          <div className="text-[10px] font-medium uppercase tracking-wider text-[#71717a]">
            DRAM Allocation
          </div>
          <div className="mono-telemetry mt-1 text-[13px] font-semibold text-[#fafafa]">
            {Math.round(totalRamMib / 1024)} / {Math.round(clusterRamMib / 1024)} GiB
          </div>
          <div className="mt-2 h-1 w-full rounded-[4px] bg-[#09090b]">
            <div
              className="h-full rounded-[4px] bg-[#a78bfa]"
              style={{
                width: `${Math.min(100, Math.round((totalRamMib / clusterRamMib) * 100))}%`,
              }}
            />
          </div>
        </div>

        <div className="rounded-[4px] border border-[#27272a] bg-[#18181b] p-3">
          <div className="text-[10px] font-medium uppercase tracking-wider text-[#71717a]">
            Active Subnets
          </div>
          <div className="mono-telemetry mt-1 text-[13px] font-semibold text-[#38bdf8]">
            {subnets.filter((s) => s.synced).length} / {subnets.length} Synced
          </div>
          <div className="mt-2 h-1 w-full rounded-[4px] bg-[#09090b]">
            <div
              data-testid="active-subnets-bar"
              className="h-full rounded-[4px] bg-[#38bdf8]"
              style={{
                width: `${
                  subnets.length > 0
                    ? Math.round((subnets.filter((s) => s.synced).length / subnets.length) * 100)
                    : 0
                }%`,
              }}
            />
          </div>
        </div>

        <div className="rounded-[4px] border border-[#27272a] bg-[#18181b] p-3">
          <div className="text-[10px] font-medium uppercase tracking-wider text-[#71717a]">
            Nodes Online
          </div>
          <div className="mono-telemetry mt-1 text-[13px] font-semibold text-[#fafafa]">
            {nodes.filter((n) => n.ready).length} / {nodes.length} Ready
          </div>
          <div className="mt-2 h-1 w-full rounded-[4px] bg-[#09090b]">
            <div
              data-testid="nodes-online-bar"
              className="h-full rounded-[4px] bg-[#38bdf8]"
              style={{
                width: `${
                  nodes.length > 0
                    ? Math.round((nodes.filter((n) => n.ready).length / nodes.length) * 100)
                    : 0
                }%`,
              }}
            />
          </div>
        </div>
      </div>

      <CreateWorkloadDrawer />
    </div>
  );
}
