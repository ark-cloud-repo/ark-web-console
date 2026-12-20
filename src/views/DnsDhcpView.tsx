import { useCallback, useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import {
  type DnsDhcpTargetStatus,
  type GetDnsDhcpStatusResponse,
  type PreviewDnsDhcpSyncResponse,
  PluginStatus,
} from "@ark/proto/ark/v1/plugin_pb";
import { dnsDhcpClient } from "../api/client";
import { useClusterStore } from "../store/clusterStore";

type PreviewTab = "coredns" | "kea" | "powerdns";

function targetPill(t: DnsDhcpTargetStatus): { label: string; cls: string; dot: string } {
  if (!t.configured) {
    return {
      label: "Not configured",
      cls: "border-[#27272a] bg-[#09090b] text-[#71717a]",
      dot: "bg-[#71717a]",
    };
  }
  if (t.synced) {
    return {
      label: "Synced",
      cls: "border-[#38bdf8]/30 bg-[#38bdf8]/10 text-[#38bdf8]",
      dot: "bg-[#38bdf8]",
    };
  }
  if (t.statusCode >= 400) {
    return {
      label: "Failed",
      cls: "border-[#f43f5e]/30 bg-[#f43f5e]/10 text-[#f43f5e]",
      dot: "bg-[#f43f5e]",
    };
  }
  return {
    label: "Reconciling",
    cls: "border-[#fbbf24]/30 bg-[#fbbf24]/10 text-[#fbbf24]",
    dot: "bg-[#fbbf24]",
  };
}

export function DnsDhcpView() {
  const activeTenant = useClusterStore((s) => s.activeTenant);
  const plugins = useClusterStore((s) => s.plugins);
  const setActiveNav = useClusterStore((s) => s.setActiveNav);
  const [status, setStatus] = useState<GetDnsDhcpStatusResponse | null>(null);
  const [preview, setPreview] = useState<PreviewDnsDhcpSyncResponse | null>(null);
  const [previewTab, setPreviewTab] = useState<PreviewTab>("coredns");
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const plugin = plugins.find((p) => p.id === "ext-dns-dhcp");
  const isActive = plugin?.status === PluginStatus.ACTIVE;

  const loadData = useCallback(async (clearFeedback = true) => {
    if (!isActive) return;
    if (clearFeedback) setFeedback(null);
    try {
      const [st, prev] = await Promise.all([
        dnsDhcpClient.getDnsDhcpStatus({ tenantId: activeTenant }),
        dnsDhcpClient.previewDnsDhcpSync({ tenantId: activeTenant }),
      ]);
      setStatus(st);
      setPreview(prev);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : "Failed to load DNS/DHCP status");
    }
  }, [activeTenant, isActive]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleSync = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await dnsDhcpClient.triggerDnsDhcpSync({ tenantId: activeTenant });
      setFeedback(`Synced ${res.leaseCount} lease(s) · serial ${res.serial}`);
      await loadData(false);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : "DNS/DHCP sync failed");
    } finally {
      setBusy(false);
    }
  };

  const targetNames = ["coredns", "kea", "powerdns", "technitium"];
  const targetCards = targetNames.map((name) => {
    const found = status?.targets.find((t) => t.target.toLowerCase() === name);
    return (
      found ??
      ({
        target: name,
        configured: name === "coredns",
        synced: false,
        statusCode: 0,
        message: "Awaiting sync",
      } as DnsDhcpTargetStatus)
    );
  });

  const previewText =
    previewTab === "coredns"
      ? preview?.corednsZone || "; No zone preview available"
      : previewTab === "kea"
        ? preview?.keaConfigJson || "{}"
        : preview?.powerdnsRrsetsJson || "{}";

  return (
    <div className="flex h-full flex-col gap-4 overflow-y-auto p-4">
      <div className="flex items-center justify-between border-b border-[#27272a] pb-3">
        <div>
          <h1 className="text-[16px] font-semibold text-[#fafafa]">DNS / DHCP</h1>
          <p className="mt-0.5 text-[12px] text-[#a1a1aa]">
            Publish tenant subnet leases to CoreDNS, Kea DHCP4, PowerDNS, and Technitium.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={!isActive || busy}
            onClick={() => void loadData()}
            className="rounded-[4px] border border-[#27272a] bg-[#18181b] px-3 py-1.5 text-[12px] text-[#fafafa] hover:border-[#3f3f46] disabled:opacity-40"
          >
            Refresh Preview
          </button>
          <button
            type="button"
            data-testid="dns-sync-now-btn"
            disabled={!isActive || busy}
            onClick={() => void handleSync()}
            className="inline-flex items-center gap-1.5 rounded-[4px] bg-[#8b5cf6] px-3 py-1.5 text-[12px] font-medium text-[#fafafa] hover:bg-[#a78bfa] disabled:opacity-40"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${busy ? "animate-spin" : ""}`} />
            Sync Now
          </button>
        </div>
      </div>

      {!isActive ? (
        <div className="flex items-center justify-between rounded-[4px] border border-[#fbbf24]/40 bg-[#18181b] px-3 py-2.5 text-[12px] text-[#fbbf24]">
          <span>ext-dns-dhcp is not active yet. Enable it in Extension catalog.</span>
          <button
            type="button"
            onClick={() => setActiveNav("extension:catalog")}
            className="rounded-[4px] border border-[#27272a] bg-[#09090b] px-2.5 py-1 text-[11px] text-[#fafafa]"
          >
            Open Catalog
          </button>
        </div>
      ) : null}

      {feedback ? (
        <div className="rounded-[4px] border border-[#38bdf8]/40 bg-[#18181b] px-3 py-2 text-[12px] text-[#38bdf8]">
          {feedback}
        </div>
      ) : null}

      <div className="grid grid-cols-4 gap-3">
        {targetCards.map((t) => {
          const pill = targetPill(t);
          return (
            <div
              key={t.target}
              className="rounded-[4px] border border-[#27272a] bg-[#18181b] p-3"
            >
              <div className="text-[12px] font-medium uppercase text-[#fafafa]">
                {t.target}
              </div>
              <span
                className={`mt-2 inline-flex items-center gap-1.5 rounded-[4px] border px-2 py-0.5 text-[11px] ${pill.cls}`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${pill.dot}`} />
                {pill.label}
              </span>
              <div className="mono-telemetry mt-2 truncate text-[11px] text-[#a1a1aa]">
                {t.message || `serial ${status?.lastSerial ?? 0}`}
              </div>
            </div>
          );
        })}
      </div>

      <div className="table-region">
        <div className="flex items-center justify-between border-b border-[#27272a] px-3 py-2">
          <div className="text-[11px] font-medium uppercase tracking-wider text-[#a1a1aa]">
            Tenant leases{" "}
            <span className="mono-telemetry ml-2 normal-case text-[#a78bfa]">
              {activeTenant} · {preview?.zone || status?.zone || "prod.ark.internal"}
            </span>
          </div>
          <span className="mono-telemetry text-[11px] text-[#a1a1aa]">
            serial {preview?.serial || status?.lastSerial || 0}
          </span>
        </div>
        <table className="ark-table">
          <thead>
            <tr>
              <th scope="col">Hostname</th>
              <th scope="col">IPv4</th>
              <th scope="col">MAC Address</th>
              <th scope="col">Subnet CIDR</th>
              <th scope="col">Gateway</th>
              <th scope="col">TTL</th>
            </tr>
          </thead>
          <tbody>
            {(preview?.leases ?? []).length === 0 ? (
              <tr>
                <td colSpan={6} className="py-5 text-center text-[12px] text-[#71717a]">
                  No static VM/Pod leases found for tenant {activeTenant}.
                </td>
              </tr>
            ) : (
              (preview?.leases ?? []).map((lease) => (
                <tr key={`${lease.hostname}:${lease.ipAddress}`}>
                  <td className="mono-telemetry text-[#fafafa]">{lease.hostname}</td>
                  <td className="mono-telemetry text-[#38bdf8]">{lease.ipAddress}</td>
                  <td className="mono-telemetry text-[#a1a1aa]">{lease.macAddress}</td>
                  <td className="mono-telemetry text-[#a1a1aa]">{lease.subnetCidr}</td>
                  <td className="mono-telemetry text-[#a1a1aa]">{lease.gatewayIp || "—"}</td>
                  <td className="mono-telemetry text-[#a1a1aa]">{lease.ttlSeconds}s</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div className="rounded-[4px] border border-[#27272a] bg-[#18181b]">
        <div className="flex items-center justify-between border-b border-[#27272a] px-3 py-2">
          <span className="text-[11px] font-medium uppercase tracking-wider text-[#a1a1aa]">
            Live preview
          </span>
          <div className="flex items-center gap-1">
            {(
              [
                { id: "coredns", label: "RFC1035 zone" },
                { id: "kea", label: "Kea JSON" },
                { id: "powerdns", label: "PowerDNS RRsets" },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                data-testid={`dns-preview-tab-${tab.id}`}
                onClick={() => setPreviewTab(tab.id)}
                className={`rounded-[4px] px-2.5 py-1 text-[11px] ${
                  previewTab === tab.id
                    ? "border border-[#8b5cf6] bg-[#8b5cf6]/20 text-[#a78bfa]"
                    : "border border-[#27272a] bg-[#09090b] text-[#a1a1aa] hover:text-[#fafafa]"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
        <pre className="mono-telemetry max-h-[260px] overflow-auto bg-[#09090b] p-3 text-[11px] text-[#fafafa]">
          {previewText}
        </pre>
      </div>
    </div>
  );
}
