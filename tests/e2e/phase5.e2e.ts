import { type Browser, beforeEach, describe, test } from "@e2e-dev/web";
import { expect } from "e2e";

function encodeConnectFrame(payload: unknown): Uint8Array {
  const json = Buffer.from(JSON.stringify(payload), "utf-8");
  const header = Buffer.alloc(5);
  header.writeUInt8(0, 0);
  header.writeUInt32BE(json.length, 1);
  return Buffer.concat([header, json]);
}

function encodeConnectEndFrame(): Uint8Array {
  const json = Buffer.from("{}", "utf-8");
  const header = Buffer.alloc(5);
  header.writeUInt8(2, 0);
  header.writeUInt32BE(json.length, 1);
  return Buffer.concat([header, json]);
}

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "*",
};

interface Phase5MockState {
  headRev: string;
  headRevByTenant: Record<string, string>;
  workloads: Array<Record<string, unknown>>;
  images: Array<Record<string, unknown>>;
  vpcs: Array<Record<string, unknown>>;
  subnets: Array<Record<string, unknown>>;
  volumes: Array<Record<string, unknown>>;
  storagePools: Array<Record<string, unknown>>;
  storageBackends: Array<Record<string, unknown>>;
  talosInClusterApiAvailable: boolean;
  singleNodeCluster: boolean;
  keepDefaultPoolReconciling: boolean;
  delayNextStorageAdminMs: number;
  failNextStorageAdminMessage: string;
  setBackendEnabledCalls: Array<Record<string, unknown>>;
  createStoragePoolCalls: Array<Record<string, unknown>>;
  updateStoragePoolCalls: Array<Record<string, unknown>>;
  deleteStoragePoolCalls: Array<Record<string, unknown>>;
  setDefaultStoragePoolCalls: Array<Record<string, unknown>>;
  watchStorageBackendsScriptQueue: Array<{
    frames: Array<Record<string, unknown>>;
    beforeFulfill?: () => Promise<void>;
    mutateState?: () => void;
  }>;
  nodeDisks: Array<Record<string, unknown>>;
  listNodeDisksCalls: Array<Record<string, unknown>>;
  listNodeDisksMutateQueue: Array<() => void>;
  listNodeDisksBeforeFulfillQueue: Array<() => Promise<void>>;
  provisionNodeDiskCalls: Array<Record<string, unknown>>;
  provisionNodeDiskBeforeFulfillQueue: Array<() => Promise<void>>;
  failNextProvisionDiskMessage: string;
  failProvisionDiskOnDevPath: string;
  watchNodeDisksScriptQueue: Array<{
    frames: Array<Record<string, unknown>>;
    beforeFulfill?: () => Promise<void>;
    mutateState?: () => void;
  }>;
  activities: Array<Record<string, unknown>>;
  lastCommitPayload: Record<string, unknown> | null;
  lastValidatePayload: Record<string, unknown> | null;
  lastRewirePayload: Record<string, unknown> | null;
  uploadChunks: Array<Record<string, unknown>>;
  abortedUploads: string[];
  createWorkloadCalls: Array<Record<string, unknown>>;
  delayNextInitUploadMs: number;
  failNextInitUploadMessage: string;
  nextUploadImageSeq: number;
  initStartedCount: number;
  abortReturnsStaleMessage: string;
  delayNextUploadChunkMs: number;
  delayNextAbortUploadMs: number;
  failNextAbortUploadMessage: string;
  failNextUrlImportMessage: string;
  delayNextCreateWorkloadMs: number;
  failNextCreateWorkloadMessage: string;
  watchImagesScriptQueue: Array<{
    frames: Array<Record<string, unknown>>;
    clearImagesOnServe?: boolean;
  }>;
  validateCalls: number;
  commitCalls: number;
  delayRev002Ms: number;
  delayNextCommitMs: number;
  delayNextValidateMs: number;
  failNextValidateMessage: string;
  requireAuth: boolean;
  preLoginRpcUrls: string[];
  delayCompileMsByPrompt: Record<string, number>;
  compileCalls: string[];
  delayGetTopologyMsByTenant: Record<string, number>;
  delayRewireMsByTenant: Record<string, number>;
  delayRefreshMsByTenant: Record<string, number>;
  delayExecuteRestoreMsByTenant: Record<string, number>;
  rewireCalls: Array<Record<string, unknown>>;
  simulateCherryPickUnimplemented: boolean;
  failNextCommitMessage: string;
  failNextStagedRewire: boolean;
  forceUnauthorizedNextRpc: boolean;
  delayNextConsoleTicketMs: number;
  failNextConsoleTicket401: boolean;
  consoleTicketValue: string;
  rpcAuthTokens: Array<{ url: string; token: string }>;
  planUpgradeCalls: Array<Record<string, unknown>>;
  startUpgradeCalls: Array<Record<string, unknown>>;
  delayWatchTopologyMsByTenant: Record<string, number>;
  watchTopologyScriptQueue: Array<{
    frames: Array<{ mutateState?: () => void }>;
  }>;
  nodes: Array<Record<string, unknown>>;
  rewired: boolean;
  restored: boolean;
  plugins: Array<Record<string, unknown>>;
  pluginConfigCalls: Array<Record<string, unknown>>;
  failNextPluginConfigMessage: string;
  failNextTracePacketMessage: string;
  topologyWorkloadStatus?: string;
  listActivitiesCalls: Array<Record<string, unknown>>;
  dnsSyncCalls: Array<Record<string, unknown>>;
  faasFunctions: Array<Record<string, unknown>>;
  discoveredVms: Array<Record<string, unknown>>;
  migrationJobs: Array<Record<string, unknown>>;
}

function createPhase5State(): Phase5MockState {
  return {
    headRev: "rev-002",
    headRevByTenant: {
      "prod-core": "rev-002",
      "staging-edge": "rev-staging-01",
      default: "rev-default-01",
    },
    lastCommitPayload: null,
    lastValidatePayload: null,
    lastRewirePayload: null,
    images: [],
    uploadChunks: [],
    abortedUploads: [],
    createWorkloadCalls: [],
    delayNextInitUploadMs: 0,
    failNextInitUploadMessage: "",
    nextUploadImageSeq: 0,
    initStartedCount: 0,
    abortReturnsStaleMessage: "",
    delayNextUploadChunkMs: 0,
    delayNextAbortUploadMs: 0,
    failNextAbortUploadMessage: "",
    failNextUrlImportMessage: "",
    delayNextCreateWorkloadMs: 0,
    failNextCreateWorkloadMessage: "",
    storagePools: [
      {
        name: "local-path",
        csiDriver: "rancher.io/local-path",
        totalBytes: "107374182400",
        usedBytes: "21474836480",
        defaultPool: true,
        supportsRwx: false,
        backendId: "local-path",
        boundPvcCount: 0,
        reclaimPolicy: "Retain",
        volumeBindingMode: "WaitForFirstConsumer",
        parameters: {},
        draining: false,
      },
    ],
    storageBackends: [
      {
        id: "local-path",
        displayName: "Local Path",
        kind: 1,
        csiDriver: "rancher.io/local-path",
        namespace: "local-path-storage",
        enabled: true,
        systemProtected: true,
        supportsRwx: false,
        status: 3,
        statusDetail: "",
        readyPods: 1,
        desiredPods: 1,
        poolCount: 1,
        boundPvcCount: 0,
        localPathMap: [
          { node: "ark-node-01", paths: ["/var/mnt/local-path"] },
        ],
      },
      {
        id: "csi-driver-nfs",
        displayName: "NFS",
        kind: 2,
        csiDriver: "nfs.csi.k8s.io",
        namespace: "csi-nfs",
        enabled: true,
        systemProtected: false,
        supportsRwx: true,
        status: 3,
        statusDetail: "",
        readyPods: 2,
        desiredPods: 2,
        poolCount: 0,
        boundPvcCount: 0,
        localPathMap: [],
      },
      {
        id: "democratic-csi",
        displayName: "iSCSI / SAN",
        kind: 3,
        csiDriver: "org.democratic-csi.iscsi",
        namespace: "democratic-csi",
        enabled: false,
        systemProtected: false,
        supportsRwx: false,
        status: 1,
        statusDetail: "",
        readyPods: 0,
        desiredPods: 0,
        poolCount: 0,
        boundPvcCount: 0,
        localPathMap: [],
      },
      {
        id: "longhorn",
        displayName: "Longhorn",
        kind: 4,
        csiDriver: "driver.longhorn.io",
        namespace: "longhorn-system",
        enabled: true,
        systemProtected: false,
        supportsRwx: true,
        status: 2,
        statusDetail: "Waiting for CSI pods",
        readyPods: 1,
        desiredPods: 3,
        poolCount: 0,
        boundPvcCount: 0,
        localPathMap: [],
      },
      {
        id: "rook-ceph",
        displayName: "Rook-Ceph",
        kind: 5,
        csiDriver: "rook-ceph.rbd.csi.ceph.com",
        namespace: "rook-ceph",
        enabled: true,
        systemProtected: false,
        supportsRwx: false,
        status: 5,
        statusDetail: "OSD unavailable",
        readyPods: 1,
        desiredPods: 2,
        poolCount: 0,
        boundPvcCount: 0,
        localPathMap: [],
      },
    ],
    talosInClusterApiAvailable: true,
    singleNodeCluster: true,
    keepDefaultPoolReconciling: false,
    delayNextStorageAdminMs: 0,
    failNextStorageAdminMessage: "",
    setBackendEnabledCalls: [],
    createStoragePoolCalls: [],
    updateStoragePoolCalls: [],
    deleteStoragePoolCalls: [],
    setDefaultStoragePoolCalls: [],
    watchStorageBackendsScriptQueue: [],
    nodeDisks: [
      {
        nodeName: "ark-node-01",
        devPath: "/dev/sda",
        stableId: "/dev/disk/by-id/scsi-0QEMU_QEMU_HARDDISK_ARK-DISK-01",
        wwn: "",
        serial: "ARK-DISK-01",
        model: "QEMU HARDDISK",
        sizeBytes: "34359738368",
        rotational: false,
        transport: 5,
        partitionCount: 4,
        filesystem: "",
        mountpoint: "",
        classification: 1,
        claimedBy: "Talos",
        claimPhase: 1,
        busPath: "pci-0000:00:05.0-scsi-0:0:0:0",
        observedAt: new Date().toISOString(),
        reportGeneration: "1",
      },
      {
        nodeName: "ark-node-01",
        devPath: "/dev/sdb",
        stableId: "/dev/disk/by-id/wwn-0x5000c500a1b2c3d4",
        wwn: "naa.5000c500a1b2c3d4",
        serial: "ARK-DISK-02",
        model: "NVMe / SCSI",
        sizeBytes: "53687091200",
        rotational: false,
        transport: 1,
        partitionCount: 0,
        filesystem: "",
        mountpoint: "",
        classification: 4,
        claimedBy: "",
        claimPhase: 1,
        busPath: "pci-0000:00:05.0-scsi-0:0:0:1",
        observedAt: new Date().toISOString(),
        reportGeneration: "1",
      },
      {
        nodeName: "ark-node-01",
        devPath: "/dev/sdc",
        stableId: "/dev/disk/by-id/wwn-0x5000c500a1b2c3d5",
        wwn: "naa.5000c500a1b2c3d5",
        serial: "ARK-DISK-03",
        model: "QEMU HARDDISK",
        sizeBytes: "107374182400",
        rotational: false,
        transport: 5,
        partitionCount: 1,
        filesystem: "xfs",
        mountpoint: "/var/mnt/longhorn",
        classification: 3,
        claimedBy: "Longhorn",
        claimPhase: 4,
        busPath: "pci-0000:00:05.0-scsi-0:0:0:2",
        observedAt: new Date().toISOString(),
        reportGeneration: "1",
      },
    ],
    listNodeDisksCalls: [],
    listNodeDisksMutateQueue: [],
    listNodeDisksBeforeFulfillQueue: [],
    provisionNodeDiskCalls: [],
    provisionNodeDiskBeforeFulfillQueue: [],
    failNextProvisionDiskMessage: "",
    failProvisionDiskOnDevPath: "",
    watchNodeDisksScriptQueue: [],
    watchImagesScriptQueue: [],
    validateCalls: 0,
    commitCalls: 0,
    delayRev002Ms: 0,
    delayNextCommitMs: 0,
    delayNextValidateMs: 0,
    failNextValidateMessage: "",
    requireAuth: false,
    preLoginRpcUrls: [],
    delayCompileMsByPrompt: {},
    compileCalls: [],
    delayGetTopologyMsByTenant: {},
    delayRewireMsByTenant: {},
    delayRefreshMsByTenant: {},
    delayExecuteRestoreMsByTenant: {},
    rewireCalls: [],
    simulateCherryPickUnimplemented: false,
    failNextCommitMessage: "",
    failNextStagedRewire: false,
    forceUnauthorizedNextRpc: false,
    delayNextConsoleTicketMs: 0,
    failNextConsoleTicket401: false,
    consoleTicketValue: "tkt-e2e-auth",
    rpcAuthTokens: [],
    planUpgradeCalls: [],
    startUpgradeCalls: [],
    delayWatchTopologyMsByTenant: {},
    watchTopologyScriptQueue: [],
    rewired: false,
    restored: false,
    plugins: [],
    pluginConfigCalls: [],
    failNextPluginConfigMessage: "",
    failNextTracePacketMessage: "",
    listActivitiesCalls: [],
    dnsSyncCalls: [],
    faasFunctions: [],
    discoveredVms: [],
    migrationJobs: [],
    workloads: [
      {
        id: "wl-vm-db-01",
        tenantId: "prod-core",
        name: "vm-db-primary-01",
        kind: 1,
        status: 2,
        statusDetail: "Running",
        nodeName: "ark-node-01",
        spec: {
          vcpu: 4,
          memoryMib: "8192",
          imageRef: "registry.ark.internal/ubuntu-24.04:lts",
          gpuProfile: "",
          nics: [
            {
              nicName: "eth0",
              subnetId: "sub-prod",
              ipAddress: "10.20.1.10",
              macAddress: "52:54:00:a1:2c:09",
              floatingIp: "",
              vlanId: 20,
            },
          ],
          volumes: [],
          labels: {},
        },
        telemetry: {
          cpuPercent: 32.0,
          memoryUsedMib: "4096",
          diskIops: "4200",
          netRxBps: "800000",
          netTxBps: "410000",
        },
        revision: { id: "rev-002", committedAt: "2026-12-05T09:05:00Z" },
        relations: { vpcId: "vpc-prod", subnetId: "sub-prod", nodeId: "ark-node-01", volumeIds: [] },
      },
      {
        id: "wl-api-01",
        tenantId: "prod-core",
        name: "vm-api-01",
        kind: 1,
        status: 2,
        statusDetail: "Running",
        nodeName: "ark-node-01",
        spec: {
          vcpu: 2,
          memoryMib: "4096",
          imageRef: "registry.ark.internal/ubuntu-24.04:lts",
          gpuProfile: "",
          nics: [
            {
              nicName: "eth0",
              subnetId: "sub-edge",
              ipAddress: "10.20.2.15",
              macAddress: "52:54:00:b2:11:04",
              floatingIp: "",
              vlanId: 30,
            },
            {
              nicName: "eth1",
              subnetId: "sub-edge",
              ipAddress: "10.20.2.16",
              macAddress: "52:54:00:b2:11:05",
              floatingIp: "",
              vlanId: 30,
            },
          ],
          volumes: [],
          labels: {},
        },
        telemetry: {
          cpuPercent: 18.0,
          memoryUsedMib: "2048",
          diskIops: "900",
          netRxBps: "300000",
          netTxBps: "210000",
        },
        revision: { id: "rev-001", committedAt: "2026-12-05T09:00:00Z" },
        relations: { vpcId: "vpc-prod", subnetId: "sub-edge", nodeId: "ark-node-01", volumeIds: [] },
      },
      {
        id: "wl-staging-01",
        tenantId: "staging-edge",
        name: "vm-staging-base",
        kind: 1,
        status: 2,
        statusDetail: "Running",
        nodeName: "ark-node-01",
        spec: {
          vcpu: 2,
          memoryMib: "2048",
          imageRef: "registry.ark.internal/ubuntu-24.04:lts",
          gpuProfile: "",
          nics: [
            {
              nicName: "eth0",
              subnetId: "sub-staging",
              ipAddress: "10.30.1.10",
              macAddress: "52:54:00:c3:11:01",
              floatingIp: "",
              vlanId: 50,
            },
          ],
          volumes: [],
          labels: {},
        },
        telemetry: {
          cpuPercent: 10.0,
          memoryUsedMib: "1024",
          diskIops: "300",
          netRxBps: "120000",
          netTxBps: "90000",
        },
        revision: { id: "rev-staging-01", committedAt: "2026-12-05T08:50:00Z" },
        relations: { vpcId: "vpc-staging", subnetId: "sub-staging", nodeId: "ark-node-01", volumeIds: [] },
      },
    ],
    vpcs: [
      {
        id: "vpc-prod",
        tenantId: "prod-core",
        name: "vpc-prod",
        cidrBlock: "10.20.0.0/16",
        routerName: "lr-vpc-prod",
        vni: 1001,
        mtu: 9000,
        synced: true,
      },
      {
        id: "vpc-staging",
        tenantId: "staging-edge",
        name: "vpc-staging",
        cidrBlock: "10.30.0.0/16",
        routerName: "lr-vpc-staging",
        vni: 1002,
        mtu: 9000,
        synced: true,
      },
    ],
    subnets: [
      {
        id: "sub-prod",
        tenantId: "prod-core",
        vpcId: "vpc-prod",
        name: "subnet-prod",
        cidrBlock: "10.20.1.0/24",
        gatewayIp: "10.20.1.1",
        vlanId: 20,
        mtu: 9000,
        natOutgoing: true,
        allocatedIps: 2,
        totalIps: 253,
        synced: true,
      },
      {
        id: "sub-edge",
        tenantId: "prod-core",
        vpcId: "vpc-prod",
        name: "subnet-edge",
        cidrBlock: "10.20.2.0/24",
        gatewayIp: "10.20.2.1",
        vlanId: 30,
        mtu: 9000,
        natOutgoing: true,
        allocatedIps: 2,
        totalIps: 253,
        synced: true,
      },
      {
        id: "sub-staging",
        tenantId: "staging-edge",
        vpcId: "vpc-staging",
        name: "subnet-staging",
        cidrBlock: "10.30.1.0/24",
        gatewayIp: "10.30.1.1",
        vlanId: 50,
        mtu: 9000,
        natOutgoing: true,
        allocatedIps: 1,
        totalIps: 253,
        synced: true,
      },
    ],
    volumes: [],
    nodes: [
      {
        name: "ark-node-01",
        internalIp: "192.168.10.11",
        roles: [1, 2, 3, 4],
        talosVersion: "v1.9.5",
        kubernetesVersion: "v1.32.3",
        kubevirtVersion: "v1.4.0",
        activeSlot: "A",
        ready: true,
        cpuCores: 64,
        cpuUsagePercent: 18,
        memoryTotalMib: "131072",
        memoryUsedMib: "32768",
        runningWorkloadCount: 2,
      },
    ],
    activities: [
      {
        id: "act-002",
        tenantId: "prod-core",
        revisionId: "rev-002",
        title: "Scale vm-db-primary-01 to 4 vCPU",
        actor: "operator@ark.local",
        sourceIp: "10.0.1.5",
        status: 1,
        actions: [
          {
            actionType: 2,
            badgeLabel: "UPDATE VM",
            targetKind: "VirtualMachine",
            targetName: "vm-db-primary-01",
            summary: "Scaled vCPU from 2 to 4",
            deltas: [{ field: "spec.vcpu", beforeValue: "2", afterValue: "4" }],
            stateLabel: "Applied",
          },
        ],
        occurredAt: "2026-12-05T09:05:00Z",
      },
      {
        id: "act-001",
        tenantId: "prod-core",
        revisionId: "rev-001",
        title: "Provision initial cluster workloads",
        actor: "operator@ark.local",
        sourceIp: "10.0.1.5",
        status: 1,
        actions: [
          {
            actionType: 1,
            badgeLabel: "CREATE VM",
            targetKind: "VirtualMachine",
            targetName: "vm-db-primary-01",
            summary: "Created with 2 vCPU",
            deltas: [{ field: "spec.vcpu", beforeValue: "", afterValue: "2" }],
            stateLabel: "Applied",
          },
        ],
        occurredAt: "2026-12-05T09:00:00Z",
      },
    ],
  };
}

