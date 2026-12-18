import { useEffect, type ReactNode } from "react";
import {
  Cpu,
  Disc,
  HardDrive,
  History,
  Layers,
  LogOut,
  Network,
  Search,
  Server,
} from "lucide-react";
import { TransactionMode } from "@ark/proto/ark/v1/transaction_pb";
import { PluginSlot } from "../harness/PluginSlot";
import { type CoreNav, useClusterStore } from "../store/clusterStore";
import { useTransactionStore } from "../store/transactionStore";
import { shortRev } from "../utils/format";

interface AppShellProps {
  children: ReactNode;
  inspector?: ReactNode;
}

export function AppShell({ children, inspector }: AppShellProps) {
  const tenants = useClusterStore((s) => s.tenants);
  const activeTenant = useClusterStore((s) => s.activeTenant);
  const setActiveTenant = useClusterStore((s) => s.setActiveTenant);
  const activeNav = useClusterStore((s) => s.activeNav);
  const setActiveNav = useClusterStore((s) => s.setActiveNav);
  const latestRevision = useClusterStore((s) => s.latestRevision);
  const syncState = useClusterStore((s) => s.syncState);
  const setAuditModalOpen = useClusterStore((s) => s.setAuditModalOpen);
  const setQuickJumperOpen = useClusterStore((s) => s.setQuickJumperOpen);
  const workloads = useClusterStore((s) => s.workloads);
  const images = useClusterStore((s) => s.images);
  const subnets = useClusterStore((s) => s.subnets);
  const volumes = useClusterStore((s) => s.volumes);
  const nodes = useClusterStore((s) => s.nodes);
  const txMode = useTransactionStore((s) => s.mode);
  const setTxMode = useTransactionStore((s) => s.setMode);
  const setTxActiveTenant = useTransactionStore((s) => s.setActiveTenant);
  const draftQueue = useTransactionStore((s) => s.draftQueue);
  const setCartOpen = useTransactionStore((s) => s.setCartOpen);
  const authUser = useClusterStore((s) => s.authUser);
  const authTokenPresent = useClusterStore((s) => s.authTokenPresent);
  const signOut = useClusterStore((s) => s.signOut);
  const operatorBadge = authUser ? authUser.slice(0, 2).toUpperCase() : "OP";

  useEffect(() => {
    setTxActiveTenant(activeTenant);
  }, [activeTenant, setTxActiveTenant]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setQuickJumperOpen(true);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [setQuickJumperOpen]);

  const coreItems: {
    id: CoreNav;
    label: string;
    metric: string;
    icon: ReactNode;
  }[] = [
    {
      id: "workloads",
      label: "Workloads",
      metric: String(workloads.length),
      icon: <Cpu className="h-3.5 w-3.5 shrink-0" />,
    },
    {
      id: "images",
      label: "Images",
      metric: String(images.length),
      icon: <Disc className="h-3.5 w-3.5 shrink-0" />,
    },
    {
      id: "networks",
      label: "Networks",
      metric: String(subnets.length),
      icon: <Network className="h-3.5 w-3.5 shrink-0" />,
    },
    {
      id: "storage",
      label: "Storage",
      metric: String(volumes.length),
      icon: <HardDrive className="h-3.5 w-3.5 shrink-0" />,
    },
    {
      id: "nodes",
      label: "Nodes",
      metric: String(nodes.length),
      icon: <Server className="h-3.5 w-3.5 shrink-0" />,
    },
  ];

  const syncPill =
    syncState === "synced"
      ? { label: "Synced", color: "#38bdf8", dot: "bg-[#38bdf8]" }
      : syncState === "reconciling"
        ? { label: "Reconciling", color: "#fbbf24", dot: "bg-[#fbbf24]" }
        : { label: "Degraded", color: "#f43f5e", dot: "bg-[#f43f5e]" };

  const readyNodes = nodes.filter((n) => n.ready).length;
  const healthPct =
    nodes.length > 0 ? Math.round((readyNodes / nodes.length) * 100) : 100;

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-[#09090b] text-[#fafafa]">
      <header className="flex h-[36px] shrink-0 items-center justify-between border-b border-[#27272a] bg-[#18181b] px-3">
        <div className="flex items-center gap-2.5">
          <div className="flex items-center gap-2">
            <span className="flex h-5 w-5 items-center justify-center rounded-[4px] bg-[#8b5cf6] text-[10px] font-bold tracking-tight text-[#fafafa]">
              A
            </span>
            <span className="text-[12px] font-semibold tracking-wider text-[#fafafa]">
              ARK
            </span>
          </div>
          <span className="text-[#3f3f46]">/</span>
          <label htmlFor="tenant-switcher" className="sr-only">
            Active Tenant
          </label>
          <select
            id="tenant-switcher"
            value={activeTenant}
            onChange={(e) => {
              const nextTenant = e.target.value;
              setActiveTenant(nextTenant);
              setTxActiveTenant(nextTenant);
            }}
            className="mono-telemetry h-6 rounded-[4px] border border-[#27272a] bg-[#09090b] px-2 text-[11px] text-[#fafafa] hover:border-[#3f3f46]"
          >
            {tenants.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={() => setQuickJumperOpen(true)}
          aria-label="Open Quick Jumper"
          className="flex h-6 w-full max-w-[360px] items-center justify-between rounded-[4px] border border-[#27272a] bg-[#09090b] px-2.5 text-[11px] text-[#a1a1aa] hover:border-[#3f3f46] hover:text-[#fafafa]"
        >
          <span className="flex items-center gap-2 truncate">
            <Search className="h-3 w-3 shrink-0 text-[#71717a]" />
            <span className="truncate">Jump or Ask Jev AI...</span>
          </span>
          <kbd className="mono-telemetry rounded-[4px] border border-[#27272a] bg-[#18181b] px-1.5 py-0.5 text-[10px] text-[#a1a1aa]">
            ⌘K
          </kbd>
        </button>

        <div className="flex items-center gap-2">
          <button
            type="button"
            data-testid="tx-mode-toggle"
            onClick={() =>
              setTxMode(
                txMode === TransactionMode.STAGED
                  ? TransactionMode.IMMEDIATE
                  : TransactionMode.STAGED
              )
            }
            className={`mono-telemetry inline-flex h-6 items-center gap-1 rounded-[4px] border px-2 text-[10px] font-medium ${
              txMode === TransactionMode.STAGED
                ? "border-[#8b5cf6] bg-[#8b5cf6]/20 text-[#a78bfa]"
                : "border-[#27272a] bg-[#09090b] text-[#a1a1aa] hover:border-[#3f3f46]"
            }`}
          >
            {txMode === TransactionMode.STAGED ? "STAGED" : "IMMEDIATE"}
          </button>

          <button
            type="button"
            data-testid="draft-cart-trigger"
            onClick={() => setCartOpen(true)}
            className="mono-telemetry inline-flex h-6 items-center gap-1.5 rounded-[4px] border border-[#27272a] bg-[#09090b] px-2 text-[11px] text-[#fafafa] hover:border-[#8b5cf6]"
          >
            <Layers className="h-3 w-3 text-[#a78bfa]" />
            <span>Draft Cart ({draftQueue.length})</span>
          </button>

          <span
            data-testid="sync-status-pill"
            className="mono-telemetry inline-flex h-6 items-center gap-1.5 rounded-[4px] border border-[#27272a] bg-[#09090b] px-2 text-[11px]"
            style={{ color: syncPill.color }}
          >
            <span className={`h-1.5 w-1.5 rounded-full ${syncPill.dot}`} />
            <span>
              {syncPill.label} · #{shortRev(latestRevision)}
            </span>
          </span>

          <button
            type="button"
            onClick={() => setAuditModalOpen(true)}
            className="inline-flex h-6 items-center gap-1.5 rounded-[4px] border border-[#27272a] bg-[#1f1f23] px-2.5 text-[11px] font-medium text-[#fafafa] hover:border-[#3f3f46]"
          >
            <History className="h-3 w-3 text-[#a78bfa]" />
            <span>Audit History</span>
          </button>

          <span
            title={authUser ? `Signed in as ${authUser}` : "Platform Operator"}
            className="flex h-6 w-6 items-center justify-center rounded-[4px] border border-[#8b5cf6]/50 bg-[#8b5cf6]/20 text-[10px] font-semibold text-[#a78bfa]"
          >
            {operatorBadge}
          </span>
          {authTokenPresent ? (
            <button
              type="button"
              data-testid="sign-out-btn"
              aria-label="Sign Out"
              title="Sign Out"
              onClick={signOut}
              className="inline-flex h-6 items-center justify-center rounded-[4px] border border-[#27272a] bg-[#09090b] px-1.5 text-[#a1a1aa] hover:border-[#f43f5e]/50 hover:text-[#f43f5e]"
            >
              <LogOut className="h-3 w-3" />
            </button>
          ) : null}
        </div>
      </header>

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <aside className="flex w-[220px] shrink-0 flex-col justify-between border-r border-[#27272a] bg-[#18181b]">
          <nav aria-label="Primary Navigation" className="overflow-y-auto py-3">
            <div className="mb-1.5 px-3 text-[11px] font-medium uppercase tracking-wider text-[#71717a]">
              [CORE]
            </div>
            <ul className="space-y-0.5 px-2">
              {coreItems.map((item) => {
                const isActive = activeNav === item.id;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => setActiveNav(item.id)}
                      aria-current={isActive ? "page" : undefined}
                      className={`flex w-full items-center justify-between rounded-[4px] px-2.5 py-1.5 text-left text-[12px] transition-colors ${
                        isActive
                          ? "border-l-2 border-[#8b5cf6] bg-[#1f1f23] font-medium text-[#fafafa]"
                          : "text-[#a1a1aa] hover:bg-[#1f1f23] hover:text-[#fafafa]"
                      }`}
                    >
                      <span className="flex items-center gap-2">
                        <span className={isActive ? "text-[#a78bfa]" : "text-[#71717a]"}>
                          {item.icon}
                        </span>
                        <span>{item.label}</span>
                      </span>
                      <span className="mono-telemetry text-[11px] text-[#a1a1aa]">
                        {item.metric}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>

            <div className="mt-5 mb-1.5 px-3 text-[11px] font-medium uppercase tracking-wider text-[#71717a]">
              [EXTENSIONS]
            </div>
            <PluginSlot slot="sidebar" />
          </nav>

          <div className="border-t border-[#27272a] p-3">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-[#a1a1aa]">Cluster Health</span>
              <span
                className="mono-telemetry font-medium"
                style={{ color: healthPct === 100 ? "#38bdf8" : "#fbbf24" }}
              >
                {healthPct}% OK
              </span>
            </div>
            <div className="mt-1.5 h-1 w-full overflow-hidden rounded-[4px] bg-[#09090b]">
              <div
                className="h-full"
                style={{
                  width: `${healthPct}%`,
                  backgroundColor: healthPct === 100 ? "#38bdf8" : "#fbbf24",
                }}
              />
            </div>
          </div>
        </aside>

        <main className="min-w-0 flex-1 overflow-y-auto bg-[#09090b]">
          {children}
        </main>

        {inspector ? (
          <aside
            aria-label="Resource Inspector"
            className="w-[420px] shrink-0 overflow-y-auto border-l border-[#27272a] bg-[#18181b]"
          >
            {inspector}
          </aside>
        ) : null}
      </div>
    </div>
  );
}
