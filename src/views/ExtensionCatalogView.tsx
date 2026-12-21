import { useEffect, useMemo, useRef, useState } from "react";
import { Settings2, X } from "lucide-react";
import { type ActivityEvent } from "@ark/proto/ark/v1/activity_pb";
import { ActionType } from "@ark/proto/ark/v1/common_pb";
import { type PluginManifest, PluginStatus } from "@ark/proto/ark/v1/plugin_pb";
import { activityClient, pluginClient, pluginConfigClient } from "../api/client";
import { useClusterStore } from "../store/clusterStore";

interface ExtensionCatalogViewProps {
  initialSelectedId?: string;
}

interface SchemaProperty {
  type?: string;
  enum?: string[];
}

function pluginStatusMeta(status: PluginStatus): {
  label: string;
  dot: string;
  pill: string;
} {
  switch (status) {
    case PluginStatus.ACTIVE:
      return {
        label: "Active",
        dot: "bg-[#38bdf8]",
        pill: "border-[#38bdf8]/30 bg-[#38bdf8]/10 text-[#38bdf8]",
      };
    case PluginStatus.RECONCILING:
      return {
        label: "Reconciling",
        dot: "bg-[#fbbf24]",
        pill: "border-[#fbbf24]/30 bg-[#fbbf24]/10 text-[#fbbf24]",
      };
    case PluginStatus.DEGRADED:
      return {
        label: "Degraded",
        dot: "bg-[#f43f5e]",
        pill: "border-[#f43f5e]/30 bg-[#f43f5e]/10 text-[#f43f5e]",
      };
    case PluginStatus.DISABLED:
      return {
        label: "Disabled",
        dot: "bg-[#71717a]",
        pill: "border-[#27272a] bg-[#09090b] text-[#a1a1aa]",
      };
    default:
      return {
        label: "Available",
        dot: "bg-[#8b5cf6]",
        pill: "border-[#27272a] bg-[#09090b] text-[#a78bfa]",
      };
  }
}

function parseConfig(raw: string): Record<string, unknown> {
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    return typeof parsed === "object" && parsed !== null
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function parseSchemaProperties(raw: string): Record<string, SchemaProperty> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as { properties?: Record<string, SchemaProperty> };
    return parsed.properties && typeof parsed.properties === "object"
      ? parsed.properties
      : {};
  } catch {
    return {};
  }
}

function isEnabledInGit(status: PluginStatus): boolean {
  return (
    status === PluginStatus.ACTIVE ||
    status === PluginStatus.RECONCILING ||
    status === PluginStatus.DEGRADED
  );
}

