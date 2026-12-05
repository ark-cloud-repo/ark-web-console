import { useEffect, useMemo, useState } from "react";
import {
  Background,
  Controls,
  Handle,
  Position,
  ReactFlow,
  type Connection,
  type Edge,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { Activity, Cable, Play, Radio, Shuffle } from "lucide-react";
import {
  type NetworkTopology,
  type TopologyNode,
  type TracePacketResponse,
  TraceVerdict,
} from "@ark/proto/ark/v1/network_pb";
import { TransactionMode } from "@ark/proto/ark/v1/transaction_pb";
import { networkClient, networkDiagnosticsClient, patchBayClient } from "../api/client";
import { useClusterStore } from "../store/clusterStore";
import { useTransactionStore } from "../store/transactionStore";

interface FlowNicInfo {
  nicName: string;
  subnetId: string;
  ipAddress: string;
}

interface ArkFlowNodeData extends Record<string, unknown> {
  raw: TopologyNode;
  highlightedVerdict?: TraceVerdict;
  nics?: FlowNicInfo[];
}

function isVpcKind(kind: string): boolean {
  return kind.toLowerCase().includes("vpc");
}

function isSubnetKind(kind: string): boolean {
  return kind.toLowerCase().includes("subnet");
}

function isWorkloadKind(kind: string): boolean {
  return !isVpcKind(kind) && !isSubnetKind(kind);
}

function nodeAccentColor(kind: string, verdict?: TraceVerdict): string {
  if (verdict === TraceVerdict.ALLOW || verdict === TraceVerdict.REDIRECT_SNAT) {
    return "#38bdf8";
  }
  if (verdict === TraceVerdict.DROP || verdict === TraceVerdict.REJECT || verdict === TraceVerdict.UNREACHABLE) {
    return "#f43f5e";
  }
  if (isVpcKind(kind)) return "#8b5cf6";
  if (isSubnetKind(kind)) return "#a78bfa";
  return "#38bdf8";
}

function ArkTopologyNodeCard({ data }: NodeProps<Node<ArkFlowNodeData>>) {
  const raw = data.raw;
  const accent = nodeAccentColor(raw.kind, data.highlightedVerdict);
  const vpc = isVpcKind(raw.kind);
  const subnet = isSubnetKind(raw.kind);
  const workload = !vpc && !subnet;
  const nics =
    data.nics && data.nics.length > 0
      ? data.nics
      : [{ nicName: "eth0", subnetId: raw.relations?.subnetId ?? "", ipAddress: raw.primaryAddr }];

  return (
    <div
      data-testid={`topo-node-${raw.id}`}
      className="relative min-w-[200px] rounded-[4px] border bg-[#18181b] px-3 py-2 text-[#fafafa]"
      style={{ borderColor: accent }}
    >
      {!vpc ? (
        <Handle
          id={subnet ? "subnet-in" : "wl-in"}
          type="target"
          position={Position.Left}
          data-testid={subnet ? `subnet-handle-${raw.id}` : `wl-handle-${raw.id}`}
          className="!h-2 !w-2 !rounded-none !border-[#27272a] !bg-[#8b5cf6]"
        />
      ) : null}
      <div className="flex items-center justify-between gap-2">
        <span
          className="mono-telemetry rounded-[4px] border px-1.5 py-0.5 text-[9px] uppercase"
          style={{
            color: accent,
            borderColor: accent,
            backgroundColor: "#09090b",
          }}
        >
          {raw.kind}
        </span>
        <span className="mono-telemetry text-[10px] text-[#a1a1aa]">{raw.status || "active"}</span>
      </div>
      <div className="mt-1 text-[12px] font-semibold text-[#fafafa]">{raw.label}</div>
      {raw.primaryAddr ? (
        <div className="mono-telemetry text-[11px] text-[#38bdf8]">{raw.primaryAddr}</div>
      ) : null}
      {raw.secondaryAddr ? (
        <div className="mono-telemetry text-[10px] text-[#a78bfa]">{raw.secondaryAddr}</div>
      ) : null}
      {workload ? (
        <div className="mt-1.5 space-y-1 border-t border-[#27272a] pt-1.5">
          {nics.map((nic) => (
            <div
              key={nic.nicName}
              className="mono-telemetry relative flex items-center justify-between pr-2 text-[10px] text-[#a1a1aa]"
            >
              <span className="text-[#fafafa]">{nic.nicName}</span>
              <span>{nic.ipAddress || nic.subnetId}</span>
              <Handle
                id={`nic:${nic.nicName}`}
                type="source"
                position={Position.Right}
                data-testid={`nic-handle-${raw.id}-${nic.nicName}`}
                style={{ right: -15 }}
                className="!h-2 !w-2 !rounded-none !border-[#27272a] !bg-[#38bdf8]"
              />
            </div>
          ))}
        </div>
      ) : (
        <Handle
          id={vpc ? "vpc-out" : "subnet-out"}
          type="source"
          position={Position.Right}
          className="!h-2 !w-2 !rounded-none !border-[#27272a] !bg-[#38bdf8]"
        />
      )}
    </div>
  );
}

const nodeTypes = {
  arkNode: ArkTopologyNodeCard,
};

function traceVerdictMeta(verdict: TraceVerdict): { label: string; color: string } {
  switch (verdict) {
    case TraceVerdict.ALLOW:
      return { label: "ALLOW", color: "#38bdf8" };
    case TraceVerdict.REDIRECT_SNAT:
      return { label: "SNAT ALLOW", color: "#38bdf8" };
    case TraceVerdict.DROP:
      return { label: "DROP", color: "#f43f5e" };
    case TraceVerdict.REJECT:
      return { label: "REJECT", color: "#f43f5e" };
    case TraceVerdict.UNREACHABLE:
      return { label: "UNREACHABLE", color: "#fbbf24" };
    default:
      return { label: "UNKNOWN", color: "#a1a1aa" };
  }
}

export function PatchBayCanvas() {
  const activeTenant = useClusterStore((s) => s.activeTenant);
  const workloads = useClusterStore((s) => s.workloads);
  const subnets = useClusterStore((s) => s.subnets);
  const refreshAll = useClusterStore((s) => s.refreshAll);
  const applyMutationReceipt = useClusterStore((s) => s.applyMutationReceipt);

  const txMode = useTransactionStore((s) => s.mode);
  const addToDraft = useTransactionStore((s) => s.addToDraft);
  const setCartOpen = useTransactionStore((s) => s.setCartOpen);

  const [topology, setTopology] = useState<NetworkTopology | null>(null);
  const [streamStatus, setStreamStatus] = useState<"streaming" | "connecting" | "error">(
    "connecting"
  );
  const [traceSrcId, setTraceSrcId] = useState("");
  const [traceDstId, setTraceDstId] = useState("");
  const [traceProtocol, setTraceProtocol] = useState("tcp");
  const [tracePort, setTracePort] = useState("5432");
  const [tracing, setTracing] = useState(false);
  const [traceResult, setTraceResult] = useState<TracePacketResponse | null>(null);
  const [rewireWlId, setRewireWlId] = useState("");
  const [rewireNicName, setRewireNicName] = useState("eth0");
  const [rewireSubnetId, setRewireSubnetId] = useState("");
  const [rewiring, setRewiring] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const selectedRewireWorkload = useMemo(
    () => workloads.find((w) => w.id === rewireWlId) ?? null,
    [workloads, rewireWlId]
  );

  const selectedWorkloadNICs = useMemo(() => {
    const nics = selectedRewireWorkload?.spec?.nics ?? [];
    if (nics.length === 0) {
      return [{ nicName: "eth0", subnetId: "", ipAddress: "" }];
    }
    return nics;
  }, [selectedRewireWorkload]);

  useEffect(() => {
    if (!traceSrcId && workloads.length > 0) {
      setTraceSrcId(workloads[0].id);
    }
    if (!traceDstId && workloads.length > 1) {
      setTraceDstId(workloads[1].id);
    } else if (!traceDstId && workloads.length > 0) {
      setTraceDstId(workloads[0].id);
    }
    if (!rewireWlId && workloads.length > 0) {
      setRewireWlId(workloads[0].id);
    }
    if (!rewireSubnetId && subnets.length > 0) {
      setRewireSubnetId(subnets[0].id);
    }
  }, [workloads, subnets, traceSrcId, traceDstId, rewireWlId, rewireSubnetId]);

  useEffect(() => {
    if (selectedWorkloadNICs.length > 0 && !selectedWorkloadNICs.some((n) => n.nicName === rewireNicName)) {
      setRewireNicName(selectedWorkloadNICs[0].nicName);
    }
  }, [selectedWorkloadNICs, rewireNicName]);

  useEffect(() => {
    const controller = new AbortController();
    setStreamStatus("connecting");

    const loadInitial = async () => {
      try {
        const res = await networkClient.getTopology({
          tenantId: activeTenant,
          vpcId: "",
        });
        if (!controller.signal.aborted && res.topology) {
          setTopology(res.topology);
        }
      } catch {
        return;
      }
    };

    const watch = async () => {
      try {
        for await (const msg of networkClient.watchTopology(
          { tenantId: activeTenant, vpcId: "" },
          { signal: controller.signal }
        )) {
          if (controller.signal.aborted) break;
          if (msg.topology) {
            setTopology(msg.topology);
            setStreamStatus("streaming");
          }
        }
      } catch {
        if (!controller.signal.aborted) {
          setStreamStatus("error");
        }
      }
    };

    void loadInitial();
    void watch();

    return () => {
      controller.abort();
    };
  }, [activeTenant]);

  const traversedNodeVerdicts = useMemo(() => {
    const map = new Map<string, TraceVerdict>();
    if (!traceResult) return map;
    for (const hop of traceResult.hops) {
      if (hop.nodeId) {
        map.set(hop.nodeId, hop.verdict);
      }
      if (hop.datapathName) {
        map.set(hop.datapathName, hop.verdict);
      }
    }
    return map;
  }, [traceResult]);

  const { flowNodes, flowEdges } = useMemo<{
    flowNodes: Node<ArkFlowNodeData>[];
    flowEdges: Edge[];
  }>(() => {
    const rawNodes = topology?.nodes ?? [];
    const rawEdges = topology?.edges ?? [];
    const vpcBucket: TopologyNode[] = [];
    const subnetBucket: TopologyNode[] = [];
    const workloadBucket: TopologyNode[] = [];

    for (const n of rawNodes) {
      const k = n.kind.toLowerCase();
      if (k.includes("vpc")) vpcBucket.push(n);
      else if (k.includes("subnet")) subnetBucket.push(n);
      else workloadBucket.push(n);
    }

    const builtNodes: Node<ArkFlowNodeData>[] = [];
    vpcBucket.forEach((n, idx) => {
      builtNodes.push({
        id: n.id,
        type: "arkNode",
        position: { x: 40, y: 40 + idx * 130 },
        data: { raw: n, highlightedVerdict: traversedNodeVerdicts.get(n.id) },
      });
    });
    subnetBucket.forEach((n, idx) => {
      builtNodes.push({
        id: n.id,
        type: "arkNode",
        position: { x: 320, y: 40 + idx * 120 },
        data: { raw: n, highlightedVerdict: traversedNodeVerdicts.get(n.id) },
      });
    });
    workloadBucket.forEach((n, idx) => {
      const matchedWl = workloads.find((w) => w.id === n.id || w.name === n.label);
      const wlNICs: FlowNicInfo[] =
        matchedWl?.spec?.nics && matchedWl.spec.nics.length > 0
          ? matchedWl.spec.nics.map((nic) => ({
              nicName: nic.nicName,
              subnetId: nic.subnetId,
              ipAddress: nic.ipAddress,
            }))
          : [
              {
                nicName: "eth0",
                subnetId: n.relations?.subnetId ?? "",
                ipAddress: n.primaryAddr,
              },
            ];
      builtNodes.push({
        id: n.id,
        type: "arkNode",
        position: { x: 610, y: 40 + idx * 140 },
        data: {
          raw: n,
          nics: wlNICs,
          highlightedVerdict:
            traversedNodeVerdicts.get(n.id) ?? traversedNodeVerdicts.get(n.label),
        },
      });
    });

    const nodeById = new Map<string, TopologyNode>();
    for (const n of rawNodes) {
      nodeById.set(n.id, n);
    }

    const verdictColor = traceResult
      ? traceVerdictMeta(traceResult.finalVerdict).color
      : "#3f3f46";

    const builtEdges: Edge[] = rawEdges.map((e) => {
      const touched =
        traversedNodeVerdicts.has(e.sourceId) && traversedNodeVerdicts.has(e.targetId);
      const srcRaw = nodeById.get(e.sourceId);
      const dstRaw = nodeById.get(e.targetId);
      const sourceHandle = srcRaw
        ? isVpcKind(srcRaw.kind)
          ? "vpc-out"
          : isSubnetKind(srcRaw.kind)
            ? "subnet-out"
            : e.nicName
              ? `nic:${e.nicName}`
              : undefined
        : undefined;
      const targetHandle = dstRaw
        ? isSubnetKind(dstRaw.kind)
          ? "subnet-in"
          : isWorkloadKind(dstRaw.kind)
            ? "wl-in"
            : undefined
        : undefined;
      return {
        id: e.id,
        source: e.sourceId,
        target: e.targetId,
        sourceHandle,
        targetHandle,
        label: e.label || (e.nicName ? `${e.nicName} (vlan-${e.vlanId})` : undefined),
        animated: touched,
        style: {
          stroke: touched ? verdictColor : "#3f3f46",
          strokeWidth: touched ? 2.5 : 1.5,
        },
        labelStyle: {
          fill: "#a1a1aa",
          fontSize: 10,
          fontFamily: "JetBrains Mono, monospace",
        },
        labelBgStyle: {
          fill: "#09090b",
        },
      };
    });

    return { flowNodes: builtNodes, flowEdges: builtEdges };
  }, [topology, workloads, traversedNodeVerdicts, traceResult]);

  const executeRewire = async (workloadId: string, targetSubnetId: string, nicName: string) => {
    if (!workloadId || !targetSubnetId || !nicName) return;
    setRewiring(true);
    setFeedback(null);
    try {
      const res = await patchBayClient.rewireWorkloadNic({
        tenantId: activeTenant,
        workloadId,
        nicName,
        targetSubnetId,
        mode: txMode,
        dryRunOnly: txMode === TransactionMode.STAGED,
      });
      if (txMode === TransactionMode.STAGED) {
        if (!res.validation?.valid || !res.stagedOperation) {
          const failed = res.validation?.results.find((r) => !r.passed);
          setFeedback({
            ok: false,
            text:
              failed?.errorMessage ||
              "Staged NIC rewire validation failed; draft cart unchanged",
          });
          return;
        }
        if (!addToDraft(res.stagedOperation, activeTenant)) {
          setFeedback({
            ok: false,
            text: "Cross-tenant NIC rewire operation blocked for active tenant",
          });
          return;
        }
        setCartOpen(true);
        setFeedback({
          ok: true,
          text: `Staged NIC rewire (${nicName} -> ${targetSubnetId}, IP ${res.allocatedIp})`,
        });
      } else {
        applyMutationReceipt(res.receipt);
        const updatedTopo = await networkClient.getTopology({
          tenantId: activeTenant,
          vpcId: "",
        });
        if (updatedTopo.topology) {
          setTopology(updatedTopo.topology);
        }
        await refreshAll();
        setFeedback({
          ok: true,
          text: `Rewired NIC ${nicName} to ${targetSubnetId} (${res.allocatedIp})`,
        });
      }
    } catch (err) {
      setFeedback({
        ok: false,
        text: err instanceof Error ? err.message : "NIC rewire failed",
      });
    } finally {
      setRewiring(false);
    }
  };

  const handleConnect = (connection: Connection) => {
    if (!connection.source || !connection.target) return;
    const rawNodes = topology?.nodes ?? [];
    const srcNode = rawNodes.find((n) => n.id === connection.source);
    const dstNode = rawNodes.find((n) => n.id === connection.target);
    if (!srcNode || !dstNode) return;

    const srcIsWl = isWorkloadKind(srcNode.kind);
    const dstIsWl = isWorkloadKind(dstNode.kind);
    const srcIsSub = isSubnetKind(srcNode.kind);
    const dstIsSub = isSubnetKind(dstNode.kind);

    if (srcIsWl && dstIsSub) {
      const handleId = connection.sourceHandle ?? "";
      if (!handleId.startsWith("nic:")) {
        setFeedback({ ok: false, text: "Select a specific NIC handle to rewire" });
        return;
      }
      void executeRewire(srcNode.id, dstNode.id, handleId.slice(4));
    } else if (srcIsSub && dstIsWl) {
      const handleId = connection.targetHandle ?? "";
      if (!handleId.startsWith("nic:")) {
        setFeedback({ ok: false, text: "Select a specific NIC handle to rewire" });
        return;
      }
      void executeRewire(dstNode.id, srcNode.id, handleId.slice(4));
    } else {
      setFeedback({
        ok: false,
        text: "Invalid patch connection: connect a workload NIC handle to a subnet",
      });
    }
  };

  const handleRunTrace = async () => {
    if (!traceSrcId || !traceDstId) return;
    setTracing(true);
    setFeedback(null);
    try {
      const dstWl = workloads.find((w) => w.id === traceDstId);
      const res = await networkDiagnosticsClient.tracePacket({
        tenantId: activeTenant,
        sourceWorkloadId: traceSrcId,
        sourceNicName: "eth0",
        destinationWorkloadId: traceDstId,
        destinationIp: dstWl?.spec?.nics[0]?.ipAddress ?? "",
        protocol: traceProtocol,
        destinationPort: Number.parseInt(tracePort, 10) || 443,
      });
      setTraceResult(res);
    } catch (err) {
      setFeedback({
        ok: false,
        text: err instanceof Error ? err.message : "Packet trace failed",
      });
    } finally {
      setTracing(false);
    }
  };

  const finalVerdict = traceResult ? traceVerdictMeta(traceResult.finalVerdict) : null;

  return (
    <div data-testid="patchbay-canvas" className="grid grid-cols-1 gap-4 xl:grid-cols-[1.6fr_1fr]">
      <div className="flex flex-col rounded-[4px] border border-[#27272a] bg-[#18181b]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#27272a] px-3 py-2">
          <div className="flex items-center gap-2">
            <Cable className="h-3.5 w-3.5 text-[#a78bfa]" />
            <span className="text-[11px] font-medium uppercase tracking-wider text-[#a1a1aa]">
              Spatial Patch-Bay Canvas
            </span>
            <span
              data-testid="patchbay-stream-status"
              className="mono-telemetry inline-flex items-center gap-1 rounded-[4px] border border-[#27272a] bg-[#09090b] px-1.5 py-0.5 text-[10px]"
              style={{
                color:
                  streamStatus === "streaming"
                    ? "#38bdf8"
                    : streamStatus === "connecting"
                      ? "#fbbf24"
                      : "#f43f5e",
              }}
            >
              <Radio className="h-2.5 w-2.5" />
              <span>{streamStatus}</span>
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Workload to rewire"
              data-testid="patchbay-rewire-workload"
              value={rewireWlId}
              onChange={(e) => setRewireWlId(e.target.value)}
              className="mono-telemetry h-7 rounded-[4px] border border-[#27272a] bg-[#09090b] px-2 text-[11px] text-[#fafafa]"
            >
              {workloads.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>
            <select
              aria-label="NIC to rewire"
              data-testid="patchbay-rewire-nic"
              value={rewireNicName}
              onChange={(e) => setRewireNicName(e.target.value)}
              className="mono-telemetry h-7 rounded-[4px] border border-[#27272a] bg-[#09090b] px-2 text-[11px] text-[#fafafa]"
            >
              {selectedWorkloadNICs.map((nic) => (
                <option key={nic.nicName} value={nic.nicName}>
                  {nic.nicName}
                </option>
              ))}
            </select>
            <select
              aria-label="Target subnet for rewire"
              data-testid="patchbay-rewire-subnet"
              value={rewireSubnetId}
              onChange={(e) => setRewireSubnetId(e.target.value)}
              className="mono-telemetry h-7 rounded-[4px] border border-[#27272a] bg-[#09090b] px-2 text-[11px] text-[#fafafa]"
            >
              {subnets.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.cidrBlock})
                </option>
              ))}
            </select>
            <button
              type="button"
              data-testid="patchbay-rewire-btn"
              disabled={rewiring || !rewireWlId || !rewireSubnetId || !rewireNicName}
              onClick={() => void executeRewire(rewireWlId, rewireSubnetId, rewireNicName)}
              className="inline-flex h-7 items-center gap-1 rounded-[4px] border border-[#8b5cf6] bg-[#8b5cf6]/20 px-2.5 text-[11px] font-medium text-[#fafafa] hover:bg-[#8b5cf6] disabled:opacity-40"
            >
              <Shuffle className="h-3 w-3" />
              <span>{rewiring ? "Rewiring..." : "Rewire NIC"}</span>
            </button>
          </div>
        </div>

        <div className="h-[460px] w-full bg-[#09090b]">
          <ReactFlow
            nodes={flowNodes}
            edges={flowEdges}
            nodeTypes={nodeTypes}
            onConnect={handleConnect}
            fitView
            className="bg-[#09090b]"
            proOptions={{ hideAttribution: true }}
          >
            <Background color="#27272a" gap={20} size={1} />
            <Controls showInteractive={false} />
          </ReactFlow>
        </div>

        {feedback ? (
          <div
            data-testid="patchbay-rewire-feedback"
            className="mono-telemetry border-t border-[#27272a] bg-[#09090b] px-3 py-2 text-[11px]"
            style={{ color: feedback.ok ? "#38bdf8" : "#f43f5e" }}
          >
            {feedback.text}
          </div>
        ) : null}
      </div>

      <div
        data-testid="ovn-trace-panel"
        className="flex flex-col gap-3 rounded-[4px] border border-[#27272a] bg-[#18181b] p-3"
      >
        <div className="flex items-center justify-between border-b border-[#27272a] pb-2">
          <div className="flex items-center gap-2">
            <Activity className="h-3.5 w-3.5 text-[#38bdf8]" />
            <h2 className="text-[12px] font-semibold uppercase tracking-wider text-[#fafafa]">
              Live ovn-trace Packet Debugger
            </h2>
          </div>
          {traceResult ? (
            <span className="mono-telemetry rounded-[4px] border border-[#27272a] bg-[#09090b] px-1.5 py-0.5 text-[10px] text-[#a78bfa]">
              {traceResult.engineMode} · {traceResult.durationMs}ms
            </span>
          ) : null}
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label
              htmlFor="trace-src"
              className="mb-1 block text-[11px] uppercase tracking-wider text-[#a1a1aa]"
            >
              Source Workload
            </label>
            <select
              id="trace-src"
              value={traceSrcId}
              onChange={(e) => setTraceSrcId(e.target.value)}
              className="mono-telemetry h-8 w-full rounded-[4px] border border-[#27272a] bg-[#09090b] px-2 text-[12px] text-[#fafafa]"
            >
              {workloads.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label
              htmlFor="trace-dst"
              className="mb-1 block text-[11px] uppercase tracking-wider text-[#a1a1aa]"
            >
              Destination Workload
            </label>
            <select
              id="trace-dst"
              value={traceDstId}
              onChange={(e) => setTraceDstId(e.target.value)}
              className="mono-telemetry h-8 w-full rounded-[4px] border border-[#27272a] bg-[#09090b] px-2 text-[12px] text-[#fafafa]"
            >
              {workloads.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2.5">
          <div>
            <label
              htmlFor="trace-proto"
              className="mb-1 block text-[11px] uppercase tracking-wider text-[#a1a1aa]"
            >
              Protocol
            </label>
            <select
              id="trace-proto"
              value={traceProtocol}
              onChange={(e) => setTraceProtocol(e.target.value)}
              className="mono-telemetry h-8 w-full rounded-[4px] border border-[#27272a] bg-[#09090b] px-2 text-[12px] text-[#fafafa]"
            >
              <option value="tcp">tcp</option>
              <option value="udp">udp</option>
              <option value="icmp">icmp</option>
            </select>
          </div>
          <div>
            <label
              htmlFor="trace-port"
              className="mb-1 block text-[11px] uppercase tracking-wider text-[#a1a1aa]"
            >
              Port
            </label>
            <input
              id="trace-port"
              type="number"
              min={1}
              max={65535}
              value={tracePort}
              onChange={(e) => setTracePort(e.target.value)}
              className="mono-telemetry h-8 w-full rounded-[4px] border border-[#27272a] bg-[#09090b] px-2.5 text-[12px] text-[#fafafa]"
            />
          </div>
          <div className="flex items-end">
            <button
              type="button"
              data-testid="run-trace-btn"
              disabled={tracing || !traceSrcId || !traceDstId}
              onClick={() => void handleRunTrace()}
              className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-[4px] bg-[#8b5cf6] px-3 text-[12px] font-medium text-[#fafafa] hover:bg-[#a78bfa] disabled:opacity-40"
            >
              <Play className="h-3 w-3" />
              <span>{tracing ? "Tracing..." : "Run Trace"}</span>
            </button>
          </div>
        </div>

        {traceResult && finalVerdict ? (
          <div
            data-testid="trace-result-card"
            className="flex flex-1 flex-col gap-2 overflow-y-auto rounded-[4px] border border-[#27272a] bg-[#09090b] p-3"
          >
            <div className="flex items-center justify-between border-b border-[#27272a] pb-2">
              <span
                className="mono-telemetry rounded-[4px] border px-2 py-0.5 text-[11px] font-semibold"
                style={{
                  color: finalVerdict.color,
                  borderColor: finalVerdict.color,
                }}
              >
                {finalVerdict.label}
              </span>
              <span className="text-[11px] text-[#fafafa]">{traceResult.summary}</span>
            </div>

            <ul className="space-y-1.5">
              {traceResult.hops.map((hop) => {
                const hv = traceVerdictMeta(hop.verdict);
                return (
                  <li
                    key={`${hop.index}-${hop.datapathName}`}
                    className="rounded-[4px] border border-[#27272a] bg-[#18181b] px-2.5 py-2 text-[11px]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="mono-telemetry text-[#fafafa]">
                        #{hop.index} · {hop.datapathName}
                      </span>
                      <span className="mono-telemetry" style={{ color: hv.color }}>
                        {hv.label} ({hop.simulatedLatencyUs}us)
                      </span>
                    </div>
                    <div className="mono-telemetry mt-0.5 text-[10px] text-[#a1a1aa]">
                      {hop.matchedFlow || hop.detail}
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        ) : (
          <div className="rounded-[4px] border border-[#27272a] bg-[#09090b] px-3 py-8 text-center text-[12px] text-[#71717a]">
            Select source and destination workloads to trace OVN ACL & router hops.
          </div>
        )}
      </div>
    </div>
  );
}
