import { create as createStore } from "zustand";
import { Code, ConnectError } from "@connectrpc/connect";
import { useTransactionStore } from "./transactionStore";
import { ActivityStatus, type ActivityEvent } from "@ark/proto/ark/v1/activity_pb";
import {
  ActionType,
  type MutationReceipt,
  WatchEventType,
  WorkloadStatus,
} from "@ark/proto/ark/v1/common_pb";
import type { CatalogImage } from "@ark/proto/ark/v1/image_pb";
import type { Subnet, Vpc } from "@ark/proto/ark/v1/network_pb";
import type { Node } from "@ark/proto/ark/v1/node_pb";
import type { PluginManifest } from "@ark/proto/ark/v1/plugin_pb";
import type { NodeDisk, StorageBackend } from "@ark/proto/ark/v1/storage_admin_pb";
import type { StoragePool, Volume, VolumeSnapshot } from "@ark/proto/ark/v1/storage_pb";
import { type ConsoleKind, type Workload } from "@ark/proto/ark/v1/workload_pb";
import {
  activityClient,
  advanceAuthSession,
  clearAuthToken,
  getAuthSessionGeneration,
  getAuthToken,
  imageClient,
  networkClient,
  nodeClient,
  pluginClient,
  registerUnauthorizedHandler,
  storageAdminClient,
  storageClient,
  workloadClient,
} from "../api/client";

export type CoreNav = "workloads" | "images" | "networks" | "storage" | "nodes";
export type ActiveNav = CoreNav | `extension:${string}`;

export type SelectedResource =
  | { kind: "workload"; id: string }
  | { kind: "subnet"; id: string }
  | { kind: "volume"; id: string }
  | { kind: "node"; name: string };

export interface ConsoleSession {
  workloadId: string;
  workloadName: string;
  kind: ConsoleKind;
  wsPath: string;
  ticket: string;
  containerName: string;
  tenantId: string;
  sessionEpoch: number;
}

export interface ClusterState {
  tenants: string[];
  activeTenant: string;
  activeNav: ActiveNav;
  workloads: Workload[];
  images: CatalogImage[];
  vpcs: Vpc[];
  subnets: Subnet[];
  storagePools: StoragePool[];
  storageBackends: StorageBackend[];
  talosInClusterApiAvailable: boolean;
  storageBackendsLoaded: boolean;
  storageBackendsError: string | null;
  reconcilingDefaultPool: string | null;
  nodeDisks: NodeDisk[];
  nodeDisksLoaded: boolean;
  nodeDisksError: string | null;
  nodeDisksLastObservedAt: number | null;
  volumes: Volume[];
  snapshots: VolumeSnapshot[];
  nodes: Node[];
  singleNodeCluster: boolean;
  activities: ActivityEvent[];
  plugins: PluginManifest[];
  latestRevision: string;
  syncState: "synced" | "reconciling" | "degraded";
  loading: boolean;
  lastError: string | null;
  selectedResource: SelectedResource | null;
  consoleSession: ConsoleSession | null;
  auditModalOpen: boolean;
  quickJumperOpen: boolean;
  upgradeTargetNode: string | null;
  launchImagePresetId: string | null;
  createWorkloadOpen: boolean;
  createSubnetOpen: boolean;
  createVolumeOpen: boolean;
  authChecked: boolean;
  authRequired: boolean;
  sessionEpoch: number;
  authUser: string | null;
  authTokenPresent: boolean;
  setActiveTenant: (tenant: string) => void;
  setActiveNav: (nav: ActiveNav) => void;
  setSelectedResource: (res: SelectedResource | null) => void;
  setConsoleSession: (
    session: ConsoleSession | null,
    options?: { requireSelectedWorkloadId?: string }
  ) => void;
  setAuditModalOpen: (open: boolean) => void;
  setQuickJumperOpen: (open: boolean) => void;
  setUpgradeTargetNode: (nodeName: string | null) => void;
  setLaunchImagePresetId: (imageId: string | null) => void;
  upsertCatalogImage: (img: CatalogImage) => void;
  removeCatalogImage: (imageId: string) => void;
  upsertPlugin: (plugin: PluginManifest) => void;
  upsertStorageBackend: (backend: StorageBackend) => void;
  upsertStoragePool: (pool: StoragePool) => void;
  removeStoragePool: (poolName: string) => void;
  setReconcilingDefaultPool: (poolName: string | null) => void;
  upsertNodeDisk: (disk: NodeDisk) => void;
  setNodeDisksSnapshot: (
    disks: NodeDisk[],
    meta?: { talosInClusterApiAvailable?: boolean; singleNodeCluster?: boolean; nodeName?: string }
  ) => void;
  refreshNodeDisks: (nodeName?: string) => Promise<void>;
  refreshNetworks: () => Promise<void>;
  setCreateWorkloadOpen: (open: boolean) => void;
  setCreateSubnetOpen: (open: boolean) => void;
  setCreateVolumeOpen: (open: boolean) => void;
  setAuthChecked: (checked: boolean) => void;
  setAuthRequired: (required: boolean) => void;
  setAuthUser: (user: string | null) => void;
  setAuthTokenPresent: (present: boolean) => void;
  completeLogin: (username: string) => void;
  signOut: () => void;
  addSnapshot: (snapshot: VolumeSnapshot) => void;
  applyMutationReceipt: (receipt?: MutationReceipt, activity?: ActivityEvent, expectedTenant?: string) => void;
  refreshAll: () => Promise<void>;
  startStreams: () => () => void;
}

