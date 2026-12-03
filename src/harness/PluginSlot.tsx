import { useState } from "react";
import { Blocks, Globe, Puzzle, Zap } from "lucide-react";
import { PluginStatus } from "@ark/proto/ark/v1/plugin_pb";
import { useClusterStore } from "../store/clusterStore";

interface PluginSlotProps {
  slot: "sidebar" | "inspector-tab";
  targetDomain?: string;
  resourceContext?: {
    id: string;
    name: string;
    cidr?: string;
    ip?: string;
    vlanId?: number;
  };
}

function SidebarIcon({ icon }: { icon: string }) {
  switch (icon) {
    case "globe":
    case "dns":
      return <Globe className="h-3.5 w-3.5 shrink-0" />;
    case "zap":
    case "faas":
      return <Zap className="h-3.5 w-3.5 shrink-0" />;
    case "blocks":
      return <Blocks className="h-3.5 w-3.5 shrink-0" />;
    default:
      return <Puzzle className="h-3.5 w-3.5 shrink-0" />;
  }
}

function parseConfigSafe(configJson: string): Record<string, unknown> {
  if (!configJson) return {};
  try {
    const parsed: unknown = JSON.parse(configJson);
    return typeof parsed === "object" && parsed !== null
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

export function PluginSlot({ slot, targetDomain, resourceContext }: PluginSlotProps) {
  const plugins = useClusterStore((s) => s.plugins);
  const activeNav = useClusterStore((s) => s.activeNav);
  const setActiveNav = useClusterStore((s) => s.setActiveNav);
  const workloads = useClusterStore((s) => s.workloads);
  const [activeTabId, setActiveTabId] = useState<string | null>(null);

  const activePlugins = plugins.filter(
    (p) => p.status === PluginStatus.ACTIVE || p.status === PluginStatus.RECONCILING
  );

  if (slot === "sidebar") {
    const hooks = activePlugins
      .flatMap((plugin) =>
        (plugin.uiHooks?.sidebarMenu ?? []).map((hook) => ({
          plugin,
          hook,
        }))
      )
      .sort((a, b) => a.hook.order - b.hook.order);

    if (hooks.length === 0) {
      return (
        <div className="px-3 py-1.5 text-[11px] text-[#71717a]">
          No active extensions
        </div>
      );
    }

    return (
      <ul className="space-y-0.5 px-2">
        {hooks.map(({ plugin, hook }) => {
          const navKey = `extension:${hook.id}` as const;
          const isActive = activeNav === navKey;
          return (
            <li key={`${plugin.id}:${hook.id}`}>
              <button
                type="button"
                onClick={() => setActiveNav(navKey)}
                className={`flex w-full items-center justify-between rounded-[4px] px-2.5 py-1.5 text-left text-[12px] transition-colors ${
                  isActive
                    ? "bg-[#1f1f23] font-medium text-[#fafafa] border-l-2 border-[#8b5cf6]"
                    : "text-[#a1a1aa] hover:bg-[#1f1f23] hover:text-[#fafafa]"
                }`}
              >
                <span className="flex items-center gap-2 truncate">
                  <span className={isActive ? "text-[#a78bfa]" : "text-[#71717a]"}>
                    <SidebarIcon icon={hook.icon} />
                  </span>
                  <span className="truncate">{hook.label}</span>
                </span>
                <span className="mono-telemetry text-[10px] text-[#71717a]">
                  v{plugin.version}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    );
  }

  const tabs = activePlugins.flatMap((plugin) =>
    (plugin.uiHooks?.inspectorTabs ?? [])
      .filter((t) => !targetDomain || t.targetDomain === targetDomain || t.targetDomain === "*")
      .map((tab) => ({ plugin, tab }))
  );

  if (tabs.length === 0) {
    return null;
  }

  const currentTab =
    tabs.find((entry) => entry.tab.id === activeTabId) ?? tabs[0];
  const cfg = parseConfigSafe(currentTab.plugin.configJson);
  const matchingWorkloads = resourceContext?.id
    ? workloads.filter((w) => w.relations?.subnetId === resourceContext.id)
    : [];

  return (
    <section
      aria-label="Extension Inspector Tabs"
      className="mt-4 border-t border-[#27272a] pt-3"
    >
      <div className="mb-2 flex items-center gap-1 border-b border-[#27272a] pb-2">
        {tabs.map(({ plugin, tab }) => {
          const selected = currentTab.tab.id === tab.id;
          return (
            <button
              key={`${plugin.id}:${tab.id}`}
              type="button"
              onClick={() => setActiveTabId(tab.id)}
              className={`rounded-[4px] px-2.5 py-1 text-[11px] font-medium transition-colors ${
                selected
                  ? "bg-[#1f1f23] text-[#fafafa] border border-[#3f3f46]"
                  : "text-[#a1a1aa] hover:text-[#fafafa] border border-transparent"
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      <div className="rounded-[4px] border border-[#27272a] bg-[#09090b] p-3">
        <div className="mb-2 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="text-[12px] font-medium text-[#fafafa]">
              {currentTab.tab.label}
            </span>
            <span className="mono-telemetry rounded-[4px] border border-[#27272a] bg-[#18181b] px-1.5 py-0.5 text-[10px] text-[#a78bfa]">
              {currentTab.plugin.id}
            </span>
          </div>
          <span className="inline-flex items-center gap-1 text-[11px] text-[#38bdf8]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#38bdf8]" />
            Active
          </span>
        </div>

        {currentTab.plugin.id === "ext-dns-dhcp" ||
        currentTab.tab.label.toLowerCase().includes("dns") ? (
          <div className="space-y-2 text-[12px]">
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-[4px] border border-[#27272a] bg-[#18181b] px-2.5 py-1.5">
                <div className="text-[10px] uppercase tracking-wider text-[#71717a]">
                  DNS Zone
                </div>
                <div className="mono-telemetry text-[12px] text-[#fafafa]">
                  {String(cfg.domain ?? "ark.internal")}
                </div>
              </div>
              <div className="rounded-[4px] border border-[#27272a] bg-[#18181b] px-2.5 py-1.5">
                <div className="text-[10px] uppercase tracking-wider text-[#71717a]">
                  DHCP Relay
                </div>
                <div className="mono-telemetry text-[12px] text-[#38bdf8]">
                  {resourceContext?.cidr ?? "Synced"}
                </div>
              </div>
            </div>
            <div className="rounded-[4px] border border-[#27272a] bg-[#18181b] p-2">
              <div className="mb-1 text-[10px] uppercase tracking-wider text-[#a1a1aa]">
                Synced Lease Records ({matchingWorkloads.length})
              </div>
              {matchingWorkloads.length === 0 ? (
                <div className="mono-telemetry text-[11px] text-[#71717a]">
                  No static DHCP reservations on {resourceContext?.name ?? "target"}
                </div>
              ) : (
                <ul className="space-y-1">
                  {matchingWorkloads.map((w) => {
                    const nic = w.spec?.nics[0];
                    return (
                      <li
                        key={w.id}
                        className="mono-telemetry flex items-center justify-between text-[11px]"
                      >
                        <span className="text-[#fafafa]">
                          {w.name}.{String(cfg.domain ?? "ark.internal")}
                        </span>
                        <span className="text-[#38bdf8]">{nic?.ipAddress ?? "—"}</span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-1.5 text-[11px] text-[#a1a1aa]">
            <div>
              Schema Ref:{" "}
              <span className="mono-telemetry text-[#fafafa]">
                {currentTab.tab.schemaRef || "default"}
              </span>
            </div>
            <div>
              Target:{" "}
              <span className="mono-telemetry text-[#fafafa]">
                {resourceContext?.name ?? "cluster"}
              </span>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
