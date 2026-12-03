import { useEffect, useId, useMemo, useRef, useState } from "react";
import { CornerDownLeft, Search } from "lucide-react";
import { type CoreNav, useClusterStore } from "../store/clusterStore";

interface JumpItem {
  id: string;
  category: string;
  label: string;
  detail: string;
  action: () => void;
}

export function QuickJumperModal() {
  const open = useClusterStore((s) => s.quickJumperOpen);
  const setOpen = useClusterStore((s) => s.setQuickJumperOpen);
  const setActiveNav = useClusterStore((s) => s.setActiveNav);
  const setSelectedResource = useClusterStore((s) => s.setSelectedResource);
  const workloads = useClusterStore((s) => s.workloads);
  const subnets = useClusterStore((s) => s.subnets);
  const volumes = useClusterStore((s) => s.volumes);
  const nodes = useClusterStore((s) => s.nodes);
  const plugins = useClusterStore((s) => s.plugins);

  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      setQuery("");
      setActiveIndex(0);
      dialog.showModal();
      inputRef.current?.focus();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || "closedBy" in HTMLDialogElement.prototype) return;

    const outside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return (
        e.clientX < r.left ||
        e.clientX > r.right ||
        e.clientY < r.top ||
        e.clientY > r.bottom
      );
    };

    let pressedOutside = false;
    const onDown = (e: PointerEvent) => {
      pressedOutside = outside(e);
    };
    const onUp = (e: PointerEvent) => {
      if (pressedOutside && outside(e)) {
        dialog.close();
      }
    };

    dialog.addEventListener("pointerdown", onDown);
    dialog.addEventListener("pointerup", onUp);
    return () => {
      dialog.removeEventListener("pointerdown", onDown);
      dialog.removeEventListener("pointerup", onUp);
    };
  }, []);

  const items = useMemo<JumpItem[]>(() => {
    const navItems: JumpItem[] = (
      [
        ["workloads", "Workloads View", "Virtual Machines & Pods"],
        ["networks", "Networks View", "VPCs & Subnets"],
        ["storage", "Storage View", "CSI Pools, Volumes & Snapshots"],
        ["nodes", "Nodes View", "Talos Nodes & Role Labels"],
      ] as [CoreNav, string, string][]
    ).map(([nav, label, detail]) => ({
      id: `nav:${nav}`,
      category: "VIEW",
      label,
      detail,
      action: () => {
        setActiveNav(nav);
        setSelectedResource(null);
      },
    }));

    const pluginItems: JumpItem[] = plugins.flatMap((p) =>
      (p.uiHooks?.sidebarMenu ?? []).map((hook) => ({
        id: `ext:${hook.id}`,
        category: "EXT",
        label: hook.label,
        detail: p.id,
        action: () => {
          setActiveNav(`extension:${hook.id}`);
          setSelectedResource(null);
        },
      }))
    );

    const workloadItems: JumpItem[] = workloads.map((w) => ({
      id: `wl:${w.id}`,
      category: w.kind === 1 ? "VM" : "POD",
      label: w.name,
      detail: `${w.spec?.nics[0]?.ipAddress || "no-ip"} · ${w.nodeName}`,
      action: () => {
        setActiveNav("workloads");
        setSelectedResource({ kind: "workload", id: w.id });
      },
    }));

    const subnetItems: JumpItem[] = subnets.map((s) => ({
      id: `sub:${s.id}`,
      category: "SUBNET",
      label: s.name,
      detail: `${s.cidrBlock} · VLAN ${s.vlanId} · GW ${s.gatewayIp}`,
      action: () => {
        setActiveNav("networks");
        setSelectedResource({ kind: "subnet", id: s.id });
      },
    }));

    const volumeItems: JumpItem[] = volumes.map((v) => ({
      id: `vol:${v.id}`,
      category: "VOL",
      label: v.name,
      detail: `${v.poolName} · ${v.sizeGib.toString()} GiB`,
      action: () => {
        setActiveNav("storage");
        setSelectedResource({ kind: "volume", id: v.id });
      },
    }));

    const nodeItems: JumpItem[] = nodes.map((n) => ({
      id: `node:${n.name}`,
      category: "NODE",
      label: n.name,
      detail: `${n.internalIp} · Talos ${n.talosVersion} · Slot ${n.activeSlot}`,
      action: () => {
        setActiveNav("nodes");
        setSelectedResource({ kind: "node", name: n.name });
      },
    }));

    return [
      ...navItems,
      ...pluginItems,
      ...workloadItems,
      ...subnetItems,
      ...volumeItems,
      ...nodeItems,
    ];
  }, [
    workloads,
    subnets,
    volumes,
    nodes,
    plugins,
    setActiveNav,
    setSelectedResource,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items.slice(0, 14);
    return items
      .filter(
        (item) =>
          item.label.toLowerCase().includes(q) ||
          item.detail.toLowerCase().includes(q) ||
          item.category.toLowerCase().includes(q)
      )
      .slice(0, 14);
  }, [items, query]);

  const executeItem = (item: JumpItem | undefined) => {
    if (!item) return;
    item.action();
    setOpen(false);
  };

  return (
    <dialog
      ref={dialogRef}
      {...({ closedby: "any" } as Record<string, string>)}
      aria-labelledby={titleId}
      onClose={() => {
        if (dialogRef.current) dialogRef.current.returnValue = "";
        setOpen(false);
      }}
      className="mt-[12vh] w-[580px] max-w-[92vw]"
    >
      <div className="flex flex-col">
        <h1 id={titleId} className="sr-only">
          Quick Navigator
        </h1>
        <div className="flex h-11 items-center gap-2 border-b border-[#27272a] bg-[#18181b] px-3">
          <Search className="h-4 w-4 shrink-0 text-[#a78bfa]" />
          <input
            ref={inputRef}
            type="search"
            autoFocus
            aria-label="Jump to view, VM, Pod, Subnet, IP, Volume, or Node"
            placeholder="Jump to VM, Pod, Subnet, IP, Volume, or Node..."
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setActiveIndex((i) =>
                  filtered.length === 0 ? 0 : (i + 1) % filtered.length
                );
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setActiveIndex((i) =>
                  filtered.length === 0
                    ? 0
                    : (i - 1 + filtered.length) % filtered.length
                );
              } else if (e.key === "Enter") {
                e.preventDefault();
                executeItem(filtered[activeIndex]);
              }
            }}
            className="mono-telemetry flex-1 bg-transparent text-[13px] text-[#fafafa] placeholder-[#71717a] focus:outline-none"
          />
          <kbd className="mono-telemetry rounded-[4px] border border-[#27272a] bg-[#09090b] px-1.5 py-0.5 text-[10px] text-[#71717a]">
            ESC
          </kbd>
        </div>

        <ul className="max-h-[340px] overflow-y-auto p-1.5">
          {filtered.length === 0 ? (
            <li className="px-3 py-6 text-center text-[12px] text-[#71717a]">
              No matching resources for "{query}".
            </li>
          ) : (
            filtered.map((item, idx) => {
              const selected = idx === activeIndex;
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => executeItem(item)}
                    className={`flex w-full items-center justify-between rounded-[4px] px-2.5 py-2 text-left text-[12px] ${
                      selected
                        ? "bg-[#1f1f23] text-[#fafafa]"
                        : "text-[#a1a1aa] hover:bg-[#1f1f23]"
                    }`}
                  >
                    <span className="flex items-center gap-2.5 truncate">
                      <span className="mono-telemetry w-14 shrink-0 rounded-[4px] border border-[#27272a] bg-[#09090b] py-0.5 text-center text-[10px] text-[#a78bfa]">
                        {item.category}
                      </span>
                      <span className="font-medium text-[#fafafa]">{item.label}</span>
                      <span className="mono-telemetry truncate text-[11px] text-[#71717a]">
                        {item.detail}
                      </span>
                    </span>
                    {selected ? (
                      <CornerDownLeft className="h-3.5 w-3.5 shrink-0 text-[#a78bfa]" />
                    ) : null}
                  </button>
                </li>
              );
            })
          )}
        </ul>
      </div>
    </dialog>
  );
}
