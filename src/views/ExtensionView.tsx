import { useState } from "react";
import { PluginStatus } from "@ark/proto/ark/v1/plugin_pb";
import { pluginClient } from "../api/client";
import { useClusterStore } from "../store/clusterStore";

interface ExtensionViewProps {
  hookId: string;
}

export function ExtensionView({ hookId }: ExtensionViewProps) {
  const plugins = useClusterStore((s) => s.plugins);
  const refreshAll = useClusterStore((s) => s.refreshAll);
  const applyMutationReceipt = useClusterStore((s) => s.applyMutationReceipt);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const matchedPlugin = plugins.find((p) =>
    p.uiHooks?.sidebarMenu.some((m) => m.id === hookId)
  );
  const matchedHook = matchedPlugin?.uiHooks?.sidebarMenu.find((m) => m.id === hookId);

  const handleToggle = async (pluginId: string, currentlyActive: boolean, configJson: string) => {
    setBusyId(pluginId);
    setFeedback(null);
    try {
      if (currentlyActive) {
        const res = await pluginClient.disablePlugin({ id: pluginId });
        applyMutationReceipt(res.receipt);
      } else {
        const res = await pluginClient.enablePlugin({ id: pluginId, configJson });
        applyMutationReceipt(res.receipt);
      }
      await refreshAll();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : "Plugin toggle failed");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="flex h-full flex-col gap-4 p-4">
      <div className="flex items-center justify-between border-b border-[#27272a] pb-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-[14px] font-semibold uppercase tracking-wider text-[#fafafa]">
              {matchedHook?.label ?? hookId}
            </h1>
            {matchedPlugin ? (
              <span className="mono-telemetry rounded-[4px] border border-[#27272a] bg-[#18181b] px-2 py-0.5 text-[11px] text-[#a78bfa]">
                {matchedPlugin.id} · v{matchedPlugin.version}
              </span>
            ) : null}
          </div>
          <p className="mt-1 text-[12px] text-[#a1a1aa]">
            {matchedPlugin?.description ??
              "Extension module mounted via Ark PluginSlot Harness."}
          </p>
        </div>
        {matchedPlugin ? (
          <button
            type="button"
            disabled={busyId === matchedPlugin.id}
            onClick={() =>
              void handleToggle(
                matchedPlugin.id,
                matchedPlugin.status === PluginStatus.ACTIVE,
                matchedPlugin.configJson
              )
            }
            className="rounded-[4px] border border-[#27272a] bg-[#1f1f23] px-3 py-1.5 text-[12px] font-medium text-[#fafafa] hover:border-[#3f3f46] disabled:opacity-50"
          >
            {matchedPlugin.status === PluginStatus.ACTIVE ? "Disable Plugin" : "Enable Plugin"}
          </button>
        ) : null}
      </div>

      {feedback ? (
        <div className="rounded-[4px] border border-[#f43f5e] bg-[#18181b] px-3 py-2 text-[12px] text-[#f43f5e]">
          {feedback}
        </div>
      ) : null}

      <div
        tabIndex={0}
        role="region"
        aria-labelledby="plugins-catalog-heading"
        className="table-region"
      >
        <h2
          id="plugins-catalog-heading"
          className="border-b border-[#27272a] px-3 py-2 text-[11px] font-medium uppercase tracking-wider text-[#a1a1aa]"
        >
          Installed Cluster Extensions
        </h2>
        <table className="ark-table">
          <thead>
            <tr>
              <th scope="col">ID</th>
              <th scope="col">Name</th>
              <th scope="col">Version</th>
              <th scope="col">Capabilities</th>
              <th scope="col">Status</th>
              <th scope="col">Action</th>
            </tr>
          </thead>
          <tbody>
            {plugins.map((plugin) => {
              const active = plugin.status === PluginStatus.ACTIVE;
              return (
                <tr key={plugin.id} className="hover:bg-[#1f1f23]">
                  <td className="mono-telemetry text-[#a78bfa]">{plugin.id}</td>
                  <td className="font-medium text-[#fafafa]">{plugin.displayName}</td>
                  <td className="mono-telemetry text-[#a1a1aa]">{plugin.version}</td>
                  <td className="mono-telemetry text-[#a1a1aa]">
                    {plugin.requiredCapabilities.join(", ") || "—"}
                  </td>
                  <td>
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-[4px] border px-2 py-0.5 text-[11px] ${
                        active
                          ? "border-[#38bdf8]/30 bg-[#38bdf8]/10 text-[#38bdf8]"
                          : "border-[#27272a] bg-[#09090b] text-[#a1a1aa]"
                      }`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          active ? "bg-[#38bdf8]" : "bg-[#71717a]"
                        }`}
                      />
                      {active ? "Active" : "Disabled"}
                    </span>
                  </td>
                  <td>
                    <button
                      type="button"
                      disabled={busyId === plugin.id}
                      onClick={() =>
                        void handleToggle(plugin.id, active, plugin.configJson)
                      }
                      className="rounded-[4px] border border-[#27272a] bg-[#09090b] px-2 py-0.5 text-[11px] text-[#fafafa] hover:border-[#3f3f46]"
                    >
                      {active ? "Disable" : "Enable"}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