async function mountPhase5Mocks(browser: Browser, state: Phase5MockState) {
  let authed = !state.requireAuth;
  let tokenSeq = 0;
  let currentToken: string | null = null;
  let currentActor = "admin";
  const extractBearer = (headers: Readonly<Record<string, string>> | undefined) => {
    const auth = headers?.["authorization"] ?? headers?.["Authorization"] ?? "";
    return auth.startsWith("Bearer ") ? auth.slice(7) : "";
  };
  const hasValidToken = (headers: Readonly<Record<string, string>> | undefined) => {
    if (!state.requireAuth) return true;
    const bearer = extractBearer(headers);
    return authed && Boolean(currentToken) && bearer === currentToken;
  };
  await browser.route(/^http:\/\/localhost:8080\/api\/v1\//, async (route) => {
    if (route.request.method === "OPTIONS") {
      await route.fulfill({ status: 204, headers: CORS_HEADERS });
      return;
    }
    const url = route.request.url;
    if (url.endsWith("/api/v1/auth/login")) {
      let username = "admin";
      if (route.request.postData) {
        try {
          const parsed = JSON.parse(route.request.postData) as Record<string, unknown>;
          if (typeof parsed.username === "string" && parsed.username.trim()) {
            username = parsed.username.trim();
          }
        } catch {
        }
      }
      currentActor = username;
      currentToken = `jwt-e2e-${username}-${++tokenSeq}`;
      authed = true;
      await route.fulfill({
        status: 200,
        headers: CORS_HEADERS,
        contentType: "application/json",
        body: JSON.stringify({ token: currentToken, actor: currentActor }),
      });
      return;
    }
    if (!hasValidToken(route.request.headers)) {
      await route.fulfill({
        status: 401,
        headers: CORS_HEADERS,
        contentType: "application/json",
        body: JSON.stringify({ error: "authentication required" }),
      });
      return;
    }
    await route.fulfill({
      status: 200,
      headers: CORS_HEADERS,
      contentType: "application/json",
      body: JSON.stringify({
        authenticated: true,
        actor: state.requireAuth ? currentActor : "operator@ark.local",
      }),
    });
  });

  await browser.route(/^http:\/\/localhost:8080\/ark\.v1\./, async (route) => {
    if (route.request.method === "OPTIONS") {
      await route.fulfill({ status: 204, headers: CORS_HEADERS });
      return;
    }
    const url = route.request.url;
    if (state.forceUnauthorizedNextRpc) {
      state.forceUnauthorizedNextRpc = false;
      currentToken = null;
      authed = false;
      await route.fulfill({
        status: 401,
        headers: CORS_HEADERS,
        contentType: "application/json",
        body: JSON.stringify({ code: "unauthenticated", message: "JWT expired" }),
      });
      return;
    }
    if (!hasValidToken(route.request.headers)) {
      state.preLoginRpcUrls.push(url);
      await route.fulfill({
        status: 401,
        headers: CORS_HEADERS,
        contentType: "application/json",
        body: JSON.stringify({ code: "unauthenticated", message: "JWT required" }),
      });
      return;
    }
    const reqBearer = extractBearer(route.request.headers);
    if (reqBearer) {
      state.rpcAuthTokens.push({ url, token: reqBearer });
    }
    let body: Record<string, unknown> = {};
    const parseBody = () => {
      if (route.request.postData) {
        try {
          return JSON.parse(route.request.postData) as Record<string, unknown>;
        } catch {
          const raw = route.request.postData;
          const idx = raw.indexOf("{");
          if (idx >= 0) {
            try {
              return JSON.parse(raw.slice(idx)) as Record<string, unknown>;
            } catch {
            }
          }
        }
      }
      return {};
    };
    body = parseBody();
    const reqTenant = String(body.tenantId || "prod-core");

    const ok = async (payload: unknown) => {
      await route.fulfill({
        status: 200,
        headers: CORS_HEADERS,
        contentType: "application/json",
        body: JSON.stringify(payload),
      });
    };

    const currentTopology = (tenantId: string) => {
      const tenantVpcs = state.vpcs.filter((v) => String(v.tenantId || "prod-core") === tenantId);
      const tenantSubnets = state.subnets.filter((s) => String(s.tenantId || "prod-core") === tenantId);
      const tenantWorkloads = state.workloads.filter((w) => String(w.tenantId || "prod-core") === tenantId);
      const defaultVpcId = String(tenantVpcs[0]?.id ?? "vpc-prod");
      const defaultSubId = String(tenantSubnets[0]?.id ?? "sub-prod");
      return {
        nodes: [
          ...tenantVpcs.map((v) => ({
            id: String(v.id),
            kind: "vpc",
            label: String(v.name),
            primaryAddr: String(v.cidrBlock),
            secondaryAddr: "",
            status: "synced",
            metadata: {},
          })),
          ...tenantSubnets.map((s) => ({
            id: String(s.id),
            kind: "subnet",
            label: String(s.name),
            primaryAddr: String(s.cidrBlock),
            secondaryAddr: `vlan-${s.vlanId}`,
            status: "synced",
            metadata: {},
            relations: { vpcId: String(s.vpcId), subnetId: String(s.id) },
          })),
          ...tenantWorkloads.map((w) => {
            const spec = w.spec as { nics?: Array<{ subnetId?: string; ipAddress?: string }> };
            const nic = spec.nics?.[0];
            return {
              id: String(w.id),
              kind: "vm",
              label: String(w.name),
              primaryAddr: nic?.ipAddress ?? "",
              secondaryAddr: String(w.nodeName),
              status: state.topologyWorkloadStatus ?? "running",
              metadata: {},
              relations: { vpcId: defaultVpcId, subnetId: nic?.subnetId ?? defaultSubId },
            };
          }),
        ],
        edges: tenantWorkloads.map((w) => {
          const spec = w.spec as { nics?: Array<{ subnetId?: string; vlanId?: number }> };
          const nic = spec.nics?.[0];
          return {
            id: `edge-${w.id}`,
            sourceId: nic?.subnetId ?? defaultSubId,
            targetId: String(w.id),
            label: `eth0 -> ${nic?.subnetId ?? defaultSubId}`,
            nicName: "eth0",
            vlanId: nic?.vlanId ?? 20,
          };
        }),
      };
    };

    if (url.endsWith("WorkloadService/ListWorkloads")) {
      const delayMs = state.delayRefreshMsByTenant[reqTenant] ?? 0;
      if (delayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
      await ok({
        workloads: state.workloads.filter((w) => String(w.tenantId || "prod-core") === reqTenant),
      });
      return;
    }
    if (url.endsWith("WorkloadService/CreateWorkload")) {
      state.createWorkloadCalls.push(body);
      const delayMs = state.delayNextCreateWorkloadMs;
      if (delayMs > 0) {
        state.delayNextCreateWorkloadMs = 0;
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
      if (state.failNextCreateWorkloadMessage) {
        const failMsg = state.failNextCreateWorkloadMessage;
        state.failNextCreateWorkloadMessage = "";
        await route.fulfill({
          status: 400,
          headers: CORS_HEADERS,
          contentType: "application/json",
          body: JSON.stringify({ code: "aborted", message: failMsg }),
        });
        return;
      }
      const wlName = String(body.name ?? "vm-created");
      const tenant = String(body.tenantId ?? reqTenant);
      const rawSpec = (body.spec as Record<string, unknown>) ?? {};
      const ciIn = (body.cloudInitInput as Record<string, unknown> | undefined) ?? undefined;
      const newWl = {
        id: `wl-${wlName}`,
        tenantId: tenant,
        name: wlName,
        kind: 1,
        status: 2,
        statusDetail: "Running",
        nodeName: String(body.targetNode ?? "ark-node-01"),
        spec: {
          ...rawSpec,
          ...(ciIn
            ? {
                cloudInit: {
                  username: String(ciIn.username ?? "ubuntu"),
                  secretName: `${wlName}-cloudinit-v1-abcd`,
                  passwordConfigured: Boolean(ciIn.password),
                  sshAuthorizedKeys: ciIn.sshAuthorizedKeys ?? [],
                },
              }
            : {}),
        },
        telemetry: {
          cpuPercent: 4.0,
          memoryUsedMib: "256",
          diskIops: "20",
          netRxBps: "1024",
          netTxBps: "1024",
        },
        revision: { id: state.headRev, committedAt: new Date().toISOString() },
        relations: {
          vpcId: "ovn-cluster",
          subnetId: String(
            ((rawSpec.nics as Array<Record<string, unknown>>)?.[0]?.subnetId as string) ||
              "sub-prod"
          ),
          nodeId: String(body.targetNode ?? "ark-node-01"),
          volumeIds: [],
        },
      };
      state.workloads.push(newWl);
      await ok({
        workload: newWl,
        receipt: {
          revision: { id: state.headRev, committedAt: new Date().toISOString() },
          timing: { preflightUs: 45, dryRunMs: 3, reconcileMs: 5 },
          activityId: `act-cw-${Date.now()}`,
        },
      });
      return;
    }
    if (url.endsWith("ImageService/ListImages")) {
      await ok({ images: state.images });
      return;
    }
    if (url.endsWith("ImageService/InitImageUpload")) {
      state.initStartedCount += 1;
      const id = `img-up-${++state.nextUploadImageSeq}`;
      const delayMs = state.delayNextInitUploadMs;
      if (delayMs > 0) {
        state.delayNextInitUploadMs = 0;
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
      if (state.failNextInitUploadMessage) {
        const failMsg = state.failNextInitUploadMessage;
        state.failNextInitUploadMessage = "";
        await route.fulfill({
          status: 503,
          headers: CORS_HEADERS,
          contentType: "application/json",
          body: JSON.stringify({ code: "unavailable", message: failMsg }),
        });
        return;
      }
      const img = {
        id,
        name: String(body.name ?? "uploaded-image"),
        osFamily: String(body.osFamily ?? "Ubuntu"),
        arch: String(body.arch ?? "amd64"),
        format: Number(body.format ?? 1),
        sourceType: 1,
        sourceRef: "",
        storagePool: String(body.storagePool ?? "ceph-nvme-block"),
        sizeBytes: String(body.expectedSizeBytes ?? "0"),
        virtualDiskGib: String(body.virtualDiskGib || "10"),
        minDiskGib: String(body.virtualDiskGib || "10"),
        status: 1,
        progressPct: 0,
        statusMessage: "Pending upload stream",
        sha256Checksum: String(body.sha256Checksum ?? ""),
        activeClones: 0,
      };
      state.images.push(img);
      await ok({
        image: img,
        uploadSessionToken: `tok-${id}`,
        maxUploadBytes: "10737418240",
        maxChunkBytes: 4194304,
      });
      return;
    }
    if (url.endsWith("ImageService/UploadImageChunk")) {
      const seq = Number(body.sequenceNumber ?? 0);
      if (state.delayNextUploadChunkMs > 0) {
        const delay = state.delayNextUploadChunkMs;
        state.delayNextUploadChunkMs = 0;
        await new Promise((resolve) => setTimeout(resolve, delay));
      }
      state.uploadChunks.push({
        imageId: body.imageId,
        sequenceNumber: seq,
        byteOffset: body.byteOffset,
      });
      const offset = Number(body.byteOffset ?? 0);
      try {
        await ok({
          bytesReceived: String(offset + 4194304),
          nextSequenceNumber: String(seq + 1),
          progressPct: 50,
        });
      } catch {
      }
      return;
    }
    if (url.endsWith("ImageService/CompleteImageUpload")) {
      const imgId = String(body.imageId ?? "");
      const img = state.images.find((i) => i.id === imgId);
      if (img) {
        img.status = 4;
        img.progressPct = 100;
        img.statusMessage = "DataSource ready";
        if (body.sha256Checksum) img.sha256Checksum = String(body.sha256Checksum);
      }
      await ok({
        image: img,
        receipt: {
          revision: { id: state.headRev, committedAt: new Date().toISOString() },
          timing: { preflightUs: 25, dryRunMs: 1, reconcileMs: 1 },
          activityId: `act-up-${Date.now()}`,
        },
      });
      return;
    }
    if (url.endsWith("ImageService/AbortImageUpload")) {
      const delayMs = state.delayNextAbortUploadMs;
      if (delayMs > 0) {
        state.delayNextAbortUploadMs = 0;
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
      if (state.failNextAbortUploadMessage) {
        const failMsg = state.failNextAbortUploadMessage;
        state.failNextAbortUploadMessage = "";
        await route.fulfill({
          status: 400,
          headers: CORS_HEADERS,
          contentType: "application/json",
          body: JSON.stringify({ code: "aborted", message: failMsg }),
        });
        return;
      }
      const imgId = String(body.imageId ?? "");
      state.abortedUploads.push(imgId);
      const img = state.images.find((i) => i.id === imgId);
      const staleOverride = state.abortReturnsStaleMessage;
      if (staleOverride) {
        state.abortReturnsStaleMessage = "";
      }
      if (img) {
        img.status = 5;
        img.progressPct = 0;
        img.statusMessage = String(body.reason ?? "Aborted");
      }
      const respImg = img && staleOverride ? { ...img, statusMessage: staleOverride } : img;
      await ok({
        image: respImg,
        receipt: {
          revision: { id: state.headRev, committedAt: new Date().toISOString() },
          timing: { preflightUs: 10, dryRunMs: 1, reconcileMs: 1 },
          activityId: `act-abort-${Date.now()}`,
        },
      });
      return;
    }
    if (url.endsWith("ImageService/CreateImageFromUrl")) {
      if (state.failNextUrlImportMessage) {
        const failMsg = state.failNextUrlImportMessage;
        state.failNextUrlImportMessage = "";
        await route.fulfill({
          status: 400,
          headers: CORS_HEADERS,
          contentType: "application/json",
          body: JSON.stringify({ code: "invalid_argument", message: failMsg }),
        });
        return;
      }
      const rawUrl = String(body.sourceUrl ?? "");
      let cleanUrl = rawUrl;
      try {
        const u = new URL(rawUrl);
        u.username = "";
        u.password = "";
        u.search = "";
        u.hash = "";
        cleanUrl = u.toString();
      } catch {
      }
      const id = `img-url-${state.images.length + 1}`;
      const img = {
        id,
        name: String(body.name ?? "url-image"),
        osFamily: String(body.osFamily ?? "Ubuntu"),
        arch: String(body.arch ?? "amd64"),
        format: Number(body.format ?? 1),
        sourceType: 2,
        sourceRef: cleanUrl,
        storagePool: String(body.storagePool ?? "ceph-nvme-block"),
        sizeBytes: "104857600",
        virtualDiskGib: String(body.virtualDiskGib || "10"),
        minDiskGib: String(body.virtualDiskGib || "10"),
        status: 4,
        progressPct: 100,
        statusMessage: "URL import ready",
        sha256Checksum: String(body.sha256Checksum ?? ""),
        activeClones: 0,
      };
      state.images.push(img);
      await ok({
        image: img,
        receipt: {
          revision: { id: state.headRev, committedAt: new Date().toISOString() },
          timing: { preflightUs: 25, dryRunMs: 1, reconcileMs: 1 },
          activityId: `act-url-${Date.now()}`,
        },
      });
      return;
    }
    if (url.endsWith("ImageService/RegisterOciImage")) {
      const id = `img-oci-${state.images.length + 1}`;
      const img = {
        id,
        name: String(body.name ?? "oci-image"),
        osFamily: String(body.osFamily ?? "Ubuntu"),
        arch: String(body.arch ?? "amd64"),
        format: 5,
        sourceType: 3,
        sourceRef: String(body.ociRef ?? ""),
        storagePool: "",
        sizeBytes: "0",
        virtualDiskGib: String(body.minDiskGib || "10"),
        minDiskGib: String(body.minDiskGib || "10"),
        status: 4,
        progressPct: 100,
        statusMessage: "OCI registry reference ready",
        sha256Checksum: "",
        activeClones: 0,
      };
      state.images.push(img);
      await ok({
        image: img,
        receipt: {
          revision: { id: state.headRev, committedAt: new Date().toISOString() },
          timing: { preflightUs: 20, dryRunMs: 1, reconcileMs: 1 },
          activityId: `act-oci-${Date.now()}`,
        },
      });
      return;
    }
    if (url.endsWith("ImageService/DeleteImage")) {
      const id = String(body.id ?? "");
      const idx = state.images.findIndex((i) => i.id === id);
      if (idx >= 0 && Number(state.images[idx].activeClones ?? 0) > 0) {
        await route.fulfill({
          status: 400,
          headers: CORS_HEADERS,
          contentType: "application/json",
          body: JSON.stringify({ code: "failed_precondition", message: "IMAGE_IN_USE: active clones exist" }),
        });
        return;
      }
      if (idx >= 0) state.images.splice(idx, 1);
      await ok({
        receipt: {
          revision: { id: state.headRev, committedAt: new Date().toISOString() },
          timing: { preflightUs: 15, dryRunMs: 1, reconcileMs: 1 },
          activityId: `act-delimg-${Date.now()}`,
        },
      });
      return;
    }
    if (url.endsWith("WorkloadService/OpenConsoleTicket")) {
      const delayMs = state.delayNextConsoleTicketMs;
      const fail401 = state.failNextConsoleTicket401;
      const ticketVal = state.consoleTicketValue || "tkt-e2e-auth";
      state.delayNextConsoleTicketMs = 0;
      state.failNextConsoleTicket401 = false;
      if (delayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
      try {
        if (fail401) {
          await route.fulfill({
            status: 401,
            headers: CORS_HEADERS,
            contentType: "application/json",
            body: JSON.stringify({ code: "unauthenticated", message: "JWT expired" }),
          });
        } else {
          await ok({
            ticket: ticketVal,
            wsPath: `/ws/console?ticket=${ticketVal}`,
            expiresAt: "2026-12-15T10:00:00Z",
          });
        }
      } catch {
      }
      return;
    }
    if (url.endsWith("NetworkService/ListVpcs")) {
      const reqTenant = String(body.tenantId || "prod-core");
      await ok({
        vpcs: state.vpcs.filter((v) => String(v.tenantId || "prod-core") === reqTenant),
      });
      return;
    }
    if (url.endsWith("NetworkService/ListSubnets")) {
      const reqTenant = String(body.tenantId || "prod-core");
      await ok({
        subnets: state.subnets.filter((s) => String(s.tenantId || "prod-core") === reqTenant),
      });
      return;
    }
    if (url.endsWith("StorageService/ListStoragePools")) {
      await ok({
        pools: state.storagePools,
      });
      return;
    }
    if (url.endsWith("StorageAdminService/ListStorageBackends")) {
      await ok({
        backends: state.storageBackends,
        pools: state.storagePools,
        talosInClusterApiAvailable: state.talosInClusterApiAvailable,
        singleNodeCluster: state.singleNodeCluster,
      });
      return;
    }
    if (url.endsWith("StorageAdminService/WatchStorageBackends")) {
      const nextScript = state.watchStorageBackendsScriptQueue.shift();
      if (nextScript) {
        if (nextScript.beforeFulfill) {
          await nextScript.beforeFulfill();
        }
        if (nextScript.mutateState) {
          nextScript.mutateState();
        }
        const parts = [
          ...nextScript.frames.map((frame) => encodeConnectFrame(frame)),
          encodeConnectEndFrame(),
        ];
        try {
          await route.fulfill({
            status: 200,
            headers: CORS_HEADERS,
            contentType: "application/connect+json",
            body: Buffer.concat(parts),
          });
        } catch {
        }
        return;
      }
      try {
        await route.fulfill({
          status: 200,
          headers: CORS_HEADERS,
          contentType: "application/connect+json",
          body: encodeConnectEndFrame(),
        });
      } catch {
      }
      return;
    }
    if (url.endsWith("StorageAdminService/SetStorageBackendEnabled")) {
      state.setBackendEnabledCalls.push(body);
      const delayMs = state.delayNextStorageAdminMs;
      const failMsg = state.failNextStorageAdminMessage;
      state.delayNextStorageAdminMs = 0;
      state.failNextStorageAdminMessage = "";
      if (delayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
      if (failMsg) {
        await route.fulfill({
          status: 400,
          headers: CORS_HEADERS,
          contentType: "application/json",
          body: JSON.stringify({ code: "failed_precondition", message: failMsg }),
        });
        return;
      }
      const backendId = String(body.backendId ?? "");
      const enabled = Boolean(body.enabled);
      const backend = state.storageBackends.find((b) => b.id === backendId);
      if (backend) {
        backend.enabled = enabled;
        backend.status = enabled ? 2 : 1;
        backend.statusDetail = enabled ? "Activating CSI controller" : "";
      }
      await ok({
        backend,
        receipt: {
          revision: { id: state.headRev, committedAt: new Date().toISOString() },
          timing: { preflightUs: 12, dryRunMs: 2, reconcileMs: 4 },
          activityId: `act-backend-${Date.now()}`,
        },
      });
      return;
    }
    if (url.endsWith("StorageAdminService/CreateStoragePool")) {
      state.createStoragePoolCalls.push(body);
      const delayMs = state.delayNextStorageAdminMs;
      const failMsg = state.failNextStorageAdminMessage;
      state.delayNextStorageAdminMs = 0;
      state.failNextStorageAdminMessage = "";
      if (delayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
      if (failMsg) {
        await route.fulfill({
          status: 400,
          headers: CORS_HEADERS,
          contentType: "application/json",
          body: JSON.stringify({ code: "invalid_argument", message: failMsg }),
        });
        return;
      }
      const rawKind = body.backendKind;
      const kindNum =
        typeof rawKind === "number"
          ? rawKind
          : String(rawKind).includes("LOCAL_PATH")
            ? 1
            : String(rawKind).includes("NFS")
              ? 2
              : String(rawKind).includes("ISCSI")
                ? 3
                : String(rawKind).includes("LONGHORN")
                  ? 4
                  : String(rawKind).includes("ROOK_CEPH")
                    ? 5
                    : 2;
      const kindMeta: Record<number, { id: string; driver: string; rwx: boolean }> = {
        1: { id: "local-path", driver: "rancher.io/local-path", rwx: false },
        2: { id: "csi-driver-nfs", driver: "nfs.csi.k8s.io", rwx: true },
        3: { id: "democratic-csi", driver: "org.democratic-csi.iscsi", rwx: false },
        4: { id: "longhorn", driver: "driver.longhorn.io", rwx: true },
        5: { id: "rook-ceph", driver: "rook-ceph.rbd.csi.ceph.com", rwx: false },
      };
      const meta = kindMeta[kindNum] ?? kindMeta[2];
      const poolName = String(body.name ?? "new-pool");
      const setDef = Boolean(body.setDefault);
      if (setDef && !state.keepDefaultPoolReconciling) {
        for (const p of state.storagePools) {
          p.defaultPool = false;
        }
      }
      const nfs = (body.nfs as Record<string, unknown> | undefined) ?? undefined;
      const params: Record<string, string> = {};
      if (nfs) {
        params.server = String(nfs.server ?? "");
        params.share = String(nfs.share ?? "");
        params.mountOptions = Array.isArray(nfs.mountOptions)
          ? nfs.mountOptions.join(",")
          : "";
      }
      const newPool: Record<string, unknown> = {
        name: poolName,
        csiDriver: meta.driver,
        totalBytes: "0",
        usedBytes: "0",
        supportsRwx:
          kindNum === 5
            ? Boolean((body.rookCeph as Record<string, unknown> | undefined)?.enableCephfsRwx)
            : meta.rwx,
        defaultPool: setDef && !state.keepDefaultPoolReconciling,
        backendId: meta.id,
        boundPvcCount: 0,
        reclaimPolicy: String(body.reclaimPolicy ?? "Retain"),
        volumeBindingMode: "WaitForFirstConsumer",
        parameters: params,
        draining: false,
      };
      state.storagePools.push(newPool);
      const backend = state.storageBackends.find((b) => b.id === meta.id);
      if (backend) {
        backend.poolCount = Number(backend.poolCount ?? 0) + 1;
        if (backend.status === 1) {
          backend.enabled = true;
          backend.status = 3;
        }
        const lp = body.localPath as { nodePathMap?: Array<{ node: string; paths: string[] }> } | undefined;
        if (kindNum === 1 && lp?.nodePathMap) {
          backend.localPathMap = lp.nodePathMap;
        }
      }
      await ok({
        pool: newPool,
        backend,
        receipt: {
          revision: { id: state.headRev, committedAt: new Date().toISOString() },
          timing: { preflightUs: 20, dryRunMs: 4, reconcileMs: 5 },
          activityId: `act-create-pool-${Date.now()}`,
        },
      });
      return;
    }
    if (url.endsWith("StorageAdminService/UpdateStoragePool")) {
      state.updateStoragePoolCalls.push(body);
      const poolName = String(body.name ?? "");
      const pool = state.storagePools.find((p) => p.name === poolName);
      const lp = body.localPath as { nodePathMap?: Array<{ node: string; paths: string[] }> } | undefined;
      const nfs = body.nfs as { server?: string; share?: string; mountOptions?: string[] } | undefined;
      let backend: Record<string, unknown> | undefined;
      if (lp?.nodePathMap) {
        backend = state.storageBackends.find((b) => b.id === "local-path");
        if (backend) {
          backend.localPathMap = lp.nodePathMap;
        }
      }
      if (nfs && pool) {
        pool.parameters = {
          server: String(nfs.server ?? ""),
          share: String(nfs.share ?? ""),
          mountOptions: Array.isArray(nfs.mountOptions) ? nfs.mountOptions.join(",") : "",
        };
        backend = state.storageBackends.find((b) => b.id === "csi-driver-nfs");
      }
      await ok({
        pool,
        backend,
        receipt: {
          revision: { id: state.headRev, committedAt: new Date().toISOString() },
          timing: { preflightUs: 14, dryRunMs: 3, reconcileMs: 4 },
          activityId: `act-update-pool-${Date.now()}`,
        },
      });
      return;
    }
    if (url.endsWith("StorageAdminService/SetDefaultStoragePool")) {
      state.setDefaultStoragePoolCalls.push(body);
      const targetName = String(body.name ?? "");
      const targetPool = state.storagePools.find((p) => p.name === targetName);
      if (!state.keepDefaultPoolReconciling) {
        for (const p of state.storagePools) {
          p.defaultPool = p.name === targetName;
        }
      }
      await ok({
        defaultPool: targetPool
          ? {
              ...targetPool,
              defaultPool: !state.keepDefaultPoolReconciling,
            }
          : undefined,
        receipt: {
          revision: { id: state.headRev, committedAt: new Date().toISOString() },
          timing: { preflightUs: 15, dryRunMs: 3, reconcileMs: 4 },
          activityId: `act-default-pool-${Date.now()}`,
        },
      });
      return;
    }
    if (url.endsWith("StorageAdminService/DeleteStoragePool")) {
      state.deleteStoragePoolCalls.push(body);
      const targetName = String(body.name ?? "");
      state.storagePools = state.storagePools.filter((p) => p.name !== targetName);
      await ok({
        receipt: {
          revision: { id: state.headRev, committedAt: new Date().toISOString() },
          timing: { preflightUs: 18, dryRunMs: 4, reconcileMs: 5 },
          activityId: `act-delete-pool-${Date.now()}`,
        },
      });
      return;
    }
    if (url.endsWith("StorageAdminService/ListNodeDisks")) {
      state.listNodeDisksCalls.push(body);
      const beforeFulfill = state.listNodeDisksBeforeFulfillQueue.shift();
      if (beforeFulfill) {
        await beforeFulfill();
      }
      const reqNode = String(body.nodeName ?? "").trim();
      if (reqNode && state.listNodeDisksMutateQueue.length > 0) {
        const mutate = state.listNodeDisksMutateQueue.shift();
        mutate?.();
      }
      const disks = reqNode
        ? state.nodeDisks.filter((d) => String(d.nodeName ?? "") === reqNode)
        : state.nodeDisks;
      await ok({
        disks,
        talosInClusterApiAvailable: state.talosInClusterApiAvailable,
        singleNodeCluster: state.singleNodeCluster,
      });
      return;
    }
    if (url.endsWith("StorageAdminService/WatchNodeDisks")) {
      const nextScript = state.watchNodeDisksScriptQueue.shift();
      if (nextScript) {
        if (nextScript.beforeFulfill) {
          await nextScript.beforeFulfill();
        }
        if (nextScript.mutateState) {
          nextScript.mutateState();
        }
        const parts = [
          ...nextScript.frames.map((frame) => encodeConnectFrame(frame)),
          encodeConnectEndFrame(),
        ];
        try {
          await route.fulfill({
            status: 200,
            headers: CORS_HEADERS,
            contentType: "application/connect+json",
            body: Buffer.concat(parts),
          });
        } catch {
        }
        return;
      }
      try {
        await route.fulfill({
          status: 200,
          headers: CORS_HEADERS,
          contentType: "application/connect+json",
          body: encodeConnectEndFrame(),
        });
      } catch {
      }
      return;
    }
    if (url.endsWith("StorageAdminService/ProvisionNodeDisk")) {
      state.provisionNodeDiskCalls.push(body);
      const beforeFulfill = state.provisionNodeDiskBeforeFulfillQueue.shift();
      if (beforeFulfill) {
        await beforeFulfill();
      }
      const devPath = String(body.devPath ?? "");
      if (
        state.failNextProvisionDiskMessage &&
        (!state.failProvisionDiskOnDevPath || state.failProvisionDiskOnDevPath === devPath)
      ) {
        const failMsg = state.failNextProvisionDiskMessage;
        state.failNextProvisionDiskMessage = "";
        state.failProvisionDiskOnDevPath = "";
        await route.fulfill({
          status: 400,
          headers: CORS_HEADERS,
          contentType: "application/json",
          body: JSON.stringify({ code: "failed_precondition", message: failMsg }),
        });
        return;
      }
      const nodeName = String(body.nodeName ?? "");
      const stableId = String(body.stableId ?? "");
      const poolName = String(body.poolName ?? "longhorn-rwx");
      const setDef = Boolean(body.setDefault);
      const rawTarget = body.target;
      const targetNum =
        typeof rawTarget === "number"
          ? rawTarget
          : String(rawTarget).includes("LOCAL_PATH")
            ? 1
            : String(rawTarget).includes("ROOK_CEPH")
              ? 3
              : 2;
      const ownerLabel =
        targetNum === 1 ? "Local-Path" : targetNum === 3 ? "Rook-Ceph" : "Longhorn";
      const backendId =
        targetNum === 1 ? "local-path" : targetNum === 3 ? "rook-ceph" : "longhorn";
      const csiDriver =
        targetNum === 1
          ? "rancher.io/local-path"
          : targetNum === 3
            ? "rook-ceph.rbd.csi.ceph.com"
            : "driver.longhorn.io";
      const talosApplied = state.talosInClusterApiAvailable || targetNum === 3;
      const disk = state.nodeDisks.find(
        (d) => String(d.nodeName ?? "") === nodeName && String(d.stableId ?? "") === stableId
      );
      if (disk) {
        disk.classification = targetNum === 3 ? 2 : 3;
        disk.claimedBy = ownerLabel;
        disk.claimPhase = talosApplied ? 4 : 2;
        if (targetNum !== 3 && talosApplied) {
          disk.mountpoint = "/var/mnt/ark-provisioned";
        }
      }
      let pool = state.storagePools.find((p) => p.name === poolName);
      if (!pool) {
        if (setDef && !state.keepDefaultPoolReconciling) {
          for (const p of state.storagePools) {
            p.defaultPool = false;
          }
        }
        pool = {
          name: poolName,
          csiDriver,
          totalBytes: String(disk?.sizeBytes ?? "53687091200"),
          usedBytes: "0",
          supportsRwx: targetNum === 2,
          defaultPool: setDef && !state.keepDefaultPoolReconciling,
          backendId,
          boundPvcCount: 0,
          reclaimPolicy: "Retain",
          volumeBindingMode: "WaitForFirstConsumer",
          parameters: {},
          draining: false,
        };
        state.storagePools.push(pool);
      } else if (setDef && !state.keepDefaultPoolReconciling) {
        for (const p of state.storagePools) {
          p.defaultPool = p.name === poolName;
        }
      }
      const backend = state.storageBackends.find((b) => b.id === backendId);
      if (backend) {
        backend.enabled = true;
        backend.status = 3;
        backend.statusDetail = "Active";
      }
      await ok({
        disk,
        backend,
        pool,
        talosPatchApplied: talosApplied,
        guidedTalosPatchYaml: talosApplied
          ? ""
          : `apiVersion: v1alpha1\nkind: UserVolumeConfig\nname: ark-guided\nprovisioning:\n  diskSelector:\n    match: 'disk.wwid == "${String(disk?.wwn ?? "naa.5000")}"'`,
        guidedTalosctlCommand: talosApplied
          ? ""
          : `talosctl -n 192.168.10.11 patch mc --patch-file /tmp/ark-user-vol.yaml`,
        receipt: {
          revision: { id: state.headRev, committedAt: new Date().toISOString() },
          timing: { preflightUs: 19, dryRunMs: 3, reconcileMs: 6 },
          activityId: `act-disk-${Date.now()}`,
        },
      });
      return;
    }
    if (url.endsWith("StorageService/ListVolumes")) {
      await ok({
        volumes: state.volumes.filter((v) => String(v.tenantId || "prod-core") === reqTenant),
      });
      return;
    }
    if (url.endsWith("NodeService/ListNodes")) {
      await ok({ nodes: state.nodes, singleNodeCluster: state.singleNodeCluster });
      return;
    }
    if (url.endsWith("NodeService/PlanNodeUpgrade")) {
      state.planUpgradeCalls.push(body);
      const targetVer = String(body.targetTalosVersion ?? "v1.9.6");
      if (targetVer === "bad" || !targetVer.startsWith("v")) {
        await route.fulfill({
          status: 400,
          headers: CORS_HEADERS,
          contentType: "application/json",
          body: JSON.stringify({ code: "invalid_argument", message: `Unsupported Talos version ${targetVer}` }),
        });
        return;
      }
      const digest = targetVer === "v1.9.7" ? "digest-v197" : `digest-${targetVer.replace(/[^a-z0-9]/gi, "")}`;
      await ok({
        plan: {
          nodeName: String(body.name ?? "ark-node-01"),
          currentTalosVersion: "v1.9.5",
          targetTalosVersion: targetVer,
          currentSlot: "A",
          targetSlot: "B",
          mode: 2,
          requiresShutdownConfirmation: true,
          impactedVmNames: state.workloads.map((w) => String(w.name)),
          impactedPodCount: 0,
          steps: [],
          planDigest: digest,
        },
      });
      return;
    }
    if (url.endsWith("NodeService/StartNodeUpgrade")) {
      state.startUpgradeCalls.push(body);
      await ok({ upgradeId: "upg-e2e-001", phase: 10 });
      return;
    }
    if (url.endsWith("NodeService/WatchNodeUpgrade")) {
      const payload = Buffer.concat([
        encodeConnectFrame({
          event: {
            nodeName: "ark-node-01",
            phase: 10,
            activeStep: 1,
            message: "Upgrade completed",
            bootloaderRolledBack: false,
          },
        }),
        encodeConnectEndFrame(),
      ]);
      await route.fulfill({
        status: 200,
        headers: CORS_HEADERS,
        contentType: "application/connect+json",
        body: payload,
      });
      return;
    }
    if (url.endsWith("ActivityService/ListActivities")) {
      state.listActivitiesCalls.push(body as Record<string, unknown>);
      const delayMs = state.delayRefreshMsByTenant[reqTenant] ?? 0;
      if (delayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
      const filterTenant = String(body.tenantId ?? "");
      const query = String(body.query ?? "").toLowerCase();
      let events = filterTenant
        ? state.activities.filter((a) => String(a.tenantId || "prod-core") === filterTenant)
        : state.activities;
      if (filterTenant === "system" && query === "plugin") {
        events = events.filter((a) => {
          const actions = (a.actions as Array<Record<string, unknown>> | undefined) ?? [];
          return actions.some(
            (item) =>
              item.targetKind === "Plugin" ||
              item.actionType === 30 ||
              item.actionType === 31 ||
              item.actionType === 32
          );
        });
      }
      await ok({ events });
      return;
    }
    if (url.endsWith("PluginService/ListPlugins")) {
      await ok({ plugins: [] });
      return;
    }
    if (url.endsWith("ImageService/WatchImages")) {
      const nextScript = state.watchImagesScriptQueue.shift();
      if (nextScript) {
        if (nextScript.clearImagesOnServe) {
          state.images = [];
        }
        const parts = [
          ...nextScript.frames.map((frame) => encodeConnectFrame(frame)),
          encodeConnectEndFrame(),
        ];
        await route.fulfill({
          status: 200,
          headers: CORS_HEADERS,
          contentType: "application/connect+json",
          body: Buffer.concat(parts),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        headers: CORS_HEADERS,
        contentType: "application/connect+json",
        body: encodeConnectEndFrame(),
      });
      return;
    }
    if (
      url.endsWith("WorkloadService/WatchWorkloads") ||
      url.endsWith("ActivityService/WatchActivities")
    ) {
      await route.fulfill({
        status: 200,
        headers: CORS_HEADERS,
        contentType: "application/connect+json",
        body: encodeConnectEndFrame(),
      });
      return;
    }

    if (url.endsWith("NetworkService/GetTopology")) {
      const delayMs = state.delayGetTopologyMsByTenant[reqTenant] ?? 0;
      if (delayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
      await ok({ topology: currentTopology(reqTenant) });
      return;
    }
    if (url.endsWith("NetworkService/WatchTopology")) {
      const delayMs =
        state.delayWatchTopologyMsByTenant[reqTenant] ??
        state.delayGetTopologyMsByTenant[reqTenant] ??
        0;
      if (delayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
      const script = state.watchTopologyScriptQueue.shift();
      const chunks = script
        ? script.frames.map((frame) => {
            frame.mutateState?.();
            return encodeConnectFrame({ topology: currentTopology(reqTenant) });
          })
        : [encodeConnectFrame({ topology: currentTopology(reqTenant) })];
      const payload = Buffer.concat([...chunks, encodeConnectEndFrame()]);
      await route.fulfill({
        status: 200,
        headers: CORS_HEADERS,
        contentType: "application/connect+json",
        body: payload,
      });
      return;
    }
    if (url.endsWith("NetworkDiagnosticsService/TracePacket")) {
      if (state.failNextTracePacketMessage) {
        const msg = state.failNextTracePacketMessage;
        state.failNextTracePacketMessage = "";
        await route.fulfill({
          status: 400,
          headers: CORS_HEADERS,
          contentType: "application/json",
          body: JSON.stringify({ code: "invalid_argument", message: msg }),
        });
        return;
      }
      await ok({
        finalVerdict: 1,
        summary: "tcp/5432 ALLOW via lr-vpc-prod (2 ACL hits)",
        engineMode: "ovn-trace-live",
        durationMs: 7,
        hops: [
          {
            index: 1,
            kind: 1,
            datapathName: "vm-api-01",
            nodeId: "wl-api-01",
            direction: 2,
            matchedRuleId: "acl-egress-01",
            matchedFlow: "outport == ls_edge && tcp.dst == 5432 -> allow",
            verdict: 1,
            simulatedLatencyUs: 120,
            detail: "Egress port check passed",
          },
          {
            index: 2,
            kind: 6,
            datapathName: "vm-db-primary-01",
            nodeId: "wl-vm-db-01",
            direction: 1,
            matchedRuleId: "acl-db-5432",
            matchedFlow: "inport == ls_prod && tcp.dst == 5432 -> allow",
            verdict: 1,
            simulatedLatencyUs: 180,
            detail: "Destination ACL allowed",
          },
        ],
      });
      return;
    }
    if (url.endsWith("PatchBayService/RewireWorkloadNic")) {
      const delayMs = state.delayRewireMsByTenant[reqTenant] ?? 0;
      if (delayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
      state.lastRewirePayload = body;
      state.rewireCalls.push(body);
      const wlId = String(body.workloadId ?? "wl-api-01");
      const nicName = String(body.nicName ?? "eth0");
      const targetSub = String(body.targetSubnetId ?? "sub-prod");
      const allocatedIp = reqTenant === "staging-edge" ? "10.30.1.88" : "10.20.1.88";
      const wl = state.workloads.find((w) => w.id === wlId);
      const stagedOnly = Boolean(body.dryRunOnly) || Number(body.mode) === 2;
      if (stagedOnly) {
        if (state.failNextStagedRewire) {
          state.failNextStagedRewire = false;
          await ok({
            workload: wl,
            allocatedIp: "",
            validation: {
              valid: false,
              timing: { preflightUs: 90, dryRunMs: 3, reconcileMs: 0 },
              results: [
                {
                  operationId: `op-rewire-${nicName}`,
                  passed: false,
                  stage: "DRY_RUN",
                  field: "ip_address",
                  errorCode: "IP_CONFLICT",
                  errorMessage: "IP_CONFLICT: subnet address exhausted",
                },
              ],
              executionOrderIds: [],
              headRevisionId: state.headRev,
            },
          });
          return;
        }
        await ok({
          workload: wl,
          allocatedIp,
          stagedOperation: {
            operationId: `op-rewire-${nicName}`,
            action: 2,
            kind: 1,
            tenantId: reqTenant,
            targetName: String(wl?.name ?? "vm-api-01"),
            partialNicRewire: true,
            patchUpdate: true,
            spec: { nics: [{ nic_name: nicName, subnet_id: targetSub, ip_address: allocatedIp }] },
          },
          validation: {
            valid: true,
            timing: { preflightUs: 100, dryRunMs: 4, reconcileMs: 0 },
            results: [
              {
                operationId: `op-rewire-${nicName}`,
                passed: true,
                stage: "DRY_RUN",
                field: "",
                errorCode: "",
                errorMessage: "",
              },
            ],
            executionOrderIds: [`op-rewire-${nicName}`],
            headRevisionId: state.headRev,
          },
        });
        return;
      }
      if (wl) {
        const spec = wl.spec as { nics: Array<Record<string, unknown>> };
        const idx = spec.nics.findIndex((n) => n.nicName === nicName);
        if (idx >= 0) {
          spec.nics[idx] = {
            ...spec.nics[idx],
            subnetId: targetSub,
            ipAddress: allocatedIp,
          };
        }
      }
      state.rewired = true;
      state.headRev = "rev-003";
      await ok({
        workload: wl,
        allocatedIp,
        receipt: { revision: { id: "rev-003", committedAt: "2026-12-05T09:10:00Z" } },
      });
      return;
    }

    if (url.endsWith("ActivityService/SimulateRollback")) {
      const targetAct = state.activities.find((a) => a.id === body.activityId) ?? state.activities[0];
      await ok({
        impact: {
          targetRevisionId: String(targetAct?.revisionId ?? "rev-002"),
          teardownEffects: ["Delete VirtualMachine vm-db-primary-01"],
          restoreEffects: [],
          safeDryRunPassed: true,
          blockerReason: "",
        },
      });
      return;
    }

    if (url.endsWith("ActivityService/GetRevisionSnapshot")) {
      const revId = String(body.revisionId ?? "rev-001");
      if (revId === "rev-002" && state.delayRev002Ms > 0) {
        await new Promise((resolve) => setTimeout(resolve, state.delayRev002Ms));
      }
      const isOld = revId === "rev-001";
      await ok({
        revisionId: revId,
        headRevisionId: state.headRev,
        title: isOld ? "Provision initial cluster workloads" : "Scale vm-db-primary-01",
        actor: "operator@ark.local",
        resources: [
          {
            kind: "VirtualMachine",
            id: "wl-vm-db-01",
            name: "vm-db-primary-01",
            summary: isOld ? "2 vCPU · 8192 MiB" : "4 vCPU · 8192 MiB",
            diffVsHead: isOld && !state.restored ? 2 : 1,
            attributes: {},
            deltasVsHead: isOld && !state.restored
              ? [{ field: "spec.vcpu", beforeValue: "4", afterValue: "2" }]
              : [],
          },
        ],
      });
      return;
    }
    if (url.endsWith("TimeMachineService/SimulateCherryPickRestore")) {
      if (state.simulateCherryPickUnimplemented) {
        await route.fulfill({
          status: 404,
          headers: CORS_HEADERS,
          contentType: "application/json",
          body: JSON.stringify({ code: "unimplemented", message: "TimeMachineService disabled" }),
        });
        return;
      }
      await ok({
        impact: {
          sourceRevisionId: String(body.sourceRevisionId ?? "rev-001"),
          headRevisionId: state.headRev,
          resourceKind: String(body.resourceKind ?? "VirtualMachine"),
          targetName: String(body.targetName ?? "vm-db-primary-01"),
          restoreAction: 2,
          deltas: [{ field: "spec.vcpu", beforeValue: "4", afterValue: "2" }],
          effects: ["Revert vm-db-primary-01 vCPU from 4 to 2 while preserving unrelated workloads"],
          safeDryRunPassed: true,
          conflictCode: "",
          blockerReason: "",
          timing: { preflightUs: 210, dryRunMs: 9, reconcileMs: 0 },
        },
      });
      return;
    }
    if (url.endsWith("TimeMachineService/ExecuteCherryPickRestore")) {
      const delayMs = state.delayExecuteRestoreMsByTenant[reqTenant] ?? 0;
      if (delayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
      state.restored = true;
      state.headRev = "rev-004";
      const target = state.workloads.find((w) => w.name === "vm-db-primary-01");
      if (target) {
        (target.spec as { vcpu: number }).vcpu = 2;
      }
      const ev = {
        id: "act-cherry-01",
        tenantId: "prod-core",
        revisionId: "rev-004",
        title: "Cherry-pick restore vm-db-primary-01 to rev-001",
        actor: "operator@ark.local",
        sourceIp: "10.0.1.5",
        status: 1,
        actions: [
          {
            actionType: 18,
            badgeLabel: "CHERRY PICK",
            targetKind: "VirtualMachine",
            targetName: "vm-db-primary-01",
            summary: "Restored vCPU to 2",
            deltas: [{ field: "spec.vcpu", beforeValue: "4", afterValue: "2" }],
            stateLabel: "Applied",
          },
        ],
        occurredAt: "2026-12-05T09:15:00Z",
      };
      state.activities.unshift(ev);
      await ok({
        restoreEvent: ev,
        receipt: { revision: { id: "rev-004", committedAt: "2026-12-05T09:15:00Z" }, activityId: ev.id },
      });
      return;
    }

    if (url.endsWith("IntentService/CompileIntent")) {
      const reqTenant = String(body.tenantId || "prod-core");
      const reqHeadRev = state.headRevByTenant[reqTenant] ?? state.headRev;
      const prompt = String(body.prompt ?? "app-01");
      state.compileCalls.push(prompt);
      let compileDelayMs = 0;
      for (const [needle, ms] of Object.entries(state.delayCompileMsByPrompt)) {
        if (ms > 0 && prompt.includes(needle)) {
          compileDelayMs = ms;
          break;
        }
      }
      if (compileDelayMs > 0) {
        await new Promise((r) => setTimeout(r, compileDelayMs));
      }
      const isSecondDraft = prompt.includes("app-02");
      const target = isSecondDraft ? "app-02" : prompt.includes("app-01") ? "app-01" : "jev-vm-01";
      const ghostId = isSecondDraft ? "ghost-e2e-002" : "ghost-e2e-001";
      const opId = isSecondDraft ? "op-jev-2" : "op-jev-1";
      const staticIP = isSecondDraft ? "10.20.1.78" : "10.20.1.77";
      const digest = isSecondDraft ? "sha256:e2edigest002" : "sha256:e2edigest001";
      const defaultSubnet = reqTenant === "staging-edge" ? "sub-staging" : "sub-prod";
      await ok({
        mode: 2,
        comment: `Jev plan for ${target}`,
        engineSource: 1,
        modelId: "gemini-3.5-flash-lite",
        fallbackReason: "",
        operations: [
          {
            operationId: opId,
            action: 1,
            kind: 1,
            tenantId: reqTenant,
            targetName: target,
            sourceGhostDraftId: ghostId,
            spec: {
              name: target,
              vcpu: 4,
              memory_mib: 8192,
              image_ref: "registry.ark.internal/ubuntu-24.04:lts",
              nics: [{ nic_name: "eth0", subnet_id: defaultSubnet, ip_address: staticIP }],
            },
          },
        ],
        ghostPreview: {
          stagedOnly: true,
          autoCommit: false,
          requiresConfirmation: true,
          decisionSummary: `Gemini planned ${target} (4 vCPU, 8 GiB) on ${defaultSubnet}`,
          reasoningTags: ["gemini-decision"],
          resourceDiffs: [],
          ghostDraftId: ghostId,
          operationsDigest: digest,
          headRevisionId: reqHeadRev,
        },
        validation: {
          valid: true,
          timing: { preflightUs: 190, dryRunMs: 8, reconcileMs: 0 },
          results: [
            { operationId: opId, passed: true, stage: "DRY_RUN", field: "", errorCode: "", errorMessage: "" },
          ],
          executionOrderIds: [opId],
          headRevisionId: reqHeadRev,
          operationsDigest: digest,
          ghostDraftId: ghostId,
        },
      });
      return;
    }

    if (url.endsWith("TransactionService/ValidateTransaction")) {
      state.validateCalls += 1;
      const delayMs = state.delayNextValidateMs;
      if (delayMs > 0) {
        state.delayNextValidateMs = 0;
      }
      const failMsg = state.failNextValidateMessage;
      if (failMsg) {
        state.failNextValidateMessage = "";
      }
      if (delayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
      if (failMsg) {
        await route.fulfill({
          status: 400,
          headers: CORS_HEADERS,
          contentType: "application/json",
          body: JSON.stringify({ code: "invalid_argument", message: failMsg }),
        });
        return;
      }
      state.lastValidatePayload = body;
      const ops = (body.operations as Array<Record<string, unknown>>) ?? [];
      const reqTenant = String(ops[0]?.tenantId || "prod-core");
      const reqHeadRev = state.headRevByTenant[reqTenant] ?? state.headRev;
      const orderIds = ops.map((o) => String(o.operationId ?? ""));
      const ghostDraftId = String(body.ghostDraftId ?? "");
      await ok({
        valid: true,
        timing: { preflightUs: 240, dryRunMs: 12, reconcileMs: 0 },
        executionOrderIds: orderIds.reverse(),
        headRevisionId: reqHeadRev,
        operationsDigest: ghostDraftId ? "sha256:revalidated" : "",
        ghostDraftId,
        results: ops.map((o) => ({
          operationId: String(o.operationId ?? ""),
          passed: true,
          stage: "DRY_RUN",
          field: "",
          errorCode: "",
          errorMessage: "",
        })),
      });
      return;
    }

    if (url.endsWith("TransactionService/CommitTransaction")) {
      state.commitCalls += 1;
      const delayMs = state.delayNextCommitMs;
      if (delayMs > 0) {
        state.delayNextCommitMs = 0;
      }
      const failMsg = state.failNextCommitMessage;
      if (failMsg) {
        state.failNextCommitMessage = "";
      }
      if (delayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
      if (failMsg) {
        await route.fulfill({
          status: 400,
          headers: CORS_HEADERS,
          contentType: "application/json",
          body: JSON.stringify({ code: "aborted", message: failMsg }),
        });
        return;
      }
      state.lastCommitPayload = body;
      const ops = (body.operations as Array<Record<string, unknown>>) ?? [];
      const reqTenant = String(ops[0]?.tenantId || "prod-core");
      const nextRev = reqTenant === "staging-edge" ? "rev-staging-02" : "rev-005";
      for (const op of ops) {
        const opTenant = String(op.tenantId || reqTenant);
        const spec = (op.spec as Record<string, unknown>) ?? {};
        if (Number(op.kind) === 4) {
          state.subnets.push({
            id: String(op.targetName),
            tenantId: opTenant,
            vpcId: String(spec.vpc_id ?? (opTenant === "staging-edge" ? "vpc-staging" : "vpc-prod")),
            name: String(op.targetName),
            cidrBlock: String(spec.cidr_block ?? "10.20.4.0/24"),
            gatewayIp: String(spec.gateway_ip ?? "10.20.4.1"),
            vlanId: Number(spec.vlan_id ?? 40),
            mtu: 9000,
            natOutgoing: true,
            allocatedIps: 0,
            totalIps: 253,
            synced: true,
          });
        } else if (Number(op.kind) === 6) {
          state.volumes.push({
            id: `vol-${op.targetName}`,
            tenantId: opTenant,
            name: String(op.targetName),
            poolName: String(spec.pool_name ?? "local-path"),
            sizeGib: String(spec.size_gib ?? 100),
            accessMode: 1,
            attachedWorkloadId: "",
            status: 2,
          });
        } else {
          state.workloads.unshift({
            id: `wl-${op.targetName}`,
            tenantId: opTenant,
            name: String(op.targetName),
            kind: 1,
            status: 2,
            statusDetail: "Running",
            nodeName: "ark-node-01",
            spec: {
              vcpu: Number(spec.vcpu ?? 4),
              memoryMib: String(spec.memory_mib ?? 8192),
              imageRef: "registry.ark.internal/ubuntu-24.04:lts",
              gpuProfile: "",
              nics: [
                {
                  nicName: "eth0",
                  subnetId: opTenant === "staging-edge" ? "sub-staging" : "sub-prod",
                  ipAddress: "10.20.1.77",
                  vlanId: 20,
                },
              ],
              volumes: [],
              labels: {},
            },
            telemetry: { cpuPercent: 5, memoryUsedMib: "512", diskIops: "20", netRxBps: "100", netTxBps: "100" },
            revision: { id: nextRev, committedAt: "2026-12-05T09:20:00Z" },
            relations: {
              vpcId: opTenant === "staging-edge" ? "vpc-staging" : "vpc-prod",
              subnetId: opTenant === "staging-edge" ? "sub-staging" : "sub-prod",
              nodeId: "ark-node-01",
              volumeIds: [],
            },
          });
        }
      }
      state.headRevByTenant[reqTenant] = nextRev;
      if (reqTenant === "prod-core") {
        state.headRev = nextRev;
      }
      const actId = reqTenant === "staging-edge" ? "act-commit-staging-02" : "act-commit-05";
      const commitActivity = {
        id: actId,
        tenantId: reqTenant,
        revisionId: nextRev,
        title: String(body.comment ?? "Staged batch commit"),
        actor: "operator@ark.local",
        sourceIp: "10.0.1.5",
        status: 1,
        actions: [],
        occurredAt: "2026-12-05T09:20:00Z",
      };
      state.activities.unshift(commitActivity);
      await ok({
        receipt: { revision: { id: nextRev, committedAt: "2026-12-05T09:20:00Z" }, activityId: actId },
        activity: commitActivity,
      });
      return;
    }

    if (url.endsWith("PluginService/WatchPlugins")) {
      const frames = state.plugins.map((p) =>
        encodeConnectFrame({ eventType: 1, plugin: p })
      );
      frames.push(encodeConnectEndFrame());
      await route.fulfill({
        status: 200,
        headers: CORS_HEADERS,
        contentType: "application/connect+json",
        body: Buffer.concat(frames),
      });
      return;
    }
    if (url.endsWith("PluginService/ListPlugins")) {
      await ok({ plugins: state.plugins });
      return;
    }
    if (url.endsWith("PluginService/EnablePlugin")) {
      const id = String(body.id ?? "");
      const plugin = state.plugins.find((p) => p.id === id);
      if (plugin) {
        plugin.status = 3;
        plugin.readyPods = 1;
        plugin.desiredPods = 1;
        plugin.helmReleaseReady = true;
        if (typeof body.configJson === "string" && body.configJson) {
          plugin.configJson = body.configJson;
        }
        const endpoints: Record<string, string> = {
          "ext-dns-dhcp": "http://ext-dns-dhcp.ark-plugins.svc:8091",
          "faas-kata": "http://faas-kata.ark-plugins.svc:8092",
          "ai-jev-mcp": "http://ai-jev-mcp.ark-plugins.svc:8093/mcp",
          "warm-migrator": "http://warm-migrator.ark-plugins.svc:8094",
        };
        plugin.activeEndpoint = endpoints[id] ?? "";
      }
      await ok({
        plugin,
        receipt: { revision: { id: "rev-plug-enable", committedAt: "2026-12-20T18:00:00Z" } },
      });
      return;
    }
    if (url.endsWith("PluginService/DisablePlugin")) {
      const id = String(body.id ?? "");
      const plugin = state.plugins.find((p) => p.id === id);
      if (plugin) {
        plugin.status = 5;
        plugin.readyPods = 0;
        plugin.desiredPods = 0;
        plugin.activeEndpoint = "";
      }
      await ok({
        plugin,
        receipt: { revision: { id: "rev-plug-disable", committedAt: "2026-12-20T18:01:00Z" } },
      });
      return;
    }
    if (url.endsWith("PluginConfigService/UpdatePluginConfig")) {
      state.pluginConfigCalls.push(body);
      if (state.failNextPluginConfigMessage) {
        const msg = state.failNextPluginConfigMessage;
        state.failNextPluginConfigMessage = "";
        await route.fulfill({
          status: 400,
          headers: CORS_HEADERS,
          contentType: "application/json",
          body: JSON.stringify({ code: "invalid_argument", message: msg }),
        });
        return;
      }
      const id = String(body.id ?? "");
      const plugin = state.plugins.find((p) => p.id === id);
      if (plugin) {
        if (typeof body.configJson === "string") {
          plugin.configJson = body.configJson;
        }
        const secretValues = (body.secretValues as Record<string, string> | undefined) ?? {};
        const deleteKeys = (body.deleteSecretKeys as string[] | undefined) ?? [];
        const keys = (plugin.secretKeys as Array<Record<string, unknown>> | undefined) ?? [];
        for (const entry of keys) {
          const k = String(entry.key ?? "");
          if (deleteKeys.includes(k)) entry.configured = false;
          if (secretValues[k]) entry.configured = true;
        }
      }
      await ok({
        plugin,
        receipt: { revision: { id: "rev-plug-cfg", committedAt: "2026-12-20T18:02:00Z" } },
      });
      return;
    }
    if (url.endsWith("DnsDhcpService/GetDnsDhcpStatus")) {
      await ok({
        zone: "prod.ark.internal",
        leaseCount: 1,
        lastSerial: 42,
        targets: [
          { target: "coredns", configured: true, synced: true, statusCode: 200, message: "zone synced" },
          { target: "kea", configured: true, synced: true, statusCode: 200, message: "subnet4 synced" },
          { target: "powerdns", configured: true, synced: true, statusCode: 200, message: "rrsets synced" },
          { target: "technitium", configured: false, synced: false, statusCode: 0, message: "optional" },
        ],
      });
      return;
    }
    if (url.endsWith("DnsDhcpService/PreviewDnsDhcpSync")) {
      await ok({
        zone: "prod.ark.internal",
        serial: 42,
        leases: [
          {
            hostname: "vm-db-primary-01.prod.ark.internal",
            ipAddress: "10.20.1.10",
            macAddress: "52:54:00:a1:2c:09",
            subnetId: "sub-prod",
            subnetCidr: "10.20.1.0/24",
            gatewayIp: "10.20.1.1",
            ttlSeconds: 300,
            workloadId: "wl-vm-db-01",
          },
        ],
        corednsZone: "$ORIGIN prod.ark.internal.\nvm-db-primary-01 IN A 10.20.1.10",
        keaConfigJson: JSON.stringify({ Dhcp4: { subnet4: [{ id: 1, subnet: "10.20.1.0/24" }] } }),
        powerdnsRrsetsJson: JSON.stringify({ rrsets: [{ name: "vm-db-primary-01.prod.ark.internal.", type: "A" }] }),
      });
      return;
    }
    if (url.endsWith("DnsDhcpService/TriggerDnsDhcpSync")) {
      state.dnsSyncCalls.push(body);
      await ok({
        zone: "prod.ark.internal",
        serial: 43,
        leaseCount: 1,
        targets: [
          { target: "coredns", configured: true, synced: true, statusCode: 200, message: "zone synced" },
        ],
        syncedAt: "2026-12-20T18:03:00Z",
      });
      return;
    }
    if (url.endsWith("FaasService/ListFaasFunctions")) {
      await ok({ functions: state.faasFunctions });
      return;
    }
    if (url.endsWith("FaasService/WatchFaasFunctions")) {
      const frames = state.faasFunctions.map((fn) =>
        encodeConnectFrame({ eventType: 1, function: fn })
      );
      frames.push(encodeConnectEndFrame());
      await route.fulfill({
        status: 200,
        headers: CORS_HEADERS,
        contentType: "application/connect+json",
        body: Buffer.concat(frames),
      });
      return;
    }
    if (url.endsWith("FaasService/CreateFaasFunction")) {
      const fn = {
        name: String(body.name ?? "echo-fn"),
        image: String(body.image ?? "ghcr.io/ark-cloud-repo/faas-echo:v1"),
        runtimeClassName: String(body.runtimeClassName ?? "kata"),
        resolvedRuntimeHandler: "kata",
        idleTtlSeconds: Number(body.idleTtlSeconds ?? 60),
        maxConcurrency: Number(body.maxConcurrency ?? 10),
        minReplicas: 0,
        maxReplicas: 1,
        phase: 1,
        readyReplicas: 0,
        desiredReplicas: 0,
        activeRequests: 0,
        coldStarts: "0",
        coalescedWaits: "0",
        endpoint: "",
      };
      state.faasFunctions = [...state.faasFunctions.filter((f) => f.name !== fn.name), fn];
      await ok({ function: fn });
      return;
    }
    if (url.endsWith("FaasService/DeleteFaasFunction")) {
      const fnName = String(body.name ?? "");
      state.faasFunctions = state.faasFunctions.filter((f) => f.name !== fnName);
      await ok({});
      return;
    }
    if (url.endsWith("FaasService/InvokeFaasFunction")) {
      const fnName = String(body.name ?? "");
      const fn = state.faasFunctions.find((f) => f.name === fnName);
      if (fn) {
        fn.phase = 3;
        fn.readyReplicas = 1;
        fn.desiredReplicas = 1;
        fn.coldStarts = "1";
      }
      const respBody = Buffer.from(JSON.stringify({ ok: true, fn: fnName }), "utf-8").toString("base64");
      await ok({
        statusCode: 200,
        body: respBody,
        contentType: "application/json",
        durationMs: 412,
        coldStarted: true,
      });
      return;
    }
    if (url.endsWith("MigrationService/DiscoverSourceVms")) {
      await ok({ vms: state.discoveredVms });
      return;
    }
    if (url.endsWith("MigrationService/ListMigrations")) {
      await ok({ jobs: state.migrationJobs });
      return;
    }
    if (url.endsWith("MigrationService/WatchMigrations")) {
      const frames = state.migrationJobs.map((job) =>
        encodeConnectFrame({ eventType: 1, job })
      );
      frames.push(encodeConnectEndFrame());
      await route.fulfill({
        status: 200,
        headers: CORS_HEADERS,
        contentType: "application/connect+json",
        body: Buffer.concat(frames),
      });
      return;
    }
    if (url.endsWith("MigrationService/StartMigration")) {
      const job = {
        id: `mig-${state.migrationJobs.length + 1}`,
        name: String(body.targetVmName ?? "migrated-vm"),
        tenantId: String(body.tenantId ?? "prod-core"),
        provider: 1,
        sourceEndpoint: "https://192.168.100.11:8006",
        sourceNode: "epyc",
        sourceVmId: String(body.sourceVmId ?? "2079"),
        phase: 3,
        phaseHistory: [1, 2, 3],
        sourceVmUntouched: true,
        readyForCutover: true,
        vcpu: 2,
        memoryMib: "2048",
        targetStoragePool: String(body.targetStoragePool ?? "local-path"),
        nicMappings: body.nicMappings ?? [],
        disks: [
          {
            diskId: "scsi0",
            sizeBytes: "1073741824",
            scannedBytes: "1073741824",
            transferredBytes: "536870912",
            zeroChunksSkipped: "536870912",
            targetDatavolume: "mig-dv-2079",
            sha256Checksum: "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
            progressPct: 100,
          },
        ],
        checkpointVersion: "3",
        overallProgressPct: 100,
      };
      state.migrationJobs.push(job);
      await ok({ job });
      return;
    }
    if (url.endsWith("MigrationService/AdvanceMigrationCutover")) {
      const job = state.migrationJobs.find((j) => j.id === body.id);
      if (job) {
        job.phase = 7;
        job.phaseHistory = [1, 2, 3, 4, 5, 6, 7];
        job.sourceVmUntouched = false;
        job.readyForCutover = false;
        job.checkpointVersion = "4";
        job.cutoverRevisionId = "rev-cutover-1";
      }
      await ok({ job });
      return;
    }
    if (url.endsWith("MigrationService/RollbackMigration")) {
      const job = state.migrationJobs.find((j) => j.id === body.id);
      if (job) {
        job.phase = 8;
        job.phaseHistory = [1, 2, 3, 8];
        job.readyForCutover = false;
        job.checkpointVersion = "4";
      }
      await ok({ job });
      return;
    }

    await ok({});
  });
}

describe("Ark Phase 5 UX Console", () => {
  let state: Phase5MockState;

  beforeEach(async ({ app, browser }) => {
    state = createPhase5State();
    await mountPhase5Mocks(browser, state);
    await app.open("/");
  });

  test("stages multi-resource ops to Draft Cart and commits atomic batch", async ({ screen }) => {
    await screen.getByTestId("tx-mode-toggle").tap();
    await screen.getByRole("button", "New Workload").tap();
    await screen.getByLabel("Workload Name").fill("vm-staged-01");
    await screen.getByLabel("Static IP").fill("10.20.1.55");
    await screen.getByRole("button", "Stage to Draft Cart").tap();
    await screen.getByTestId("draft-cart-drawer").waitFor();

    await screen.getByTestId("draft-validate-btn").tap();
    await screen.getByTestId("draft-validation-status").waitFor();
    await screen.getByTestId("draft-commit-btn").tap();

    await expect(screen.getByRole("cell", "vm-staged-01")).toBeVisible();
    await expect(screen.getByTestId("sync-status-pill")).toContainText("rev-005");
  });

  test("renders Spatial Patch-Bay stream, traces packets, and rewires NICs", async ({ screen }) => {
    await screen.getByRole("button", { name: /Networks/ }).tap();
    await screen.getByTestId("networks-tab-patchbay").tap();
    await screen.getByTestId("topo-node-wl-api-01").waitFor();

    await screen.getByTestId("run-trace-btn").tap();
    await screen.getByTestId("trace-result-card").waitFor();
    await screen.getByTestId("patchbay-rewire-workload").selectOption({ value: "wl-api-01" });
    await screen.getByTestId("patchbay-rewire-subnet").selectOption({ value: "sub-prod" });
    await screen.getByTestId("patchbay-rewire-btn").tap();
    await screen.getByTestId("patchbay-rewire-feedback").waitFor();

    await expect(screen.getByTestId("trace-result-card")).toContainText("ALLOW");
    await expect(screen.getByTestId("patchbay-rewire-feedback")).toContainText("10.20.1.88");
  });

  test("scrubs Visual Time-Machine slider and executes cherry-pick restore without raw Git/YAML", async ({ screen }) => {
    await screen.getByRole("button", "Audit History").tap();
    await screen.getByTestId("audit-tab-timemachine").tap();
    const slider = screen.getByTestId("timemachine-slider");
    await slider.fill("0");
    await screen.getByTestId("cherrypick-sim-vm-db-primary-01").waitFor();

    await screen.getByTestId("cherrypick-sim-vm-db-primary-01").tap();
    await screen.getByTestId("cherrypick-impact-panel").waitFor();
    await screen.getByTestId("cherrypick-exec-btn").tap();

    const panel = screen.getByTestId("timemachine-panel");
    await expect(panel).not.toContainText("apiVersion:");
    await expect(panel).not.toContainText("git ");
    await expect(screen.getByTestId("sync-status-pill")).toContainText("rev-004");
  });

  test("locks Commit button until Jev Ghost Blueprint is explicitly confirmed", async ({ screen }) => {
    await screen.getByRole("button", "Open Quick Jumper").tap();
    await screen.getByTestId("cmdk-mode-jev").tap();
    await screen.getByTestId("jev-prompt-input").fill("Create 4 vCPU VM app-01 in subnet sub-prod");
    await screen.getByTestId("jev-compile-btn").tap();
    await screen.getByTestId("jev-ghost-preview").waitFor();

    await screen.getByTestId("jev-stage-btn").tap();
    await screen.getByTestId("ghost-safety-card").waitFor();

    await expect(screen.getByTestId("draft-commit-btn")).toBeDisabled();
  });

  test("commits Jev AI Ghost Blueprint after explicit operator confirmation", async ({ screen }) => {
    await screen.getByRole("button", "Open Quick Jumper").tap();
    await screen.getByTestId("cmdk-mode-jev").tap();
    await screen.getByTestId("jev-prompt-input").fill("Create 4 vCPU VM app-01 in subnet sub-prod");
    await screen.getByTestId("jev-compile-btn").tap();
    await screen.getByTestId("jev-ghost-preview").waitFor();
    await screen.getByTestId("jev-stage-btn").tap();
    await screen.getByTestId("ghost-safety-card").waitFor();

    await screen.getByTestId("ghost-confirm-checkbox").check();
    await screen.getByTestId("draft-commit-btn").tap();

    await expect(screen.getByRole("cell", "app-01")).toBeVisible();
  });

  test("enforces Zero-Green Electric Violet palette with zero green styles", async ({ browser, screen }) => {
    await screen.getByTestId("sync-status-pill").waitFor();

    const greenNodes = await browser.evaluate(() => {
      const violations: string[] = [];
      const checkColor = (color: string) => {
        const m = color.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
        if (!m) return false;
        const r = Number(m[1]);
        const g = Number(m[2]);
        const b = Number(m[3]);
        return g > 140 && g > r + 25 && g > b + 20;
      };
      document.querySelectorAll("*").forEach((el) => {
        const st = window.getComputedStyle(el);
        if (checkColor(st.color) || checkColor(st.backgroundColor) || checkColor(st.borderColor)) {
          violations.push(el.tagName);
        }
      });
      return violations;
    });

    await expect(greenNodes).toHaveLength(0);
  });

  test("preserves ghost provenance across cart edits and requires revalidation before commit", async ({ screen }) => {
    await screen.getByRole("button", "Open Quick Jumper").tap();
    await screen.getByTestId("cmdk-mode-jev").tap();
    await screen.getByTestId("jev-prompt-input").fill("Create 4 vCPU VM app-01 in subnet sub-prod");
    await screen.getByTestId("jev-compile-btn").tap();
    await screen.getByTestId("jev-ghost-preview").waitFor();
    await screen.getByTestId("jev-stage-btn").tap();
    await screen.getByTestId("ghost-safety-card").waitFor();

    await screen.getByRole("button", "Close Draft Cart").tap();
    await screen.getByRole("button", "New Workload").tap();
    await screen.getByLabel("Workload Name").fill("vm-extra-01");
    await screen.getByLabel("Static IP").fill("10.20.1.66");
    await screen.getByRole("button", "Stage to Draft Cart").tap();

    await screen.getByTestId("ghost-revalidation-banner").waitFor();
    await expect(screen.getByTestId("ghost-confirm-checkbox")).toBeDisabled();
    await expect(screen.getByTestId("draft-commit-btn")).toBeDisabled();

    await screen.getByTestId("draft-validate-btn").tap();
    await screen.getByTestId("draft-validation-status").waitFor();
    await screen.getByTestId("ghost-confirm-checkbox").check();
    await screen.getByTestId("draft-commit-btn").tap();

    await expect(screen.getByRole("cell", "vm-extra-01")).toBeVisible();
    await expect(state.lastValidatePayload?.ghostDraftId).toBe("ghost-e2e-001");
    await expect(state.lastCommitPayload?.ghostDraftId).toBe("ghost-e2e-001");
    await expect(state.lastCommitPayload?.ghostConfirmed).toBe(true);
    await expect(state.lastCommitPayload?.expectedHeadRevisionId).toBe("rev-002");
    await expect((state.lastCommitPayload?.operations as unknown[]).length).toBe(2);
  });

  test("preserves existing normal cart ops when staging Jev ghost blueprint", async ({ screen }) => {
    await screen.getByTestId("tx-mode-toggle").tap();
    await screen.getByRole("button", "New Workload").tap();
    await screen.getByLabel("Workload Name").fill("vm-normal-first");
    await screen.getByLabel("Static IP").fill("10.20.1.51");
    await screen.getByRole("button", "Stage to Draft Cart").tap();
    await screen.getByTestId("draft-op-vm-normal-first").waitFor();

    await screen.getByRole("button", "Close Draft Cart").tap();
    await screen.getByRole("button", "Open Quick Jumper").tap();
    await screen.getByTestId("cmdk-mode-jev").tap();
    await screen.getByTestId("jev-prompt-input").fill("Create 4 vCPU VM app-01 in subnet sub-prod");
    await screen.getByTestId("jev-compile-btn").tap();
    await screen.getByTestId("jev-ghost-preview").waitFor();
    await screen.getByTestId("jev-stage-btn").tap();

    await expect(screen.getByTestId("draft-op-vm-normal-first")).toBeVisible();
    await expect(screen.getByTestId("draft-op-app-01")).toBeVisible();
    await screen.getByTestId("ghost-revalidation-banner").waitFor();
    await expect(screen.getByTestId("draft-commit-btn")).toBeDisabled();
  });

  test("ignores delayed stale Time-Machine responses after rapid scrub", async ({ screen }) => {
    state.delayRev002Ms = 350;
    await screen.getByRole("button", "Audit History").tap();
    await screen.getByTestId("audit-tab-timemachine").tap();
    const slider = screen.getByTestId("timemachine-slider");
    await slider.fill("0");
    await screen.getByTestId("cherrypick-sim-vm-db-primary-01").waitFor();

    await new Promise((resolve) => setTimeout(resolve, 450));
    await expect(screen.getByTestId("snapshot-resource-vm-db-primary-01")).toContainText("MODIFIED SINCE");

    await screen.getByTestId("cherrypick-sim-vm-db-primary-01").tap();
    await screen.getByTestId("cherrypick-impact-panel").waitFor();
    await expect(screen.getByTestId("cherrypick-exec-btn")).toBeEnabled();

    await slider.fill("1");
    await expect(screen.getByTestId("cherrypick-exec-btn")).toHaveCount(0);
  });

  test("rewires selected secondary NIC eth1 and refuses invalid staged rewire", async ({ screen }) => {
    await screen.getByRole("button", { name: /Networks/ }).tap();
    await screen.getByTestId("networks-tab-patchbay").tap();
    await screen.getByTestId("nic-handle-wl-api-01-eth0").waitFor();
    await screen.getByTestId("nic-handle-wl-api-01-eth1").waitFor();

    await screen.getByTestId("patchbay-rewire-workload").selectOption({ value: "wl-api-01" });
    await screen.getByTestId("patchbay-rewire-nic").selectOption({ value: "eth1" });
    await screen.getByTestId("patchbay-rewire-subnet").selectOption({ value: "sub-prod" });
    await screen.getByTestId("patchbay-rewire-btn").tap();
    await screen.getByTestId("patchbay-rewire-feedback").waitFor();
    await expect(state.lastRewirePayload?.nicName).toBe("eth1");

    await screen.getByTestId("tx-mode-toggle").tap();
    state.failNextStagedRewire = true;
    await screen.getByTestId("patchbay-rewire-nic").selectOption({ value: "eth0" });
    await screen.getByTestId("patchbay-rewire-btn").tap();
    await expect(screen.getByTestId("patchbay-rewire-feedback")).toContainText("IP_CONFLICT");
    await expect(screen.getByTestId("draft-cart-drawer")).toHaveCount(0);
  });

  test("prevents mixing two Ghost drafts and keeps ordinary ops when replacing", async ({ screen }) => {
    await screen.getByTestId("tx-mode-toggle").tap();
    await screen.getByRole("button", "New Workload").tap();
    await screen.getByLabel("Workload Name").fill("vm-normal-keep");
    await screen.getByLabel("Static IP").fill("10.20.1.51");
    await screen.getByRole("button", "Stage to Draft Cart").tap();
    await screen.getByTestId("draft-op-vm-normal-keep").waitFor();

    await screen.getByRole("button", "Close Draft Cart").tap();
    await screen.getByRole("button", "Open Quick Jumper").tap();
    await screen.getByTestId("cmdk-mode-jev").tap();
    await screen.getByTestId("jev-prompt-input").fill("Create 4 vCPU VM app-01 in subnet sub-prod");
    await screen.getByTestId("jev-compile-btn").tap();
    await screen.getByTestId("jev-ghost-preview").waitFor();
    await screen.getByTestId("jev-stage-btn").tap();
    await screen.getByTestId("draft-op-app-01").waitFor();

    await screen.getByRole("button", "Close Draft Cart").tap();
    await screen.getByRole("button", "Open Quick Jumper").tap();
    await screen.getByTestId("cmdk-mode-jev").tap();
    await screen.getByTestId("jev-prompt-input").fill("Create 4 vCPU VM app-02 in subnet sub-prod");
    await screen.getByTestId("jev-compile-btn").tap();
    await screen.getByTestId("jev-ghost-conflict-banner").waitFor();
    await screen.getByTestId("jev-keep-cart-btn").tap();

    await screen.getByTestId("draft-cart-trigger").tap();
    await expect(screen.getByTestId("draft-op-vm-normal-keep")).toBeVisible();
    await expect(screen.getByTestId("draft-op-app-01")).toBeVisible();
    await expect(screen.getByTestId("draft-op-app-02")).toHaveCount(0);

    await screen.getByRole("button", "Close Draft Cart").tap();
    await screen.getByRole("button", "Open Quick Jumper").tap();
    await screen.getByTestId("cmdk-mode-jev").tap();
    await screen.getByTestId("jev-prompt-input").fill("Create 4 vCPU VM app-02 in subnet sub-prod");
    await screen.getByTestId("jev-compile-btn").tap();
    await screen.getByTestId("jev-ghost-conflict-banner").waitFor();
    await screen.getByTestId("jev-replace-ghost-btn").tap();

    await expect(screen.getByTestId("draft-op-vm-normal-keep")).toBeVisible();
    await expect(screen.getByTestId("draft-op-app-02")).toBeVisible();
    await expect(screen.getByTestId("draft-op-app-01")).toHaveCount(0);

    await screen.getByTestId("draft-validate-btn").tap();
    await screen.getByTestId("draft-validation-status").waitFor();
    await expect(state.lastValidatePayload?.ghostDraftId).toBe("ghost-e2e-002");
    const sentOps = (state.lastValidatePayload?.operations as Array<Record<string, unknown>>) ?? [];
    await expect(sentOps.some((o) => o.sourceGhostDraftId === "ghost-e2e-001")).toBe(false);
    await expect(sentOps.filter((o) => o.sourceGhostDraftId === "ghost-e2e-002")).toHaveLength(1);
    await expect(sentOps).toHaveLength(2);
  });

  test("preserves ops queued while a batch commit is in flight", async ({ screen }) => {
    await screen.getByTestId("tx-mode-toggle").tap();
    await screen.getByRole("button", "New Workload").tap();
    await screen.getByLabel("Workload Name").fill("vm-first-batch");
    await screen.getByLabel("Static IP").fill("10.20.1.61");
    await screen.getByRole("button", "Stage to Draft Cart").tap();
    await screen.getByTestId("draft-op-vm-first-batch").waitFor();

    await screen.getByTestId("draft-validate-btn").tap();
    await screen.getByTestId("draft-validation-status").waitFor();

    state.delayNextCommitMs = 600;
    await screen.getByTestId("draft-commit-btn").tap();

    await screen.getByRole("button", "Close Draft Cart").tap();
    await screen.getByRole("button", "New Workload").tap();
    await screen.getByLabel("Workload Name").fill("vm-queued-inflight");
    await screen.getByLabel("Static IP").fill("10.20.1.62");
    await screen.getByRole("button", "Stage to Draft Cart").tap();

    await new Promise((resolve) => setTimeout(resolve, 750));
    await expect(screen.getByTestId("draft-cart-drawer")).toBeVisible();
    await expect(screen.getByTestId("draft-op-vm-queued-inflight")).toBeVisible();
    await expect(screen.getByTestId("draft-op-vm-first-batch")).toHaveCount(0);
    await expect(screen.getByTestId("draft-commit-btn")).toBeDisabled();
  });

  test("isolates Draft Cart and Ghost blueprint state per tenant across tenant switches", async ({ screen }) => {
    await screen.getByTestId("tx-mode-toggle").tap();
    await screen.getByRole("button", "Open Quick Jumper").tap();
    await screen.getByTestId("cmdk-mode-jev").tap();
    await screen.getByTestId("jev-prompt-input").fill("Create 4 vCPU VM app-01 in subnet sub-prod");
    await screen.getByTestId("jev-compile-btn").tap();
    await screen.getByTestId("jev-ghost-preview").waitFor();
    await screen.getByTestId("jev-stage-btn").tap();
    await screen.getByTestId("draft-op-app-01").waitFor();
    await expect(screen.getByTestId("draft-cart-trigger")).toContainText("Draft Cart (1)");
    await screen.getByRole("button", "Close Draft Cart").tap();

    await screen.getByLabel("Active Tenant").selectOption({ value: "staging-edge" });
    await expect(screen.getByTestId("draft-cart-trigger")).toContainText("Draft Cart (0)");
    await screen.getByRole("cell", "vm-staging-base").waitFor();

    await screen.getByTestId("draft-cart-trigger").tap();
    await expect(screen.getByTestId("draft-cart-drawer")).toContainText("tenant: staging-edge");
    await expect(screen.getByTestId("draft-op-app-01")).toHaveCount(0);
    await expect(screen.getByTestId("ghost-safety-card")).toHaveCount(0);
    await screen.getByRole("button", "Close Draft Cart").tap();

    await screen.getByRole("button", "New Workload").tap();
    await screen.getByLabel("Workload Name").fill("vm-stage-only");
    await screen.getByLabel("Static IP").fill("10.30.1.50");
    await screen.getByRole("button", "Stage to Draft Cart").tap();
    await screen.getByTestId("draft-op-vm-stage-only").waitFor();
    await expect(screen.getByTestId("draft-cart-trigger")).toContainText("Draft Cart (1)");

    await screen.getByTestId("draft-validate-btn").tap();
    await screen.getByTestId("draft-validation-status").waitFor();
    const stageValOps = (state.lastValidatePayload?.operations as Array<Record<string, unknown>>) ?? [];
    await expect(stageValOps).toHaveLength(1);
    await expect(stageValOps[0]?.tenantId).toBe("staging-edge");
    await expect(state.lastValidatePayload?.ghostDraftId ?? "").toBe("");
    await screen.getByRole("button", "Close Draft Cart").tap();

    await screen.getByLabel("Active Tenant").selectOption({ value: "prod-core" });
    await expect(screen.getByTestId("draft-cart-trigger")).toContainText("Draft Cart (1)");
    await screen.getByTestId("draft-cart-trigger").tap();
    await expect(screen.getByTestId("draft-cart-drawer")).toContainText("tenant: prod-core");
    await expect(screen.getByTestId("ghost-safety-card")).toBeVisible();
    await expect(screen.getByTestId("draft-op-app-01")).toBeVisible();
    await expect(screen.getByTestId("draft-op-vm-stage-only")).toHaveCount(0);

    await screen.getByTestId("draft-validate-btn").tap();
    await screen.getByTestId("draft-validation-status").waitFor();
    await screen.getByTestId("ghost-confirm-checkbox").check();
    await screen.getByTestId("draft-commit-btn").tap();
    await expect(screen.getByRole("cell", "app-01")).toBeVisible();

    const prodCommitOps = (state.lastCommitPayload?.operations as Array<Record<string, unknown>>) ?? [];
    await expect(prodCommitOps).toHaveLength(1);
    await expect(prodCommitOps[0]?.tenantId).toBe("prod-core");
    await expect(state.lastCommitPayload?.ghostDraftId).toBe("ghost-e2e-001");
    await expect(state.lastCommitPayload?.ghostConfirmed).toBe(true);
    await expect(state.lastCommitPayload?.expectedHeadRevisionId).toBe("rev-002");

    await screen.getByLabel("Active Tenant").selectOption({ value: "staging-edge" });
    await expect(screen.getByTestId("draft-cart-trigger")).toContainText("Draft Cart (1)");
    await screen.getByTestId("draft-cart-trigger").tap();
    await expect(screen.getByTestId("draft-op-vm-stage-only")).toBeVisible();
    await screen.getByTestId("draft-commit-btn").tap();
    await expect(screen.getByRole("cell", "vm-stage-only")).toBeVisible();

    const stageCommitOps = (state.lastCommitPayload?.operations as Array<Record<string, unknown>>) ?? [];
    await expect(stageCommitOps).toHaveLength(1);
    await expect(stageCommitOps[0]?.tenantId).toBe("staging-edge");
    await expect(state.lastCommitPayload?.ghostDraftId ?? "").toBe("");
    await expect(state.lastCommitPayload?.expectedHeadRevisionId).toBe("rev-staging-01");
  });

  test("preserves same-NIC rewire queued while commit is in flight", async ({ screen }) => {
    await screen.getByTestId("tx-mode-toggle").tap();
    await screen.getByRole("button", { name: /Networks/ }).tap();
    await screen.getByTestId("networks-tab-patchbay").tap();
    await screen.getByTestId("topo-node-wl-api-01").waitFor();

    await screen.getByTestId("patchbay-rewire-workload").selectOption({ value: "wl-api-01" });
    await screen.getByTestId("patchbay-rewire-nic").selectOption({ value: "eth0" });
    await screen.getByTestId("patchbay-rewire-subnet").selectOption({ value: "sub-prod" });
    await screen.getByTestId("patchbay-rewire-btn").tap();

    await screen.getByTestId("draft-op-vm-api-01").waitFor();
    await screen.getByTestId("draft-validate-btn").tap();
    await screen.getByTestId("draft-validation-status").waitFor();

    state.delayNextCommitMs = 700;
    await screen.getByTestId("draft-commit-btn").tap();

    await screen.getByRole("button", "Close Draft Cart").tap();
    await screen.getByTestId("patchbay-rewire-workload").selectOption({ value: "wl-api-01" });
    await screen.getByTestId("patchbay-rewire-nic").selectOption({ value: "eth0" });
    await screen.getByTestId("patchbay-rewire-subnet").selectOption({ value: "sub-edge" });
    await screen.getByTestId("patchbay-rewire-btn").tap();

    await new Promise((resolve) => setTimeout(resolve, 850));
    await expect(screen.getByTestId("draft-cart-drawer")).toBeVisible();
    await expect(screen.getByTestId("draft-cart-trigger")).toContainText("Draft Cart (1)");
    await expect(screen.getByTestId("draft-op-vm-api-01")).toBeVisible();
    await expect(screen.getByTestId("draft-commit-btn")).toBeDisabled();

    await screen.getByTestId("draft-validate-btn").tap();
    await screen.getByTestId("draft-validation-status").waitFor();
    await screen.getByTestId("draft-commit-btn").tap();
    await expect(screen.getByTestId("draft-cart-drawer")).toHaveCount(0);

    const ops2 = (state.lastCommitPayload?.operations as Array<Record<string, unknown>>) ?? [];
    await expect(ops2).toHaveLength(1);
    const nics2 = ((ops2[0]?.spec as Record<string, unknown>)?.nics as Array<Record<string, unknown>>) ?? [];
    await expect(nics2[0]?.subnet_id).toBe("sub-edge");
  });

  test("clears Patch-Bay state immediately on tenant switch and ignores delayed cross-tenant responses", async ({ screen }) => {
    await screen.getByRole("button", { name: /Networks/ }).tap();
    await screen.getByTestId("networks-tab-patchbay").tap();
    await screen.getByTestId("topo-node-wl-api-01").waitFor();

    await screen.getByTestId("run-trace-btn").tap();
    await screen.getByTestId("trace-result-card").waitFor();

    state.delayRewireMsByTenant["prod-core"] = 1600;
    state.delayGetTopologyMsByTenant["staging-edge"] = 1200;

    await screen.getByTestId("patchbay-rewire-workload").selectOption({ value: "wl-api-01" });
    await screen.getByTestId("patchbay-rewire-subnet").selectOption({ value: "sub-prod" });
    await screen.getByTestId("patchbay-rewire-btn").tap();

    await screen.getByLabel("Active Tenant").selectOption({ value: "staging-edge" });

    await expect(screen.getByTestId("patchbay-rewire-btn")).toBeDisabled();
    await expect(screen.getByTestId("topo-node-wl-api-01")).toHaveCount(0);
    await expect(screen.getByTestId("trace-result-card")).toHaveCount(0);

    await screen.getByTestId("topo-node-wl-staging-01").waitFor();
    await new Promise((resolve) => setTimeout(resolve, 500));

    await expect(screen.getByTestId("topo-node-wl-api-01")).toHaveCount(0);
    await expect(screen.getByTestId("topo-node-wl-staging-01")).toBeVisible();
    await expect(screen.getByTestId("patchbay-rewire-feedback")).toHaveCount(0);

    await screen.getByTestId("patchbay-rewire-workload").selectOption({ value: "wl-staging-01" });
    await screen.getByTestId("patchbay-rewire-subnet").selectOption({ value: "sub-staging" });
    await expect(screen.getByTestId("patchbay-rewire-btn")).toBeEnabled();
    await screen.getByTestId("patchbay-rewire-btn").tap();
    await screen.getByTestId("patchbay-rewire-feedback").waitFor();

    await expect(screen.getByTestId("patchbay-rewire-feedback")).toContainText("10.30.1.88");
    const lastCall = state.rewireCalls[state.rewireCalls.length - 1];
    await expect(lastCall?.tenantId).toBe("staging-edge");
    await expect(lastCall?.workloadId).toBe("wl-staging-01");
    await expect(lastCall?.targetSubnetId).toBe("sub-staging");
  });

  test("disables Time-Machine restore with explicit notice when backend returns Unimplemented", async ({ screen }) => {
    state.simulateCherryPickUnimplemented = true;
    await screen.getByRole("button", "Audit History").tap();
    await screen.getByTestId("audit-tab-timemachine").tap();
    const slider = screen.getByTestId("timemachine-slider");
    await slider.fill("0");
    await screen.getByTestId("cherrypick-sim-vm-db-primary-01").waitFor();

    await screen.getByTestId("cherrypick-sim-vm-db-primary-01").tap();
    await screen.getByTestId("timemachine-unavailable-banner").waitFor();

    await expect(screen.getByTestId("cherrypick-sim-vm-db-primary-01")).toBeDisabled();
    await expect(screen.getByTestId("cherrypick-exec-btn")).toHaveCount(0);
  });

  test("ignores delayed Time-Machine restore receipt after closing modal and switching tenant", async ({ screen }) => {
    await screen.getByRole("button", "Audit History").tap();
    await screen.getByTestId("audit-tab-timemachine").tap();
    const slider = screen.getByTestId("timemachine-slider");
    await slider.fill("0");
    await screen.getByTestId("cherrypick-sim-vm-db-primary-01").waitFor();

    await screen.getByTestId("cherrypick-sim-vm-db-primary-01").tap();
    await screen.getByTestId("cherrypick-impact-panel").waitFor();

    state.delayExecuteRestoreMsByTenant["prod-core"] = 450;
    state.delayRefreshMsByTenant["staging-edge"] = 1400;

    await screen.getByTestId("cherrypick-exec-btn").tap();
    await screen.getByLabel("Close Audit History").tap();
    await screen.getByLabel("Active Tenant").selectOption({ value: "staging-edge" });

    await new Promise((resolve) => setTimeout(resolve, 750));
    await expect(screen.getByTestId("sync-status-pill")).not.toContainText("rev-004");

    await new Promise((resolve) => setTimeout(resolve, 900));
    await expect(screen.getByTestId("sync-status-pill")).not.toContainText("rev-004");
    await expect(screen.getByTestId("sync-status-pill")).toContainText("rev-st");

    await screen.getByRole("button", "Audit History").tap();
    await expect(screen.getByRole("dialog")).not.toContainText("rev-004");
  });

  test("ignores delayed Draft Cart commit receipt and error after closing drawer and switching tenant", async ({ screen }) => {
    await screen.getByTestId("tx-mode-toggle").tap();
    await screen.getByRole("button", "New Workload").tap();
    await screen.getByLabel("Workload Name").fill("vm-delayed-prod");
    await screen.getByRole("button", "Stage to Draft Cart").tap();

    await screen.getByTestId("draft-op-vm-delayed-prod").waitFor();
    await screen.getByTestId("draft-validate-btn").tap();
    await screen.getByTestId("draft-validation-status").waitFor();

    state.delayNextCommitMs = 450;
    state.delayRefreshMsByTenant["staging-edge"] = 1400;

    await screen.getByTestId("draft-commit-btn").tap();
    await screen.getByRole("button", "Close Draft Cart").tap();
    await screen.getByLabel("Active Tenant").selectOption({ value: "staging-edge" });

    await new Promise((resolve) => setTimeout(resolve, 750));
    await expect(screen.getByTestId("sync-status-pill")).not.toContainText("rev-005");

    await new Promise((resolve) => setTimeout(resolve, 900));
    await expect(screen.getByTestId("sync-status-pill")).not.toContainText("rev-005");
    await expect(screen.getByTestId("sync-status-pill")).toContainText("rev-st");

    await screen.getByRole("button", "Audit History").tap();
    await expect(screen.getByRole("dialog")).not.toContainText("rev-005");
    await screen.getByLabel("Close Audit History").tap();

    await screen.getByLabel("Active Tenant").selectOption({ value: "prod-core" });
    await screen.getByRole("button", "New Workload").tap();
    await screen.getByLabel("Workload Name").fill("vm-fail-prod");
    await screen.getByRole("button", "Stage to Draft Cart").tap();
    await screen.getByTestId("draft-validate-btn").tap();
    await screen.getByTestId("draft-validation-status").waitFor();

    state.delayRefreshMsByTenant["staging-edge"] = 0;
    state.delayNextCommitMs = 450;
    state.failNextCommitMessage = "Simulated delayed prod-core commit error";

    await screen.getByTestId("draft-commit-btn").tap();
    await screen.getByRole("button", "Close Draft Cart").tap();
    await screen.getByLabel("Active Tenant").selectOption({ value: "staging-edge" });

    await screen.getByRole("button", "New Workload").tap();
    await screen.getByLabel("Workload Name").fill("vm-clean-stage");
    await screen.getByRole("button", "Stage to Draft Cart").tap();
    await screen.getByTestId("draft-op-vm-clean-stage").waitFor();
    await new Promise((resolve) => setTimeout(resolve, 650));

    await expect(screen.getByTestId("draft-cart-drawer")).not.toContainText("Simulated delayed prod-core commit error");
  });

  test("ignores delayed CreateWorkloadDrawer blur validation and immediate commit failure across open-drawer tenant switch", async ({ screen }) => {
    await screen.getByRole("button", "New Workload").tap();
    await screen.getByTestId("create-workload-drawer").waitFor();
    await screen.getByLabel("Workload Name").fill("vm-imm-fail");
    await screen.getByLabel("Static IP").fill("10.20.1.91");

    state.delayNextValidateMs = 500;
    state.failNextValidateMessage = "Simulated delayed blur dry-run failure";
    await screen.getByLabel("vCPU Cores").tap();
    await screen.getByLabel("Active Tenant").selectOption({ value: "staging-edge" });

    await expect(screen.getByTestId("workload-validation-banner")).toContainText(
      "Blur any field to run 3-Stage Defense Dry-Run."
    );
    await screen.getByLabel("Workload Name").fill("vm-stage-clean");

    await new Promise((resolve) => setTimeout(resolve, 650));
    await expect(screen.getByTestId("create-workload-drawer")).toBeVisible();
    await expect(screen.getByTestId("workload-validation-banner")).not.toContainText(
      "Simulated delayed blur dry-run failure"
    );
    await expect(screen.getByLabel("Workload Name")).toHaveValue("vm-stage-clean");

    await screen.getByLabel("Active Tenant").selectOption({ value: "prod-core" });
    await screen.getByLabel("Workload Name").fill("vm-imm-fail-commit");
    await screen.getByLabel("Static IP").fill("10.20.1.92");

    state.delayNextCommitMs = 500;
    state.failNextCommitMessage = "Simulated delayed immediate commit error";
    await screen.getByRole("button", "Commit & Deploy").tap();
    await screen.getByLabel("Active Tenant").selectOption({ value: "staging-edge" });
    await screen.getByLabel("Workload Name").fill("vm-stage-kept");

    await new Promise((resolve) => setTimeout(resolve, 650));
    await expect(screen.getByTestId("create-workload-drawer")).toBeVisible();
    await expect(screen.getByTestId("create-workload-submit-error")).toHaveCount(0);
    await expect(screen.getByTestId("create-workload-drawer")).not.toContainText(
      "Simulated delayed immediate commit error"
    );
    await expect(screen.getByLabel("Workload Name")).toHaveValue("vm-stage-kept");
  });

  test("ignores delayed CreateWorkloadDrawer immediate commit success receipt across open-drawer tenant switch", async ({ screen }) => {
    await screen.getByRole("button", "New Workload").tap();
    await screen.getByTestId("create-workload-drawer").waitFor();
    await screen.getByLabel("Workload Name").fill("vm-imm-ok");
    await screen.getByLabel("Static IP").fill("10.20.1.93");

    state.delayNextCommitMs = 500;
    state.delayRefreshMsByTenant["staging-edge"] = 0;
    await screen.getByRole("button", "Commit & Deploy").tap();
    await screen.getByLabel("Active Tenant").selectOption({ value: "staging-edge" });
    await screen.getByLabel("Workload Name").fill("vm-stage-open");

    await new Promise((resolve) => setTimeout(resolve, 650));
    await expect(screen.getByTestId("create-workload-drawer")).toBeVisible();
    await expect(screen.getByLabel("Workload Name")).toHaveValue("vm-stage-open");
    await expect(screen.getByTestId("sync-status-pill")).not.toContainText("rev-005");
    await expect(screen.getByTestId("sync-status-pill")).toContainText("rev-st");
    await expect(screen.getByRole("cell", "vm-imm-ok")).toHaveCount(0);
  });

  test("ignores delayed NetworksView subnet blur validation and immediate commit failure/success across open-drawer tenant switch", async ({ screen }) => {
    await screen.getByRole("button", /^Networks/).tap();
    await screen.getByRole("button", "New Subnet").tap();
    await screen.getByTestId("create-subnet-drawer").waitFor();

    await screen.getByLabel("Subnet Name").fill("sub-prod-blur");
    state.delayNextValidateMs = 500;
    state.failNextValidateMessage = "Simulated delayed subnet blur error";
    await screen.getByLabel("VLAN ID").tap();
    await screen.getByLabel("Active Tenant").selectOption({ value: "staging-edge" });

    await expect(screen.getByTestId("subnet-validation-banner")).toContainText(
      "Blur field to run CIDR/VLAN conflict check."
    );
    await new Promise((resolve) => setTimeout(resolve, 650));
    await expect(screen.getByTestId("create-subnet-drawer")).toBeVisible();
    await expect(screen.getByTestId("subnet-validation-banner")).not.toContainText(
      "Simulated delayed subnet blur error"
    );

    await screen.getByLabel("Active Tenant").selectOption({ value: "prod-core" });
    await screen.getByLabel("Subnet Name").fill("sub-prod-fail");
    state.delayNextCommitMs = 500;
    state.failNextCommitMessage = "Simulated delayed subnet commit error";
    await screen.getByRole("button", "Create Subnet").tap();
    await screen.getByLabel("Active Tenant").selectOption({ value: "staging-edge" });

    await new Promise((resolve) => setTimeout(resolve, 650));
    await expect(screen.getByTestId("create-subnet-drawer")).toBeVisible();
    await expect(screen.getByTestId("subnet-validation-banner")).not.toContainText(
      "Simulated delayed subnet commit error"
    );

    await screen.getByLabel("Active Tenant").selectOption({ value: "prod-core" });
    await screen.getByLabel("Subnet Name").fill("sub-prod-ok");
    state.delayNextCommitMs = 500;
    state.delayRefreshMsByTenant["staging-edge"] = 0;
    await screen.getByRole("button", "Create Subnet").tap();
    await screen.getByLabel("Active Tenant").selectOption({ value: "staging-edge" });
    await screen.getByLabel("Subnet Name").fill("sub-stage-kept");

    await new Promise((resolve) => setTimeout(resolve, 650));
    await expect(screen.getByTestId("create-subnet-drawer")).toBeVisible();
    await expect(screen.getByLabel("Subnet Name")).toHaveValue("sub-stage-kept");
    await expect(screen.getByTestId("sync-status-pill")).not.toContainText("rev-005");
    await expect(screen.getByTestId("sync-status-pill")).toContainText("rev-st");
    await expect(screen.getByRole("cell", "sub-prod-ok")).toHaveCount(0);
  });

  test("ignores delayed StorageView volume immediate commit failure and success across open-drawer tenant switch", async ({ screen }) => {
    await screen.getByRole("button", /^Storage/).tap();
    await screen.getByRole("button", "New Volume").tap();
    await screen.getByTestId("create-volume-drawer").waitFor();

    await screen.getByLabel("Volume Name").fill("vol-prod-fail");
    state.delayNextCommitMs = 500;
    state.failNextCommitMessage = "Simulated delayed volume commit error";
    await screen.getByRole("button", "Create Volume").tap();
    await screen.getByLabel("Active Tenant").selectOption({ value: "staging-edge" });

    await new Promise((resolve) => setTimeout(resolve, 650));
    await expect(screen.getByTestId("create-volume-drawer")).toBeVisible();
    await expect(screen.getByTestId("volume-validation-banner")).not.toContainText(
      "Simulated delayed volume commit error"
    );

    await screen.getByLabel("Active Tenant").selectOption({ value: "prod-core" });
    await screen.getByLabel("Volume Name").fill("vol-prod-ok");
    state.delayNextCommitMs = 500;
    state.delayRefreshMsByTenant["staging-edge"] = 0;
    await screen.getByRole("button", "Create Volume").tap();
    await screen.getByLabel("Active Tenant").selectOption({ value: "staging-edge" });
    await screen.getByLabel("Volume Name").fill("vol-stage-kept");

    await new Promise((resolve) => setTimeout(resolve, 650));
    await expect(screen.getByTestId("create-volume-drawer")).toBeVisible();
    await expect(screen.getByLabel("Volume Name")).toHaveValue("vol-stage-kept");
    await expect(screen.getByTestId("sync-status-pill")).not.toContainText("rev-005");
    await expect(screen.getByTestId("sync-status-pill")).toContainText("rev-st");
    await expect(screen.getByRole("cell", "vol-prod-ok")).toHaveCount(0);
  });

  test("blocks duplicate Enter compile while in flight and discards delayed earlier Jev blueprint response", async ({ screen }) => {
    await screen.getByRole("button", "Open Quick Jumper").tap();
    await screen.getByTestId("cmdk-mode-jev").tap();
    const promptInput = screen.getByTestId("jev-prompt-input");
    await promptInput.fill("Create 4 vCPU VM app-01 in subnet sub-prod");
    state.delayCompileMsByPrompt["app-01"] = 500;

    await promptInput.press("Enter");
    await promptInput.press("Enter");
    await new Promise((resolve) => setTimeout(resolve, 80));
    await expect(state.compileCalls).toHaveLength(1);

    await promptInput.fill("Create 4 vCPU VM app-02 in subnet sub-prod");
    await promptInput.press("Enter");
    await expect(screen.getByTestId("jev-ghost-preview")).toBeVisible();
    await expect(screen.getByTestId("jev-ghost-preview")).toContainText("app-02");

    await new Promise((resolve) => setTimeout(resolve, 650));
    await expect(screen.getByTestId("jev-ghost-preview")).toContainText("app-02");
    await expect(screen.getByTestId("jev-ghost-preview")).not.toContainText("app-01");
    await expect(state.compileCalls).toHaveLength(2);

    await screen.getByTestId("jev-stage-btn").tap();
    await expect(screen.getByTestId("draft-op-app-02")).toBeVisible();
    await expect(screen.getByTestId("draft-op-app-01")).toHaveCount(0);
  });

  test("ignores delayed NetworksView subnet immediate commit across same-tenant navigation unmount and remount", async ({ screen }) => {
    await screen.getByRole("button", /^Networks/).tap();
    await screen.getByRole("button", "New Subnet").tap();
    await screen.getByTestId("create-subnet-drawer").waitFor();

    await screen.getByLabel("Subnet Name").fill("sub-nav-fail");
    state.delayNextCommitMs = 500;
    state.failNextCommitMessage = "Simulated delayed same-tenant nav subnet error";
    await screen.getByRole("button", "Create Subnet").tap();

    await screen.getByRole("button", /^Workloads/).tap();
    await screen.getByRole("button", /^Networks/).tap();
    await screen.getByTestId("create-subnet-drawer").waitFor();
    await screen.getByLabel("Subnet Name").fill("sub-nav-mid");

    await new Promise((resolve) => setTimeout(resolve, 650));
    await expect(screen.getByTestId("create-subnet-drawer")).toBeVisible();
    await expect(screen.getByTestId("create-subnet-drawer")).not.toContainText(
      "Simulated delayed same-tenant nav subnet error"
    );
    await expect(screen.getByLabel("Subnet Name")).toHaveValue("sub-nav-mid");

    await screen.getByLabel("Subnet Name").fill("sub-nav-old");
    state.delayNextCommitMs = 500;
    await screen.getByRole("button", "Create Subnet").tap();

    await screen.getByRole("button", /^Workloads/).tap();
    await screen.getByRole("button", /^Networks/).tap();
    await screen.getByTestId("create-subnet-drawer").waitFor();
    await screen.getByLabel("Subnet Name").fill("sub-nav-new");

    await new Promise((resolve) => setTimeout(resolve, 650));
    await expect(screen.getByTestId("create-subnet-drawer")).toBeVisible();
    await expect(screen.getByLabel("Subnet Name")).toHaveValue("sub-nav-new");
    await expect(screen.getByTestId("sync-status-pill")).not.toContainText("rev-005");
  });

  test("ignores delayed StorageView volume immediate commit across same-tenant navigation unmount and remount", async ({ screen }) => {
    await screen.getByRole("button", /^Storage/).tap();
    await screen.getByRole("button", "New Volume").tap();
    await screen.getByTestId("create-volume-drawer").waitFor();

    await screen.getByLabel("Volume Name").fill("vol-nav-fail");
    state.delayNextCommitMs = 500;
    state.failNextCommitMessage = "Simulated delayed same-tenant nav volume error";
    await screen.getByRole("button", "Create Volume").tap();

    await screen.getByRole("button", /^Workloads/).tap();
    await screen.getByRole("button", /^Storage/).tap();
    await screen.getByTestId("create-volume-drawer").waitFor();
    await screen.getByLabel("Volume Name").fill("vol-nav-mid");

    await new Promise((resolve) => setTimeout(resolve, 650));
    await expect(screen.getByTestId("create-volume-drawer")).toBeVisible();
    await expect(screen.getByTestId("create-volume-drawer")).not.toContainText(
      "Simulated delayed same-tenant nav volume error"
    );
    await expect(screen.getByLabel("Volume Name")).toHaveValue("vol-nav-mid");

    await screen.getByLabel("Volume Name").fill("vol-nav-old");
    state.delayNextCommitMs = 500;
    await screen.getByRole("button", "Create Volume").tap();

    await screen.getByRole("button", /^Workloads/).tap();
    await screen.getByRole("button", /^Storage/).tap();
    await screen.getByTestId("create-volume-drawer").waitFor();
    await screen.getByLabel("Volume Name").fill("vol-nav-new");

    await new Promise((resolve) => setTimeout(resolve, 650));
    await expect(screen.getByTestId("create-volume-drawer")).toBeVisible();
    await expect(screen.getByLabel("Volume Name")).toHaveValue("vol-nav-new");
    await expect(screen.getByTestId("sync-status-pill")).not.toContainText("rev-005");
  });

  test("validates workload name regex, prefers non-join subnet, switches VM vs Pod image defaults, and omits empty node_name", async ({
    app,
    browser,
    screen,
  }) => {
    const localState = createPhase5State();
    localState.subnets.unshift({
      id: "join",
      tenantId: "prod-core",
      vpcId: "vpc-prod",
      name: "join",
      cidrBlock: "100.64.0.0/16",
      gatewayIp: "100.64.0.1",
      vlanId: 0,
      mtu: 1400,
      natOutgoing: false,
      allocatedIps: 2,
      totalIps: 65533,
      synced: true,
    });
    await mountPhase5Mocks(browser, localState);
    await app.open("/");

    await screen.getByRole("button", "New Workload").tap();
    const drawer = screen.getByTestId("create-workload-drawer");
    await drawer.waitFor();

    await expect(drawer.getByLabel("Target Subnet")).toHaveValue("sub-prod");
    await expect(drawer.getByLabel("Image Reference")).toHaveValue(
      "quay.io/kubevirt/cirros-container-disk-demo:latest"
    );
    await expect(drawer.getByLabel("vCPU Cores")).toHaveValue("2");
    await expect(drawer.getByLabel("RAM GiB")).toHaveValue("2");

    await drawer.getByLabel("Workload Name").fill("Bad-Name-");
    const badNameValid = await browser.evaluate(() => {
      const el = document.querySelector('input[aria-label="Workload Name"]') as HTMLInputElement | null;
      return el ? el.checkValidity() : null;
    });
    expect(badNameValid).toBe(false);
    await drawer.getByLabel("Static IP").fill("10.20.1.91");
    await drawer.getByRole("button", "Commit & Deploy").tap();
    expect(localState.lastCommitPayload).toBeNull();

    await drawer.getByRole("button", "Container (Pod)").tap();
    await expect(drawer.getByLabel("Image Reference")).toHaveValue("nginx:1.27-alpine");
    await drawer.getByRole("button", "Virtual Machine (KVM)").tap();
    await expect(drawer.getByLabel("Image Reference")).toHaveValue(
      "quay.io/kubevirt/cirros-container-disk-demo:latest"
    );

    await drawer.getByLabel("Workload Name").fill("vm-qa-01");
    await drawer.getByLabel("Static IP").fill("10.20.1.91");
    await drawer.getByRole("button", "Commit & Deploy").tap();

    await expect(screen.getByRole("cell", "vm-qa-01")).toBeVisible();
    const committedSpec = (
      (localState.lastCommitPayload?.operations as Array<Record<string, unknown>>)?.[0]
        ?.spec as Record<string, unknown>
    ) ?? {};
    expect("node_name" in committedSpec).toBe(false);
  });

  test("gates initial RPCs behind auth check when 401 and supports Sign Out re-login", async ({
    app,
    browser,
    screen,
  }) => {
    const authState = createPhase5State();
    authState.requireAuth = true;
    await mountPhase5Mocks(browser, authState);
    await app.open("/");

    const loginModal = screen.getByTestId("login-modal");
    await loginModal.waitFor();
    expect(authState.preLoginRpcUrls).toHaveLength(0);

    await loginModal.getByLabel("Username").fill("admin");
    await loginModal.getByLabel("Password").fill("lab-secret-123");
    await loginModal.getByRole("button", "Sign In").tap();

    await loginModal.waitFor({ state: "hidden" });
    await expect(screen.getByRole("cell", "vm-db-primary-01")).toBeVisible();
    await expect(screen.getByTestId("sign-out-btn")).toBeVisible();

    await screen.getByTestId("sign-out-btn").tap();
    await loginModal.waitFor();
    await expect(screen.getByRole("cell", "vm-db-primary-01")).toHaveCount(0);
  });

  test("shortens 40-char SHA on AuditHistoryModal rollback button and supports STAGED volume creation", async ({
    app,
    browser,
    screen,
  }) => {
    const longShaState = createPhase5State();
    longShaState.activities[0].revisionId = "8a173977b39821242b621c102e963d48543d5148";
    await mountPhase5Mocks(browser, longShaState);
    await app.open("/");

    await screen.getByRole("button", "Audit History").tap();
    const dialog = screen.getByRole("dialog");
    await dialog.waitFor();
    await dialog.getByRole("button", "Simulate Rollback").tap();
    const rollbackBtn = dialog.getByRole("button", { name: /Rollback Before #8a17397/ });
    await expect(rollbackBtn).toBeVisible();
    await expect(rollbackBtn).not.toContainText("8a173977b3982124");
    await dialog.getByRole("button", "Close Audit History").tap();

    await screen.getByTestId("tx-mode-toggle").tap();
    await screen.getByRole("button", /^Storage/).tap();
    await screen.getByRole("button", "New Volume").tap();
    await screen.getByLabel("Volume Name").fill("vol-staged-01");
    await expect(screen.getByRole("button", "Stage to Draft Cart")).toBeVisible();
    await screen.getByRole("button", "Stage to Draft Cart").tap();

    await screen.getByTestId("draft-cart-drawer").waitFor();
    await expect(screen.getByTestId("draft-op-vol-staged-01")).toBeVisible();
  });

  test("renders Patch-Bay empty placeholders, system CNI safeguards, Nodes row inspector click, and smart Talos upgrade version", async ({
    screen,
  }) => {
    await screen.getByLabel("Active Tenant").selectOption({ value: "default" });
    await screen.getByRole("button", /^Networks/).tap();
    await screen.getByTestId("networks-tab-patchbay").tap();
    await expect(screen.getByTestId("patchbay-rewire-workload")).toBeDisabled();
    await expect(screen.getByTestId("patchbay-rewire-workload")).toContainText("No workloads");

    await screen.getByTestId("networks-tab-tables").tap();
    state.vpcs.push({
      id: "ovn-cluster",
      tenantId: "default",
      name: "ovn-cluster",
      cidrBlock: "",
      routerName: "",
      vni: 0,
      mtu: 0,
      synced: true,
    });
    state.subnets.push(
      {
        id: "join",
        tenantId: "default",
        vpcId: "ovn-cluster",
        name: "join",
        cidrBlock: "100.64.0.0/16",
        gatewayIp: "100.64.0.1",
        vlanId: 0,
        mtu: 1400,
        natOutgoing: false,
        allocatedIps: 2,
        totalIps: 65533,
        synced: true,
      },
      {
        id: "ovn-default",
        tenantId: "default",
        vpcId: "ovn-cluster",
        name: "ovn-default",
        cidrBlock: "10.244.0.0/16",
        gatewayIp: "10.244.0.1",
        vlanId: 0,
        mtu: 1400,
        natOutgoing: true,
        allocatedIps: 8,
        totalIps: 65533,
        synced: true,
      }
    );
    await screen.getByLabel("Active Tenant").selectOption({ value: "prod-core" });
    await screen.getByLabel("Active Tenant").selectOption({ value: "default" });
    await expect(screen.getByRole("cell", "ovn-cluster")).toBeVisible();
    await expect(screen.getByRole("button", "Delete subnet join")).toBeDisabled();
    await expect(screen.getByRole("button", "Delete subnet ovn-default")).toBeDisabled();

    await screen.getByRole("button", /^Nodes/).tap();
    await screen.getByRole("cell", "192.168.10.11").tap();
    await expect(screen.getByRole("complementary", { name: "Resource Inspector" })).toContainText(
      "ark-node-01"
    );

    await screen.getByRole("button", "Upgrade Node").first().tap();
    await expect(screen.getByLabel("Target Talos Version")).toHaveValue("v1.9.6");
  });

  test("isolates Draft Cart, delayed Inspector console tickets, 401 expiry, and Patch-Bay streams across Sign Out and logins", async ({
    app,
    browser,
    screen,
  }) => {
    const authState = createPhase5State();
    authState.requireAuth = true;
    await mountPhase5Mocks(browser, authState);
    await app.open("/");

    const loginModal = screen.getByTestId("login-modal");
    await loginModal.waitFor();
    await loginModal.getByLabel("Username").fill("admin");
    await loginModal.getByLabel("Password").fill("pass-admin");
    await loginModal.getByRole("button", "Sign In").tap();
    await loginModal.waitFor({ state: "hidden" });

    await browser.evaluate(() => {
      const captured: string[] = [];
      (window as unknown as { __arkCapturedWsUrls: string[] }).__arkCapturedWsUrls = captured;
      class StubWebSocket {
        readyState = 0;
        onopen: ((ev: Event) => void) | null = null;
        onmessage: ((ev: MessageEvent) => void) | null = null;
        onerror: ((ev: Event) => void) | null = null;
        onclose: ((ev: CloseEvent) => void) | null = null;
        constructor(url: string) {
          captured.push(url);
          setTimeout(() => {
            this.readyState = 1;
            this.onopen?.(new Event("open"));
          }, 10);
        }
        send() {}
        close() {
          this.readyState = 3;
          this.onclose?.(new CloseEvent("close"));
        }
      }
      (window as unknown as { WebSocket: unknown }).WebSocket = StubWebSocket;
      return true;
    });

    await screen.getByTestId("tx-mode-toggle").tap();
    await screen.getByRole("button", /^Storage/).tap();
    await screen.getByRole("button", "New Volume").tap();
    await screen.getByLabel("Volume Name").fill("vol-private-01");
    await screen.getByRole("button", "Stage to Draft Cart").tap();
    await screen.getByTestId("draft-op-vol-private-01").waitFor();
    await screen.getByRole("button", "Close Draft Cart").tap();

    await screen.getByRole("button", /^Networks/).tap();
    await screen.getByTestId("networks-tab-patchbay").tap();
    await screen.getByTestId("topo-node-wl-api-01").waitFor();

    await screen.getByRole("button", /^Workloads/).tap();
    await screen.getByRole("cell", "vm-db-primary-01").tap();
    const inspector = screen.getByRole("complementary", { name: "Resource Inspector" });
    await expect(inspector).toContainText("vm-db-primary-01");
    authState.delayNextConsoleTicketMs = 500;
    authState.consoleTicketValue = "tkt-stale-admin";
    await inspector.getByRole("button", "Open Console").tap();

    await screen.getByTestId("sign-out-btn").tap();
    await loginModal.waitFor();

    await loginModal.getByLabel("Username").fill("second");
    await loginModal.getByLabel("Password").fill("pass-second");
    await loginModal.getByRole("button", "Sign In").tap();
    await loginModal.waitFor({ state: "hidden" });

    await new Promise((resolve) => setTimeout(resolve, 700));
    await expect(screen.getByTestId("on-demand-console")).toHaveCount(0);
    const wsUrlsAfterSecondLogin = await browser.evaluate(() => {
      return (window as unknown as { __arkCapturedWsUrls?: string[] }).__arkCapturedWsUrls ?? [];
    });
    expect(wsUrlsAfterSecondLogin).toHaveLength(0);
    await expect(screen.getByTestId("sign-out-btn")).toBeVisible();

    await expect(screen.getByTestId("draft-cart-trigger")).toContainText("Draft Cart (0)");
    await screen.getByTestId("draft-cart-trigger").tap();
    await expect(screen.getByTestId("draft-op-vol-private-01")).toHaveCount(0);
    await screen.getByRole("button", "Close Draft Cart").tap();

    await screen.getByRole("cell", "vm-db-primary-01").tap();
    await expect(inspector).toContainText("vm-db-primary-01");
    await browser.evaluate(() => {
      const origFetch = window.fetch.bind(window);
      let injected = false;
      window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
        if (!injected && url.includes("WorkloadService/OpenConsoleTicket")) {
          injected = true;
          window.fetch = origFetch;
          return new Promise<Response>((resolve) => {
            setTimeout(() => {
              resolve(
                new Response(
                  JSON.stringify({ code: "unauthenticated", message: "stale JWT expired" }),
                  {
                    status: 401,
                    headers: { "Content-Type": "application/json" },
                  }
                )
              );
            }, 500);
          });
        }
        return origFetch(input, init);
      };
      return true;
    });
    await inspector.getByRole("button", "Open Console").tap();
    await screen.getByTestId("sign-out-btn").tap();
    await loginModal.waitFor();

    await loginModal.getByLabel("Username").fill("third");
    await loginModal.getByLabel("Password").fill("pass-third");
    await loginModal.getByRole("button", "Sign In").tap();
    await loginModal.waitFor({ state: "hidden" });

    await screen.getByTestId("tx-mode-toggle").tap();
    await screen.getByRole("button", /^Storage/).tap();
    await screen.getByRole("button", "New Volume").tap();
    await screen.getByLabel("Volume Name").fill("vol-third-keep");
    await screen.getByRole("button", "Stage to Draft Cart").tap();
    await screen.getByTestId("draft-op-vol-third-keep").waitFor();
    await screen.getByRole("button", "Close Draft Cart").tap();

    await new Promise((resolve) => setTimeout(resolve, 700));
    await expect(loginModal).toBeHidden();
    await expect(screen.getByTestId("sign-out-btn")).toBeVisible();
    const thirdTokenAfterStale401 = await browser.evaluate(() =>
      window.localStorage.getItem("ark_auth_token")
    );
    expect(thirdTokenAfterStale401 ?? "").toContain("jwt-e2e-third-");
    await expect(screen.getByTestId("draft-cart-trigger")).toContainText("Draft Cart (1)");
    await screen.getByTestId("draft-cart-trigger").tap();
    await expect(screen.getByTestId("draft-op-vol-third-keep")).toBeVisible();
    await screen.getByRole("button", "Close Draft Cart").tap();

    authState.forceUnauthorizedNextRpc = true;
    await screen.getByLabel("Active Tenant").selectOption({ value: "staging-edge" });
    await loginModal.waitFor();
    const clearedTokenAfterCurrent401 = await browser.evaluate(() =>
      window.localStorage.getItem("ark_auth_token")
    );
    expect(clearedTokenAfterCurrent401).toBeNull();

    await loginModal.getByLabel("Username").fill("fourth");
    await loginModal.getByLabel("Password").fill("pass-fourth");
    await loginModal.getByRole("button", "Sign In").tap();
    await loginModal.waitFor({ state: "hidden" });
    await expect(screen.getByTestId("draft-cart-trigger")).toContainText("Draft Cart (0)");
    expect(authState.rpcAuthTokens.some((r) => r.token.includes("jwt-e2e-fourth-"))).toBe(true);
  });

  test("clears stale upgrade plan on failed replan and sends only fresh planDigest on recovery", async ({
    app,
    browser,
    screen,
  }) => {
    const upgState = createPhase5State();
    await mountPhase5Mocks(browser, upgState);
    await app.open("/");

    await screen.getByRole("button", /^Nodes/).tap();
    await screen.getByRole("button", "Upgrade Node").first().tap();
    const versionInput = screen.getByLabel("Target Talos Version");
    await expect(versionInput).toHaveValue("v1.9.6");
    await expect(screen.getByText("digest-v196")).toBeVisible();

    await versionInput.fill("bad");
    await expect(screen.getByText(/Unsupported Talos version bad/)).toBeVisible();
    await expect(screen.getByText("digest-v196")).toHaveCount(0);
    const startBtn = screen.getByRole("button", "Confirm & Start Upgrade");
    await expect(startBtn).toBeDisabled();
    expect(upgState.startUpgradeCalls).toHaveLength(0);

    await versionInput.fill("v1.9.7");
    await expect(screen.getByText("digest-v197")).toBeVisible();
    await screen.getByLabel(/I confirm all running VMs may be gracefully shut down/).check();
    await expect(startBtn).toBeEnabled();
    await startBtn.tap();

    await expect(upgState.startUpgradeCalls).toHaveLength(1);
    expect(upgState.startUpgradeCalls[0]?.targetTalosVersion).toBe("v1.9.7");
    expect(upgState.startUpgradeCalls[0]?.planDigest).toBe("digest-v197");
  });

  test("renders WorkloadsView Active Subnets and Nodes Online numerator/denominator and bar widths", async ({
    app,
    browser,
    screen,
  }) => {
    const partialState = createPhase5State();
    partialState.subnets[1].synced = false;
    partialState.nodes.push({
      name: "ark-node-02",
      internalIp: "192.168.10.12",
      roles: [2, 3],
      talosVersion: "v1.9.5",
      kubernetesVersion: "v1.32.3",
      kubevirtVersion: "v1.4.0",
      activeSlot: "A",
      ready: false,
      cpuCores: 64,
      cpuUsagePercent: 0,
      memoryTotalMib: "131072",
      memoryUsedMib: "0",
      runningWorkloadCount: 0,
    });
    await mountPhase5Mocks(browser, partialState);
    await app.open("/");

    await expect(screen.getByText("1 / 2 Synced")).toBeVisible();
    await expect(screen.getByText("1 / 2 Ready")).toBeVisible();
    const partialWidths = await browser.evaluate(() => ({
      subnets:
        (document.querySelector('[data-testid="active-subnets-bar"]') as HTMLElement | null)?.style
          .width ?? "",
      nodes:
        (document.querySelector('[data-testid="nodes-online-bar"]') as HTMLElement | null)?.style
          .width ?? "",
    }));
    expect(partialWidths).toEqual({ subnets: "50%", nodes: "50%" });

    const emptyState = createPhase5State();
    emptyState.subnets = [];
    emptyState.nodes = [];
    await mountPhase5Mocks(browser, emptyState);
    await app.open("/");

    await expect(screen.getByText("0 / 0 Synced")).toBeVisible();
    await expect(screen.getByText("0 / 0 Ready")).toBeVisible();
    const emptyWidths = await browser.evaluate(() => ({
      subnets:
        (document.querySelector('[data-testid="active-subnets-bar"]') as HTMLElement | null)?.style
          .width ?? "",
      nodes:
        (document.querySelector('[data-testid="nodes-online-bar"]') as HTMLElement | null)?.style
          .width ?? "",
    }));
    expect(emptyWidths).toEqual({ subnets: "0%", nodes: "0%" });
  });

  test("opens /ws/console with single-use ticket only and no login token in URL", async ({
    app,
    browser,
    screen,
  }) => {
    const authState = createPhase5State();
    authState.requireAuth = true;
    await mountPhase5Mocks(browser, authState);
    await app.open("/");

    const loginModal = screen.getByTestId("login-modal");
    await loginModal.waitFor();
    await loginModal.getByLabel("Username").fill("admin");
    await loginModal.getByLabel("Password").fill("pass-admin");
    await loginModal.getByRole("button", "Sign In").tap();
    await loginModal.waitFor({ state: "hidden" });

    await browser.evaluate(() => {
      const captured: string[] = [];
      (window as unknown as { __arkCapturedWsUrls: string[] }).__arkCapturedWsUrls = captured;
      class StubWebSocket {
        readyState = 0;
        onopen: ((ev: Event) => void) | null = null;
        onmessage: ((ev: MessageEvent) => void) | null = null;
        onerror: ((ev: Event) => void) | null = null;
        onclose: ((ev: CloseEvent) => void) | null = null;
        constructor(url: string) {
          captured.push(url);
          setTimeout(() => {
            this.readyState = 1;
            this.onopen?.(new Event("open"));
            this.onmessage?.(new MessageEvent("message", { data: "Ark Cloud OS (ttyS0)\n" }));
          }, 10);
        }
        send() {}
        close() {
          this.readyState = 3;
          this.onclose?.(new CloseEvent("close"));
        }
      }
      (window as unknown as { WebSocket: unknown }).WebSocket = StubWebSocket;
      return true;
    });

    await screen.getByRole("button", "Open console for vm-db-primary-01").tap();
    const consolePanel = screen.getByTestId("on-demand-console");
    await consolePanel.waitFor();
    await expect(consolePanel).toContainText("connected");
    await expect(consolePanel).toContainText("Ark Cloud OS (ttyS0)");

    const wsUrls = await browser.evaluate(() => {
      return (window as unknown as { __arkCapturedWsUrls?: string[] }).__arkCapturedWsUrls ?? [];
    });
    expect(wsUrls).toHaveLength(1);
    const parsed = new URL(wsUrls[0]);
    expect(parsed.pathname).toBe("/ws/console");
    expect(parsed.searchParams.getAll("ticket")).toEqual(["tkt-e2e-auth"]);
    expect(parsed.searchParams.get("token")).toBeNull();
    expect(wsUrls[0].includes("jwt-e2e-admin")).toBe(false);
  });

  test("NetworksView defaults Target VPC to ovn-cluster when VPC list is empty, tracks explicit vpc_id, blocks missing VPC with zero RPCs across deletion/tenant switch, and requires reselection", async ({
    app,
    browser,
    screen,
  }) => {
    const emptyVpcState = createPhase5State();
    emptyVpcState.vpcs = [];
    await mountPhase5Mocks(browser, emptyVpcState);
    await app.open("/");

    await screen.getByRole("button", /^Networks/).tap();
    await screen.getByRole("button", "New Subnet").tap();
    const subnetDrawer = screen.getByTestId("create-subnet-drawer");
    await subnetDrawer.waitFor();

    await expect(subnetDrawer.getByLabel("Target VPC")).toHaveValue("ovn-cluster");
    await subnetDrawer.getByLabel("Subnet Name").fill("sub-empty-vpc");
    await subnetDrawer.getByRole("button", "Create Subnet").tap();
    await subnetDrawer.waitFor({ state: "hidden" });

    const emptyCommitSpec = (
      (emptyVpcState.lastCommitPayload?.operations as Array<Record<string, unknown>>)?.[0]
        ?.spec as Record<string, unknown>
    ) ?? {};
    expect(emptyCommitSpec.vpc_id).toBe("ovn-cluster");

    const explicitState = createPhase5State();
    explicitState.vpcs = [
      {
        id: "vpc-custom",
        tenantId: "prod-core",
        name: "vpc-custom",
        cidrBlock: "10.40.0.0/16",
        routerName: "lr-vpc-custom",
        vni: 1040,
        mtu: 9000,
        synced: true,
      },
      {
        id: "vpc-staging",
        tenantId: "staging-edge",
        name: "vpc-staging",
        cidrBlock: "10.30.0.0/16",
        routerName: "lr-vpc-staging",
        vni: 1002,
        mtu: 9000,
        synced: true,
      },
    ];
    await mountPhase5Mocks(browser, explicitState);
    await app.open("/");

    await screen.getByRole("button", /^Networks/).tap();
    await screen.getByRole("button", "New Subnet").tap();
    await subnetDrawer.waitFor();

    await subnetDrawer.getByLabel("Target VPC").selectOption({ value: "vpc-custom" });
    await subnetDrawer.getByLabel("Subnet Name").fill("sub-explicit-vpc");
    await subnetDrawer.getByLabel("CIDR Block").fill("10.40.1.0/24");
    await subnetDrawer.getByLabel("Gateway IP").fill("10.40.1.1");
    await subnetDrawer.getByRole("button", "Create Subnet").tap();
    await subnetDrawer.waitFor({ state: "hidden" });

    const explicitCommitSpec = (
      (explicitState.lastCommitPayload?.operations as Array<Record<string, unknown>>)?.[0]
        ?.spec as Record<string, unknown>
    ) ?? {};
    expect(explicitCommitSpec.vpc_id).toBe("vpc-custom");

    await screen.getByRole("button", "New Subnet").tap();
    await subnetDrawer.waitFor();
    await subnetDrawer.getByLabel("Target VPC").selectOption({ value: "vpc-custom" });
    await subnetDrawer.getByLabel("Subnet Name").fill("sub-after-vpc-del");

    explicitState.vpcs = explicitState.vpcs.filter((v) => v.id !== "vpc-custom");
    await screen.getByRole("button", "Audit History").tap();
    await screen.getByRole("button", "Simulate Rollback").tap();
    await screen.getByRole("button", /^Rollback Before #/).tap();
    await screen.getByRole("button", "Close Audit History").tap();

    await expect(subnetDrawer).toBeVisible();
    await expect(subnetDrawer.getByLabel("Target VPC")).toHaveValue("vpc-custom");
    const delValidateBefore = explicitState.validateCalls;
    const delCommitBefore = explicitState.commitCalls;
    await subnetDrawer.getByRole("button", "Create Subnet").tap();
    expect(explicitState.validateCalls).toBe(delValidateBefore);
    expect(explicitState.commitCalls).toBe(delCommitBefore);
    await expect(subnetDrawer.getByTestId("subnet-validation-banner")).toContainText(
      "Selected VPC is no longer available"
    );

    await subnetDrawer.getByLabel("Target VPC").selectOption({ value: "ovn-cluster" });
    await subnetDrawer.getByRole("button", "Create Subnet").tap();
    await subnetDrawer.waitFor({ state: "hidden" });
    const reselectedDelSpec = (
      (explicitState.lastCommitPayload?.operations as Array<Record<string, unknown>>)?.[0]
        ?.spec as Record<string, unknown>
    ) ?? {};
    expect(reselectedDelSpec.vpc_id).toBe("ovn-cluster");

    explicitState.vpcs = [
      {
        id: "vpc-custom",
        tenantId: "prod-core",
        name: "vpc-custom",
        cidrBlock: "10.40.0.0/16",
        routerName: "lr-vpc-custom",
        vni: 1040,
        mtu: 9000,
        synced: true,
      },
      {
        id: "vpc-staging",
        tenantId: "staging-edge",
        name: "vpc-staging",
        cidrBlock: "10.30.0.0/16",
        routerName: "lr-vpc-staging",
        vni: 1002,
        mtu: 9000,
        synced: true,
      },
    ];
    await mountPhase5Mocks(browser, explicitState);
    await app.open("/");
    await screen.getByRole("button", /^Networks/).tap();
    await screen.getByRole("button", "New Subnet").tap();
    await subnetDrawer.waitFor();
    await subnetDrawer.getByLabel("Target VPC").selectOption({ value: "vpc-custom" });
    await subnetDrawer.getByLabel("Subnet Name").fill("sub-tenant-switch");

    await screen.getByLabel("Active Tenant").selectOption({ value: "staging-edge" });
    await expect(subnetDrawer.getByLabel("Target VPC")).toHaveValue("vpc-custom");
    const switchValidateBefore = explicitState.validateCalls;
    const switchCommitBefore = explicitState.commitCalls;
    await subnetDrawer.getByRole("button", "Create Subnet").tap();
    expect(explicitState.validateCalls).toBe(switchValidateBefore);
    expect(explicitState.commitCalls).toBe(switchCommitBefore);
    await expect(subnetDrawer.getByTestId("subnet-validation-banner")).toContainText(
      "Selected VPC is no longer available"
    );

    await subnetDrawer.getByLabel("Target VPC").selectOption({ value: "vpc-staging" });
    await subnetDrawer.getByLabel("CIDR Block").fill("10.30.2.0/24");
    await subnetDrawer.getByLabel("Gateway IP").fill("10.30.2.1");
    await subnetDrawer.getByRole("button", "Create Subnet").tap();
    await subnetDrawer.waitFor({ state: "hidden" });
    const reselectedTenantSpec = (
      (explicitState.lastCommitPayload?.operations as Array<Record<string, unknown>>)?.[0]
        ?.spec as Record<string, unknown>
    ) ?? {};
    expect(reselectedTenantSpec.vpc_id).toBe("vpc-staging");
  });

  test("CreateWorkloadDrawer disables unready subnets, keeps manual selection without auto-swap on readiness loss with zero RPCs, and submits reselected nics[0].subnet_id", async ({
    app,
    browser,
    screen,
  }) => {
    const localState = createPhase5State();
    localState.subnets = [
      {
        id: "sub-broken",
        tenantId: "prod-core",
        vpcId: "vpc-prod",
        name: "sub-broken",
        cidrBlock: "10.20.9.0/24",
        gatewayIp: "10.20.9.1",
        vlanId: 90,
        mtu: 9000,
        natOutgoing: true,
        allocatedIps: 0,
        totalIps: 253,
        synced: false,
      },
      {
        id: "sub-a",
        tenantId: "prod-core",
        vpcId: "vpc-prod",
        name: "sub-a",
        cidrBlock: "10.20.1.0/24",
        gatewayIp: "10.20.1.1",
        vlanId: 20,
        mtu: 9000,
        natOutgoing: true,
        allocatedIps: 1,
        totalIps: 253,
        synced: true,
      },
      {
        id: "sub-b",
        tenantId: "prod-core",
        vpcId: "vpc-prod",
        name: "sub-b",
        cidrBlock: "10.20.2.0/24",
        gatewayIp: "10.20.2.1",
        vlanId: 30,
        mtu: 9000,
        natOutgoing: true,
        allocatedIps: 1,
        totalIps: 253,
        synced: true,
      },
    ];
    await mountPhase5Mocks(browser, localState);
    await app.open("/");

    await screen.getByRole("button", "New Workload").tap();
    const drawer = screen.getByTestId("create-workload-drawer");
    await drawer.waitFor();

    const initialOptions = await browser.evaluate(() =>
      Array.from(document.querySelectorAll("#wl-subnet option")).map((o) => ({
        value: (o as HTMLOptionElement).value,
        disabled: (o as HTMLOptionElement).disabled,
        text: o.textContent ?? "",
      }))
    );
    const brokenOpt = initialOptions.find((o) => o.value === "sub-broken");
    expect(brokenOpt?.disabled).toBe(true);
    expect(brokenOpt?.text).toContain("(Not Ready)");
    await expect(drawer.getByLabel("Target Subnet")).toHaveValue("sub-a");

    await drawer.getByLabel("Target Subnet").selectOption({ value: "sub-a" });
    await drawer.getByLabel("Workload Name").fill("vm-subnet-guard");

    localState.subnets = localState.subnets.map((s) =>
      s.id === "sub-a" ? { ...s, synced: false } : s
    );
    await screen.getByRole("button", "Audit History").tap();
    await screen.getByRole("button", "Simulate Rollback").tap();
    await screen.getByRole("button", /^Rollback Before #/).tap();
    await screen.getByRole("button", "Close Audit History").tap();

    await expect(drawer).toBeVisible();
    await expect(drawer.getByLabel("Target Subnet")).toHaveValue("sub-a");
    const updatedOptions = await browser.evaluate(() =>
      Array.from(document.querySelectorAll("#wl-subnet option")).map((o) => ({
        value: (o as HTMLOptionElement).value,
        disabled: (o as HTMLOptionElement).disabled,
        text: o.textContent ?? "",
      }))
    );
    const subAOpt = updatedOptions.find((o) => o.value === "sub-a");
    expect(subAOpt?.disabled).toBe(true);
    expect(subAOpt?.text).toContain("(Not Ready)");

    const validateBefore = localState.validateCalls;
    const commitBefore = localState.commitCalls;
    await drawer.getByRole("button", "Commit & Deploy").tap();
    expect(localState.validateCalls).toBe(validateBefore);
    expect(localState.commitCalls).toBe(commitBefore);
    await expect(drawer.getByTestId("workload-validation-banner")).toContainText(
      "Subnet sub-a is not ready"
    );

    await drawer.getByLabel("Target Subnet").selectOption({ value: "sub-b" });
    await drawer.getByRole("button", "Commit & Deploy").tap();
    await drawer.waitFor({ state: "hidden" });

    const committedSpec = (
      (localState.lastCommitPayload?.operations as Array<Record<string, unknown>>)?.[0]
        ?.spec as Record<string, unknown>
    ) ?? {};
    const nics = (committedSpec.nics as Array<Record<string, unknown>>) ?? [];
    expect(nics[0]?.subnet_id).toBe("sub-b");
  });
});

describe("Phase 6 Glance Image Catalog UI E2E", () => {
  test("Images KPIs are filter-independent and URL redaction + OCI preset registration work", async ({
    app,
    screen,
    browser,
  }) => {
    const localState = createPhase5State();
    localState.images = [
      {
        id: "img-ubuntu-seeded",
        name: "ubuntu-2404-golden",
        osFamily: "Ubuntu 24.04",
        arch: "amd64",
        format: 1,
        sourceType: 1,
        sourceRef: "",
        storagePool: "ceph-nvme-block",
        sizeBytes: "2147483648",
        virtualDiskGib: "10",
        minDiskGib: "10",
        status: 4,
        progressPct: 100,
        statusMessage: "DataSource ready",
        sha256Checksum: "abc",
        activeClones: 2,
      },
      {
        id: "img-failed-seeded",
        name: "fedora-broken",
        osFamily: "Fedora 40",
        arch: "amd64",
        format: 4,
        sourceType: 2,
        sourceRef: "https://mirror.example.com/fedora.iso",
        storagePool: "ceph-nvme-block",
        sizeBytes: "0",
        virtualDiskGib: "4",
        minDiskGib: "4",
        status: 5,
        progressPct: 0,
        statusMessage: "SSRF blocked",
        sha256Checksum: "",
        activeClones: 0,
      },
    ];
    await mountPhase5Mocks(browser, localState);

    await app.open("/");
    await screen.getByRole("button", /^Images/).tap();
    await expect(screen.getByTestId("images-view")).toBeVisible();

    await expect(screen.getByTestId("kpi-total-images")).toHaveText("2");
    await expect(screen.getByTestId("kpi-ready-images")).toHaveText("1");
    await expect(screen.getByTestId("kpi-inflight-images")).toHaveText("0");
    await expect(screen.getByTestId("kpi-cloned-vms")).toHaveText("2");

    await screen.getByLabel("Filter images").fill("fedora");
    await expect(screen.getByTestId("image-row-img-failed-seeded")).toBeVisible();
    await expect(screen.getByTestId("kpi-total-images")).toHaveText("2");
    await expect(screen.getByTestId("kpi-ready-images")).toHaveText("1");
    await screen.getByLabel("Filter images").fill("");

    await screen.getByTestId("open-import-image-btn").tap();
    const drawer = screen.getByTestId("import-image-drawer");
    await expect(drawer).toBeVisible();

    await drawer.getByTestId("import-tab-url").tap();
    await drawer
      .getByTestId("url-source-input")
      .fill("https://user:secretpass@images.example.com/noble.qcow2?token=secret123");
    await expect(drawer.getByTestId("url-redacted-preview")).toContainText(
      "https://images.example.com/noble.qcow2?redacted"
    );
    await expect(drawer.getByTestId("url-redacted-preview")).not.toContainText("secretpass");
    await drawer.getByTestId("url-name-input").fill("ubuntu-noble-url");
    await drawer.getByTestId("submit-url-import-btn").tap();
    await drawer.waitFor({ state: "hidden" });

    await expect(screen.getByText("ubuntu-noble-url")).toBeVisible();

    await screen.getByTestId("open-import-image-btn").tap();
    await screen.getByTestId("import-tab-oci").tap();
    await screen.getByTestId("oci-preset-alpine-320-oci").tap();
    await screen.getByTestId("submit-oci-btn").tap();
    await expect(screen.getByText("alpine-320-oci")).toBeVisible();
  });

  test("Chunked 4 MiB upload rejects bad extensions, supports Cancel Upload abort, and completes multi-chunk upload", async ({
    app,
    screen,
    browser,
  }) => {
    const localState = createPhase5State();
    await mountPhase5Mocks(browser, localState);

    await app.open("/");
    await screen.getByRole("button", /^Images/).tap();
    await screen.getByTestId("open-import-image-btn").tap();
    const drawer = screen.getByTestId("import-image-drawer");

    await drawer.getByTestId("upload-file-input").setInputFiles({
      name: "not-an-image.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("invalid"),
    });
    await expect(drawer.getByTestId("upload-error-banner")).toContainText(
      "Unsupported file extension"
    );

    localState.delayNextUploadChunkMs = 250;
    await drawer.getByTestId("upload-file-input").setInputFiles({
      name: "cancel-me.qcow2",
      mimeType: "application/octet-stream",
      buffer: Buffer.alloc(5 * 1024 * 1024, 0x41),
    });
    await drawer.getByTestId("submit-upload-btn").tap();
    await expect(drawer.getByTestId("cancel-upload-btn")).toBeVisible();
    await drawer.getByTestId("cancel-upload-btn").tap();
    expect(localState.abortedUploads.length).toBeGreaterThanOrEqual(1);
    await expect(drawer.getByTestId("upload-error-banner")).toContainText("Upload cancelled");

    const cancelledImgId = localState.abortedUploads[0];
    await drawer.getByTestId("upload-file-input").setInputFiles({
      name: "ubuntu-5m.qcow2",
      mimeType: "application/octet-stream",
      buffer: Buffer.alloc(5 * 1024 * 1024, 0x42),
    });
    await drawer.getByTestId("submit-upload-btn").tap();
    await drawer.waitFor({ state: "hidden" });

    const ubuntuChunks = localState.uploadChunks.filter((c) => c.imageId !== cancelledImgId);
    expect(ubuntuChunks.length).toBe(2);
    expect(ubuntuChunks[0].sequenceNumber).toBe(0);
    expect(ubuntuChunks[1].sequenceNumber).toBe(1);
    await expect(screen.getByText("ubuntu-5m")).toBeVisible();
  });

  test("Clone-locked image disables Delete while unreferenced image deletes via confirmation modal", async ({
    app,
    screen,
    browser,
  }) => {
    const localState = createPhase5State();
    localState.images = [
      {
        id: "img-locked",
        name: "busy-qcow2",
        osFamily: "Ubuntu",
        arch: "amd64",
        format: 1,
        sourceType: 1,
        sourceRef: "",
        storagePool: "ceph-nvme-block",
        sizeBytes: "1073741824",
        virtualDiskGib: "10",
        minDiskGib: "10",
        status: 4,
        progressPct: 100,
        statusMessage: "Ready",
        sha256Checksum: "",
        activeClones: 1,
      },
      {
        id: "img-free",
        name: "idle-iso",
        osFamily: "Debian",
        arch: "amd64",
        format: 4,
        sourceType: 1,
        sourceRef: "",
        storagePool: "ceph-nvme-block",
        sizeBytes: "536870912",
        virtualDiskGib: "2",
        minDiskGib: "2",
        status: 4,
        progressPct: 100,
        statusMessage: "Ready",
        sha256Checksum: "",
        activeClones: 0,
      },
    ];
    await mountPhase5Mocks(browser, localState);

    await app.open("/");
    await screen.getByRole("button", /^Images/).tap();

    const lockedBtn = screen.getByTestId("delete-image-img-locked");
    await expect(lockedBtn).toBeDisabled();

    await screen.getByTestId("delete-image-img-free").tap();
    await expect(screen.getByTestId("delete-image-modal")).toBeVisible();
    await screen.getByTestId("confirm-delete-image-btn").tap();
    await expect(screen.getByTestId("delete-image-modal")).not.toBeVisible();
    await expect(screen.getByTestId("image-row-img-free")).not.toBeVisible();
  });

  test("Delayed AbortImageUpload preserves restarted upload cancel handle and reports cleanup failure", async ({
    app,
    screen,
    browser,
  }) => {
    const localState = createPhase5State();
    await mountPhase5Mocks(browser, localState);

    await app.open("/");
    await screen.getByRole("button", /^Images/).tap();
    await screen.getByTestId("open-import-image-btn").tap();

    const drawer = screen.getByTestId("import-image-drawer");
    localState.delayNextUploadChunkMs = 300;
    localState.delayNextAbortUploadMs = 450;
    await drawer.getByTestId("upload-file-input").setInputFiles({
      name: "first-cancel.qcow2",
      mimeType: "application/octet-stream",
      buffer: Buffer.alloc(5 * 1024 * 1024, 0x11),
    });
    await drawer.getByTestId("submit-upload-btn").tap();
    await expect(drawer.getByTestId("cancel-upload-btn")).toBeVisible();
    await drawer.getByTestId("cancel-upload-btn").tap();

    localState.delayNextUploadChunkMs = 200;
    await drawer.getByTestId("upload-file-input").setInputFiles({
      name: "second-ok.qcow2",
      mimeType: "application/octet-stream",
      buffer: Buffer.alloc(5 * 1024 * 1024, 0x22),
    });
    await drawer.getByTestId("submit-upload-btn").tap();
    await expect(drawer.getByTestId("cancel-upload-btn")).toBeVisible();
    await new Promise((resolve) => setTimeout(resolve, 600));
    await drawer.waitFor({ state: "hidden" });

    expect(localState.abortedUploads.length).toBeGreaterThanOrEqual(1);
    const abortedId = localState.abortedUploads[0];
    const secondChunks = localState.uploadChunks.filter((c) => c.imageId !== abortedId);
    expect(secondChunks.length).toBe(2);
    await expect(screen.getByText("second-ok")).toBeVisible();

    await screen.getByTestId("open-import-image-btn").tap();
    localState.delayNextUploadChunkMs = 300;
    localState.failNextAbortUploadMessage = "Simulated server cleanup error";
    await drawer.getByTestId("upload-file-input").setInputFiles({
      name: "fail-cleanup.qcow2",
      mimeType: "application/octet-stream",
      buffer: Buffer.alloc(5 * 1024 * 1024, 0x33),
    });
    await drawer.getByTestId("submit-upload-btn").tap();
    await expect(drawer.getByTestId("cancel-upload-btn")).toBeVisible();
    await drawer.getByTestId("cancel-upload-btn").tap();
    await expect(drawer.getByTestId("upload-error-banner")).toContainText("cleanup failed");
    await expect(drawer.getByTestId("upload-error-banner")).not.toContainText("session cleaned up");
  });

  test("Failed URL import and catalog stream status never leak credentials or signature queries", async ({
    app,
    screen,
    browser,
  }) => {
    const localState = createPhase5State();
    localState.images = [
      {
        id: "img-leak-guard",
        name: "signed-stream-img",
        osFamily: "Ubuntu 24.04",
        arch: "amd64",
        format: 1,
        sourceType: 2,
        sourceRef: "https://user:secretCred@cdn.example.com/os.img?X-Amz-Signature=streamSig999",
        storagePool: "ceph-nvme-block",
        sizeBytes: "0",
        virtualDiskGib: "10",
        minDiskGib: "10",
        status: 5,
        progressPct: 0,
        statusMessage: 'GET "https://user:secretCred@cdn.example.com/os.img?X-Amz-Signature=streamSig999": dial timeout',
        sha256Checksum: "",
        activeClones: 0,
      },
    ];
    await mountPhase5Mocks(browser, localState);

    await app.open("/");
    await screen.getByRole("button", /^Images/).tap();
    await expect(screen.getByTestId("image-row-img-leak-guard")).toBeVisible();

    const rowDump = await browser.evaluate(() => ({
      text: document.body.innerText,
      html: document.body.innerHTML,
    }));
    expect(rowDump.text).not.toContain("secretCred");
    expect(rowDump.text).not.toContain("streamSig999");
    expect(rowDump.html).not.toContain("secretCred");
    expect(rowDump.html).not.toContain("streamSig999");

    await screen.getByTestId("open-import-image-btn").tap();
    const drawer = screen.getByTestId("import-image-drawer");
    await drawer.getByTestId("import-tab-url").tap();
    localState.failNextUrlImportMessage =
      'SSRF_BLOCKED_TARGET: Get "https://admin:pwLeak@s3.example.com/noble.qcow2?X-Amz-Signature=sigLeak777": blocked';
    await drawer
      .getByTestId("url-source-input")
      .fill("https://admin:pwLeak@s3.example.com/noble.qcow2?X-Amz-Signature=sigLeak777");
    await drawer.getByTestId("url-name-input").fill("bad-signed-img");
    await drawer.getByTestId("submit-url-import-btn").tap();

    await expect(drawer.getByTestId("url-error-banner")).toContainText("SSRF_BLOCKED_TARGET");
    const errDump = await browser.evaluate(() => {
      const clone = document.body.cloneNode(true) as HTMLElement;
      clone.querySelectorAll('[data-testid="url-source-input"]').forEach((el) => el.remove());
      return {
        text: clone.innerText,
        html: clone.innerHTML,
      };
    });
    expect(errDump.text).not.toContain("pwLeak");
    expect(errDump.text).not.toContain("sigLeak777");
    expect(errDump.html).not.toContain("pwLeak");
    expect(errDump.html).not.toContain("sigLeak777");
  });

  test("WatchImages reconnect replaces catalog via empty snapshot sentinel when last image deleted", async ({
    app,
    screen,
    browser,
  }) => {
    const lastImg = {
      id: "img-last-1",
      name: "ephemeral-img",
      osFamily: "Alpine 3.20",
      arch: "amd64",
      format: 5,
      sourceType: 3,
      sourceRef: "ghcr.io/ark/alpine:3.20",
      storagePool: "",
      sizeBytes: "0",
      virtualDiskGib: "10",
      minDiskGib: "10",
      status: 4,
      progressPct: 100,
      statusMessage: "Ready",
      sha256Checksum: "",
      activeClones: 0,
    };
    const localState = createPhase5State();
    localState.images = [lastImg];
    localState.watchImagesScriptQueue = [
      {
        frames: [{ eventType: 1, image: lastImg }, { eventType: 1 }],
      },
      {
        frames: [{ eventType: 1 }],
        clearImagesOnServe: true,
      },
    ];
    await mountPhase5Mocks(browser, localState);

    await app.open("/");
    await screen.getByRole("button", /^Images/).tap();
    await expect(screen.getByTestId("kpi-total-images")).toHaveText("1");
    await expect(screen.getByTestId("image-row-img-last-1")).toBeVisible();

    await expect(screen.getByTestId("kpi-total-images")).toHaveText("0", { timeout: 8000 });
    await expect(screen.getByTestId("image-row-img-last-1")).not.toBeVisible();
  });

  test("Parenthesized URL credentials and signature queries never leak into catalog or error DOM", async ({
    app,
    screen,
    browser,
  }) => {
    const poisoned = "failed https://user:pass)SECRET@example.org/file?sig=foo)PRIVATE";
    const localState = createPhase5State();
    localState.images = [
      {
        id: "img-paren-leak",
        name: "paren-signed-img",
        osFamily: "Ubuntu 24.04",
        arch: "amd64",
        format: 1,
        sourceType: 2,
        sourceRef: "https://user:pass)SECRET@example.org/file?sig=foo)PRIVATE",
        storagePool: "ceph-nvme-block",
        sizeBytes: "0",
        virtualDiskGib: "10",
        minDiskGib: "10",
        status: 5,
        progressPct: 0,
        statusMessage: poisoned,
        sha256Checksum: "",
        activeClones: 0,
      },
    ];
    await mountPhase5Mocks(browser, localState);

    await app.open("/");
    await screen.getByRole("button", /^Images/).tap();
    await expect(screen.getByTestId("image-row-img-paren-leak")).toBeVisible();

    await screen.getByTestId("open-import-image-btn").tap();
    const drawer = screen.getByTestId("import-image-drawer");
    await drawer.getByTestId("import-tab-url").tap();
    localState.failNextUrlImportMessage = poisoned;
    await drawer
      .getByTestId("url-source-input")
      .fill("https://user:pass)SECRET@example.org/file?sig=foo)PRIVATE");
    await drawer.getByTestId("url-name-input").fill("paren-fail-img");
    await drawer.getByTestId("submit-url-import-btn").tap();
    await expect(drawer.getByTestId("url-error-banner")).toContainText("URL import failed");

    const domDump = await browser.evaluate(() => {
      const clone = document.body.cloneNode(true) as HTMLElement;
      clone.querySelectorAll('[data-testid="url-source-input"]').forEach((el) => el.remove());
      return {
        text: clone.innerText,
        html: clone.innerHTML,
      };
    });
    for (const frag of ["pass)SECRET", "SECRET", "foo)PRIVATE", "PRIVATE", "user:pass"]) {
      expect(domDump.text).not.toContain(frag);
      expect(domDump.html).not.toContain(frag);
    }
  });

  test("Schemeless userinfo URLs and quote-broken status strings fail closed while legitimate OCI refs remain intact", async ({
    app,
    screen,
    browser,
  }) => {
    const schemelessUrl = "user:pass)SECRET@example.org/file?sig=foo)PRIVATE";
    const quoteStatus = "failed user:pass')SECRET@example.org?sig=foo')PRIVATE";
    const localState = createPhase5State();
    localState.images = [
      {
        id: "img-schemeless-leak",
        name: "schemeless-signed-img",
        osFamily: "Ubuntu 24.04",
        arch: "amd64",
        format: 1,
        sourceType: 2,
        sourceRef: schemelessUrl,
        storagePool: "ceph-nvme-block",
        sizeBytes: "0",
        virtualDiskGib: "10",
        minDiskGib: "10",
        status: 5,
        progressPct: 0,
        statusMessage: quoteStatus,
        sha256Checksum: "",
        activeClones: 0,
      },
      {
        id: "img-oci-legit",
        name: "alpine-oci-ok",
        osFamily: "Alpine 3.20",
        arch: "amd64",
        format: 5,
        sourceType: 3,
        sourceRef: "ghcr.io/ark/alpine:3.20",
        storagePool: "",
        sizeBytes: "0",
        virtualDiskGib: "2",
        minDiskGib: "2",
        status: 4,
        progressPct: 100,
        statusMessage: "OCI registry reference ready",
        sha256Checksum: "",
        activeClones: 0,
      },
    ];
    await mountPhase5Mocks(browser, localState);

    await app.open("/");
    await screen.getByRole("button", /^Images/).tap();

    const leakedRow = screen.getByTestId("image-row-img-schemeless-leak");
    await expect(leakedRow).toBeVisible();
    await expect(leakedRow).toContainText("[redacted-url]");
    await expect(leakedRow).toContainText("Image operation failed");

    const ociRow = screen.getByTestId("image-row-img-oci-legit");
    await expect(ociRow).toBeVisible();
    await expect(ociRow).toContainText("ghcr.io/ark/alpine:3.20");
    await expect(ociRow).toContainText("OCI registry reference ready");

    const rowDump = await browser.evaluate(() => ({
      text: document.body.innerText,
      html: document.body.innerHTML,
    }));
    const forbidden = [
      "user:pass",
      "pass)",
      "pass')",
      "SECRET",
      "foo)",
      "foo')",
      "PRIVATE",
      "example.org",
    ];
    for (const frag of forbidden) {
      expect(rowDump.text).not.toContain(frag);
      expect(rowDump.html).not.toContain(frag);
    }

    await screen.getByTestId("open-import-image-btn").tap();
    const drawer = screen.getByTestId("import-image-drawer");
    await drawer.getByTestId("import-tab-url").tap();
    await drawer.getByTestId("url-source-input").fill(schemelessUrl);
    await expect(drawer.getByTestId("url-redacted-preview")).toHaveText(
      "Catalog record: [redacted-url]"
    );

    const previewDump = await browser.evaluate(() => {
      const clone = document.body.cloneNode(true) as HTMLElement;
      clone.querySelectorAll('[data-testid="url-source-input"]').forEach((el) => el.remove());
      return { text: clone.innerText, html: clone.innerHTML };
    });
    for (const frag of forbidden) {
      expect(previewDump.text).not.toContain(frag);
      expect(previewDump.html).not.toContain(frag);
    }

    localState.failNextUrlImportMessage = quoteStatus;
    await drawer.getByTestId("url-source-input").fill("https://example.org/img.qcow2");
    await drawer.getByTestId("url-name-input").fill("safe-fallback-test");
    await drawer.getByTestId("submit-url-import-btn").tap();
    await expect(drawer.getByTestId("url-error-banner")).toHaveText("URL import failed");

    const errDump = await browser.evaluate(() => {
      const clone = document.body.cloneNode(true) as HTMLElement;
      clone.querySelectorAll('[data-testid="url-source-input"]').forEach((el) => el.remove());
      return { text: clone.innerText, html: clone.innerHTML };
    });
    for (const frag of ["user:pass", "pass)", "pass')", "SECRET", "foo)", "foo')", "PRIVATE"]) {
      expect(errDump.text).not.toContain(frag);
      expect(errDump.html).not.toContain(frag);
    }
  });

  test("Cancelling during delayed InitImageUpload unlocks UI, aborts late token once without catalog overwrite, and reports unverified cleanup on init failure", async ({
    app,
    screen,
    browser,
  }) => {
    const localState = createPhase5State();
    await mountPhase5Mocks(browser, localState);

    await app.open("/");
    await screen.getByRole("button", /^Images/).tap();
    await screen.getByTestId("open-import-image-btn").tap();

    const drawer = screen.getByTestId("import-image-drawer");
    localState.delayNextInitUploadMs = 1500;
    localState.delayNextAbortUploadMs = 300;
    localState.abortReturnsStaleMessage = "STALE_ABORT_OVERWRITE";
    await drawer.getByTestId("upload-file-input").setInputFiles({
      name: "init-cancel-1.qcow2",
      mimeType: "application/octet-stream",
      buffer: Buffer.alloc(5 * 1024 * 1024, 0x41),
    });
    await drawer.getByTestId("submit-upload-btn").tap();
    await expect(drawer.getByTestId("cancel-upload-btn")).toBeVisible();
    for (let i = 0; i < 200 && localState.initStartedCount < 1; i++) {
      await new Promise((resolve) => setTimeout(resolve, 15));
    }
    expect(localState.initStartedCount).toBe(1);
    await drawer.getByTestId("cancel-upload-btn").tap();

    await expect(drawer.getByTestId("submit-upload-btn")).toBeVisible();
    await expect(drawer.getByTestId("upload-error-banner")).toHaveText("Cancelling upload...");

    localState.delayNextUploadChunkMs = 150;
    await drawer.getByTestId("upload-file-input").setInputFiles({
      name: "init-restart-2.qcow2",
      mimeType: "application/octet-stream",
      buffer: Buffer.alloc(5 * 1024 * 1024, 0x42),
    });
    await drawer.getByTestId("submit-upload-btn").tap();
    await drawer.waitFor({ state: "hidden" });

    for (let i = 0; i < 200 && localState.abortedUploads.length < 1; i++) {
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(localState.abortedUploads).toEqual(["img-up-1"]);
    await expect(screen.getByText("init-restart-2")).toBeVisible();
    const textAfterRestart = await browser.evaluate(() => document.body.innerText);
    expect(textAfterRestart).not.toContain("STALE_ABORT_OVERWRITE");

    await screen.getByTestId("open-import-image-btn").tap();
    localState.delayNextInitUploadMs = 350;
    localState.failNextInitUploadMessage = "Simulated init transport drop";
    const beforeFailInitCount = localState.initStartedCount;
    await drawer.getByTestId("upload-file-input").setInputFiles({
      name: "init-fail-cancel.qcow2",
      mimeType: "application/octet-stream",
      buffer: Buffer.alloc(5 * 1024 * 1024, 0x43),
    });
    await drawer.getByTestId("submit-upload-btn").tap();
    await expect(drawer.getByTestId("cancel-upload-btn")).toBeVisible();
    for (let i = 0; i < 200 && localState.initStartedCount <= beforeFailInitCount; i++) {
      await new Promise((resolve) => setTimeout(resolve, 15));
    }
    expect(localState.initStartedCount).toBeGreaterThan(beforeFailInitCount);
    await drawer.getByTestId("cancel-upload-btn").tap();
    await expect(drawer.getByTestId("upload-error-banner")).toContainText(
      "cleanup could not be verified",
      { timeout: 5000 }
    );
    await expect(drawer.getByTestId("upload-error-banner")).not.toContainText("session cleaned up");
  });

  test("Launch VM prefills Catalog Image in CreateWorkloadDrawer, enforces Boot Disk min, and blocks raw HTTP in Direct OCI", async ({
    app,
    screen,
    browser,
  }) => {
    const localState = createPhase5State();
    localState.storagePools.push({
      name: "ceph-nvme-block",
      csiDriver: "rook-ceph.rbd.csi.ceph.com",
      totalBytes: "214748364800",
      usedBytes: "0",
      defaultPool: false,
      supportsRwx: false,
    });
    localState.images = [
      {
        id: "img-golden-01",
        name: "ubuntu-2404-golden",
        osFamily: "Ubuntu 24.04",
        arch: "amd64",
        format: 1,
        sourceType: 1,
        sourceRef: "",
        storagePool: "ceph-nvme-block",
        sizeBytes: "2147483648",
        virtualDiskGib: "20",
        minDiskGib: "20",
        status: 4,
        progressPct: 100,
        statusMessage: "DataSource ready",
        sha256Checksum: "",
        activeClones: 0,
      },
    ];
    await mountPhase5Mocks(browser, localState);

    await app.open("/");
    await screen.getByRole("button", /^Images/).tap();
    await screen.getByTestId("launch-vm-img-golden-01").tap();

    const drawer = screen.getByTestId("create-workload-drawer");
    await expect(drawer).toBeVisible();
    await expect(drawer.getByTestId("wl-catalog-image-select")).toHaveValue("img-golden-01");
    await expect(drawer.getByTestId("wl-boot-disk-input")).toHaveValue("20");

    await drawer.getByTestId("wl-boot-disk-input").fill("5");
    await expect(drawer).toContainText("smaller than image minimum 20 GiB");

    await drawer.getByTestId("wl-image-mode-oci").tap();
    await drawer.getByLabel("Image Reference").fill("https://example.com/bad.qcow2");
    await expect(drawer).toContainText("Raw HTTP(S) URLs must be imported");
  });

  test("Cloud-Init rejects private keys, blocks STAGED Draft Cart, and creates VM without leaking secrets in browser storage", async ({
    app,
    screen,
    browser,
  }) => {
    const localState = createPhase5State();
    localState.storagePools.push({
      name: "ceph-nvme-block",
      csiDriver: "rook-ceph.rbd.csi.ceph.com",
      totalBytes: "214748364800",
      usedBytes: "0",
      defaultPool: false,
      supportsRwx: false,
    });
    localState.images = [
      {
        id: "img-ci-01",
        name: "ubuntu-cloudinit",
        osFamily: "Ubuntu 24.04",
        arch: "amd64",
        format: 1,
        sourceType: 1,
        sourceRef: "",
        storagePool: "ceph-nvme-block",
        sizeBytes: "1073741824",
        virtualDiskGib: "10",
        minDiskGib: "10",
        status: 4,
        progressPct: 100,
        statusMessage: "DataSource ready",
        sha256Checksum: "",
        activeClones: 0,
      },
    ];
    await mountPhase5Mocks(browser, localState);

    await app.open("/");
    await screen.getByRole("button", /^Images/).tap();
    await screen.getByTestId("launch-vm-img-ci-01").tap();

    const drawer = screen.getByTestId("create-workload-drawer");
    await drawer.getByLabel("Workload Name").fill("vm-cloudinit-e2e");
    await drawer.getByTestId("toggle-cloudinit-btn").tap();
    await drawer.getByTestId("wl-ci-user-input").fill("arkops");
    await drawer.getByTestId("wl-ci-password-input").fill("TopSecretPW!99");
    await drawer
      .getByTestId("wl-ci-ssh-input")
      .fill("-----BEGIN OPENSSH PRIVATE KEY-----");
    await expect(drawer.getByTestId("cloudinit-privatekey-error")).toBeVisible();

    await drawer
      .getByTestId("wl-ci-ssh-input")
      .fill("ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAITestPublicKey arkops@lab");
    await expect(drawer.getByTestId("cloudinit-privatekey-error")).not.toBeVisible();

    await screen.getByTestId("tx-mode-toggle").tap();
    await expect(drawer.getByTestId("cloudinit-staged-warning")).toBeVisible();

    await screen.getByTestId("tx-mode-toggle").tap();
    await drawer.getByRole("button", "Commit & Deploy").tap();
    await drawer.waitFor({ state: "hidden" });

    expect(localState.createWorkloadCalls.length).toBe(1);
    const call = localState.createWorkloadCalls[0];
    expect(call.name).toBe("vm-cloudinit-e2e");
    expect((call.cloudInitInput as Record<string, unknown>)?.password).toBe("TopSecretPW!99");

    const storageDump = await browser.evaluate(() => JSON.stringify(window.localStorage));
    expect(storageDump).not.toContain("TopSecretPW!99");

    await screen.getByRole("button", "New Workload").tap();
    await drawer.getByTestId("toggle-cloudinit-btn").tap();
    await expect(drawer.getByTestId("wl-ci-user-input")).toHaveValue("");
    await expect(drawer.getByTestId("wl-ci-ssh-input")).toHaveValue("");
    await screen.getByTestId("tx-mode-toggle").tap();
    await expect(drawer.getByTestId("cloudinit-staged-warning")).not.toBeVisible();
    await screen.getByTestId("tx-mode-toggle").tap();
  });

  test("Cloud-Init password is cleared on panel collapse, Pod toggle, and RPC failure retry", async ({
    app,
    screen,
    browser,
  }) => {
    const localState = createPhase5State();
    localState.storagePools.push({
      name: "ceph-nvme-block",
      csiDriver: "rook-ceph.rbd.csi.ceph.com",
      totalBytes: "214748364800",
      usedBytes: "0",
      defaultPool: false,
      supportsRwx: false,
    });
    localState.images = [
      {
        id: "img-ci-clear",
        name: "ubuntu-ci-clear",
        osFamily: "Ubuntu 24.04",
        arch: "amd64",
        format: 1,
        sourceType: 1,
        sourceRef: "",
        storagePool: "ceph-nvme-block",
        sizeBytes: "1073741824",
        virtualDiskGib: "10",
        minDiskGib: "10",
        status: 4,
        progressPct: 100,
        statusMessage: "Ready",
        sha256Checksum: "",
        activeClones: 0,
      },
    ];
    await mountPhase5Mocks(browser, localState);

    await app.open("/");
    await screen.getByRole("button", /^Images/).tap();
    await screen.getByTestId("launch-vm-img-ci-clear").tap();

    const drawer = screen.getByTestId("create-workload-drawer");
    await drawer.getByLabel("Workload Name").fill("vm-ci-collapse");
    await drawer.getByTestId("toggle-cloudinit-btn").tap();
    await drawer.getByTestId("wl-ci-user-input").fill("ubuntu");
    await drawer.getByTestId("wl-ci-password-input").fill("HiddenCollapsePW!1");
    await drawer.getByTestId("toggle-cloudinit-btn").tap();
    await drawer.getByRole("button", "Commit & Deploy").tap();
    await drawer.waitFor({ state: "hidden" });

    expect(localState.createWorkloadCalls.length).toBe(1);
    expect(
      (localState.createWorkloadCalls[0].cloudInitInput as Record<string, unknown>)?.password ?? ""
    ).toBe("");

    await screen.getByRole("button", "New Workload").tap();
    await drawer.getByLabel("Workload Name").fill("vm-ci-pod-toggle");
    await drawer.getByTestId("toggle-cloudinit-btn").tap();
    await drawer.getByTestId("wl-ci-user-input").fill("arktoggle");
    await drawer.getByTestId("wl-ci-password-input").fill("ToggleClearPW!3");
    await drawer.getByRole("button", "Container (Pod)").tap();
    await drawer.getByRole("button", "Virtual Machine (KVM)").tap();
    await expect(drawer.getByTestId("wl-ci-password-input")).not.toBeVisible();
    await drawer.getByRole("button", "Commit & Deploy").tap();
    await drawer.waitFor({ state: "hidden" });

    expect(localState.createWorkloadCalls.length).toBe(2);
    expect(
      (localState.createWorkloadCalls[1].cloudInitInput as Record<string, unknown>)?.password ?? ""
    ).toBe("");

    await screen.getByRole("button", "New Workload").tap();
    await drawer.getByLabel("Workload Name").fill("vm-ci-retry");
    await drawer.getByTestId("toggle-cloudinit-btn").tap();
    await drawer.getByTestId("wl-ci-user-input").fill("arkops");
    await drawer.getByTestId("wl-ci-password-input").fill("RetrySecretPW!2");
    localState.failNextCreateWorkloadMessage = "Simulated server RPC failure";
    await drawer.getByRole("button", "Commit & Deploy").tap();

    await expect(drawer.getByTestId("create-workload-submit-error")).toContainText(
      "Simulated server RPC failure"
    );
    await drawer.getByRole("button", "Commit & Deploy").tap();
    await drawer.waitFor({ state: "hidden" });

    expect(localState.createWorkloadCalls.length).toBe(4);
    expect(
      (localState.createWorkloadCalls[2].cloudInitInput as Record<string, unknown>)?.password
    ).toBe("RetrySecretPW!2");
    expect(
      (localState.createWorkloadCalls[3].cloudInitInput as Record<string, unknown>)?.password ?? ""
    ).toBe("");
  });

  test("snapshots Cloud-Init password before validation delay, locks duplicate submit, and ignores stale RPC failures across reopen", async ({
    app,
    screen,
    browser,
  }) => {
    const localState = createPhase5State();
    await mountPhase5Mocks(browser, localState);

    await app.open("/");
    await screen.getByRole("button", "New Workload").tap();
    const drawer = screen.getByTestId("create-workload-drawer");
    await drawer.waitFor();

    await drawer.getByLabel("Workload Name").fill("vm-req-a");
    await drawer.getByTestId("toggle-cloudinit-btn").tap();
    await drawer.getByTestId("wl-ci-user-input").fill("ops-a");
    await drawer.getByTestId("wl-ci-password-input").fill("PW-A-111");

    localState.delayNextValidateMs = 500;
    const submitBtn = drawer.getByRole("button", "Commit & Deploy");
    await submitBtn.tap();
    await expect(drawer.getByRole("button", "Committing...")).toBeDisabled();

    await drawer.getByLabel("Workload Name").fill("vm-req-b");
    await drawer.getByTestId("wl-ci-password-input").fill("PW-B-222");
    await drawer.waitFor({ state: "hidden" });

    expect(localState.createWorkloadCalls).toHaveLength(1);
    expect(localState.createWorkloadCalls[0].name).toBe("vm-req-a");
    expect(
      (localState.createWorkloadCalls[0].cloudInitInput as Record<string, unknown>)?.password
    ).toBe("PW-A-111");

    await screen.getByRole("button", "New Workload").tap();
    await drawer.waitFor();
    await drawer.getByLabel("Workload Name").fill("vm-collapse-val");
    await drawer.getByTestId("toggle-cloudinit-btn").tap();
    await drawer.getByTestId("wl-ci-user-input").fill("ops-c");
    await drawer.getByTestId("wl-ci-password-input").fill("PW-Collapse-Keep");

    localState.delayNextValidateMs = 500;
    await drawer.getByRole("button", "Commit & Deploy").tap();
    await expect(drawer.getByRole("button", "Committing...")).toBeDisabled();
    await drawer.getByTestId("toggle-cloudinit-btn").tap();
    await drawer.waitFor({ state: "hidden" });

    expect(localState.createWorkloadCalls).toHaveLength(2);
    expect(localState.createWorkloadCalls[1].name).toBe("vm-collapse-val");
    expect(
      (localState.createWorkloadCalls[1].cloudInitInput as Record<string, unknown>)?.password
    ).toBe("PW-Collapse-Keep");

    await screen.getByRole("button", "New Workload").tap();
    await drawer.waitFor();
    await drawer.getByLabel("Workload Name").fill("vm-stale-a");
    await drawer.getByTestId("toggle-cloudinit-btn").tap();
    await drawer.getByTestId("wl-ci-user-input").fill("ops-s");
    await drawer.getByTestId("wl-ci-password-input").fill("PW-Stale-A");

    localState.delayNextCreateWorkloadMs = 500;
    localState.failNextCreateWorkloadMessage = "Stale RPC A failed";
    await drawer.getByRole("button", "Commit & Deploy").tap();
    for (let i = 0; i < 200 && localState.createWorkloadCalls.length < 3; i++) {
      await new Promise((resolve) => setTimeout(resolve, 15));
    }
    expect(localState.createWorkloadCalls).toHaveLength(3);

    await drawer.getByRole("button", "Close drawer").tap();
    await drawer.waitFor({ state: "hidden" });
    await screen.getByRole("button", "New Workload").tap();
    await drawer.waitFor();
    await drawer.getByLabel("Workload Name").fill("vm-fresh-b");
    await drawer.getByTestId("toggle-cloudinit-btn").tap();
    await drawer.getByTestId("wl-ci-user-input").fill("ops-fresh");
    await drawer.getByTestId("wl-ci-password-input").fill("PW-Fresh-B");

    await new Promise((resolve) => setTimeout(resolve, 650));
    await expect(drawer.getByTestId("create-workload-submit-error")).toHaveCount(0);

    await drawer.getByRole("button", "Commit & Deploy").tap();
    await drawer.waitFor({ state: "hidden" });
    expect(localState.createWorkloadCalls).toHaveLength(4);
    expect(localState.createWorkloadCalls[3].name).toBe("vm-fresh-b");
    expect(
      (localState.createWorkloadCalls[3].cloudInitInput as Record<string, unknown>)?.password
    ).toBe("PW-Fresh-B");
  });

  test("blocks unavailable Boot Pool across Launch VM preset and mid-drawer pool deletion until reselected", async ({
    app,
    screen,
    browser,
  }) => {
    const localState = createPhase5State();
    localState.storagePools = [
      {
        name: "local-path",
        csiDriver: "rancher.io/local-path",
        totalBytes: "107374182400",
        usedBytes: "21474836480",
        defaultPool: true,
        supportsRwx: false,
      },
    ];
    localState.images = [
      {
        id: "img-missing-pool",
        name: "ubuntu-missing-pool",
        osFamily: "Ubuntu 24.04",
        arch: "amd64",
        format: 1,
        sourceType: 1,
        sourceRef: "",
        storagePool: "pool-missing-a",
        sizeBytes: "1073741824",
        virtualDiskGib: "10",
        minDiskGib: "10",
        status: 4,
        progressPct: 100,
        statusMessage: "Ready",
        sha256Checksum: "",
        activeClones: 0,
      },
      {
        id: "img-present-pool",
        name: "ubuntu-present-pool",
        osFamily: "Ubuntu 24.04",
        arch: "amd64",
        format: 1,
        sourceType: 1,
        sourceRef: "",
        storagePool: "ceph-nvme-block",
        sizeBytes: "1073741824",
        virtualDiskGib: "10",
        minDiskGib: "10",
        status: 4,
        progressPct: 100,
        statusMessage: "Ready",
        sha256Checksum: "",
        activeClones: 0,
      },
    ];
    await mountPhase5Mocks(browser, localState);

    await app.open("/");
    await screen.getByRole("button", /^Images/).tap();
    await screen.getByTestId("launch-vm-img-missing-pool").tap();

    const drawer = screen.getByTestId("create-workload-drawer");
    await drawer.waitFor();
    await expect(drawer.getByTestId("wl-boot-pool-select")).toHaveValue("pool-missing-a");
    await expect(drawer.getByTestId("wl-boot-pool-error")).toContainText(
      "Selected boot pool pool-missing-a is unavailable"
    );
    const missingOpts = await browser.evaluate(() =>
      Array.from(document.querySelectorAll("#wl-boot-pool option")).map((o) => ({
        value: (o as HTMLOptionElement).value,
        disabled: (o as HTMLOptionElement).disabled,
        text: o.textContent ?? "",
      }))
    );
    const missingOpt = missingOpts.find((o) => o.value === "pool-missing-a");
    expect(missingOpt?.disabled).toBe(true);
    expect(missingOpt?.text).toContain("Unavailable");

    await drawer.getByLabel("Workload Name").fill("vm-missing-pool");
    await drawer.getByLabel("Workload Name").blur();
    expect(localState.validateCalls).toBe(0);
    await expect(drawer.getByRole("button", "Commit & Deploy")).toBeDisabled();

    await screen.getByTestId("tx-mode-toggle").tap();
    await expect(drawer.getByRole("button", "Stage to Draft Cart")).toBeDisabled();
    expect(localState.commitCalls).toBe(0);
    expect(localState.createWorkloadCalls).toHaveLength(0);

    await drawer.getByTestId("wl-boot-pool-select").selectOption({ value: "local-path" });
    await expect(drawer.getByTestId("wl-boot-pool-error")).toHaveCount(0);
    await expect(drawer.getByRole("button", "Stage to Draft Cart")).toBeEnabled();
    await drawer.getByRole("button", "Stage to Draft Cart").tap();
    await screen.getByTestId("draft-cart-drawer").waitFor();
    await screen.getByTestId("draft-validate-btn").tap();
    await screen.getByTestId("draft-validation-status").waitFor();
    await screen.getByTestId("draft-commit-btn").tap();
    await screen.getByTestId("draft-cart-drawer").waitFor({ state: "hidden" });

    const stagedSpec = (
      (localState.lastCommitPayload?.operations as Array<Record<string, unknown>>)?.[0]
        ?.spec as Record<string, unknown>
    ) ?? {};
    expect(stagedSpec.boot_storage_pool).toBe("local-path");

    const midState = createPhase5State();
    midState.storagePools.push({
      name: "ceph-nvme-block",
      csiDriver: "rook-ceph.rbd.csi.ceph.com",
      totalBytes: "214748364800",
      usedBytes: "0",
      defaultPool: false,
      supportsRwx: false,
    });
    midState.images = [
      {
        id: "img-present-pool",
        name: "ubuntu-present-pool",
        osFamily: "Ubuntu 24.04",
        arch: "amd64",
        format: 1,
        sourceType: 1,
        sourceRef: "",
        storagePool: "ceph-nvme-block",
        sizeBytes: "1073741824",
        virtualDiskGib: "10",
        minDiskGib: "10",
        status: 4,
        progressPct: 100,
        statusMessage: "Ready",
        sha256Checksum: "",
        activeClones: 0,
      },
    ];
    await mountPhase5Mocks(browser, midState);
    await app.open("/");
    await screen.getByRole("button", /^Images/).tap();
    await screen.getByTestId("launch-vm-img-present-pool").tap();
    await drawer.waitFor();
    await expect(drawer.getByTestId("wl-boot-pool-select")).toHaveValue("ceph-nvme-block");
    await expect(drawer.getByTestId("wl-boot-pool-error")).toHaveCount(0);
    await drawer.getByLabel("Workload Name").fill("vm-pool-deleted-mid-drawer");
    await drawer.getByLabel("Workload Name").blur();

    midState.storagePools = midState.storagePools.filter(
      (p) => p.name !== "ceph-nvme-block"
    );
    await screen.getByRole("button", "Audit History").tap();
    await screen.getByRole("button", "Simulate Rollback").tap();
    await screen.getByRole("button", /^Rollback Before #/).tap();
    await screen.getByRole("button", "Close Audit History").tap();

    await expect(drawer).toBeVisible();
    await expect(drawer.getByTestId("wl-boot-pool-select")).toHaveValue("ceph-nvme-block");
    await expect(drawer.getByTestId("wl-boot-pool-error")).toContainText(
      "Selected boot pool ceph-nvme-block is unavailable"
    );
    const valAfterRemoval = midState.validateCalls;
    const commitAfterRemoval = midState.commitCalls;
    await drawer.getByLabel("Static IP").fill("10.20.1.88");
    await drawer.getByLabel("Static IP").blur();
    await expect(drawer.getByRole("button", "Commit & Deploy")).toBeDisabled();
    expect(midState.validateCalls).toBe(valAfterRemoval);
    expect(midState.commitCalls).toBe(commitAfterRemoval);

    await drawer.getByTestId("wl-boot-pool-select").selectOption({ value: "local-path" });
    await expect(drawer.getByTestId("wl-boot-pool-error")).toHaveCount(0);
    await drawer.getByRole("button", "Commit & Deploy").tap();
    await drawer.waitFor({ state: "hidden" });

    const directSpec = (
      (midState.lastCommitPayload?.operations as Array<Record<string, unknown>>)?.[0]
        ?.spec as Record<string, unknown>
    ) ?? {};
    expect(directSpec.boot_storage_pool).toBe("local-path");
  });

  test("enforces max(10, minDiskGib, virtualDiskGib) for Boot Disk and clears hidden SSH private key on Pod switch", async ({
    app,
    screen,
    browser,
  }) => {
    const localState = createPhase5State();
    localState.images = [
      {
        id: "img-virt-20",
        name: "ubuntu-virt-20",
        osFamily: "Ubuntu 24.04",
        arch: "amd64",
        format: 1,
        sourceType: 1,
        sourceRef: "",
        storagePool: "local-path",
        sizeBytes: "1073741824",
        virtualDiskGib: "20",
        minDiskGib: "10",
        status: 4,
        progressPct: 100,
        statusMessage: "Ready",
        sha256Checksum: "",
        activeClones: 0,
      },
      {
        id: "img-small-0",
        name: "cirros-small-0",
        osFamily: "CirrOS",
        arch: "amd64",
        format: 1,
        sourceType: 1,
        sourceRef: "",
        storagePool: "local-path",
        sizeBytes: "52428800",
        virtualDiskGib: "0",
        minDiskGib: "0",
        status: 4,
        progressPct: 100,
        statusMessage: "Ready",
        sha256Checksum: "",
        activeClones: 0,
      },
    ];
    await mountPhase5Mocks(browser, localState);

    await app.open("/");
    await screen.getByRole("button", /^Images/).tap();
    await screen.getByTestId("launch-vm-img-virt-20").tap();

    const drawer = screen.getByTestId("create-workload-drawer");
    await drawer.waitFor();
    await expect(drawer.getByTestId("wl-boot-disk-input")).toHaveValue("20");
    await expect(drawer.getByTestId("wl-boot-disk-input")).toHaveAttribute("min", "20");
    await expect(drawer.getByTestId("wl-catalog-image-select")).toContainText("min 20 GiB");

    await drawer.getByTestId("wl-boot-disk-input").fill("15");
    await expect(drawer).toContainText("smaller than image minimum 20 GiB");
    await expect(drawer.getByRole("button", "Commit & Deploy")).toBeDisabled();

    await drawer.getByTestId("wl-catalog-image-select").selectOption({ value: "img-small-0" });
    await expect(drawer.getByTestId("wl-boot-disk-input")).toHaveValue("10");
    await expect(drawer.getByTestId("wl-boot-disk-input")).toHaveAttribute("min", "10");

    await drawer.getByTestId("wl-boot-disk-input").fill("9");
    await expect(drawer).toContainText("smaller than image minimum 10 GiB");
    await expect(drawer.getByRole("button", "Commit & Deploy")).toBeDisabled();

    await drawer.getByTestId("toggle-cloudinit-btn").tap();
    await drawer
      .getByTestId("wl-ci-ssh-input")
      .fill("-----BEGIN OPENSSH PRIVATE KEY-----");
    await expect(drawer.getByTestId("cloudinit-privatekey-error")).toBeVisible();

    await drawer.getByRole("button", "Container (Pod)").tap();
    await drawer.getByLabel("Workload Name").fill("pod-after-privkey");
    const commitBeforePod = localState.commitCalls;
    await expect(drawer.getByRole("button", "Commit & Deploy")).toBeEnabled();
    await drawer.getByRole("button", "Commit & Deploy").tap();
    await drawer.waitFor({ state: "hidden" });
    expect(localState.commitCalls).toBe(commitBeforePod + 1);

    await screen.getByRole("button", "New Workload").tap();
    await drawer.waitFor();
    await drawer.getByRole("button", "Virtual Machine (KVM)").tap();
    await drawer.getByTestId("toggle-cloudinit-btn").tap();
    await expect(drawer.getByTestId("wl-ci-ssh-input")).toHaveValue("");
  });

  test("enforces single-flight CSI backend enable, degraded retry, and bound-PVC disable block", async ({
    app,
    screen,
    browser,
  }) => {
    const s = createPhase5State();
    s.storageBackends[1].boundPvcCount = 2;
    s.storageBackends[1].poolCount = 1;
    await mountPhase5Mocks(browser, s);
    await app.open("/");

    await screen.getByRole("button", /^Storage/).tap();
    await screen.getByTestId("storage-tab-backends").tap();
    await screen.getByTestId("storage-backends-pools-panel").waitFor();

    await expect(screen.getByTestId("csi-backend-status-local-path")).toContainText("ACTIVE");
    await expect(screen.getByTestId("disable-backend-local-path")).toHaveCount(0);
    await expect(screen.getByTestId("disable-backend-csi-driver-nfs")).toBeDisabled();
    await expect(screen.getByTestId("activating-backend-longhorn")).toBeDisabled();

    s.delayNextStorageAdminMs = 600;
    await browser.evaluate(() => {
      const btn = document.querySelector(
        '[data-testid="enable-backend-democratic-csi"]'
      ) as HTMLButtonElement | null;
      btn?.click();
      btn?.click();
      return Boolean(btn);
    });
    await expect(screen.getByTestId("enable-backend-democratic-csi")).toBeDisabled();
    await expect(screen.getByTestId("csi-backend-status-democratic-csi")).toContainText(
      "ACTIVATING"
    );
    await expect(screen.getByTestId("activating-backend-democratic-csi")).toBeDisabled();
    expect(s.setBackendEnabledCalls).toHaveLength(1);
    expect(s.setBackendEnabledCalls[0]?.backendId).toBe("democratic-csi");
    expect(s.setBackendEnabledCalls[0]?.enabled).toBe(true);

    await screen.getByTestId("retry-backend-rook-ceph").tap();
    expect(s.setBackendEnabledCalls).toHaveLength(2);
    expect(s.setBackendEnabledCalls[1]?.backendId).toBe("rook-ceph");
  });

  test("validates Add Storage Pool drawer for NFS, iSCSI CHAP hygiene, and Local-Path guards", async ({
    app,
    screen,
    browser,
  }) => {
    const s = createPhase5State();
    await mountPhase5Mocks(browser, s);
    await app.open("/");

    await screen.getByRole("button", /^Storage/).tap();
    await screen.getByTestId("storage-tab-backends").tap();
    await screen.getByTestId("add-storage-pool-btn").tap();

    const drawer = screen.getByTestId("storage-backend-drawer");
    await drawer.waitFor();

    await drawer.getByTestId("storage-nfs-share-input").fill("relative/bad/../path");
    await drawer.getByTestId("storage-drawer-submit-btn").tap();
    await expect(drawer.getByTestId("storage-drawer-error")).toContainText("must start with '/'");

    await drawer.getByTestId("storage-nfs-share-input").fill("/mnt/tank/archive");
    await drawer.getByTestId("storage-drawer-submit-btn").tap();
    await drawer.waitFor({ state: "hidden" });
    expect(s.createStoragePoolCalls).toHaveLength(1);
    expect(s.createStoragePoolCalls[0]?.name).toBe("nfs-archive");

    await screen.getByTestId("add-storage-pool-btn").tap();
    await drawer.waitFor();
    await drawer.getByTestId("storage-backend-kind-select").selectOption({ value: "3" });
    await drawer.getByTestId("storage-iscsi-chap-user-input").fill("chap-op");
    await drawer.getByTestId("storage-iscsi-chap-pass-input").fill("super-secret-chap-pw");
    await expect(drawer.getByTestId("storage-gitops-preview")).toContainText("Enable adapter");
    await drawer.getByTestId("storage-drawer-submit-btn").tap();
    await drawer.waitFor({ state: "hidden" });

    expect(s.createStoragePoolCalls).toHaveLength(2);
    const iscsiPayload = s.createStoragePoolCalls[1]?.iscsi as Record<string, unknown>;
    expect(iscsiPayload?.chapPassword).toBe("super-secret-chap-pw");
    const dumpAfterIscsi = await browser.evaluate(() => JSON.stringify(window.localStorage));
    expect(dumpAfterIscsi).not.toContain("super-secret-chap-pw");

    await screen.getByTestId("add-storage-pool-btn").tap();
    await drawer.waitFor();
    await drawer.getByTestId("storage-backend-kind-select").selectOption({ value: "3" });
    await drawer.getByTestId("storage-iscsi-chap-pass-input").fill("unsent-chap-secret");
    await drawer.getByTestId("storage-backend-kind-select").selectOption({ value: "1" });
    await drawer.getByTestId("storage-backend-kind-select").selectOption({ value: "3" });
    await drawer.getByTestId("storage-pool-name-input").fill("san-block-clean");
    await drawer.getByTestId("storage-drawer-submit-btn").tap();
    await drawer.waitFor({ state: "hidden" });
    expect(s.createStoragePoolCalls).toHaveLength(3);
    expect((s.createStoragePoolCalls[2]?.iscsi as Record<string, unknown>)?.chapPassword ?? "").toBe("");

    await screen.getByTestId("add-storage-pool-btn").tap();
    await drawer.waitFor();
    await drawer.getByTestId("storage-backend-kind-select").selectOption({ value: "1" });
    await drawer.getByTestId("local-path-input-0").fill("/var/lib/etcd/data");
    await drawer.getByTestId("storage-drawer-submit-btn").tap();
    await expect(drawer.getByTestId("storage-drawer-error")).toContainText("reserved for Talos");

    await drawer.getByTestId("local-path-input-0").fill("/var/mnt/fast-a");
    await drawer.getByTestId("storage-add-local-path-btn").tap();
    await drawer.getByTestId("local-path-input-1").fill("/var/mnt/fast-a/");
    await drawer.getByTestId("storage-drawer-submit-btn").tap();
    await expect(drawer.getByTestId("storage-drawer-error")).toContainText("Duplicate path");
  });

  test("locks removal of bound local-path entries in Edit Paths while allowing new node paths and NFS edits", async ({
    app,
    screen,
    browser,
  }) => {
    const s = createPhase5State();
    s.storagePools[0].boundPvcCount = 4;
    s.storagePools.push({
      name: "nfs-nas",
      csiDriver: "nfs.csi.k8s.io",
      totalBytes: "549755813888",
      usedBytes: "107374182400",
      defaultPool: false,
      supportsRwx: true,
      backendId: "csi-driver-nfs",
      boundPvcCount: 1,
      reclaimPolicy: "Retain",
      volumeBindingMode: "Immediate",
      parameters: { server: "192.168.200.40", share: "/mnt/tank/nas", mountOptions: "nfsvers=4.1" },
      draining: false,
    });
    await mountPhase5Mocks(browser, s);
    await app.open("/");

    await screen.getByRole("button", /^Storage/).tap();
    await screen.getByTestId("storage-tab-backends").tap();

    await screen.getByTestId("edit-pool-local-path").tap();
    const drawer = screen.getByTestId("storage-backend-drawer");
    await drawer.waitFor();
    await expect(drawer.getByTestId("remove-local-path-0")).toBeDisabled();
    await drawer.getByTestId("storage-add-local-path-btn").tap();
    await drawer.getByTestId("local-path-input-1").fill("/var/mnt/nvme-extra");
    await drawer.getByTestId("storage-drawer-submit-btn").tap();
    await drawer.waitFor({ state: "hidden" });

    expect(s.updateStoragePoolCalls).toHaveLength(1);
    const lpUpdate = s.updateStoragePoolCalls[0]?.localPath as {
      nodePathMap?: Array<{ node: string; paths: string[] }>;
    };
    expect(lpUpdate?.nodePathMap?.[0]?.paths).toEqual([
      "/var/mnt/local-path",
      "/var/mnt/nvme-extra",
    ]);

    await screen.getByTestId("edit-pool-nfs-nas").tap();
    await drawer.waitFor();
    await expect(drawer.getByTestId("storage-nfs-share-input")).toHaveValue("/mnt/tank/nas");
    await drawer.getByTestId("storage-nfs-share-input").fill("/mnt/tank/nas-v2");
    await drawer.getByTestId("storage-drawer-submit-btn").tap();
    await drawer.waitFor({ state: "hidden" });

    expect(s.updateStoragePoolCalls).toHaveLength(2);
    expect((s.updateStoragePoolCalls[1]?.nfs as Record<string, unknown>)?.share).toBe(
      "/mnt/tank/nas-v2"
    );
  });

  test("handles Set Default reconciling transition, safe delete guards, and missing capacity without faking zero", async ({
    app,
    screen,
    browser,
  }) => {
    const s = createPhase5State();
    s.keepDefaultPoolReconciling = true;
    s.storagePools[0].boundPvcCount = 3;
    s.storagePools.push(
      {
        name: "nfs-nas",
        csiDriver: "nfs.csi.k8s.io",
        totalBytes: "0",
        usedBytes: "0",
        defaultPool: false,
        supportsRwx: true,
        backendId: "csi-driver-nfs",
        boundPvcCount: 2,
        reclaimPolicy: "Retain",
        volumeBindingMode: "Immediate",
        parameters: { server: "192.168.200.40", share: "/mnt/tank/nas" },
        draining: false,
      },
      {
        name: "nfs-empty",
        csiDriver: "nfs.csi.k8s.io",
        totalBytes: "549755813888",
        usedBytes: "0",
        defaultPool: false,
        supportsRwx: true,
        backendId: "csi-driver-nfs",
        boundPvcCount: 0,
        reclaimPolicy: "Delete",
        volumeBindingMode: "Immediate",
        parameters: { server: "192.168.200.40", share: "/mnt/tank/empty" },
        draining: false,
      },
      {
        name: "longhorn-pending",
        csiDriver: "driver.longhorn.io",
        totalBytes: "0",
        usedBytes: "0",
        defaultPool: false,
        supportsRwx: true,
        backendId: "longhorn",
        boundPvcCount: 0,
        reclaimPolicy: "Retain",
        volumeBindingMode: "WaitForFirstConsumer",
        parameters: {},
        draining: false,
      }
    );
    await mountPhase5Mocks(browser, s);
    await app.open("/");

    await screen.getByRole("button", /^Storage/).tap();
    await screen.getByTestId("storage-tab-backends").tap();

    await expect(screen.getByTestId("storage-pool-capacity-nfs-nas")).toContainText(
      "Capacity unavailable"
    );
    await expect(screen.getByTestId("storage-pool-capacity-nfs-nas")).not.toContainText(
      "0 / 0 GiB"
    );
    await expect(screen.getByTestId("storage-pool-capacity-longhorn-pending")).toContainText(
      "Awaiting driver"
    );
    await expect(screen.getByTestId("set-default-pool-longhorn-pending")).toBeDisabled();

    await expect(screen.getByTestId("delete-pool-local-path")).toBeDisabled();
    await expect(screen.getByTestId("delete-pool-nfs-nas")).toBeDisabled();
    await expect(screen.getByTestId("delete-pool-nfs-empty")).toBeEnabled();

    await screen.getByTestId("set-default-pool-nfs-nas").tap();
    const defaultModal = screen.getByTestId("set-default-confirm-modal");
    await defaultModal.waitFor();
    await defaultModal.getByTestId("confirm-set-default-btn").tap();
    await defaultModal.waitFor({ state: "hidden" });

    expect(s.setDefaultStoragePoolCalls).toHaveLength(1);
    expect(s.setDefaultStoragePoolCalls[0]?.name).toBe("nfs-nas");
    await expect(screen.getByTestId("pool-reconciling-nfs-nas")).toBeVisible();

    s.keepDefaultPoolReconciling = false;
    s.storagePools.forEach((p) => {
      p.defaultPool = p.name === "nfs-nas";
    });
    await screen.getByTestId("delete-pool-nfs-empty").tap();
    const delModal = screen.getByTestId("delete-pool-confirm-modal");
    await delModal.waitFor();
    await delModal.getByTestId("confirm-delete-pool-btn").tap();
    await delModal.waitFor({ state: "hidden" });

    expect(s.deleteStoragePoolCalls).toHaveLength(1);
    expect(s.deleteStoragePoolCalls[0]?.name).toBe("nfs-empty");
    await expect(screen.getByTestId("storage-pool-card-nfs-empty")).toHaveCount(0);
    await expect(screen.getByTestId("pool-reconciling-nfs-nas")).toHaveCount(0);
    await expect(screen.getByTestId("storage-pool-card-nfs-nas")).toContainText("DEFAULT");
  });

  test("masks synthetic secrets in storage errors and statusDetail and clears iSCSI YAML across switch, close, and failed submit", async ({
    app,
    screen,
    browser,
  }) => {
    const s = createPhase5State();
    let releaseStreamGate!: () => void;
    const streamGate = new Promise<void>((resolve) => {
      releaseStreamGate = resolve;
    });
    const badStatusDetail = 'chap_password=stream)SYNTHETIC_STREAM {"token":"STREAM_SECRET_44"}';
    s.watchStorageBackendsScriptQueue.push({
      beforeFulfill: () => streamGate,
      mutateState: () => {
        s.storageBackends[4].statusDetail = badStatusDetail;
      },
      frames: [
        {
          eventType: 2,
          backend: {
            ...s.storageBackends[4],
            statusDetail: badStatusDetail,
          },
        },
      ],
    });
    await mountPhase5Mocks(browser, s);
    await app.open("/");

    await screen.getByRole("button", /^Storage/).tap();
    await screen.getByTestId("storage-tab-backends").tap();
    await expect(screen.getByTestId("csi-backend-card-rook-ceph")).toBeVisible();
    releaseStreamGate();
    await expect(screen.getByTestId("csi-backend-card-rook-ceph")).toContainText(
      "CSI backend degraded"
    );
    const streamBodyText = await browser.evaluate(() => document.body.innerText);
    expect(streamBodyText).not.toContain("SYNTHETIC_STREAM");
    expect(streamBodyText).not.toContain("STREAM_SECRET_44");

    await screen.getByTestId("add-storage-pool-btn").tap();
    const drawer = screen.getByTestId("storage-backend-drawer");
    await drawer.waitFor();
    await drawer.getByTestId("storage-backend-kind-select").selectOption({ value: "3" });
    await drawer.getByTestId("storage-iscsi-chap-user-input").fill("chap-op");
    await drawer.getByTestId("storage-iscsi-chap-pass-input").fill("SYNTHETIC_CHAP_11");
    await drawer
      .getByTestId("storage-iscsi-config-textarea")
      .fill("apiKey: YAML_UNSENT_SECRET_77");

    await drawer.getByTestId("storage-backend-kind-select").selectOption({ value: "1" });
    await drawer.getByTestId("storage-backend-kind-select").selectOption({ value: "3" });
    await expect(drawer.getByTestId("storage-iscsi-chap-user-input")).toHaveValue("");
    await expect(drawer.getByTestId("storage-iscsi-config-textarea")).toHaveValue("");

    await drawer.getByTestId("storage-iscsi-chap-pass-input").fill("SYNTHETIC_CHAP_22");
    await drawer
      .getByTestId("storage-iscsi-config-textarea")
      .fill("driver: freenas\nsecret: YAML_SUBMIT_SECRET_55");
    s.failNextStorageAdminMessage =
      'chap_password=demo)SYNTHETIC {"password":"JSON_SECRET_99"} driver_yaml_secret: YAML_TOK_88';
    await drawer.getByTestId("storage-drawer-submit-btn").tap();

    await expect(drawer.getByTestId("storage-drawer-error")).toContainText(
      "Storage pool operation failed."
    );
    await expect(drawer.getByTestId("storage-iscsi-config-textarea")).toHaveValue("");

    const bodyAndStorage = await browser.evaluate(() => ({
      text: document.body.innerText,
      storage: JSON.stringify(window.localStorage),
    }));
    for (const secretToken of [
      "SYNTHETIC",
      "JSON_SECRET_99",
      "YAML_TOK_88",
      "SYNTHETIC_STREAM",
      "STREAM_SECRET_44",
      "YAML_UNSENT_SECRET_77",
      "SYNTHETIC_CHAP_11",
      "SYNTHETIC_CHAP_22",
      "YAML_SUBMIT_SECRET_55",
    ]) {
      expect(bodyAndStorage.text).not.toContain(secretToken);
      expect(bodyAndStorage.storage).not.toContain(secretToken);
    }

    await drawer.getByRole("button", "Cancel").tap();
    await drawer.waitFor({ state: "hidden" });
    await screen.getByTestId("add-storage-pool-btn").tap();
    await drawer.waitFor();
    await drawer.getByTestId("storage-backend-kind-select").selectOption({ value: "3" });
    await expect(drawer.getByTestId("storage-iscsi-config-textarea")).toHaveValue("");
    await drawer.getByTestId("storage-pool-name-input").fill("san-block-reopen");
    await drawer.getByTestId("storage-drawer-submit-btn").tap();
    await drawer.waitFor({ state: "hidden" });
    const reopenIscsi = (s.createStoragePoolCalls[1]?.iscsi as Record<string, unknown>) ?? {};
    expect(reopenIscsi.chapPassword ?? "").toBe("");
    expect(reopenIscsi.driverConfigYaml ?? "").toBe("");
  });

  test("rejects dot-segment local paths, enforces NFS mount option allowlist, and blocks stale Edit Paths when PVCs bind or paths drift", async ({
    app,
    screen,
    browser,
  }) => {
    const s = createPhase5State();
    await mountPhase5Mocks(browser, s);
    await app.open("/");

    await screen.getByRole("button", /^Storage/).tap();
    await screen.getByTestId("storage-tab-backends").tap();
    await screen.getByTestId("add-storage-pool-btn").tap();
    const drawer = screen.getByTestId("storage-backend-drawer");
    await drawer.waitFor();

    await drawer.getByTestId("storage-backend-kind-select").selectOption({ value: "1" });
    for (const badPath of ["/var/lib/./etcd", "/var/lib/.", "/var/mnt/fast-a/."]) {
      await drawer.getByTestId("local-path-input-0").fill(badPath);
      await drawer.getByTestId("storage-drawer-submit-btn").tap();
      await expect(drawer.getByTestId("storage-drawer-error")).toBeVisible();
    }
    expect(s.createStoragePoolCalls).toHaveLength(0);

    await drawer.getByTestId("storage-backend-kind-select").selectOption({ value: "2" });
    for (const badOpts of ["nfsvers=4.1,exec,badopt=1", "proto=rdma", "nfsvers=4.1,"]) {
      await drawer.getByTestId("storage-nfs-options-input").fill(badOpts);
      await drawer.getByTestId("storage-drawer-submit-btn").tap();
      await expect(drawer.getByTestId("storage-drawer-error")).toBeVisible();
    }
    expect(s.createStoragePoolCalls).toHaveLength(0);

    await drawer.getByTestId("storage-nfs-options-input").fill("nfsvers=4.1,hard,noatime,rsize=131072");
    await drawer.getByTestId("storage-drawer-submit-btn").tap();
    await drawer.waitFor({ state: "hidden" });
    expect(s.createStoragePoolCalls).toHaveLength(1);
    expect((s.createStoragePoolCalls[0]?.nfs as Record<string, unknown>)?.mountOptions).toEqual([
      "nfsvers=4.1",
      "hard",
      "noatime",
      "rsize=131072",
    ]);

    const pvcBindState = createPhase5State();
    let releasePvcBind!: () => void;
    const pvcBindGate = new Promise<void>((resolve) => {
      releasePvcBind = resolve;
    });
    pvcBindState.watchStorageBackendsScriptQueue.push({
      beforeFulfill: () => pvcBindGate,
      mutateState: () => {
        pvcBindState.storagePools[0].boundPvcCount = 1;
        pvcBindState.storageBackends[0].boundPvcCount = 1;
      },
      frames: [
        {
          eventType: 2,
          pool: { ...pvcBindState.storagePools[0], boundPvcCount: 1 },
          backend: { ...pvcBindState.storageBackends[0], boundPvcCount: 1 },
        },
      ],
    });
    await mountPhase5Mocks(browser, pvcBindState);
    await app.open("/");
    await screen.getByRole("button", /^Storage/).tap();
    await screen.getByTestId("storage-tab-backends").tap();

    await screen.getByTestId("edit-pool-local-path").tap();
    await drawer.waitFor();
    await drawer.getByTestId("storage-add-local-path-btn").tap();
    await drawer.getByTestId("local-path-input-1").fill("/var/mnt/nvme-new");
    await drawer.getByTestId("remove-local-path-0").tap();

    releasePvcBind();
    await expect(screen.getByTestId("storage-pool-capacity-local-path")).toContainText("1 PVCs");
    await drawer.getByTestId("storage-drawer-submit-btn").tap();
    await expect(drawer.getByTestId("storage-drawer-error")).toContainText(
      "Bound PVCs appeared on this pool"
    );
    expect(pvcBindState.updateStoragePoolCalls).toHaveLength(0);

    const driftState = createPhase5State();
    let releaseDrift!: () => void;
    const driftGate = new Promise<void>((resolve) => {
      releaseDrift = resolve;
    });
    const driftedMap = [
      { node: "ark-node-01", paths: ["/var/mnt/local-path", "/var/mnt/external-added"] },
    ];
    driftState.watchStorageBackendsScriptQueue.push({
      beforeFulfill: () => driftGate,
      mutateState: () => {
        driftState.storagePools[0].usedBytes = "42949672960";
        driftState.storageBackends[0].localPathMap = driftedMap;
      },
      frames: [
        {
          eventType: 2,
          pool: { ...driftState.storagePools[0], usedBytes: "42949672960" },
          backend: { ...driftState.storageBackends[0], localPathMap: driftedMap },
        },
      ],
    });
    await mountPhase5Mocks(browser, driftState);
    await app.open("/");
    await screen.getByRole("button", /^Storage/).tap();
    await screen.getByTestId("storage-tab-backends").tap();

    await screen.getByTestId("edit-pool-local-path").tap();
    await drawer.waitFor();
    await drawer.getByTestId("storage-add-local-path-btn").tap();
    await drawer.getByTestId("local-path-input-1").fill("/var/mnt/local-added");

    releaseDrift();
    await expect(screen.getByTestId("storage-pool-capacity-local-path")).toContainText("40 GiB");
    await drawer.getByTestId("storage-drawer-submit-btn").tap();
    await expect(drawer.getByTestId("storage-drawer-error")).toContainText("changed on the cluster");
    expect(driftState.updateStoragePoolCalls).toHaveLength(0);
  });

  test("enforces strict READY backend check for Set Default across modal-open stream changes and active reconciling", async ({
    app,
    screen,
    browser,
  }) => {
    const s = createPhase5State();
    s.storageBackends.push({
      id: "backend-unspec",
      displayName: "Unspecified CSI",
      kind: 2,
      csiDriver: "unspec.csi.io",
      namespace: "csi-unspec",
      enabled: false,
      systemProtected: false,
      supportsRwx: false,
      status: 0,
      statusDetail: "",
      readyPods: 0,
      desiredPods: 0,
      poolCount: 1,
      boundPvcCount: 0,
      localPathMap: [],
    });
    s.storagePools.push(
      {
        name: "nfs-nas",
        csiDriver: "nfs.csi.k8s.io",
        totalBytes: "549755813888",
        usedBytes: "0",
        defaultPool: false,
        supportsRwx: true,
        backendId: "csi-driver-nfs",
        boundPvcCount: 0,
        reclaimPolicy: "Retain",
        volumeBindingMode: "Immediate",
        parameters: { server: "192.168.200.40", share: "/mnt/tank/nas" },
        draining: false,
      },
      {
        name: "pool-missing-backend",
        csiDriver: "missing.csi.io",
        totalBytes: "107374182400",
        usedBytes: "0",
        defaultPool: false,
        supportsRwx: false,
        backendId: "deleted-driver",
        boundPvcCount: 0,
        reclaimPolicy: "Retain",
        volumeBindingMode: "Immediate",
        parameters: {},
        draining: false,
      },
      {
        name: "pool-unspec-backend",
        csiDriver: "unspec.csi.io",
        totalBytes: "107374182400",
        usedBytes: "0",
        defaultPool: false,
        supportsRwx: false,
        backendId: "backend-unspec",
        boundPvcCount: 0,
        reclaimPolicy: "Retain",
        volumeBindingMode: "Immediate",
        parameters: {},
        draining: false,
      }
    );
    let releaseDegrade!: () => void;
    const degradeGate = new Promise<void>((resolve) => {
      releaseDegrade = resolve;
    });
    s.watchStorageBackendsScriptQueue.push({
      beforeFulfill: () => degradeGate,
      mutateState: () => {
        s.storageBackends[1].status = 0;
        s.storagePools[1].boundPvcCount = 7;
      },
      frames: [
        {
          eventType: 2,
          backend: { ...s.storageBackends[1], status: 0 },
          pool: { ...s.storagePools[1], boundPvcCount: 7 },
        },
      ],
    });

    await mountPhase5Mocks(browser, s);
    await app.open("/");
    await screen.getByRole("button", /^Storage/).tap();
    await screen.getByTestId("storage-tab-backends").tap();

    await expect(screen.getByTestId("set-default-pool-pool-missing-backend")).toBeDisabled();
    await expect(screen.getByTestId("set-default-pool-pool-unspec-backend")).toBeDisabled();

    await screen.getByTestId("set-default-pool-nfs-nas").tap();
    const modal = screen.getByTestId("set-default-confirm-modal");
    await modal.waitFor();
    await expect(modal.getByTestId("confirm-set-default-btn")).toBeEnabled();

    releaseDegrade();
    await expect(screen.getByTestId("storage-pool-capacity-nfs-nas")).toContainText("7 PVCs");
    await expect(modal.getByTestId("set-default-modal-error")).toContainText("not Ready");
    await expect(modal.getByTestId("confirm-set-default-btn")).toBeDisabled();
    await browser.evaluate(() => {
      const btn = document.querySelector(
        '[data-testid="confirm-set-default-btn"]'
      ) as HTMLButtonElement | null;
      btn?.click();
      return Boolean(btn);
    });
    expect(s.setDefaultStoragePoolCalls).toHaveLength(0);

    const vanishState = createPhase5State();
    vanishState.storagePools.push({
      name: "nfs-nas",
      csiDriver: "nfs.csi.k8s.io",
      totalBytes: "549755813888",
      usedBytes: "0",
      defaultPool: false,
      supportsRwx: true,
      backendId: "csi-driver-nfs",
      boundPvcCount: 0,
      reclaimPolicy: "Retain",
      volumeBindingMode: "Immediate",
      parameters: { server: "192.168.200.40", share: "/mnt/tank/nas" },
      draining: false,
    });
    let releaseVanish!: () => void;
    const vanishGate = new Promise<void>((resolve) => {
      releaseVanish = resolve;
    });
    vanishState.watchStorageBackendsScriptQueue.push({
      beforeFulfill: () => vanishGate,
      mutateState: () => {
        vanishState.storageBackends = vanishState.storageBackends.filter(
          (b) => b.id !== "csi-driver-nfs"
        );
      },
      frames: [
        { eventType: 1, backend: vanishState.storageBackends[0], pool: vanishState.storagePools[0] },
        { eventType: 1 },
      ],
    });
    await mountPhase5Mocks(browser, vanishState);
    await app.open("/");
    await screen.getByRole("button", /^Storage/).tap();
    await screen.getByTestId("storage-tab-backends").tap();

    await screen.getByTestId("set-default-pool-nfs-nas").tap();
    await modal.waitFor();
    releaseVanish();
    await expect(screen.getByTestId("storage-pool-card-nfs-nas")).toHaveCount(0);
    await expect(modal.getByTestId("set-default-modal-error")).toContainText("no longer present");
    await expect(modal.getByTestId("confirm-set-default-btn")).toBeDisabled();
    expect(vanishState.setDefaultStoragePoolCalls).toHaveLength(0);

    const recState = createPhase5State();
    recState.keepDefaultPoolReconciling = true;
    recState.storagePools.push(
      {
        name: "nfs-nas",
        csiDriver: "nfs.csi.k8s.io",
        totalBytes: "549755813888",
        usedBytes: "0",
        defaultPool: false,
        supportsRwx: true,
        backendId: "csi-driver-nfs",
        boundPvcCount: 0,
        reclaimPolicy: "Retain",
        volumeBindingMode: "Immediate",
        parameters: {},
        draining: false,
      },
      {
        name: "nfs-other",
        csiDriver: "nfs.csi.k8s.io",
        totalBytes: "549755813888",
        usedBytes: "0",
        defaultPool: false,
        supportsRwx: true,
        backendId: "csi-driver-nfs",
        boundPvcCount: 0,
        reclaimPolicy: "Retain",
        volumeBindingMode: "Immediate",
        parameters: {},
        draining: false,
      }
    );
    await mountPhase5Mocks(browser, recState);
    await app.open("/");
    await screen.getByRole("button", /^Storage/).tap();
    await screen.getByTestId("storage-tab-backends").tap();

    await screen.getByTestId("set-default-pool-nfs-nas").tap();
    await modal.waitFor();
    await modal.getByTestId("confirm-set-default-btn").tap();
    await modal.waitFor({ state: "hidden" });
    await expect(screen.getByTestId("pool-reconciling-nfs-nas")).toBeVisible();
    await expect(screen.getByTestId("set-default-pool-nfs-other")).toBeDisabled();
  });

  test("guards New Volume against deleted pool without local-path fallback and handles WatchStorageBackends reconnect, DELETE, and empty SNAPSHOT", async ({
    app,
    screen,
    browser,
  }) => {
    const delVolState = createPhase5State();
    delVolState.storagePools.push({
      name: "nfs-nas",
      csiDriver: "nfs.csi.k8s.io",
      totalBytes: "549755813888",
      usedBytes: "0",
      defaultPool: false,
      supportsRwx: true,
      backendId: "csi-driver-nfs",
      boundPvcCount: 0,
      reclaimPolicy: "Retain",
      volumeBindingMode: "Immediate",
      parameters: {},
      draining: false,
    });
    let releasePoolDelete!: () => void;
    const poolDeleteGate = new Promise<void>((resolve) => {
      releasePoolDelete = resolve;
    });
    delVolState.watchStorageBackendsScriptQueue.push({
      beforeFulfill: () => poolDeleteGate,
      mutateState: () => {
        delVolState.storagePools = delVolState.storagePools.filter((p) => p.name !== "nfs-nas");
      },
      frames: [{ eventType: 3, deletedPoolName: "nfs-nas" }],
    });
    await mountPhase5Mocks(browser, delVolState);
    await app.open("/");

    await screen.getByRole("button", /^Storage/).tap();
    await screen.getByRole("button", "New Volume").tap();
    const volDrawer = screen.getByTestId("create-volume-drawer");
    await volDrawer.waitFor();
    await volDrawer.getByLabel("Storage Pool").selectOption({ value: "nfs-nas" });

    releasePoolDelete();
    await expect(volDrawer.getByTestId("vol-pool-error")).toContainText("nfs-nas is unavailable");
    await volDrawer.getByLabel("Volume Name").fill("vol-deleted-pool");
    await volDrawer.getByLabel("Volume Name").blur();
    expect(delVolState.validateCalls).toBe(0);
    await expect(volDrawer.getByRole("button", "Create Volume")).toBeDisabled();

    await screen.getByTestId("tx-mode-toggle").tap();
    await expect(volDrawer.getByRole("button", "Stage to Draft Cart")).toBeDisabled();
    expect(delVolState.commitCalls).toBe(0);

    await volDrawer.getByLabel("Storage Pool").selectOption({ value: "local-path" });
    await expect(volDrawer.getByTestId("vol-pool-error")).toHaveCount(0);
    await volDrawer.getByRole("button", "Stage to Draft Cart").tap();
    await screen.getByTestId("draft-cart-drawer").waitFor();
    await screen.getByTestId("draft-validate-btn").tap();
    await screen.getByTestId("draft-validation-status").waitFor();
    await screen.getByTestId("draft-commit-btn").tap();
    await screen.getByTestId("draft-cart-drawer").waitFor({ state: "hidden" });
    const stagedVolSpec = (
      (delVolState.lastCommitPayload?.operations as Array<Record<string, unknown>>)?.[0]
        ?.spec as Record<string, unknown>
    ) ?? {};
    expect(stagedVolSpec.pool_name).toBe("local-path");

    const reconState = createPhase5State();
    reconState.keepDefaultPoolReconciling = true;
    reconState.storagePools.push(
      {
        name: "nfs-nas",
        csiDriver: "nfs.csi.k8s.io",
        totalBytes: "549755813888",
        usedBytes: "0",
        defaultPool: false,
        supportsRwx: true,
        backendId: "csi-driver-nfs",
        boundPvcCount: 0,
        reclaimPolicy: "Retain",
        volumeBindingMode: "Immediate",
        parameters: {},
        draining: false,
      },
      {
        name: "nfs-empty",
        csiDriver: "nfs.csi.k8s.io",
        totalBytes: "549755813888",
        usedBytes: "0",
        defaultPool: false,
        supportsRwx: true,
        backendId: "csi-driver-nfs",
        boundPvcCount: 0,
        reclaimPolicy: "Delete",
        volumeBindingMode: "Immediate",
        parameters: {},
        draining: false,
      }
    );
    let reconStreamCount = 0;
    let releaseStream1!: () => void;
    const stream1Gate = new Promise<void>((resolve) => {
      releaseStream1 = resolve;
    });
    let releaseStream2!: () => void;
    const stream2Gate = new Promise<void>((resolve) => {
      releaseStream2 = resolve;
    });
    reconState.watchStorageBackendsScriptQueue.push(
      {
        beforeFulfill: () => stream1Gate,
        mutateState: () => {
          reconStreamCount += 1;
          reconState.storagePools[2].boundPvcCount = 5;
        },
        frames: [
          {
            eventType: 2,
            pool: { ...reconState.storagePools[2], boundPvcCount: 5 },
          },
        ],
      },
      {
        beforeFulfill: () => stream2Gate,
        mutateState: () => {
          reconStreamCount += 1;
          reconState.storagePools = [];
          reconState.storageBackends = [];
        },
        frames: [{ eventType: 3, deletedPoolName: "nfs-empty" }, { eventType: 1 }],
      }
    );
    await mountPhase5Mocks(browser, reconState);
    await app.open("/");
    await screen.getByRole("button", /^Storage/).tap();
    await screen.getByTestId("storage-tab-backends").tap();
    await expect(screen.getByTestId("storage-pool-capacity-nfs-empty")).toBeVisible();

    releaseStream1();
    await expect(screen.getByTestId("storage-pool-capacity-nfs-empty")).toContainText("5 PVCs");
    await screen.getByTestId("set-default-pool-nfs-nas").tap();
    const defModal = screen.getByTestId("set-default-confirm-modal");
    await defModal.waitFor();
    await defModal.getByTestId("confirm-set-default-btn").tap();
    await defModal.waitFor({ state: "hidden" });
    await expect(screen.getByTestId("pool-reconciling-nfs-nas")).toBeVisible();

    releaseStream2();
    await screen.getByText("No CSI backend telemetry available yet.").waitFor({ timeout: 8000 });
    expect(reconStreamCount).toBeGreaterThanOrEqual(2);
    await expect(screen.getByTestId("storage-pool-card-nfs-empty")).toHaveCount(0);
    await expect(screen.getByTestId("storage-pool-card-local-path")).toHaveCount(0);
    await expect(screen.getByTestId("csi-backend-card-local-path")).toHaveCount(0);
    await expect(screen.getByTestId("pool-reconciling-nfs-nas")).toHaveCount(0);
    await expect(screen.getByText("No CSI backend telemetry available yet.")).toBeVisible();

    await screen.getByRole("button", "New Volume").tap();
    await volDrawer.waitFor();
    await expect(volDrawer.getByTestId("vol-pool-error")).toContainText(
      "No active storage pools"
    );
    await expect(volDrawer.getByRole("button", "Create Volume")).toBeDisabled();
    const valBeforeEmptyBlur = reconState.validateCalls;
    await volDrawer.getByLabel("Volume Name").fill("vol-when-no-pools");
    await volDrawer.getByLabel("Volume Name").blur();
    expect(reconState.validateCalls).toBe(valBeforeEmptyBlur);
  });

  test("preserves reconciling default pool on incomplete WatchStorageBackends SNAPSHOT EOF while honoring explicit empty SNAPSHOT sentinel", async ({
    app,
    screen,
    browser,
  }) => {
    const state = createPhase5State();
    state.keepDefaultPoolReconciling = true;
    state.storagePools.push({
      name: "nfs-nas",
      csiDriver: "nfs.csi.k8s.io",
      totalBytes: "549755813888",
      usedBytes: "0",
      defaultPool: false,
      supportsRwx: true,
      backendId: "csi-driver-nfs",
      boundPvcCount: 0,
      reclaimPolicy: "Retain",
      volumeBindingMode: "Immediate",
      parameters: {},
      draining: false,
    });
    let releaseIncomplete!: () => void;
    const incompleteGate = new Promise<void>((resolve) => {
      releaseIncomplete = resolve;
    });
    let releaseEmptySentinel!: () => void;
    const emptySentinelGate = new Promise<void>((resolve) => {
      releaseEmptySentinel = resolve;
    });
    state.watchStorageBackendsScriptQueue.push(
      {
        beforeFulfill: () => incompleteGate,
        frames: [{ eventType: 1, pool: state.storagePools[0] }],
      },
      {
        beforeFulfill: () => emptySentinelGate,
        mutateState: () => {
          state.storagePools = [];
          state.storageBackends = [];
        },
        frames: [{ eventType: 1 }],
      }
    );
    await mountPhase5Mocks(browser, state);
    await app.open("/");
    await screen.getByRole("button", /^Storage/).tap();
    await screen.getByTestId("storage-tab-backends").tap();

    await screen.getByTestId("set-default-pool-nfs-nas").tap();
    const modal = screen.getByTestId("set-default-confirm-modal");
    await modal.waitFor();
    await modal.getByTestId("confirm-set-default-btn").tap();
    await modal.waitFor({ state: "hidden" });
    await expect(screen.getByTestId("pool-reconciling-nfs-nas")).toBeVisible();

    releaseIncomplete();
    await expect(screen.getByTestId("storage-pool-card-nfs-nas")).toBeVisible();
    await expect(screen.getByTestId("pool-reconciling-nfs-nas")).toBeVisible();

    releaseEmptySentinel();
    await screen.getByText("No CSI backend telemetry available yet.").waitFor({ timeout: 8000 });
    await expect(screen.getByTestId("pool-reconciling-nfs-nas")).toHaveCount(0);
    await expect(screen.getByTestId("storage-pool-card-nfs-nas")).toHaveCount(0);
  });

  test("enforces Stage 2 Node Disks eligibility locks, node-switch reset, ack invalidation, Rook-Ceph mode, and HA replica notices", async ({
    app,
    screen,
    browser,
  }) => {
    const state = createPhase5State();
    state.singleNodeCluster = false;
    const freshTs = new Date().toISOString();
    const staleTs = new Date(Date.now() - 300_000).toISOString();
    state.nodes = [
      {
        name: "ark-node-01",
        internalIp: "192.168.10.11",
        roles: [1, 2, 3, 4],
        talosVersion: "v1.9.5",
        kubernetesVersion: "v1.32.3",
        kubevirtVersion: "v1.4.0",
        activeSlot: "A",
        ready: true,
        cpuCores: 64,
        cpuUsagePercent: 18,
        memoryTotalMib: "131072",
        memoryUsedMib: "32768",
        runningWorkloadCount: 2,
      },
      {
        name: "ark-node-02",
        internalIp: "192.168.10.12",
        roles: [2, 3],
        talosVersion: "v1.9.5",
        kubernetesVersion: "v1.32.3",
        kubevirtVersion: "v1.4.0",
        activeSlot: "A",
        ready: true,
        cpuCores: 64,
        cpuUsagePercent: 10,
        memoryTotalMib: "131072",
        memoryUsedMib: "16384",
        runningWorkloadCount: 0,
      },
      {
        name: "ark-node-03",
        internalIp: "192.168.10.13",
        roles: [2, 3],
        talosVersion: "v1.9.5",
        kubernetesVersion: "v1.32.3",
        kubevirtVersion: "v1.4.0",
        activeSlot: "A",
        ready: true,
        cpuCores: 64,
        cpuUsagePercent: 12,
        memoryTotalMib: "131072",
        memoryUsedMib: "16384",
        runningWorkloadCount: 0,
      },
    ];
    state.nodeDisks = [
      {
        nodeName: "ark-node-01",
        devPath: "/dev/sda",
        stableId: "/dev/disk/by-id/scsi-0QEMU_ARK-OS-01",
        serial: "ARK-OS-01",
        model: "QEMU HARDDISK",
        sizeBytes: "34359738368",
        transport: 5,
        partitionCount: 4,
        filesystem: "",
        mountpoint: "",
        classification: 1,
        claimedBy: "Talos",
        claimPhase: 1,
        observedAt: freshTs,
        reportGeneration: "1",
      },
      {
        nodeName: "ark-node-01",
        devPath: "/dev/sdb",
        stableId: "/dev/disk/by-id/wwn-0x5000c500a1b2c3d4",
        wwn: "naa.5000c500a1b2c3d4",
        serial: "ARK-FREE-02",
        model: "NVMe SSD",
        sizeBytes: "53687091200",
        transport: 1,
        partitionCount: 0,
        filesystem: "",
        mountpoint: "",
        classification: 4,
        claimedBy: "",
        claimPhase: 1,
        busPath: "pci-0000:00:05.0-scsi-0:0:0:1",
        observedAt: freshTs,
        reportGeneration: "1",
      },
      {
        nodeName: "ark-node-01",
        devPath: "/dev/sdc",
        stableId: "/dev/disk/by-id/wwn-0x5000c500a1b2c3d5",
        model: "QEMU HARDDISK",
        sizeBytes: "107374182400",
        transport: 5,
        partitionCount: 1,
        filesystem: "xfs",
        mountpoint: "/var/mnt/longhorn",
        classification: 3,
        claimedBy: "Longhorn",
        claimPhase: 4,
        observedAt: freshTs,
        reportGeneration: "1",
      },
      {
        nodeName: "ark-node-01",
        devPath: "/dev/sdd",
        stableId: "/dev/disk/by-id/wwn-0x5000c500a1b2c3d6",
        model: "QEMU HARDDISK",
        sizeBytes: "53687091200",
        transport: 5,
        partitionCount: 1,
        filesystem: "ext4",
        mountpoint: "/var/mnt/other",
        classification: 2,
        claimedBy: "External",
        claimPhase: 4,
        observedAt: freshTs,
        reportGeneration: "1",
      },
      {
        nodeName: "ark-node-01",
        devPath: "/dev/sde",
        stableId: "",
        model: "NoSerial",
        sizeBytes: "53687091200",
        transport: 5,
        partitionCount: 0,
        classification: 4,
        claimPhase: 1,
        busPath: "pci-0000:00:05.0-scsi-0:0:0:4",
        observedAt: freshTs,
        reportGeneration: "1",
      },
      {
        nodeName: "ark-node-01",
        devPath: "/dev/sdf",
        stableId: "/dev/disk/by-path/pci-0000:00:05.0-scsi-0:0:0:5",
        model: "ByPathOnly",
        sizeBytes: "53687091200",
        transport: 5,
        partitionCount: 0,
        classification: 4,
        claimPhase: 1,
        observedAt: freshTs,
        reportGeneration: "1",
      },
      {
        nodeName: "ark-node-01",
        devPath: "/dev/sdg",
        stableId: "/dev/disk/by-id/scsi-DUP-SERIAL",
        model: "DupDiskA",
        sizeBytes: "53687091200",
        transport: 5,
        partitionCount: 0,
        classification: 4,
        claimPhase: 1,
        observedAt: freshTs,
        reportGeneration: "1",
      },
      {
        nodeName: "ark-node-01",
        devPath: "/dev/sdh",
        stableId: "/dev/disk/by-id/scsi-DUP-SERIAL",
        model: "DupDiskB",
        sizeBytes: "53687091200",
        transport: 5,
        partitionCount: 0,
        classification: 4,
        claimPhase: 1,
        observedAt: freshTs,
        reportGeneration: "1",
      },
      {
        nodeName: "ark-node-01",
        devPath: "/dev/sdi",
        stableId: "/dev/disk/by-id/wwn-0x5000c500a1b2c3d9",
        model: "StaleDisk",
        sizeBytes: "53687091200",
        transport: 5,
        partitionCount: 0,
        classification: 4,
        claimPhase: 1,
        observedAt: staleTs,
        reportGeneration: "1",
      },
      {
        nodeName: "ark-node-02",
        devPath: "/dev/sda",
        stableId: "/dev/disk/by-id/wwn-0x5000c500a1b2c3e1",
        model: "SoleDisk",
        sizeBytes: "107374182400",
        transport: 1,
        partitionCount: 0,
        classification: 4,
        claimPhase: 1,
        observedAt: freshTs,
        reportGeneration: "1",
      },
      {
        nodeName: "ark-node-03",
        devPath: "/dev/sda",
        stableId: "/dev/disk/by-id/scsi-OS-03",
        model: "OS",
        sizeBytes: "34359738368",
        transport: 5,
        partitionCount: 4,
        classification: 1,
        claimedBy: "Talos",
        claimPhase: 1,
        observedAt: freshTs,
        reportGeneration: "1",
      },
      {
        nodeName: "ark-node-03",
        devPath: "/dev/sdb",
        stableId: "/dev/disk/by-id/wwn-0x5000c500a1b2c3f1",
        model: "Node3Free",
        sizeBytes: "53687091200",
        transport: 1,
        partitionCount: 0,
        classification: 4,
        claimPhase: 1,
        observedAt: freshTs,
        reportGeneration: "1",
      },
    ];
    await mountPhase5Mocks(browser, state);
    await app.open("/");

    await screen.getByRole("button", /^Storage/).tap();
    await screen.getByTestId("storage-tab-disks").tap();
    const panel = screen.getByTestId("storage-node-disks-panel");
    await panel.waitFor();

    await expect(panel.getByTestId("node-disks-replica-badge")).toContainText(
      "HA 3 replicas eligible (3 nodes)"
    );
    await expect(panel.getByTestId("disk-selection-summary")).toContainText(
      "Select a free raw disk to continue"
    );

    for (const lockedDev of [
      "_dev_sda",
      "_dev_sdc",
      "_dev_sdd",
      "_dev_sde",
      "_dev_sdf",
      "_dev_sdg",
      "_dev_sdh",
      "_dev_sdi",
    ]) {
      await expect(panel.getByTestId(`select-disk-${lockedDev}`)).toHaveCount(0);
      await expect(panel.getByTestId(`locked-disk-${lockedDev}`)).toBeVisible();
    }

    const freeCheckbox = panel.getByTestId("select-disk-_dev_sdb");
    await expect(freeCheckbox).not.toBeChecked();
    await freeCheckbox.check();
    await expect(panel.getByTestId("disk-selection-summary")).toContainText("1 selected");
    await expect(panel.getByTestId("disk-mount-preview")).toContainText("/var/mnt/ark-");

    const ack = panel.getByTestId("disk-preflight-ack");
    await ack.check();
    await expect(panel.getByTestId("run-disk-preflight-btn")).toBeEnabled();

    await panel.getByTestId("disk-mode-ceph-btn").tap();
    await expect(panel.getByTestId("disk-mount-target-select")).toHaveCount(0);
    await expect(panel.getByTestId("disk-mount-preview")).toHaveCount(0);
    await expect(ack).not.toBeChecked();
    await expect(panel.getByTestId("disk-target-pool-input")).toHaveValue("ceph-nvme-block");

    await ack.check();
    await panel.getByTestId("disk-target-pool-input").fill("local-path");
    await expect(ack).not.toBeChecked();
    await expect(panel).toContainText("belongs to a different storage backend");
    await ack.check();
    await expect(panel.getByTestId("run-disk-preflight-btn")).toBeDisabled();

    await panel.getByTestId("disk-target-pool-input").fill("ceph-tier0");
    await expect(ack).not.toBeChecked();

    await panel.getByTestId("node-disk-selector").selectOption("ark-node-02");
    await expect(panel.getByTestId("select-disk-_dev_sda")).toHaveCount(0);
    await expect(panel.getByTestId("locked-disk-_dev_sda")).toBeVisible();
    await expect(panel.getByTestId("disk-selection-summary")).toContainText(
      "Select a free raw disk to continue"
    );

    await panel.getByTestId("node-disk-selector").selectOption("ark-node-03");
    await expect(panel.getByTestId("select-disk-_dev_sdb")).not.toBeChecked();
  });

  test("runs read-only pre-flight verification, blocks swapped disk identity, and provisions Talos auto-patch, guided talosctl, and Rook-Ceph OSD with live WatchNodeDisks", async ({
    app,
    screen,
    browser,
  }) => {
    const state = createPhase5State();
    state.talosInClusterApiAvailable = true;
    const freshTs = new Date().toISOString();
    state.nodeDisks.push({
      nodeName: "ark-node-01",
      devPath: "/dev/sdd",
      stableId: "/dev/disk/by-id/wwn-0x5000c500a1b2c3d9",
      wwn: "naa.5000c500a1b2c3d9",
      serial: "ARK-DISK-04",
      model: "NVMe Secondary",
      sizeBytes: "85899345920",
      transport: 1,
      partitionCount: 0,
      filesystem: "",
      mountpoint: "",
      classification: 4,
      claimedBy: "",
      claimPhase: 1,
      busPath: "pci-0000:00:05.0-scsi-0:0:0:3",
      observedAt: freshTs,
      reportGeneration: "1",
    });
    state.listNodeDisksMutateQueue.push(() => {
      const target = state.nodeDisks.find((d) => d.devPath === "/dev/sdb");
      if (target) {
        target.sizeBytes = "64424509440";
      }
    });
    let releaseIncompleteDiskStream!: () => void;
    const incompleteDiskGate = new Promise<void>((resolve) => {
      releaseIncompleteDiskStream = resolve;
    });
    let releaseDiskUpsert!: () => void;
    const diskUpsertGate = new Promise<void>((resolve) => {
      releaseDiskUpsert = resolve;
    });
    state.watchNodeDisksScriptQueue.push(
      {
        beforeFulfill: () => incompleteDiskGate,
        frames: [{ eventType: 1, disk: state.nodeDisks[0] }],
      },
      {
        beforeFulfill: () => diskUpsertGate,
        frames: [
          {
            eventType: 2,
            disk: {
              ...state.nodeDisks[3],
              claimPhase: 4,
              claimedBy: "Rook-Ceph",
              classification: 2,
            },
          },
        ],
      }
    );
    await mountPhase5Mocks(browser, state);
    await app.open("/");
    await screen.getByRole("button", /^Storage/).tap();
    await screen.getByTestId("storage-tab-disks").tap();
    const panel = screen.getByTestId("storage-node-disks-panel");
    await expect(panel.getByTestId("node-disks-replica-badge")).toContainText(
      "Single-node lab · 1 replica"
    );

    releaseIncompleteDiskStream();
    await expect(panel.getByTestId("select-disk-_dev_sdb")).toBeVisible();

    await panel.getByTestId("select-disk-_dev_sdb").check();
    await panel.getByTestId("disk-preflight-ack").check();
    const listBefore = state.listNodeDisksCalls.length;
    await panel.getByTestId("run-disk-preflight-btn").tap();
    await expect(panel.getByTestId("disk-preflight-error")).toContainText("DISK_SIZE_MISMATCH");
    expect(state.listNodeDisksCalls.length).toBeGreaterThan(listBefore);
    expect(state.provisionNodeDiskCalls.length).toBe(0);

    await panel.getByTestId("select-disk-_dev_sdb").check();
    await panel.getByTestId("disk-preflight-ack").check();
    await panel.getByTestId("run-disk-preflight-btn").tap();
    await expect(panel.getByTestId("disk-preflight-passed")).toBeVisible();
    expect(state.provisionNodeDiskCalls.length).toBe(0);

    await panel.getByTestId("open-disk-confirm-btn").tap();
    const modal = screen.getByTestId("provision-disk-confirm-modal");
    await modal.waitFor();
    await expect(modal.getByRole("button", { name: "Cancel" })).toBeFocused();
    await modal.getByTestId("confirm-provision-disk-btn").tap();
    await modal.waitFor({ state: "hidden" });

    expect(state.provisionNodeDiskCalls.length).toBe(1);
    expect(state.provisionNodeDiskCalls[0].stableId).toBe(
      "/dev/disk/by-id/wwn-0x5000c500a1b2c3d4"
    );
    expect(String(state.provisionNodeDiskCalls[0].expectedSizeBytes)).toBe("64424509440");
    await expect(panel.getByTestId("select-disk-_dev_sdb")).toHaveCount(0);
    await expect(panel.getByTestId("locked-disk-_dev_sdb")).toBeVisible();

    state.talosInClusterApiAvailable = false;
    await panel.getByTestId("disk-mode-mount-btn").tap();
    await panel.getByTestId("disk-mount-target-select").selectOption({ index: 1 });
    await panel.getByTestId("select-disk-_dev_sdd").check();
    await panel.getByTestId("disk-preflight-ack").check();
    await panel.getByTestId("run-disk-preflight-btn").tap();
    await expect(panel.getByTestId("talos-guided-notice")).toBeVisible();
    await panel.getByTestId("open-disk-confirm-btn").tap();
    await modal.waitFor();
    await modal.getByTestId("confirm-provision-disk-btn").tap();
    await modal.waitFor({ state: "hidden" });
    await expect(panel.getByTestId("guided-talos-patch-panel")).toContainText("talosctl");

    const guidedIdx = state.nodeDisks.findIndex((d) => d.devPath === "/dev/sdd");
    state.nodeDisks[guidedIdx] = {
      ...state.nodeDisks[guidedIdx],
      classification: 4,
      claimedBy: "",
      claimPhase: 1,
      mountpoint: "",
    };
    state.nodeDisks.push({
      nodeName: "ark-node-01",
      devPath: "/dev/sde",
      stableId: "/dev/disk/by-id/wwn-0x5000c500a1b2c3da",
      wwn: "naa.5000c500a1b2c3da",
      serial: "ARK-DISK-05",
      model: "NVMe OSD",
      sizeBytes: "85899345920",
      transport: 1,
      partitionCount: 0,
      filesystem: "",
      mountpoint: "",
      classification: 4,
      claimedBy: "",
      claimPhase: 1,
      observedAt: new Date().toISOString(),
      reportGeneration: "2",
    });
    await panel.getByTestId("refresh-node-disks-btn").tap();
    await panel.getByTestId("disk-mode-ceph-btn").tap();
    await panel.getByTestId("select-disk-_dev_sde").check();
    await panel.getByTestId("disk-preflight-ack").check();
    await panel.getByTestId("run-disk-preflight-btn").tap();
    await panel.getByTestId("open-disk-confirm-btn").tap();
    await modal.waitFor();
    await modal.getByTestId("confirm-provision-disk-btn").tap();
    await modal.waitFor({ state: "hidden" });
    const lastCall = state.provisionNodeDiskCalls[state.provisionNodeDiskCalls.length - 1];
    expect(lastCall.stableId).toBe("/dev/disk/by-id/wwn-0x5000c500a1b2c3da");
    expect(lastCall.target).toBe("HCI_PROVISION_TARGET_ROOK_CEPH");
    expect(String(lastCall.expectedSizeBytes)).toBe("85899345920");

    releaseDiskUpsert();
    await expect(panel.getByTestId("node-disk-row-_dev_sdd")).toContainText("Rook-Ceph");
  });

  test("handles multi-disk partial failure without auto-reformat and sanitizes untrusted ProvisionNodeDisk errors", async ({
    app,
    screen,
    browser,
  }) => {
    const state = createPhase5State();
    const freshTs = new Date().toISOString();
    state.nodeDisks.push({
      nodeName: "ark-node-01",
      devPath: "/dev/sdd",
      stableId: "/dev/disk/by-id/wwn-0x5000c500a1b2c3dd",
      wwn: "naa.5000c500a1b2c3dd",
      serial: "ARK-DISK-04",
      model: "NVMe Extra",
      sizeBytes: "64424509440",
      transport: 1,
      partitionCount: 0,
      filesystem: "",
      mountpoint: "",
      classification: 4,
      claimedBy: "",
      claimPhase: 1,
      observedAt: freshTs,
      reportGeneration: "1",
    });
    state.failProvisionDiskOnDevPath = "/dev/sdd";
    state.failNextProvisionDiskMessage =
      "DISK_IDENTITY_CHANGED internal secret=token-leak /etc/talos/machineconfig";
    await mountPhase5Mocks(browser, state);
    await app.open("/");
    await screen.getByRole("button", /^Storage/).tap();
    await screen.getByTestId("storage-tab-disks").tap();
    const panel = screen.getByTestId("storage-node-disks-panel");

    await panel.getByTestId("select-disk-_dev_sdb").check();
    await panel.getByTestId("select-disk-_dev_sdd").check();
    await panel.getByTestId("disk-preflight-ack").check();
    await panel.getByTestId("run-disk-preflight-btn").tap();
    await expect(panel.getByTestId("disk-preflight-passed")).toContainText("2 disks");

    await panel.getByTestId("open-disk-confirm-btn").tap();
    const modal = screen.getByTestId("provision-disk-confirm-modal");
    await modal.waitFor();
    await modal.getByTestId("confirm-provision-disk-btn").tap();
    await modal.waitFor({ state: "hidden" });

    const alert = panel.getByTestId("disk-partial-failure-alert");
    await expect(alert).toBeVisible();
    await expect(alert).toContainText("DISK_IDENTITY_CHANGED");
    await expect(alert).toContainText("/dev/sdb");
    await expect(alert).not.toContainText("token-leak");
    await expect(alert).not.toContainText("machineconfig");
    await expect(panel.getByTestId("select-disk-_dev_sdb")).toHaveCount(0);
    await expect(panel.getByTestId("locked-disk-_dev_sdb")).toBeVisible();
    expect(state.provisionNodeDiskCalls.length).toBe(2);
  });

  test("enforces per-RPC live verification during multi-disk provisioning, preflight cancel/ack guards, strict HW IDs, duplicate snapshot retention, and SHA-256 mount preview", async ({
    app,
    screen,
    browser,
  }) => {
    const state = createPhase5State();
    state.talosInClusterApiAvailable = false;
    const freshTs = new Date().toISOString();
    state.storagePools.push({
      name: "longhorn-rwx",
      csiDriver: "driver.longhorn.io",
      totalBytes: "107374182400",
      usedBytes: "10737418240",
      supportsRwx: true,
      defaultPool: false,
      backendId: "longhorn",
      boundPvcCount: 0,
      reclaimPolicy: "Retain",
      volumeBindingMode: "WaitForFirstConsumer",
      parameters: {},
      draining: false,
    });
    state.nodeDisks.push(
      {
        nodeName: "ark-node-01",
        devPath: "/dev/sdd",
        stableId: "/dev/disk/by-id/wwn-0x5000c500a1b2c3d9",
        wwn: "naa.5000c500a1b2c3d9",
        serial: "ARK-DISK-04",
        model: "NVMe Secondary",
        sizeBytes: "85899345920",
        transport: 1,
        partitionCount: 0,
        filesystem: "",
        mountpoint: "",
        classification: 4,
        claimedBy: "",
        claimPhase: 1,
        observedAt: freshTs,
        reportGeneration: "1",
      },
      {
        nodeName: "ark-node-01",
        devPath: "/dev/sdj",
        stableId: "/dev/disk/by-id/unknown",
        wwn: "",
        serial: "",
        model: "UnknownController",
        sizeBytes: "53687091200",
        transport: 5,
        partitionCount: 0,
        filesystem: "",
        mountpoint: "",
        classification: 4,
        claimedBy: "",
        claimPhase: 1,
        observedAt: freshTs,
        reportGeneration: "1",
      },
      {
        nodeName: "ark-node-01",
        devPath: "/dev/sdk",
        stableId: "/dev/disk/by-id/wwn-0x5000c500a1b2c3e2",
        wwn: "naa.5000c500a1b2c3e2",
        serial: "ARK-DISK-06",
        model: "NVMe Third",
        sizeBytes: "53687091200",
        transport: 1,
        partitionCount: 0,
        filesystem: "",
        mountpoint: "",
        classification: 4,
        claimedBy: "",
        claimPhase: 1,
        observedAt: freshTs,
        reportGeneration: "1",
      }
    );

    let markProvisionAStarted!: () => void;
    const provisionAStartedPromise = new Promise<void>((resolve) => {
      markProvisionAStarted = resolve;
    });
    let releaseProvisionA!: () => void;
    const releaseProvisionAPromise = new Promise<void>((resolve) => {
      releaseProvisionA = resolve;
    });
    let releaseDupSnapshot!: () => void;
    const dupSnapshotGate = new Promise<void>((resolve) => {
      releaseDupSnapshot = resolve;
    });
    let releaseDrainPool!: () => void;
    const drainPoolGate = new Promise<void>((resolve) => {
      releaseDrainPool = resolve;
    });

    state.watchNodeDisksScriptQueue.push(
      {
        beforeFulfill: async () => {
          await provisionAStartedPromise;
        },
        frames: [
          {
            eventType: 2,
            disk: {
              ...state.nodeDisks[3],
              classification: 2,
              claimedBy: "Existing-Workload",
              claimPhase: 4,
              mountpoint: "/var/mnt/existing",
              observedAt: new Date().toISOString(),
            },
          },
        ],
      },
      {
        beforeFulfill: async () => {
          await dupSnapshotGate;
        },
        frames: [
          {
            eventType: 1,
            disk: {
              ...state.nodeDisks[0],
              observedAt: new Date().toISOString(),
            },
          },
          {
            eventType: 1,
            disk: {
              ...state.nodeDisks[3],
              observedAt: new Date().toISOString(),
            },
          },
          {
            eventType: 1,
            disk: {
              ...state.nodeDisks[3],
              devPath: "/dev/sdz",
              model: "Cloned WWN Disk",
              observedAt: new Date().toISOString(),
            },
          },
          {
            eventType: 1,
            disk: {
              ...state.nodeDisks[5],
              observedAt: new Date().toISOString(),
            },
          },
          { eventType: 1 },
        ],
      }
    );
    state.watchStorageBackendsScriptQueue.push({
      beforeFulfill: async () => {
        await drainPoolGate;
      },
      frames: [
        {
          eventType: 2,
          pool: {
            ...state.storagePools.find((p) => p.name === "longhorn-rwx")!,
            draining: true,
          },
        },
      ],
    });
    state.provisionNodeDiskBeforeFulfillQueue.push(async () => {
      markProvisionAStarted();
      await releaseProvisionAPromise;
    });

    await mountPhase5Mocks(browser, state);
    try {
      await app.open("/");
      await screen.getByRole("button", /^Storage/).tap();
      await screen.getByTestId("storage-tab-disks").tap();
      const panel = screen.getByTestId("storage-node-disks-panel");
      await panel.waitFor();

      await expect(panel.getByTestId("locked-disk-_dev_sdj")).toBeVisible();
      await expect(panel.getByTestId("node-disk-row-_dev_sdj")).toContainText("UNIDENTIFIABLE");
      await expect(panel.getByTestId("select-disk-_dev_sdj")).toHaveCount(0);

      await panel.getByTestId("select-disk-_dev_sdb").check();
      await panel.getByTestId("select-disk-_dev_sdd").check();
      await expect(panel.getByTestId("disk-mount-preview")).toContainText(
        "/dev/sdd → /var/mnt/ark-59f851b2"
      );
      await expect(panel.getByTestId("disk-mount-preview")).toContainText(
        "/dev/sdb → /var/mnt/ark-92b2646d"
      );

      let releaseUncheckedPreflight!: () => void;
      state.listNodeDisksBeforeFulfillQueue.push(
        () =>
          new Promise<void>((resolve) => {
            releaseUncheckedPreflight = resolve;
          })
      );
      await panel.getByTestId("disk-preflight-ack").check();
      await panel.getByTestId("run-disk-preflight-btn").tap();
      await expect(panel.getByTestId("run-disk-preflight-btn")).toContainText(
        "Running Pre-flight..."
      );
      await panel.getByTestId("disk-preflight-ack").uncheck();
      await expect(panel.getByTestId("run-disk-preflight-btn")).toContainText("Run Pre-flight");
      releaseUncheckedPreflight();
      await expect(panel.getByTestId("disk-preflight-passed")).toHaveCount(0);
      expect(state.provisionNodeDiskCalls.length).toBe(0);

      let releasePoolEditPreflight!: () => void;
      state.listNodeDisksBeforeFulfillQueue.push(
        () =>
          new Promise<void>((resolve) => {
            releasePoolEditPreflight = resolve;
          })
      );
      await panel.getByTestId("disk-preflight-ack").check();
      await panel.getByTestId("run-disk-preflight-btn").tap();
      await expect(panel.getByTestId("run-disk-preflight-btn")).toContainText(
        "Running Pre-flight..."
      );
      await panel.getByTestId("disk-target-pool-input").fill("longhorn-fast");
      await expect(panel.getByTestId("run-disk-preflight-btn")).toContainText("Run Pre-flight");
      await expect(panel.getByTestId("disk-preflight-ack")).not.toBeChecked();

      await panel.getByTestId("disk-preflight-ack").check();
      await panel.getByTestId("run-disk-preflight-btn").tap();
      await expect(panel.getByTestId("disk-preflight-passed")).toContainText("longhorn-fast");
      releasePoolEditPreflight();
      await expect(panel.getByTestId("disk-preflight-passed")).toContainText("longhorn-fast");

      await panel.getByTestId("disk-target-pool-input").fill("longhorn-rwx");
      await panel.getByTestId("disk-preflight-ack").check();
      await panel.getByTestId("run-disk-preflight-btn").tap();
      await expect(panel.getByTestId("disk-preflight-passed")).toContainText("2 disks");

      await panel.getByTestId("open-disk-confirm-btn").tap();
      const modal = screen.getByTestId("provision-disk-confirm-modal");
      await modal.waitFor();
      await modal.getByTestId("confirm-provision-disk-btn").tap();

      await expect(panel.getByTestId("node-disk-row-_dev_sdd")).toContainText("IN USE");
      releaseProvisionA();
      await modal.waitFor({ state: "hidden" });

      expect(state.provisionNodeDiskCalls.length).toBe(1);
      expect(state.provisionNodeDiskCalls[0].stableId).toBe(
        "/dev/disk/by-id/wwn-0x5000c500a1b2c3d4"
      );
      await expect(panel.getByTestId("guided-talos-patch-panel")).toContainText("talosctl");
      await expect(panel.getByTestId("disk-partial-failure-alert")).toContainText("/dev/sdb");
      await expect(panel.getByTestId("disk-partial-failure-alert")).toContainText("/dev/sdd");
      await expect(panel.getByTestId("locked-disk-_dev_sdb")).toBeVisible();

      state.nodeDisks = [
        { ...state.nodeDisks[0], observedAt: new Date().toISOString() },
        {
          ...state.nodeDisks[3],
          classification: 4,
          claimedBy: "",
          claimPhase: 1,
          mountpoint: "",
          observedAt: new Date().toISOString(),
        },
        { ...state.nodeDisks[5], observedAt: new Date().toISOString() },
      ];
      await panel.getByTestId("refresh-node-disks-btn").tap();
      await panel.getByTestId("select-disk-_dev_sdd").check();
      await panel.getByTestId("disk-preflight-ack").check();
      await panel.getByTestId("run-disk-preflight-btn").tap();
      await expect(panel.getByTestId("disk-preflight-passed")).toBeVisible();
      await panel.getByTestId("open-disk-confirm-btn").tap();
      await modal.waitFor();

      releaseDupSnapshot();
      await expect(panel.getByTestId("node-disk-row-_dev_sdd")).toContainText("UNIDENTIFIABLE", {
        timeout: 10000,
      });
      await expect(panel.getByTestId("node-disk-row-_dev_sdz")).toContainText("UNIDENTIFIABLE", {
        timeout: 10000,
      });
      await expect(modal.getByTestId("provision-disk-modal-error")).toContainText(
        "Duplicate hardware identifier"
      );
      await expect(modal.getByTestId("confirm-provision-disk-btn")).toBeDisabled();
      await modal.getByRole("button", { name: "Cancel" }).tap();
      await modal.waitFor({ state: "hidden" });
      expect(state.provisionNodeDiskCalls.length).toBe(1);

      state.nodeDisks = [
        { ...state.nodeDisks[0], observedAt: new Date().toISOString() },
        { ...state.nodeDisks[2], observedAt: new Date().toISOString() },
      ];
      await panel.getByTestId("refresh-node-disks-btn").tap();
      await panel.getByTestId("select-disk-_dev_sdk").check();
      await panel.getByTestId("disk-preflight-ack").check();
      await panel.getByTestId("run-disk-preflight-btn").tap();
      await panel.getByTestId("open-disk-confirm-btn").tap();
      await modal.waitFor();
      releaseDrainPool();
      await expect(modal.getByTestId("provision-disk-modal-error")).toContainText("is draining");
      await expect(modal.getByTestId("confirm-provision-disk-btn")).toBeDisabled();
      expect(state.provisionNodeDiskCalls.length).toBe(1);
    } finally {
      markProvisionAStarted();
      releaseProvisionA();
      releaseDupSnapshot();
      releaseDrainPool();
    }
  });

  test("rejects zero-filled WWNs regardless of naa. or 0x prefix while preserving valid WWNs", async ({
    app,
    screen,
    browser,
  }) => {
    const state = createPhase5State();
    const freshTs = new Date().toISOString();
    state.nodeDisks.push(
      {
        nodeName: "ark-node-01",
        devPath: "/dev/sdl",
        stableId: "/dev/disk/by-id/scsi-36000000000000000_ARK-ZERO-NAA",
        wwn: "naa.0000000000000000",
        serial: "ARK-ZERO-NAA",
        model: "ZeroNAA",
        sizeBytes: "53687091200",
        rotational: false,
        transport: 5,
        partitionCount: 0,
        filesystem: "",
        mountpoint: "",
        classification: 4,
        claimedBy: "",
        claimPhase: 1,
        observedAt: freshTs,
        reportGeneration: "1",
      },
      {
        nodeName: "ark-node-01",
        devPath: "/dev/sdm",
        stableId: "/dev/disk/by-id/scsi-36000000000000001_ARK-ZERO-HEX",
        wwn: "0x0000000000000000",
        serial: "ARK-ZERO-HEX",
        model: "ZeroHex",
        sizeBytes: "53687091200",
        rotational: false,
        transport: 5,
        partitionCount: 0,
        filesystem: "",
        mountpoint: "",
        classification: 4,
        claimedBy: "",
        claimPhase: 1,
        observedAt: freshTs,
        reportGeneration: "1",
      }
    );
    await mountPhase5Mocks(browser, state);
    await app.open("/");
    await screen.getByRole("button", /^Storage/).tap();
    await screen.getByTestId("storage-tab-disks").tap();
    const panel = screen.getByTestId("storage-node-disks-panel");
    await panel.waitFor();

    await expect(panel.getByTestId("select-disk-_dev_sdb")).toBeVisible();
    await expect(panel.getByTestId("node-disk-row-_dev_sdl")).toContainText("UNIDENTIFIABLE");
    await expect(panel.getByTestId("locked-disk-_dev_sdl")).toBeVisible();
    await expect(panel.getByTestId("select-disk-_dev_sdl")).toHaveCount(0);

    await expect(panel.getByTestId("node-disk-row-_dev_sdm")).toContainText("UNIDENTIFIABLE");
    await expect(panel.getByTestId("locked-disk-_dev_sdm")).toBeVisible();
    await expect(panel.getByTestId("select-disk-_dev_sdm")).toHaveCount(0);
    expect(state.provisionNodeDiskCalls.length).toBe(0);
  });
});

function createPhase7Plugins(activeIds: string[] = []): Array<Record<string, unknown>> {
  const mkStatus = (id: string) => (activeIds.includes(id) ? 3 : 1);
  return [
    {
      id: "ext-dns-dhcp",
      displayName: "DNS / DHCP",
      version: "1.5.0",
      description: "CoreDNS, Kea, PowerDNS, and Technitium lease bridge",
      status: mkStatus("ext-dns-dhcp"),
      readyPods: activeIds.includes("ext-dns-dhcp") ? 1 : 0,
      desiredPods: activeIds.includes("ext-dns-dhcp") ? 1 : 0,
      activeEndpoint: activeIds.includes("ext-dns-dhcp") ? "http://ext-dns-dhcp.ark-plugins.svc:8091" : "",
      configJson: JSON.stringify({ domain: "prod.ark.internal" }),
      secretKeys: [{ key: "TECHNITIUM_TOKEN", configured: false, required: false }],
      uiHooks: {
        sidebarMenu: [{ id: "dns-dhcp", label: "DNS / DHCP", icon: "globe", routePath: "/extensions/dns-dhcp", order: 10 }],
        inspectorTabs: [],
        settingsSchemaJson: JSON.stringify({ properties: { domain: { type: "string" } } }),
      },
    },
    {
      id: "faas-kata",
      displayName: "Kata FaaS",
      version: "1.0.0",
      description: "Scale-to-zero MicroVM functions",
      status: mkStatus("faas-kata"),
      readyPods: activeIds.includes("faas-kata") ? 1 : 0,
      desiredPods: activeIds.includes("faas-kata") ? 1 : 0,
      activeEndpoint: activeIds.includes("faas-kata") ? "http://faas-kata.ark-plugins.svc:8092" : "",
      configJson: "{}",
      secretKeys: [],
      uiHooks: {
        sidebarMenu: [{ id: "faas-kata", label: "Kata FaaS", icon: "zap", routePath: "/extensions/faas-kata", order: 20 }],
        inspectorTabs: [],
        settingsSchemaJson: "{}",
      },
    },
    {
      id: "ai-jev-mcp",
      displayName: "Jev AI MCP",
      version: "0.7.0",
      description: "Gemini intent compiler",
      status: mkStatus("ai-jev-mcp"),
      readyPods: activeIds.includes("ai-jev-mcp") ? 1 : 0,
      desiredPods: activeIds.includes("ai-jev-mcp") ? 1 : 0,
      activeEndpoint: activeIds.includes("ai-jev-mcp") ? "http://ai-jev-mcp.ark-plugins.svc:8093/mcp" : "",
      configJson: JSON.stringify({ model: "gemini-3.5-flash-lite" }),
      secretKeys: [{ key: "GEMINI_API_KEY", configured: false, required: false }],
      uiHooks: {
        sidebarMenu: [{ id: "jev-assistant", label: "Jev AI", icon: "sparkles", routePath: "/extensions/jev", order: 30 }],
        inspectorTabs: [],
        settingsSchemaJson: JSON.stringify({ properties: { model: { type: "string" } } }),
      },
    },
    {
      id: "warm-migrator",
      displayName: "Warm Migrator",
      version: "0.2.0",
      description: "Live VM migration engine",
      status: mkStatus("warm-migrator"),
      readyPods: activeIds.includes("warm-migrator") ? 1 : 0,
      desiredPods: activeIds.includes("warm-migrator") ? 1 : 0,
      activeEndpoint: activeIds.includes("warm-migrator") ? "http://warm-migrator.ark-plugins.svc:8094" : "",
      configJson: "{}",
      secretKeys: [{ key: "PVE_TOKEN_SECRET", configured: false, required: false }],
      uiHooks: {
        sidebarMenu: [{ id: "warm-migration", label: "Warm Migration", icon: "arrow-right-left", routePath: "/extensions/warm-migration", order: 40 }],
        inspectorTabs: [],
        settingsSchemaJson: "{}",
      },
    },
  ];
}

describe("Ark Phase 7 Extensions UI", () => {
  test("shows Catalog with zero active plugins, toggles plugins, saves write-only secrets, and rejects plaintext config", async ({
    app,
    screen,
    browser,
  }) => {
    const state = createPhase5State();
    state.plugins = createPhase7Plugins([]);
    await mountPhase5Mocks(browser, state);
    await app.open("/");

    await screen.getByTestId("ext-nav-catalog").waitFor();
    await screen.getByTestId("ext-nav-catalog").tap();
    await screen.getByTestId("extensions-catalog-table").waitFor();

    await expect(screen.getByTestId("plugin-row-ext-dns-dhcp")).toBeVisible();
    await expect(screen.getByTestId("plugin-row-faas-kata")).toBeVisible();
    await expect(screen.getByTestId("plugin-row-ai-jev-mcp")).toBeVisible();
    await expect(screen.getByTestId("plugin-row-warm-migrator")).toBeVisible();
    await expect(screen.getByTestId("ext-nav-jev-assistant")).toHaveCount(0);

    await screen.getByTestId("plugin-toggle-ai-jev-mcp").tap();
    await expect(screen.getByTestId("plugin-row-ai-jev-mcp")).toContainText("Active");
    await expect(screen.getByTestId("ext-nav-jev-assistant")).toBeVisible();

    await screen.getByTestId("plugin-settings-btn-ai-jev-mcp").tap();
    await screen.getByTestId("plugin-settings-drawer").waitFor();
    const secretVal = "synthetic-write-only-test-token-value";
    await screen.getByTestId("plugin-secret-GEMINI_API_KEY").fill(secretVal);
    await screen.getByTestId("plugin-save-settings-btn").tap();
    await expect(screen.getByTestId("plugin-feedback-banner")).toContainText("Saved settings for ai-jev-mcp");
    await expect(screen.getByTestId("plugin-settings-drawer")).toContainText("Configured");
    const bodyText = await browser.evaluate(() => document.body.innerText);
    expect(bodyText.includes(secretVal)).toBe(false);
    expect((state.pluginConfigCalls[0]?.secretValues as Record<string, string>)?.GEMINI_API_KEY).toBe(secretVal);

    state.failNextPluginConfigMessage = "plaintext secret rejected in config_json";
    await screen.getByTestId("plugin-cfg-model").fill("api_key=plaintext");
    await screen.getByTestId("plugin-save-settings-btn").tap();
    await expect(screen.getByTestId("plugin-feedback-banner")).toContainText("plaintext secret rejected");
    expect((state.pluginConfigCalls[1]?.secretValues as Record<string, string> | undefined)?.GEMINI_API_KEY).toBeUndefined();

    await screen.getByTestId("plugin-toggle-ai-jev-mcp").tap();
    await expect(screen.getByTestId("plugin-row-ai-jev-mcp")).toContainText("Disabled");

    const greenNodes = await browser.evaluate(() => {
      const violations: string[] = [];
      const checkColor = (color: string) => {
        const m = color.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
        if (!m) return false;
        const r = Number(m[1]);
        const g = Number(m[2]);
        const b = Number(m[3]);
        return g > 140 && g > r + 25 && g > b + 20;
      };
      document.querySelectorAll("*").forEach((el) => {
        const st = window.getComputedStyle(el);
        if (checkColor(st.color) || checkColor(st.backgroundColor) || checkColor(st.borderColor)) {
          violations.push(el.tagName);
        }
      });
      return violations;
    });
    expect(greenNodes).toHaveLength(0);
  });

  test("renders DNS/DHCP target cards, leases, preview tabs, and triggers sync", async ({
    app,
    screen,
    browser,
  }) => {
    const state = createPhase5State();
    state.plugins = createPhase7Plugins(["ext-dns-dhcp"]);
    await mountPhase5Mocks(browser, state);
    await app.open("/");

    await screen.getByTestId("ext-nav-dns-dhcp").tap();
    await expect(screen.getByText("vm-db-primary-01.prod.ark.internal")).toBeVisible();
    await expect(screen.getByText("10.20.1.10")).toBeVisible();

    await screen.getByTestId("dns-preview-tab-kea").tap();
    await expect(screen.getByText(/Dhcp4/)).toBeVisible();
    await screen.getByTestId("dns-preview-tab-powerdns").tap();
    await expect(screen.getByText(/"rrsets":/)).toBeVisible();
    await screen.getByTestId("dns-preview-tab-coredns").tap();
    await expect(screen.getByText(/\$ORIGIN prod\.ark\.internal\./)).toBeVisible();

    await screen.getByTestId("dns-sync-now-btn").tap();
    await expect(screen.getByText(/Synced 1 lease\(s\)/)).toBeVisible();
    expect(state.dnsSyncCalls.length).toBe(1);
  });

  test("creates a Kata FaaS function and performs cold-start 0 to 1 invoke", async ({
    app,
    screen,
    browser,
  }) => {
    const state = createPhase5State();
    state.plugins = createPhase7Plugins(["faas-kata"]);
    await mountPhase5Mocks(browser, state);
    await app.open("/");

    await screen.getByTestId("ext-nav-faas-kata").tap();
    await screen.getByTestId("faas-new-btn").tap();
    await screen.getByTestId("faas-name-input").fill("resize-fn");
    await screen.getByTestId("faas-create-submit-btn").tap();

    await expect(screen.getByRole("cell", "resize-fn")).toBeVisible();
    await expect(screen.getByText("Idle (0/1)")).toBeVisible();

    await screen.getByTestId("faas-invoke-btn").tap();
    await expect(screen.getByTestId("faas-invoke-latency")).toContainText("Cold start 0 → 1");
    await expect(screen.getByTestId("faas-invoke-panel")).toContainText("resize-fn");
  });

  test("discovers VM, starts warm migration, supports pre-cutover rollback, and disables rollback after cutover", async ({
    app,
    screen,
    browser,
  }) => {
    const state = createPhase5State();
    state.plugins = createPhase7Plugins(["warm-migrator"]);
    state.discoveredVms = [
      {
        sourceVmId: "2079",
        name: "tiny-2079",
        nodeName: "epyc",
        powerState: "running",
        vcpu: 2,
        memoryMib: "2048",
        guestOs: 1,
        firmware: "ovmf",
        disks: [{ diskId: "scsi0", storage: "local-lvm", volumeId: "vm-2079-disk-0", sizeBytes: "1073741824", format: "raw", bootable: true }],
        nics: [{ interfaceName: "net0", model: "virtio", macAddress: "bc:24:11:aa:bb:cc", sourceNetwork: "vmbr1", vlanId: 200, detectedIps: ["10.20.1.90"] }],
      },
    ];
    await mountPhase5Mocks(browser, state);
    await app.open("/");

    await screen.getByTestId("ext-nav-warm-migration").tap();
    await expect(screen.getByTestId("mig-provider-select")).not.toContainText("VMware");
    await expect(screen.getByTestId("mig-provider-select")).not.toContainText("OpenStack");
    await screen.getByTestId("mig-discover-btn").tap();
    await expect(screen.getByText("tiny-2079 (2079)")).toBeVisible();
    await expect(screen.getByTestId("mig-start-btn")).toBeDisabled();

    await screen.getByTestId("mig-nbd-uri-input").fill("nbd://192.168.100.11:10809/vm-2079-scsi0");
    await expect(screen.getByTestId("mig-start-btn")).toBeEnabled();
    await screen.getByTestId("mig-start-btn").tap();
    await expect(screen.getByTestId("mig-pipeline")).toContainText("DeltaSync");
    await expect(screen.getByTestId("mig-rollback-btn")).toBeEnabled();
    await expect(screen.getByTestId("mig-cutover-btn")).toBeEnabled();

    await screen.getByTestId("mig-cutover-btn").tap();
    await expect(screen.getByTestId("mig-pipeline")).toContainText("Completed");
    await expect(screen.getByTestId("mig-rollback-btn")).toBeDisabled();

    await screen.getByText("tiny-2079 (2079)").tap();
    await screen.getByTestId("mig-start-btn").tap();
    await expect(screen.getByTestId("mig-rollback-btn")).toBeEnabled();
    await screen.getByTestId("mig-rollback-btn").tap();
    await expect(screen.getByTestId("mig-pipeline")).toContainText("RolledBack");

    await screen.getByTestId("mig-provider-select").selectOption({ label: "Direct NBD" });
    await expect(screen.getByTestId("mig-direct-nbd-panel")).toBeVisible();
    await expect(screen.getByTestId("mig-start-btn")).toBeEnabled();
  });

  test("supports fractional RAM, formats Patch-Bay status and right-panel trace errors, and shows global plugin release activity", async ({
    app,
    screen,
    browser,
  }) => {
    const state = createPhase5State();
    state.plugins = createPhase7Plugins(["ai-jev-mcp"]);
    state.activities = [
      {
        id: "act-plugin-global-1",
        tenantId: "system",
        revisionId: "rev-plug-1",
        title: "Enable ai-jev-mcp",
        actor: "admin",
        status: 1,
        timestampUnix: "1766200000",
        actions: [
          {
            actionType: 30,
            targetKind: "Plugin",
            targetName: "ai-jev-mcp",
            stateLabel: "Synced",
          },
        ],
      },
      {
        id: "act-other-tenant-1",
        tenantId: "staging-edge",
        revisionId: "rev-other-1",
        title: "Create secret-vm",
        actor: "other",
        status: 1,
        timestampUnix: "1766200001",
        actions: [
          {
            actionType: 1,
            targetKind: "VirtualMachine",
            targetName: "secret-vm",
            stateLabel: "Synced",
          },
        ],
      },
    ];
    state.failNextTracePacketMessage = 'invalid source IP "": ParseAddr("")';
    state.topologyWorkloadStatus = "WORKLOAD_STATUS_RUNNING";
    await mountPhase5Mocks(browser, state);
    await app.open("/");

    await screen.getByRole("button", "New Workload").tap();
    await screen.getByLabel("Workload Name").fill("vm-micro-01");
    await screen.getByLabel("RAM (GiB)").fill("0.25");
    await screen.getByRole("button", "Commit & Deploy").tap();
    await expect(screen.getByTestId("create-workload-drawer")).toHaveCount(0);
    const committedOps = state.lastCommitPayload?.operations as Array<Record<string, unknown>> | undefined;
    expect(Number((committedOps?.[0]?.spec as Record<string, unknown> | undefined)?.memory_mib)).toBe(256);

    await screen.getByRole("button", { name: /Networks/ }).tap();
    await screen.getByTestId("networks-tab-patchbay").tap();
    await screen.getByTestId("topo-node-wl-api-01").waitFor();
    await expect(screen.getByTestId("topo-node-wl-api-01")).toContainText("Running");
    await expect(screen.getByTestId("topo-node-wl-api-01")).not.toContainText("WORKLOAD_STATUS_RUNNING");
    await screen.getByTestId("run-trace-btn").tap();
    await expect(screen.getByTestId("ovn-trace-panel")).toContainText('invalid source IP ""');
    await expect(screen.getByTestId("ovn-trace-error")).toBeVisible();

    await screen.getByLabel("Active Tenant").selectOption("staging-edge");
    await expect(screen.getByTestId("ovn-trace-error")).toHaveCount(0);

    state.listActivitiesCalls = [];
    await screen.getByTestId("ext-nav-catalog").tap();
    await expect(screen.getByTestId("plugin-row-ai-jev-mcp")).toBeVisible();
    await expect(screen.getByTestId("extension-release-activity")).toContainText("Enable ai-jev-mcp");
    await expect(screen.getByTestId("extension-release-activity")).not.toContainText("Create secret-vm");
    expect(
      state.listActivitiesCalls.some(
        (call) => call.tenantId === "system" && call.query === "plugin"
      )
    ).toBe(true);
  });

  test("decodes binary console frames, syncs subnets via WatchTopology without reload, hides unimplemented power actions, and exposes boolean plugin testids", async ({
    app,
    screen,
    browser,
  }) => {
    const state = createPhase5State();
    state.subnets.push({
      id: "sub-live",
      tenantId: "prod-core",
      vpcId: "vpc-prod",
      name: "subnet-live",
      cidrBlock: "10.20.9.0/24",
      gatewayIp: "10.20.9.1",
      vlanId: 90,
      mtu: 9000,
      natOutgoing: true,
      allocatedIps: 0,
      totalIps: 253,
      synced: false,
    });
    const basePlugins = createPhase7Plugins(["ai-jev-mcp"]);
    state.plugins = basePlugins.map((plugin) =>
      plugin.id === "ai-jev-mcp"
        ? {
            ...plugin,
            configJson: JSON.stringify({ model: "gemini-3.5-flash-lite", dryRunOnly: false }),
            uiHooks: {
              ...(plugin.uiHooks as Record<string, unknown>),
              settingsSchemaJson: JSON.stringify({
                properties: {
                  model: { type: "string" },
                  dryRunOnly: { type: "boolean" },
                },
              }),
            },
          }
        : plugin
    );
    await mountPhase5Mocks(browser, state);
    await app.open("/");

    await browser.evaluate(() => {
      const captured: { binaryType: string; pageErrors: string[] } = {
        binaryType: "",
        pageErrors: [],
      };
      window.addEventListener("error", (ev) => {
        captured.pageErrors.push(String(ev.error?.message ?? ev.message));
      });
      window.addEventListener("unhandledrejection", (ev) => {
        captured.pageErrors.push(String(ev.reason));
      });
      (window as unknown as { __arkWsDebug: typeof captured }).__arkWsDebug = captured;
      class BinaryStubWebSocket {
        readyState = 0;
        binaryType = "blob";
        onopen: ((ev: Event) => void) | null = null;
        onmessage: ((ev: MessageEvent) => void) | null = null;
        onerror: ((ev: Event) => void) | null = null;
        onclose: ((ev: CloseEvent) => void) | null = null;
        constructor() {
          setTimeout(() => {
            captured.binaryType = this.binaryType;
            this.readyState = 1;
            this.onopen?.(new Event("open"));
            const enc = new TextEncoder();
            const ab = enc.encode("console-arraybuffer-ok\n").buffer;
            this.onmessage?.(new MessageEvent("message", { data: ab }));
            const blob = new Blob([enc.encode("console-blob-ok\n")]);
            this.onmessage?.(new MessageEvent("message", { data: blob }));
          }, 15);
        }
        send() {}
        close() {
          this.readyState = 3;
          this.onclose?.(new CloseEvent("close"));
        }
      }
      (window as unknown as { WebSocket: unknown }).WebSocket = BinaryStubWebSocket;
      return true;
    });

    await screen.getByRole("cell", "vm-db-primary-01").tap();
    const inspector = screen.getByRole("complementary", { name: "Resource Inspector" });
    await expect(inspector.getByRole("button", "Start")).toBeVisible();
    await expect(inspector.getByRole("button", "Stop")).toBeVisible();
    await expect(inspector.getByRole("button", "Pause")).toHaveCount(0);
    await expect(inspector.getByRole("button", "Restart")).toHaveCount(0);

    await inspector.getByRole("button", "Open Console").tap();
    const consolePane = screen.getByTestId("on-demand-console");
    await expect(consolePane).toContainText("console-arraybuffer-ok");
    await expect(consolePane).toContainText("console-blob-ok");
    const wsDebug = await browser.evaluate(() => {
      return (window as unknown as { __arkWsDebug: { binaryType: string; pageErrors: string[] } }).__arkWsDebug;
    });
    expect(wsDebug.binaryType).toBe("arraybuffer");
    expect(wsDebug.pageErrors).toEqual([]);
    await consolePane.getByRole("button", { name: "Close Console" }).tap();

    await screen.getByRole("button", { name: /Networks/ }).tap();
    await expect(screen.getByRole("cell", "subnet-live")).toBeVisible();
    await expect(screen.getByText("Reconciling")).toBeVisible();

    state.watchTopologyScriptQueue.push({
      frames: [
        {},
        {
          mutateState: () => {
            const target = state.subnets.find((s) => s.id === "sub-live");
            if (target) {
              target.synced = true;
            }
          },
        },
      ],
    });

    await screen.getByRole("cell", "subnet-live").waitFor();
    const flippedToSynced = await browser.evaluate(async () => {
      const deadline = Date.now() + 8000;
      while (Date.now() < deadline) {
        const rows = Array.from(document.querySelectorAll("tr"));
        const liveRow = rows.find((tr) => tr.textContent?.includes("subnet-live"));
        if (liveRow && liveRow.textContent?.includes("Synced")) {
          return true;
        }
        await new Promise((r) => setTimeout(r, 150));
      }
      return false;
    });
    expect(flippedToSynced).toBe(true);

    await screen.getByRole("button", { name: /Workloads/ }).tap();
    await screen.getByRole("button", "New Workload").tap();
    await screen.getByTestId("create-workload-drawer").waitFor();
    const optionEnabled = await browser.evaluate(() => {
      const sel = document.querySelector("#wl-subnet") as HTMLSelectElement | null;
      if (!sel) return false;
      const opt = Array.from(sel.options).find((o) => o.value === "sub-live");
      return Boolean(opt && !opt.disabled && !opt.textContent?.includes("Not Ready"));
    });
    expect(optionEnabled).toBe(true);
    await screen.getByRole("button", { name: "Close drawer" }).tap();

    await screen.getByTestId("ext-nav-catalog").tap();
    await screen.getByTestId("plugin-settings-btn-ai-jev-mcp").tap();
    const dryRunToggle = screen.getByTestId("plugin-cfg-dryRunOnly");
    await expect(dryRunToggle).toBeVisible();
    await dryRunToggle.tap();
    await screen.getByTestId("plugin-save-settings-btn").tap();
    const lastCfg = state.pluginConfigCalls.at(-1);
    const parsedCfg = JSON.parse(String(lastCfg?.configJson ?? "{}")) as Record<string, unknown>;
    expect(parsedCfg.dryRunOnly).toBe(true);
  });

  test("v0.5.3 regression: create subnet drawer closes immediately on submit before slow refresh completes", async ({
    app,
    screen,
    browser,
  }) => {
    const state = createPhase5State();
    state.delayRefreshMsByTenant["prod-core"] = 1200;
    await mountPhase5Mocks(browser, state);
    await app.open("/");
    await screen.getByRole("button", { name: /Networks/ }).tap();
    await screen.getByRole("button", "New Subnet").tap();
    await screen.getByTestId("create-subnet-drawer").waitFor();
    await screen.getByLabel("Subnet Name").fill("sub-close-check");
    await screen.getByRole("button", "Create Subnet").tap();
    await expect(screen.getByTestId("create-subnet-drawer")).toBeHidden();
    await screen.getByRole("button", { name: /Workloads/ }).tap();
    await screen.getByRole("button", { name: /Networks/ }).tap();
    await expect(screen.getByTestId("create-subnet-drawer")).toBeHidden();
  });
});