export function ExtensionCatalogView({ initialSelectedId }: ExtensionCatalogViewProps) {
  const plugins = useClusterStore((s) => s.plugins);
  const activities = useClusterStore((s) => s.activities);
  const upsertPlugin = useClusterStore((s) => s.upsertPlugin);
  const applyMutationReceipt = useClusterStore((s) => s.applyMutationReceipt);
  const [selectedId, setSelectedId] = useState<string | null>(initialSelectedId ?? null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [configDraft, setConfigDraft] = useState<Record<string, unknown>>({});
  const [secretDraft, setSecretDraft] = useState<Record<string, string>>({});
  const [deleteSecretKeys, setDeleteSecretKeys] = useState<Record<string, boolean>>({});
  const [globalActivities, setGlobalActivities] = useState<ActivityEvent[]>([]);

  const loadPluginActivities = async () => {
    try {
      const res = await activityClient.listActivities({
        tenantId: "system",
        query: "plugin",
        actionFilter: ActionType.UNSPECIFIED,
        limit: 30,
      });
      setGlobalActivities(res.events);
    } catch {
      return;
    }
  };

  useEffect(() => {
    void loadPluginActivities();
  }, []);

  const selectedPlugin: PluginManifest | null = useMemo(
    () => plugins.find((p) => p.id === selectedId) ?? null,
    [plugins, selectedId]
  );

  const schemaProps = useMemo(
    () => parseSchemaProperties(selectedPlugin?.uiHooks?.settingsSchemaJson ?? ""),
    [selectedPlugin]
  );

  const hydratedPluginIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!selectedPlugin) {
      hydratedPluginIdRef.current = null;
      return;
    }
    if (hydratedPluginIdRef.current === selectedPlugin.id) return;
    hydratedPluginIdRef.current = selectedPlugin.id;
    setConfigDraft(parseConfig(selectedPlugin.configJson));
    setSecretDraft({});
    setDeleteSecretKeys({});
    setFeedback(null);
  }, [selectedPlugin]);

  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape" && selectedId) {
        setSelectedId(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedId]);

  const counts = useMemo(() => {
    const enabled = plugins.filter((p) => isEnabledInGit(p.status)).length;
    const ready = plugins.filter((p) => p.status === PluginStatus.ACTIVE).length;
    const degraded = plugins.filter((p) => p.status === PluginStatus.DEGRADED).length;
    return { official: plugins.length, enabled, ready, degraded };
  }, [plugins]);

  const pluginActivities = useMemo(() => {
    const merged = new Map<string, ActivityEvent>();
    for (const ev of [...globalActivities, ...activities]) {
      if (
        ev.actions.some(
          (a) =>
            a.targetKind === "Plugin" ||
            a.actionType === ActionType.ENABLE_PLUGIN ||
            a.actionType === ActionType.DISABLE_PLUGIN ||
            a.actionType === ActionType.CONFIGURE_PLUGIN
        )
      ) {
        merged.set(ev.id, ev);
      }
    }
    return Array.from(merged.values());
  }, [globalActivities, activities]);

  const handleToggle = async (plugin: PluginManifest) => {
    setBusyId(plugin.id);
    setFeedback(null);
    try {
      if (isEnabledInGit(plugin.status)) {
        const res = await pluginClient.disablePlugin({ id: plugin.id, purgeSecrets: false });
        if (res.plugin) upsertPlugin(res.plugin);
        applyMutationReceipt(res.receipt);
      } else {
        const res = await pluginClient.enablePlugin({
          id: plugin.id,
          configJson: plugin.configJson || "{}",
        });
        if (res.plugin) upsertPlugin(res.plugin);
        applyMutationReceipt(res.receipt);
      }
      void loadPluginActivities();
    } catch (err) {
      setFeedback({
        kind: "err",
        text: err instanceof Error ? err.message : "Plugin operation failed",
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveSettings = async () => {
    if (!selectedPlugin) return;
    setSaving(true);
    setFeedback(null);
    try {
      const secretValues: Record<string, string> = {};
      for (const [k, v] of Object.entries(secretDraft)) {
        if (v.trim() !== "") secretValues[k] = v.trim();
      }
      const toDelete = Object.entries(deleteSecretKeys)
        .filter(([, checked]) => checked)
        .map(([k]) => k);
      const res = await pluginConfigClient.updatePluginConfig({
        id: selectedPlugin.id,
        configJson: JSON.stringify(configDraft),
        secretValues,
        deleteSecretKeys: toDelete,
      });
      if (res.plugin) upsertPlugin(res.plugin);
      applyMutationReceipt(res.receipt);
      setSecretDraft({});
      setDeleteSecretKeys({});
      setFeedback({ kind: "ok", text: `Saved settings for ${selectedPlugin.id}` });
      void loadPluginActivities();
    } catch (err) {
      setFeedback({
        kind: "err",
        text: err instanceof Error ? err.message : "Failed to save plugin settings",
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex h-full min-w-0">
      <div className="flex min-w-0 flex-1 flex-col gap-4 overflow-y-auto p-4">
        <div className="flex items-center justify-between border-b border-[#27272a] pb-3">
          <div>
            <h1 className="text-[16px] font-semibold text-[#fafafa]">Extension catalog</h1>
            <p className="mt-0.5 text-[12px] text-[#a1a1aa]">
              Official GitOps plugins for ark-plugins. Select a row to edit settings and write-only secrets.
            </p>
          </div>
          {plugins.length > 0 ? (
            <button
              type="button"
              onClick={() => setSelectedId(selectedId ?? plugins[0].id)}
              className="inline-flex items-center gap-1.5 rounded-[4px] border border-[#27272a] bg-[#18181b] px-3 py-1.5 text-[12px] text-[#fafafa] hover:border-[#3f3f46]"
            >
              <Settings2 className="h-3.5 w-3.5" />
              Settings
            </button>
          ) : null}
        </div>

        <div className="grid grid-cols-4 gap-3">
          {[
            { label: "OFFICIAL", value: counts.official, color: "text-[#fafafa]" },
            { label: "ENABLED", value: counts.enabled, color: "text-[#a78bfa]" },
            { label: "READY", value: counts.ready, color: "text-[#38bdf8]" },
            { label: "DEGRADED", value: counts.degraded, color: "text-[#f43f5e]" },
          ].map((kpi) => (
            <div
              key={kpi.label}
              className="rounded-[4px] border border-[#27272a] bg-[#18181b] px-3 py-2.5"
            >
              <div className="text-[10px] font-medium uppercase tracking-wider text-[#a1a1aa]">
                {kpi.label}
              </div>
              <div className={`mono-telemetry mt-1 text-[20px] font-medium ${kpi.color}`}>
                {String(kpi.value).padStart(2, "0")}
              </div>
            </div>
          ))}
        </div>

        {feedback ? (
          <div
            data-testid="plugin-feedback-banner"
            className={`rounded-[4px] border bg-[#18181b] px-3 py-2 text-[12px] ${
              feedback.kind === "err"
                ? "border-[#f43f5e] text-[#f43f5e]"
                : "border-[#38bdf8]/40 text-[#38bdf8]"
            }`}
          >
            {feedback.text}
          </div>
        ) : null}

        <div
          tabIndex={0}
          role="region"
          aria-labelledby="extensions-catalog-heading"
          className="table-region"
          data-testid="extensions-catalog-table"
        >
          <div className="flex items-center justify-between border-b border-[#27272a] px-3 py-2">
            <h2
              id="extensions-catalog-heading"
              className="text-[11px] font-medium uppercase tracking-wider text-[#a1a1aa]"
            >
              Plugins
            </h2>
            <span className="mono-telemetry text-[10px] uppercase tracking-wider text-[#71717a]">
              ark-plugins
            </span>
          </div>
          <table className="ark-table">
            <thead>
              <tr>
                <th scope="col">Extension</th>
                <th scope="col">Status</th>
                <th scope="col">Pods R/D</th>
                <th scope="col">Version</th>
                <th scope="col">Active Endpoint</th>
                <th scope="col">Action</th>
              </tr>
            </thead>
            <tbody>
              {plugins.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-6 text-center text-[12px] text-[#71717a]">
                    Waiting for PluginService stream snapshot...
                  </td>
                </tr>
              ) : (
                plugins.map((plugin) => {
                  const meta = pluginStatusMeta(plugin.status);
                  const enabled = isEnabledInGit(plugin.status);
                  const selected = selectedId === plugin.id;
                  return (
                    <tr
                      key={plugin.id}
                      data-testid={`plugin-row-${plugin.id}`}
                      onClick={() => setSelectedId(plugin.id)}
                      className={`cursor-pointer ${
                        selected ? "bg-[#1f1f23]" : "hover:bg-[#1f1f23]"
                      }`}
                    >
                      <td>
                        <div className="font-medium text-[#fafafa]">{plugin.id}</div>
                        <div className="text-[11px] text-[#a1a1aa]">
                          {plugin.displayName}
                        </div>
                      </td>
                      <td>
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-[4px] border px-2 py-0.5 text-[11px] ${meta.pill}`}
                        >
                          <span className={`h-1.5 w-1.5 rounded-full ${meta.dot}`} />
                          {meta.label}
                        </span>
                      </td>
                      <td className="mono-telemetry text-[#fafafa]">
                        {plugin.readyPods} / {plugin.desiredPods}
                      </td>
                      <td className="mono-telemetry text-[#a1a1aa]">
                        v{plugin.version}
                      </td>
                      <td className="mono-telemetry max-w-[220px] truncate text-[11px] text-[#a1a1aa]">
                        {plugin.activeEndpoint || "—"}
                      </td>
                      <td
                        onClick={(ev) => ev.stopPropagation()}
                        className="whitespace-nowrap"
                      >
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            data-testid={`plugin-toggle-${plugin.id}`}
                            disabled={busyId === plugin.id}
                            onClick={() => void handleToggle(plugin)}
                            className={`rounded-[4px] px-2.5 py-1 text-[11px] font-medium disabled:opacity-50 ${
                              enabled
                                ? "border border-[#27272a] bg-[#09090b] text-[#fafafa] hover:border-[#3f3f46]"
                                : "bg-[#8b5cf6] text-[#fafafa] hover:bg-[#a78bfa]"
                            }`}
                          >
                            {busyId === plugin.id
                              ? "..."
                              : enabled
                                ? "Disable"
                                : "Enable"}
                          </button>
                          <button
                            type="button"
                            data-testid={`plugin-settings-btn-${plugin.id}`}
                            onClick={() => setSelectedId(plugin.id)}
                            className="rounded-[4px] border border-[#27272a] bg-[#09090b] px-2 py-1 text-[11px] text-[#a1a1aa] hover:border-[#3f3f46] hover:text-[#fafafa]"
                          >
                            Settings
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

        <div className="table-region" data-testid="extension-release-activity">
          <div className="flex items-center justify-between border-b border-[#27272a] px-3 py-2">
            <h2 className="text-[11px] font-medium uppercase tracking-wider text-[#a1a1aa]">
              Release activity
            </h2>
            <span className="mono-telemetry text-[10px] text-[#71717a]">UTC</span>
          </div>
          <table className="ark-table">
            <thead>
              <tr>
                <th scope="col">Extension</th>
                <th scope="col">Event</th>
                <th scope="col">Status</th>
              </tr>
            </thead>
            <tbody>
              {pluginActivities.length === 0 ? (
                <tr>
                  <td colSpan={3} className="py-4 text-center text-[11px] text-[#71717a]">
                    No plugin release events recorded yet.
                  </td>
                </tr>
              ) : (
                pluginActivities.slice(0, 8).map((ev) => {
                  const first = ev.actions[0];
                  return (
                    <tr key={ev.id}>
                      <td className="mono-telemetry text-[#a78bfa]">
                        {first?.targetName || "plugin"}
                      </td>
                      <td className="text-[#fafafa]">{ev.title}</td>
                      <td className="mono-telemetry text-[11px] text-[#38bdf8]">
                        {first?.stateLabel || "Applied"}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {selectedPlugin ? (
        <aside
          data-testid="plugin-settings-drawer"
          aria-label="Extension Settings"
          className="flex w-[340px] shrink-0 flex-col border-l border-[#27272a] bg-[#18181b]"
        >
          <div className="flex items-center justify-between border-b border-[#27272a] px-4 py-3">
            <div>
              <div className="text-[10px] font-medium uppercase tracking-wider text-[#a78bfa]">
                Extension settings
              </div>
              <div className="mt-0.5 text-[14px] font-semibold text-[#fafafa]">
                {selectedPlugin.id}
              </div>
              <div className="mt-1 flex items-center gap-2">
                {(() => {
                  const meta = pluginStatusMeta(selectedPlugin.status);
                  return (
                    <span
                      className={`inline-flex items-center gap-1 rounded-[4px] border px-1.5 py-0.5 text-[10px] ${meta.pill}`}
                    >
                      <span className={`h-1.5 w-1.5 rounded-full ${meta.dot}`} />
                      {meta.label}
                    </span>
                  );
                })()}
                <span className="mono-telemetry text-[11px] text-[#a1a1aa]">
                  v{selectedPlugin.version}
                </span>
              </div>
            </div>
            <button
              type="button"
              aria-label="Close settings"
              onClick={() => setSelectedId(null)}
              className="rounded-[4px] border border-[#27272a] bg-[#09090b] p-1 text-[#a1a1aa] hover:text-[#fafafa]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="flex-1 space-y-4 overflow-y-auto p-4">
            {selectedPlugin.status === PluginStatus.DEGRADED && selectedPlugin.statusDetail ? (
              <div className="rounded-[4px] border border-[#f43f5e] bg-[#09090b] p-2.5 text-[11px] text-[#f43f5e]">
                {selectedPlugin.statusDetail}
              </div>
            ) : null}

            <div className="space-y-2.5">
              <div className="text-[10px] font-medium uppercase tracking-wider text-[#a1a1aa]">
                Configuration
              </div>
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-[#71717a]">Namespace</span>
                <span className="mono-telemetry text-[#fafafa]">ark-plugins</span>
              </div>
              {Object.entries(schemaProps).map(([key, schema]) => {
                const cur = configDraft[key];
                if (schema.type === "boolean") {
                  return (
                    <label
                      key={key}
                      className="flex items-center justify-between rounded-[4px] border border-[#27272a] bg-[#09090b] px-2.5 py-2 text-[12px] text-[#fafafa]"
                    >
                      <span className="mono-telemetry text-[11px]">{key}</span>
                      <input
                        type="checkbox"
                        data-testid={`plugin-cfg-${key}`}
                        checked={Boolean(cur)}
                        onChange={(ev) =>
                          setConfigDraft((prev) => ({ ...prev, [key]: ev.target.checked }))
                        }
                      />
                    </label>
                  );
                }
                if (schema.enum && schema.enum.length > 0) {
                  return (
                    <label key={key} className="block space-y-1">
                      <span className="mono-telemetry text-[11px] text-[#a1a1aa]">{key}</span>
                      <select
                        data-testid={`plugin-cfg-${key}`}
                        value={String(cur ?? schema.enum[0])}
                        onChange={(ev) =>
                          setConfigDraft((prev) => ({ ...prev, [key]: ev.target.value }))
                        }
                        className="mono-telemetry h-8 w-full rounded-[4px] border border-[#27272a] bg-[#09090b] px-2 text-[12px] text-[#fafafa]"
                      >
                        {schema.enum.map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                    </label>
                  );
                }
                return (
                  <label key={key} className="block space-y-1">
                    <span className="mono-telemetry text-[11px] text-[#a1a1aa]">{key}</span>
                    <input
                      type={schema.type === "integer" ? "number" : "text"}
                      data-testid={`plugin-cfg-${key}`}
                      value={cur === undefined || cur === null ? "" : String(cur)}
                      onChange={(ev) =>
                        setConfigDraft((prev) => ({
                          ...prev,
                          [key]:
                            schema.type === "integer"
                              ? ev.target.value === ""
                                ? undefined
                                : Number(ev.target.value)
                              : ev.target.value,
                        }))
                      }
                      className="mono-telemetry h-8 w-full rounded-[4px] border border-[#27272a] bg-[#09090b] px-2 text-[12px] text-[#fafafa]"
                    />
                  </label>
                );
              })}
            </div>

            <div className="space-y-2.5 border-t border-[#27272a] pt-3">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-medium uppercase tracking-wider text-[#a1a1aa]">
                  Secrets
                </span>
                <span className="rounded-[4px] border border-[#8b5cf6]/40 bg-[#8b5cf6]/10 px-1.5 py-0.5 text-[10px] text-[#a78bfa]">
                  Write-only
                </span>
              </div>
              {selectedPlugin.secretKeys.map((sec) => (
                <div key={sec.key} className="space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="mono-telemetry text-[11px] text-[#fafafa]">
                      {sec.key}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 rounded-[4px] border px-1.5 py-0.5 text-[10px] ${
                        sec.configured
                          ? "border-[#38bdf8]/30 bg-[#38bdf8]/10 text-[#38bdf8]"
                          : "border-[#27272a] bg-[#09090b] text-[#71717a]"
                      }`}
                    >
                      {sec.configured ? "Configured" : "Unset"}
                    </span>
                  </div>
                  {sec.key.endsWith("_PEM") ? (
                    <textarea
                      rows={3}
                      autoComplete="off"
                      data-testid={`plugin-secret-${sec.key}`}
                      placeholder="Paste PEM certificate (write-only)"
                      value={secretDraft[sec.key] ?? ""}
                      onChange={(ev) =>
                        setSecretDraft((prev) => ({ ...prev, [sec.key]: ev.target.value }))
                      }
                      className="mono-telemetry w-full rounded-[4px] border border-[#27272a] bg-[#09090b] px-2 py-1.5 text-[11px] text-[#fafafa] placeholder:text-[#71717a]"
                    />
                  ) : (
                    <input
                      type="password"
                      autoComplete="new-password"
                      data-testid={`plugin-secret-${sec.key}`}
                      placeholder="Enter replacement"
                      value={secretDraft[sec.key] ?? ""}
                      onChange={(ev) =>
                        setSecretDraft((prev) => ({ ...prev, [sec.key]: ev.target.value }))
                      }
                      className="mono-telemetry h-8 w-full rounded-[4px] border border-[#27272a] bg-[#09090b] px-2 text-[12px] text-[#fafafa] placeholder:text-[#71717a]"
                    />
                  )}
                  {sec.configured && !sec.required ? (
                    <label className="flex items-center gap-1.5 text-[10px] text-[#a1a1aa]">
                      <input
                        type="checkbox"
                        checked={Boolean(deleteSecretKeys[sec.key])}
                        onChange={(ev) =>
                          setDeleteSecretKeys((prev) => ({
                            ...prev,
                            [sec.key]: ev.target.checked,
                          }))
                        }
                      />
                      Delete existing key on save
                    </label>
                  ) : null}
                </div>
              ))}
              <p className="text-[11px] text-[#71717a]">
                Only key names and configured status are returned. Blank fields keep existing values.
              </p>
            </div>
          </div>

          <div className="flex items-center justify-between border-t border-[#27272a] px-4 py-3">
            <button
              type="button"
              onClick={() => setSelectedId(null)}
              className="rounded-[4px] border border-[#27272a] bg-[#09090b] px-3 py-1.5 text-[12px] text-[#a1a1aa] hover:text-[#fafafa]"
            >
              Cancel
            </button>
            <button
              type="button"
              data-testid="plugin-save-settings-btn"
              disabled={saving}
              onClick={() => void handleSaveSettings()}
              className="rounded-[4px] bg-[#8b5cf6] px-3 py-1.5 text-[12px] font-medium text-[#fafafa] hover:bg-[#a78bfa] disabled:opacity-50"
            >
              {saving ? "Saving..." : "Save settings"}
            </button>
          </div>
        </aside>
      ) : null}
    </div>
  );
}