const INITIAL_TENANTS = ["prod-core", "staging-edge", "default"];

function sessionResetState(
  state: ClusterState,
  authFields: Pick<ClusterState, "authRequired" | "authUser" | "authTokenPresent">
) {
  return {
    sessionEpoch: state.sessionEpoch + 1,
    activeTenant: "prod-core",
    tenants: INITIAL_TENANTS,
    activeNav: "workloads" as ActiveNav,
    selectedResource: null,
    consoleSession: null,
    auditModalOpen: false,
    quickJumperOpen: false,
    upgradeTargetNode: null,
    launchImagePresetId: null,
    createWorkloadOpen: false,
    createSubnetOpen: false,
    createVolumeOpen: false,
    workloads: [],
    images: [],
    vpcs: [],
    subnets: [],
    storagePools: [],
    storageBackends: [],
    talosInClusterApiAvailable: false,
    storageBackendsLoaded: false,
    storageBackendsError: null,
    reconcilingDefaultPool: null,
    nodeDisks: [],
    nodeDisksLoaded: false,
    nodeDisksError: null,
    nodeDisksLastObservedAt: null,
    volumes: [],
    snapshots: [],
    nodes: [],
    activities: [],
    plugins: [],
    latestRevision: "000000",
    syncState: "synced" as const,
    loading: false,
    lastError: null,
    ...authFields,
  };
}

function sameNodeDisk(a: NodeDisk, b: NodeDisk): boolean {
  if (a.nodeName !== b.nodeName) return false;
  if (a.devPath && b.devPath) return a.devPath === b.devPath;
  return a.stableId !== "" && a.stableId === b.stableId;
}

function beginSessionBoundary() {
  refreshSeq += 1;
  nodeDiskRefreshSeq += 1;
  networkRefreshSeq += 1;
  useTransactionStore.getState().resetSession();
}

function deriveSyncState(
  workloads: Workload[],
  activities: ActivityEvent[],
  hadNetworkError: boolean
): "synced" | "reconciling" | "degraded" {
  if (hadNetworkError) return "degraded";
  if (
    workloads.some(
      (w) =>
        w.status === WorkloadStatus.DEGRADED || w.status === WorkloadStatus.REVERTING
    )
  ) {
    return "degraded";
  }
  if (
    workloads.some(
      (w) =>
        w.status === WorkloadStatus.RECONCILING ||
        w.status === WorkloadStatus.PROVISIONING ||
        w.status === WorkloadStatus.LIVE_MIGRATING
    ) ||
    activities.some((a) => a.status === ActivityStatus.RECONCILING)
  ) {
    return "reconciling";
  }
  return "synced";
}

function deriveLatestRevision(activities: ActivityEvent[], workloads: Workload[]): string {
  const fromActivity = activities.find((a) => a.revisionId)?.revisionId;
  if (fromActivity) return fromActivity;
const fromWorkload = workloads.find((w) => w.revision?.id)?.revision?.id;
  return fromWorkload ?? "000000";
}

let refreshSeq = 0;
let nodeDiskRefreshSeq = 0;
let networkRefreshSeq = 0;

export const useClusterStore = createStore<ClusterState>((set, get) => ({
  tenants: ["prod-core", "staging-edge", "default"],
  activeTenant: "prod-core",
  activeNav: "workloads",
  workloads: [],
  images: [],
  vpcs: [],
  subnets: [],
  storagePools: [],
  storageBackends: [],
  talosInClusterApiAvailable: false,
  storageBackendsLoaded: false,
  storageBackendsError: null,
  reconcilingDefaultPool: null,
  nodeDisks: [],
  nodeDisksLoaded: false,
  nodeDisksError: null,
  nodeDisksLastObservedAt: null,
  volumes: [],
  snapshots: [],
  nodes: [],
  singleNodeCluster: false,
  activities: [],
  plugins: [],
  latestRevision: "000000",
  syncState: "synced",
  loading: false,
  lastError: null,
  selectedResource: null,
  consoleSession: null,
  auditModalOpen: false,
  quickJumperOpen: false,
  upgradeTargetNode: null,
  launchImagePresetId: null,
  createWorkloadOpen: false,
  createSubnetOpen: false,
  createVolumeOpen: false,
  authChecked: false,
  authRequired: false,
  sessionEpoch: 0,
  authUser: null,
  authTokenPresent: Boolean(getAuthToken()),

  setActiveTenant: (tenant) => {
    refreshSeq += 1;
    networkRefreshSeq += 1;
    set({
      activeTenant: tenant,
      workloads: [],
      vpcs: [],
      subnets: [],
      volumes: [],
      activities: [],
      latestRevision: "000000",
      selectedResource: null,
      consoleSession: null,
      loading: !get().authRequired,
      lastError: null,
    });
    if (!get().authRequired) {
      void get().refreshAll();
    }
  },

  setActiveNav: (nav) => set({ activeNav: nav }),
  setSelectedResource: (res) => set({ selectedResource: res }),
  setConsoleSession: (session, options) =>
    set((state) => {
      if (session === null) {
        return { consoleSession: null };
      }
      if (
        state.authRequired ||
        session.sessionEpoch !== state.sessionEpoch ||
        session.tenantId !== state.activeTenant
      ) {
        return state;
      }
      if (
        options?.requireSelectedWorkloadId &&
        (state.selectedResource?.kind !== "workload" ||
          state.selectedResource.id !== options.requireSelectedWorkloadId)
      ) {
        return state;
      }
      return { consoleSession: session };
    }),
  setAuditModalOpen: (open) => set({ auditModalOpen: open }),
  setQuickJumperOpen: (open) => set({ quickJumperOpen: open }),
  setUpgradeTargetNode: (nodeName) => set({ upgradeTargetNode: nodeName }),
  setLaunchImagePresetId: (imageId) => set({ launchImagePresetId: imageId }),
  upsertCatalogImage: (img) =>
    set((state) => {
      const exists = state.images.some((cur) => cur.id === img.id);
      return {
        images: exists
          ? state.images.map((cur) => (cur.id === img.id ? img : cur))
          : [img, ...state.images],
      };
    }),
  removeCatalogImage: (imageId) =>
    set((state) => ({
      images: state.images.filter((cur) => cur.id !== imageId),
    })),
  upsertPlugin: (plugin) =>
    set((state) => {
      const exists = state.plugins.some((cur) => cur.id === plugin.id);
      const next = exists
        ? state.plugins.map((cur) => (cur.id === plugin.id ? plugin : cur))
        : [...state.plugins, plugin];
      next.sort((a, b) => a.id.localeCompare(b.id));
      return { plugins: next };
    }),
  upsertStorageBackend: (backend) =>
    set((state) => {
      const exists = state.storageBackends.some((cur) => cur.id === backend.id);
      return {
        storageBackends: exists
          ? state.storageBackends.map((cur) => (cur.id === backend.id ? backend : cur))
          : [...state.storageBackends, backend],
        storageBackendsLoaded: true,
        storageBackendsError: null,
      };
    }),
  upsertStoragePool: (pool) =>
    set((state) => {
      const exists = state.storagePools.some((cur) => cur.name === pool.name);
      const nextPools = exists
        ? state.storagePools.map((cur) => (cur.name === pool.name ? pool : cur))
        : [...state.storagePools, pool];
      return {
        storagePools: nextPools,
        reconcilingDefaultPool:
          pool.defaultPool && state.reconcilingDefaultPool === pool.name
            ? null
            : state.reconcilingDefaultPool,
      };
    }),
  removeStoragePool: (poolName) =>
    set((state) => ({
      storagePools: state.storagePools.filter((cur) => cur.name !== poolName),
      reconcilingDefaultPool:
        state.reconcilingDefaultPool === poolName ? null : state.reconcilingDefaultPool,
    })),
  setReconcilingDefaultPool: (poolName) => set({ reconcilingDefaultPool: poolName }),
  upsertNodeDisk: (disk) =>
    set((state) => {
      const exists = state.nodeDisks.some((cur) => sameNodeDisk(cur, disk));
      return {
        nodeDisks: exists
          ? state.nodeDisks.map((cur) => (sameNodeDisk(cur, disk) ? disk : cur))
          : [...state.nodeDisks, disk],
        nodeDisksLoaded: true,
        nodeDisksError: null,
        nodeDisksLastObservedAt: Date.now(),
      };
    }),
  setNodeDisksSnapshot: (disks, meta) =>
    set((state) => {
      const targetNode = meta?.nodeName?.trim() ?? "";
      const nextDisks = targetNode
        ? [...state.nodeDisks.filter((d) => d.nodeName !== targetNode), ...disks]
        : disks;
      return {
        nodeDisks: nextDisks,
        nodeDisksLoaded: true,
        nodeDisksError: null,
        nodeDisksLastObservedAt: Date.now(),
        talosInClusterApiAvailable:
          meta?.talosInClusterApiAvailable ?? state.talosInClusterApiAvailable,
        singleNodeCluster: meta?.singleNodeCluster ?? state.singleNodeCluster,
      };
    }),
  refreshNodeDisks: async (nodeName) => {
    if (get().authRequired) return;
    const reqSeq = ++nodeDiskRefreshSeq;
    const startEpoch = get().sessionEpoch;
    const targetNode = nodeName?.trim() ?? "";
    try {
      const res = await storageAdminClient.listNodeDisks({ nodeName: targetNode });
      if (
        reqSeq !== nodeDiskRefreshSeq ||
        get().sessionEpoch !== startEpoch ||
        get().authRequired
      ) {
        return;
      }
      get().setNodeDisksSnapshot(res.disks, {
        talosInClusterApiAvailable: res.talosInClusterApiAvailable,
        singleNodeCluster: res.singleNodeCluster,
        nodeName: targetNode || undefined,
      });
    } catch (err) {
      if (
        reqSeq !== nodeDiskRefreshSeq ||
        get().sessionEpoch !== startEpoch ||
        get().authRequired
      ) {
        return;
      }
      if (err instanceof ConnectError && err.code === Code.Unimplemented) {
        set({
          nodeDisksLoaded: false,
          nodeDisksError: "Storage admin API unavailable on current control plane.",
        });
      } else {
        set({
          nodeDisksError: "Failed to load node disks.",
        });
      }
    }
  },
  refreshNetworks: async () => {
    if (get().authRequired) return;
    const reqSeq = ++networkRefreshSeq;
    const tenantId = get().activeTenant;
    const startEpoch = get().sessionEpoch;
    const [vpcsRes, subnetsRes] = await Promise.allSettled([
      networkClient.listVpcs({ tenantId }),
      networkClient.listSubnets({ tenantId, vpcId: "" }),
    ]);
    if (
      reqSeq !== networkRefreshSeq ||
      get().activeTenant !== tenantId ||
      get().sessionEpoch !== startEpoch ||
      get().authRequired
    ) {
      return;
    }
    const updates: Partial<ClusterState> = {};
    if (vpcsRes.status === "fulfilled") {
      updates.vpcs = vpcsRes.value.vpcs;
    }
    if (subnetsRes.status === "fulfilled") {
      updates.subnets = subnetsRes.value.subnets;
    }
    if (Object.keys(updates).length > 0) {
      set(updates);
    }
  },
  setCreateWorkloadOpen: (open) => set({ createWorkloadOpen: open }),
  setCreateSubnetOpen: (open) => set({ createSubnetOpen: open }),
  setCreateVolumeOpen: (open) => set({ createVolumeOpen: open }),
  setAuthChecked: (checked) => set({ authChecked: checked }),
  setAuthRequired: (required) => set({ authRequired: required }),
  setAuthUser: (user) => set({ authUser: user }),
  setAuthTokenPresent: (present) => set({ authTokenPresent: present }),
  completeLogin: (username) => {
    advanceAuthSession();
    beginSessionBoundary();
    set((state) =>
      sessionResetState(state, {
        authUser: username,
        authTokenPresent: true,
        authRequired: false,
      })
    );
  },
  signOut: () => {
    clearAuthToken();
    advanceAuthSession();
    beginSessionBoundary();
    set((state) =>
      sessionResetState(state, {
        authRequired: true,
        authUser: null,
        authTokenPresent: false,
      })
    );
  },

  addSnapshot: (snapshot) =>
    set((state) => ({
      snapshots: [snapshot, ...state.snapshots],
    })),

  applyMutationReceipt: (receipt, activity, expectedTenant) =>
    set((state) => {
      if (
        state.authRequired ||
        (expectedTenant && state.activeTenant !== expectedTenant) ||
        (activity?.tenantId && activity.tenantId !== state.activeTenant)
      ) {
        return state;
      }
      const nextActivities = activity
        ? [activity, ...state.activities.filter((a) => a.id !== activity.id)]
        : state.activities;
      const nextRev = receipt?.revision?.id || activity?.revisionId || state.latestRevision;
      return {
        activities: nextActivities,
        latestRevision: nextRev,
        syncState: deriveSyncState(state.workloads, nextActivities, false),
      };
    }),

  refreshAll: async () => {
    const reqSeq = ++refreshSeq;
    const diskSeq = nodeDiskRefreshSeq;
    const netSeq = networkRefreshSeq;
    const tenantId = get().activeTenant;
    const startEpoch = get().sessionEpoch;
    if (get().authRequired) return;
    set({ loading: true });

    const [
      workloadsRes,
      imagesRes,
      vpcsRes,
      subnetsRes,
      poolsRes,
      backendsRes,
      nodeDisksRes,
      volumesRes,
      nodesRes,
      activitiesRes,
      pluginsRes,
    ] = await Promise.allSettled([
      workloadClient.listWorkloads({ tenantId, kindFilter: 0, query: "" }),
      imageClient.listImages({ statusFilter: 0, formatFilter: 0, query: "" }),
      networkClient.listVpcs({ tenantId }),
      networkClient.listSubnets({ tenantId, vpcId: "" }),
      storageClient.listStoragePools({}),
      storageAdminClient.listStorageBackends({}),
      storageAdminClient.listNodeDisks({ nodeName: "" }),
      storageClient.listVolumes({ tenantId }),
      nodeClient.listNodes({}),
      activityClient.listActivities({
        tenantId,
        query: "",
        actionFilter: ActionType.UNSPECIFIED,
        limit: 50,
      }),
      pluginClient.listPlugins({}),
    ]);

    const workloads =
      workloadsRes.status === "fulfilled" ? workloadsRes.value.workloads : get().workloads;
    const images =
      imagesRes.status === "fulfilled" ? imagesRes.value.images : get().images;
    const vpcs =
      netSeq === networkRefreshSeq && vpcsRes.status === "fulfilled"
        ? vpcsRes.value.vpcs
        : get().vpcs;
    const subnets =
      netSeq === networkRefreshSeq && subnetsRes.status === "fulfilled"
        ? subnetsRes.value.subnets
        : get().subnets;
    let storagePools =
      poolsRes.status === "fulfilled" ? poolsRes.value.pools : get().storagePools;
    let storageBackends = get().storageBackends;
    let talosInClusterApiAvailable = get().talosInClusterApiAvailable;
    let storageBackendsLoaded = get().storageBackendsLoaded;
    let storageBackendsError: string | null = null;
    if (backendsRes.status === "fulfilled") {
      storageBackends = backendsRes.value.backends;
      talosInClusterApiAvailable = backendsRes.value.talosInClusterApiAvailable;
      storageBackendsLoaded = true;
      storageBackendsError = null;
      if (backendsRes.value.pools.length > 0) {
        storagePools = backendsRes.value.pools;
      }
    } else if (
      backendsRes.reason instanceof ConnectError &&
      backendsRes.reason.code === Code.Unimplemented
    ) {
      storageBackendsLoaded = false;
      storageBackendsError = "Storage admin API unavailable on current control plane";
    } else {
      storageBackendsError = "Failed to load storage backends";
    }
    let nodeDisks = get().nodeDisks;
    let nodeDisksLoaded = get().nodeDisksLoaded;
    let nodeDisksError = get().nodeDisksError;
    let nodeDisksLastObservedAt = get().nodeDisksLastObservedAt;
    if (diskSeq === nodeDiskRefreshSeq) {
      if (nodeDisksRes.status === "fulfilled") {
        nodeDisks = nodeDisksRes.value.disks;
        nodeDisksLoaded = true;
        nodeDisksError = null;
        nodeDisksLastObservedAt = Date.now();
        if (backendsRes.status !== "fulfilled") {
          talosInClusterApiAvailable = nodeDisksRes.value.talosInClusterApiAvailable;
        }
      } else if (
        nodeDisksRes.reason instanceof ConnectError &&
        nodeDisksRes.reason.code === Code.Unimplemented
      ) {
        nodeDisksLoaded = false;
        nodeDisksError = "Storage admin API unavailable on current control plane.";
      } else {
        nodeDisksError = "Failed to load node disks.";
      }
    }
    const volumes =
      volumesRes.status === "fulfilled" ? volumesRes.value.volumes : get().volumes;
    const nodes = nodesRes.status === "fulfilled" ? nodesRes.value.nodes : get().nodes;
    const singleNodeCluster =
      nodesRes.status === "fulfilled"
        ? nodesRes.value.singleNodeCluster
        : backendsRes.status === "fulfilled"
          ? backendsRes.value.singleNodeCluster
          : nodeDisksRes.status === "fulfilled"
            ? nodeDisksRes.value.singleNodeCluster
            : get().singleNodeCluster;
    const activities =
      activitiesRes.status === "fulfilled"
        ? activitiesRes.value.events
        : get().activities;
    const plugins =
      pluginsRes.status === "fulfilled" ? pluginsRes.value.plugins : get().plugins;
    const curReconciling = get().reconcilingDefaultPool;
    const reconcilingTarget = curReconciling
      ? storagePools.find((p) => p.name === curReconciling)
      : undefined;
    const reconcilingDefaultPool =
      curReconciling && (!reconcilingTarget || reconcilingTarget.defaultPool)
        ? null
        : curReconciling;

    const results = [
      workloadsRes,
      vpcsRes,
      subnetsRes,
      poolsRes,
      volumesRes,
      nodesRes,
      activitiesRes,
      pluginsRes,
    ];
    const failed = results.filter((r) => r.status === "rejected");
    const allFailed = failed.length === results.length;
    const errorMsg =
      failed.length > 0 && failed[0].status === "rejected"
        ? failed[0].reason instanceof Error
          ? failed[0].reason.message
          : "Control plane unreachable"
        : null;

    if (
      reqSeq !== refreshSeq ||
      get().activeTenant !== tenantId ||
      get().sessionEpoch !== startEpoch ||
      get().authRequired
    ) {
      return;
    }

    set({
      workloads,
      images,
      vpcs,
      subnets,
      storagePools,
      storageBackends,
      talosInClusterApiAvailable,
      storageBackendsLoaded,
      storageBackendsError,
      reconcilingDefaultPool,
      nodeDisks,
      nodeDisksLoaded,
      nodeDisksError,
      nodeDisksLastObservedAt,
      volumes,
      nodes,
      singleNodeCluster,
      activities,
      plugins,
      latestRevision: deriveLatestRevision(activities, workloads),
      syncState: deriveSyncState(workloads, activities, allFailed),
      loading: false,
      lastError: errorMsg,
    });
  },

  startStreams: () => {
    const controller = new AbortController();

    const runWorkloadStream = async () => {
      while (!controller.signal.aborted) {
        if (get().authRequired) {
          await new Promise((resolve) => setTimeout(resolve, 3000));
          continue;
        }
        const tenantId = get().activeTenant;
        const startEpoch = get().sessionEpoch;
        try {
          for await (const msg of workloadClient.watchWorkloads(
            { tenantId },
            { signal: controller.signal }
          )) {
            if (
              controller.signal.aborted ||
              get().activeTenant !== tenantId ||
              get().sessionEpoch !== startEpoch ||
              get().authRequired
            ) {
              break;
            }
            set((state) => {
              if (
                state.activeTenant !== tenantId ||
                state.sessionEpoch !== startEpoch ||
                state.authRequired
              ) {
                return state;
              }
              let next = state.workloads;
              if (msg.eventType === WatchEventType.SNAPSHOT && msg.workload) {
                const exists = state.workloads.some((w) => w.id === msg.workload?.id);
                next = exists
                  ? state.workloads.map((w) =>
                      w.id === msg.workload?.id ? msg.workload : w
                    )
                  : [...state.workloads, msg.workload];
              } else if (msg.eventType === WatchEventType.UPSERT && msg.workload) {
                const exists = state.workloads.some((w) => w.id === msg.workload?.id);
                next = exists
                  ? state.workloads.map((w) =>
                      w.id === msg.workload?.id ? msg.workload : w
                    )
                  : [msg.workload, ...state.workloads];
              } else if (msg.eventType === WatchEventType.DELETE && msg.deletedId) {
                next = state.workloads.filter((w) => w.id !== msg.deletedId);
              }
              return {
                workloads: next,
                syncState: deriveSyncState(next, state.activities, false),
              };
            });
          }
        } catch {
          if (controller.signal.aborted) break;
        }
        await new Promise((resolve) => setTimeout(resolve, 3000));
      }
    };

    const runActivityStream = async () => {
      while (!controller.signal.aborted) {
        if (get().authRequired) {
          await new Promise((resolve) => setTimeout(resolve, 3000));
          continue;
        }
        const tenantId = get().activeTenant;
        const startEpoch = get().sessionEpoch;
        try {
          for await (const msg of activityClient.watchActivities(
            { tenantId },
            { signal: controller.signal }
          )) {
            if (
              controller.signal.aborted ||
              get().activeTenant !== tenantId ||
              get().sessionEpoch !== startEpoch ||
              get().authRequired ||
              !msg.event
            ) {
              break;
            }
            const event = msg.event;
            set((state) => {
              if (
                state.activeTenant !== tenantId ||
                state.sessionEpoch !== startEpoch ||
                state.authRequired
              ) {
                return state;
              }
              const exists = state.activities.some((a) => a.id === event.id);
              const nextActivities = exists
                ? state.activities.map((a) => (a.id === event.id ? event : a))
                : [event, ...state.activities];
              return {
                activities: nextActivities,
                latestRevision: event.revisionId || state.latestRevision,
                syncState: deriveSyncState(state.workloads, nextActivities, false),
              };
            });
          }
        } catch {
          if (controller.signal.aborted) break;
        }
        await new Promise((resolve) => setTimeout(resolve, 3000));
      }
    };

    const runImageStream = async () => {
      while (!controller.signal.aborted) {
        if (get().authRequired) {
          await new Promise((resolve) => setTimeout(resolve, 3000));
          continue;
        }
        const startEpoch = get().sessionEpoch;
        try {
          let pendingSnapshot: CatalogImage[] | null = [];
          const flushPendingSnapshot = () => {
            if (pendingSnapshot === null) {
              return;
            }
            const nextSnapshot = pendingSnapshot;
            pendingSnapshot = null;
            set((state) => {
              if (state.sessionEpoch !== startEpoch || state.authRequired) {
                return state;
              }
              return { images: nextSnapshot };
            });
          };
          for await (const msg of imageClient.watchImages(
            {},
            { signal: controller.signal }
          )) {
            if (
              controller.signal.aborted ||
              get().sessionEpoch !== startEpoch ||
              get().authRequired
            ) {
              break;
            }
            if (msg.eventType === WatchEventType.SNAPSHOT) {
              if (msg.image) {
                const incoming = msg.image;
                if (pendingSnapshot === null) {
                  pendingSnapshot = [];
                }
                const idx = pendingSnapshot.findIndex((i) => i.id === incoming.id);
                if (idx >= 0) {
                  pendingSnapshot[idx] = incoming;
                } else {
                  pendingSnapshot.push(incoming);
                }
              } else if (!msg.deletedId) {
                flushPendingSnapshot();
              }
              continue;
            }
            if (pendingSnapshot !== null) {
              flushPendingSnapshot();
            }
            set((state) => {
              if (state.sessionEpoch !== startEpoch || state.authRequired) {
                return state;
              }
              let next = state.images;
              if (msg.eventType === WatchEventType.UPSERT && msg.image) {
                const exists = state.images.some((i) => i.id === msg.image?.id);
                next = exists
                  ? state.images.map((i) => (i.id === msg.image?.id ? msg.image : i))
                  : [msg.image, ...state.images];
              } else if (msg.eventType === WatchEventType.DELETE && msg.deletedId) {
                next = state.images.filter((i) => i.id !== msg.deletedId);
              }
              return { images: next };
            });
          }
          if (
            !controller.signal.aborted &&
            get().sessionEpoch === startEpoch &&
            !get().authRequired &&
            pendingSnapshot !== null &&
            pendingSnapshot.length > 0
          ) {
            flushPendingSnapshot();
          }
        } catch {
          if (controller.signal.aborted) break;
        }
        await new Promise((resolve) => setTimeout(resolve, 3000));
      }
    };

    const runStorageBackendStream = async () => {
      while (!controller.signal.aborted) {
        if (get().authRequired) {
          await new Promise((resolve) => setTimeout(resolve, 3000));
          continue;
        }
        const startEpoch = get().sessionEpoch;
        try {
          let pendingBackends: StorageBackend[] | null = null;
          let pendingPools: StoragePool[] | null = null;
          let sawSnapshotFrame = false;
          const flushPendingSnapshot = (replaceEmpty: boolean) => {
            if (pendingBackends === null && pendingPools === null) {
              return;
            }
            const nextBackends = pendingBackends ?? [];
            const nextPools = pendingPools ?? [];
            pendingBackends = null;
            pendingPools = null;
            set((state) => {
              if (state.sessionEpoch !== startEpoch || state.authRequired) {
                return state;
              }
              const updates: Partial<ClusterState> = {
                storageBackendsLoaded: true,
                storageBackendsError: null,
              };
              if (nextBackends.length > 0 || replaceEmpty) {
                updates.storageBackends = nextBackends;
              }
              if (nextPools.length > 0 || replaceEmpty) {
                updates.storagePools = nextPools;
                if (state.reconcilingDefaultPool) {
                  const targetPool = nextPools.find(
                    (p) => p.name === state.reconcilingDefaultPool
                  );
                  if (!targetPool || targetPool.defaultPool) {
                    updates.reconcilingDefaultPool = null;
                  }
                }
              }
              return updates;
            });
          };
          for await (const msg of storageAdminClient.watchStorageBackends(
            {},
            { signal: controller.signal }
          )) {
            if (
              controller.signal.aborted ||
              get().sessionEpoch !== startEpoch ||
              get().authRequired
            ) {
              break;
            }
            if (msg.eventType === WatchEventType.SNAPSHOT) {
              sawSnapshotFrame = true;
              if (pendingBackends === null) {
                pendingBackends = [];
              }
              if (pendingPools === null) {
                pendingPools = [];
              }
              if (!msg.backend && !msg.pool && !msg.deletedPoolName) {
                flushPendingSnapshot(true);
                continue;
              }
              if (msg.backend) {
                const idx = pendingBackends.findIndex((b) => b.id === msg.backend?.id);
                if (idx >= 0) {
                  pendingBackends[idx] = msg.backend;
                } else {
                  pendingBackends.push(msg.backend);
                }
              }
              if (msg.pool) {
                const idx = pendingPools.findIndex((p) => p.name === msg.pool?.name);
                if (idx >= 0) {
                  pendingPools[idx] = msg.pool;
                } else {
                  pendingPools.push(msg.pool);
                }
              }
              continue;
            }
            if (pendingBackends !== null || pendingPools !== null) {
              flushPendingSnapshot(sawSnapshotFrame);
            }
            set((state) => {
              if (state.sessionEpoch !== startEpoch || state.authRequired) {
                return state;
              }
              let nextBackends = state.storageBackends;
              let nextPools = state.storagePools;
              let nextReconciling = state.reconcilingDefaultPool;
              if (msg.eventType === WatchEventType.UPSERT) {
                if (msg.backend) {
                  const incomingBackend = msg.backend;
                  const exists = nextBackends.some((b) => b.id === incomingBackend.id);
                  nextBackends = exists
                    ? nextBackends.map((b) =>
                        b.id === incomingBackend.id ? incomingBackend : b
                      )
                    : [...nextBackends, incomingBackend];
                }
                if (msg.pool) {
                  const incomingPool = msg.pool;
                  const exists = nextPools.some((p) => p.name === incomingPool.name);
                  nextPools = exists
                    ? nextPools.map((p) =>
                        p.name === incomingPool.name ? incomingPool : p
                      )
                    : [...nextPools, incomingPool];
                  if (incomingPool.defaultPool && nextReconciling === incomingPool.name) {
                    nextReconciling = null;
                  }
                }
              } else if (msg.eventType === WatchEventType.DELETE && msg.deletedPoolName) {
                nextPools = nextPools.filter((p) => p.name !== msg.deletedPoolName);
                if (nextReconciling === msg.deletedPoolName) {
                  nextReconciling = null;
                }
              }
              return {
                storageBackends: nextBackends,
                storagePools: nextPools,
                reconcilingDefaultPool: nextReconciling,
                storageBackendsLoaded: true,
                storageBackendsError: null,
              };
            });
          }
        } catch {
          if (controller.signal.aborted) break;
        }
        await new Promise((resolve) => setTimeout(resolve, 3000));
      }
    };

    const runNodeDiskStream = async () => {
      while (!controller.signal.aborted) {
        if (get().authRequired) {
          await new Promise((resolve) => setTimeout(resolve, 3000));
          continue;
        }
        const startEpoch = get().sessionEpoch;
        try {
          let pendingDisks: NodeDisk[] | null = null;
          let sawSnapshotFrame = false;
          const flushPendingSnapshot = (replaceEmpty: boolean) => {
            if (pendingDisks === null) {
              return;
            }
            const nextDisks = pendingDisks;
            pendingDisks = null;
            set((state) => {
              if (state.sessionEpoch !== startEpoch || state.authRequired) {
                return state;
              }
              const updates: Partial<ClusterState> = {
                nodeDisksLoaded: true,
                nodeDisksError: null,
                nodeDisksLastObservedAt: Date.now(),
              };
              if (nextDisks.length > 0 || replaceEmpty) {
                updates.nodeDisks = nextDisks;
              }
              return updates;
            });
          };
          for await (const msg of storageAdminClient.watchNodeDisks(
            { nodeName: "" },
            { signal: controller.signal }
          )) {
            if (
              controller.signal.aborted ||
              get().sessionEpoch !== startEpoch ||
              get().authRequired
            ) {
              break;
            }
            if (msg.eventType === WatchEventType.SNAPSHOT) {
              sawSnapshotFrame = true;
              if (pendingDisks === null) {
                pendingDisks = [];
              }
              if (!msg.disk && !msg.stableId) {
                flushPendingSnapshot(true);
                continue;
              }
              if (msg.disk) {
                pendingDisks.push(msg.disk);
              }
              continue;
            }
            if (pendingDisks !== null) {
              flushPendingSnapshot(sawSnapshotFrame);
            }
            set((state) => {
              if (state.sessionEpoch !== startEpoch || state.authRequired) {
                return state;
              }
              let nextDisks = state.nodeDisks;
              if (msg.eventType === WatchEventType.UPSERT && msg.disk) {
                const incoming = msg.disk;
                const exists = nextDisks.some((d) => sameNodeDisk(d, incoming));
                nextDisks = exists
                  ? nextDisks.map((d) => (sameNodeDisk(d, incoming) ? incoming : d))
                  : [...nextDisks, incoming];
              } else if (msg.eventType === WatchEventType.DELETE && msg.nodeName && msg.stableId) {
                nextDisks = nextDisks.filter(
                  (d) =>
                    !(
                      d.nodeName === msg.nodeName &&
                      (d.stableId === msg.stableId || d.devPath === msg.stableId)
                    )
                );
              }
              return {
                nodeDisks: nextDisks,
                nodeDisksLoaded: true,
                nodeDisksError: null,
                nodeDisksLastObservedAt: Date.now(),
              };
            });
          }
        } catch {
          if (controller.signal.aborted) break;
        }
        await new Promise((resolve) => setTimeout(resolve, 3000));
      }
    };

    const runPluginStream = async () => {
      while (!controller.signal.aborted) {
        if (get().authRequired) {
          await new Promise((resolve) => setTimeout(resolve, 3000));
          continue;
        }
        const startEpoch = get().sessionEpoch;
        try {
          let pendingPlugins: PluginManifest[] | null = null;
          const flushPlugins = () => {
            if (pendingPlugins === null) return;
            const next = [...pendingPlugins].sort((a, b) => a.id.localeCompare(b.id));
            pendingPlugins = null;
            set((state) => {
              if (state.sessionEpoch !== startEpoch || state.authRequired) return state;
              return { plugins: next };
            });
          };
          for await (const msg of pluginClient.watchPlugins({}, { signal: controller.signal })) {
            if (
              controller.signal.aborted ||
              get().sessionEpoch !== startEpoch ||
              get().authRequired
            ) {
              break;
            }
            if (msg.eventType === WatchEventType.SNAPSHOT) {
              if (pendingPlugins === null) pendingPlugins = [];
              if (msg.plugin) pendingPlugins.push(msg.plugin);
              continue;
            }
            if (pendingPlugins !== null) flushPlugins();
            if (msg.plugin) {
              const incoming = msg.plugin;
              set((state) => {
                if (state.sessionEpoch !== startEpoch || state.authRequired) return state;
                const exists = state.plugins.some((p) => p.id === incoming.id);
                const next = exists
                  ? state.plugins.map((p) => (p.id === incoming.id ? incoming : p))
                  : [...state.plugins, incoming];
                next.sort((a, b) => a.id.localeCompare(b.id));
                return { plugins: next };
              });
            }
          }
          if (pendingPlugins !== null) flushPlugins();
        } catch {
          if (controller.signal.aborted) break;
        }
        await new Promise((resolve) => setTimeout(resolve, 3000));
      }
    };

    const runTopologyStream = async () => {
      while (!controller.signal.aborted) {
        if (get().authRequired) {
          await new Promise((resolve) => setTimeout(resolve, 3000));
          continue;
        }
        const tenantId = get().activeTenant;
        const startEpoch = get().sessionEpoch;
        let seenInitial = false;
        let pending = false;
        let refreshing = false;
        const triggerRefresh = () => {
          if (refreshing) {
            pending = true;
            return;
          }
          refreshing = true;
          void (async () => {
            try {
              do {
                pending = false;
                if (
                  controller.signal.aborted ||
                  get().activeTenant !== tenantId ||
                  get().sessionEpoch !== startEpoch ||
                  get().authRequired
                ) {
                  break;
                }
                await get().refreshNetworks();
              } while (pending);
            } finally {
              refreshing = false;
            }
          })();
        };
        try {
          for await (const _msg of networkClient.watchTopology(
            { tenantId, vpcId: "" },
            { signal: controller.signal }
          )) {
            if (
              controller.signal.aborted ||
              get().activeTenant !== tenantId ||
              get().sessionEpoch !== startEpoch ||
              get().authRequired
            ) {
              break;
            }
            if (!seenInitial) {
              seenInitial = true;
              continue;
            }
            triggerRefresh();
          }
        } catch {
          if (controller.signal.aborted) break;
        }
        await new Promise((resolve) => setTimeout(resolve, 3000));
      }
    };

    void runWorkloadStream();
    void runTopologyStream();
    void runImageStream();
    void runStorageBackendStream();
    void runNodeDiskStream();
    void runActivityStream();
    void runPluginStream();

    return () => {
      controller.abort();
    };
  },
}));

registerUnauthorizedHandler((failedGen) => {
  if (failedGen !== getAuthSessionGeneration()) {
    return;
  }
  clearAuthToken();
  advanceAuthSession();
  beginSessionBoundary();
  useClusterStore.setState((state) =>
    sessionResetState(state, {
      authRequired: true,
      authUser: null,
      authTokenPresent: false,
    })
  );
});
