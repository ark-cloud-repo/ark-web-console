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

interface PatchBayTimeMachineMockState {
  headRev: string;
  workloads: Array<Record<string, unknown>>;
  vpcs: Array<Record<string, unknown>>;
  subnets: Array<Record<string, unknown>>;
  activities: Array<Record<string, unknown>>;
  stagingWorkloads: Array<Record<string, unknown>>;
  stagingVpcs: Array<Record<string, unknown>>;
  stagingSubnets: Array<Record<string, unknown>>;
  stagingActivities: Array<Record<string, unknown>>;
  lastRewirePayload: Record<string, unknown> | null;
  rewireCalls: Array<Record<string, unknown>>;
  delayRev002Ms: number;
  delayGetTopologyMsByTenant: Record<string, number>;
  delayRewireMsByTenant: Record<string, number>;
  delayRefreshMsByTenant: Record<string, number>;
  delayExecuteRestoreMsByTenant: Record<string, number>;
  simulateCherryPickUnimplemented: boolean;
  nodes: Array<Record<string, unknown>>;
  restored: boolean;
}

function createMockState(): PatchBayTimeMachineMockState {
  return {
    headRev: "rev-002",
    lastRewirePayload: null,
    rewireCalls: [],
    delayRev002Ms: 0,
    delayGetTopologyMsByTenant: {},
    delayRewireMsByTenant: {},
    delayRefreshMsByTenant: {},
    delayExecuteRestoreMsByTenant: {},
    simulateCherryPickUnimplemented: false,
    restored: false,
    stagingWorkloads: [
      {
        id: "wl-stage-01",
        tenantId: "staging-edge",
        name: "vm-staging-01",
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
              subnetId: "sub-stage-a",
              ipAddress: "10.30.1.10",
              macAddress: "52:54:00:c1:1a:01",
              floatingIp: "",
              vlanId: 31,
            },
          ],
          volumes: [],
          labels: {},
        },
        telemetry: {
          cpuPercent: 12.0,
          memoryUsedMib: "1024",
          diskIops: "900",
          netRxBps: "120000",
          netTxBps: "80000",
        },
        revision: { id: "rev-stage-01", committedAt: "2026-12-05T09:05:00Z" },
        relations: { vpcId: "vpc-stage", subnetId: "sub-stage-a", nodeId: "ark-node-01", volumeIds: [] },
      },
    ],
    stagingVpcs: [
      {
        id: "vpc-stage",
        tenantId: "staging-edge",
        name: "vpc-stage",
        cidrBlock: "10.30.0.0/16",
        routerName: "lr-vpc-stage",
        synced: true,
      },
    ],
    stagingSubnets: [
      {
        id: "sub-stage-a",
        tenantId: "staging-edge",
        vpcId: "vpc-stage",
        name: "sub-stage-a",
        cidrBlock: "10.30.1.0/24",
        gatewayIp: "10.30.1.1",
        vlanId: 31,
        mtu: 9000,
        natOutgoing: false,
        allocatedIps: 1,
        totalIps: 253,
        synced: true,
      },
      {
        id: "sub-stage-b",
        tenantId: "staging-edge",
        vpcId: "vpc-stage",
        name: "sub-stage-b",
        cidrBlock: "10.30.2.0/24",
        gatewayIp: "10.30.2.1",
        vlanId: 32,
        mtu: 9000,
        natOutgoing: true,
        allocatedIps: 0,
        totalIps: 253,
        synced: true,
      },
    ],
    stagingActivities: [],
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
    ],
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

async function mountMocks(browser: Browser, state: PatchBayTimeMachineMockState) {
  await browser.route(/^http:\/\/localhost:8080\/api\/v1\//, async (route) => {
    await route.fulfill({
      status: 200,
      headers: CORS_HEADERS,
      contentType: "application/json",
      body: JSON.stringify({ authenticated: true, username: "operator@ark.local" }),
    });
  });

  await browser.route(/^http:\/\/localhost:8080\/ark\.v1\./, async (route) => {
    if (route.request.method === "OPTIONS") {
      await route.fulfill({ status: 204, headers: CORS_HEADERS });
      return;
    }
    const url = route.request.url;
    const rawPost = route.request.postData ?? "";
    let body: Record<string, unknown> = {};
    try {
      const start = rawPost.indexOf("{");
      const end = rawPost.lastIndexOf("}");
      const jsonText = start >= 0 && end >= start ? rawPost.slice(start, end + 1) : "{}";
      body = JSON.parse(jsonText) as Record<string, unknown>;
    } catch {
      body = {};
    }

    const ok = async (payload: unknown) => {
      await route.fulfill({
        status: 200,
        headers: CORS_HEADERS,
        contentType: "application/json",
        body: JSON.stringify(payload),
      });
    };

    const reqTenant = String(body.tenantId ?? "prod-core") || "prod-core";
    const workloadsForTenant = (tenant: string) =>
      tenant === "staging-edge" ? state.stagingWorkloads : state.workloads;
    const vpcsForTenant = (tenant: string) =>
      tenant === "staging-edge" ? state.stagingVpcs : state.vpcs;
    const subnetsForTenant = (tenant: string) =>
      tenant === "staging-edge" ? state.stagingSubnets : state.subnets;
    const activitiesForTenant = (tenant: string) =>
      tenant === "staging-edge" ? state.stagingActivities : state.activities;

    const currentTopology = (tenant: string) => {
      const tVpcs = vpcsForTenant(tenant);
      const tSubnets = subnetsForTenant(tenant);
      const tWorkloads = workloadsForTenant(tenant);
      const defaultVpcId = String(tVpcs[0]?.id ?? "vpc-prod");
      const defaultSubId = String(tSubnets[0]?.id ?? "sub-prod");
      return {
        nodes: [
          ...tVpcs.map((v) => ({
            id: String(v.id),
            kind: "vpc",
            label: String(v.name),
            primaryAddr: String(v.cidrBlock),
            secondaryAddr: "",
            status: "synced",
            metadata: {},
          })),
          ...tSubnets.map((s) => ({
            id: String(s.id),
            kind: "subnet",
            label: String(s.name),
            primaryAddr: String(s.cidrBlock),
            secondaryAddr: `vlan-${s.vlanId}`,
            status: "synced",
            metadata: {},
            relations: { vpcId: String(s.vpcId), subnetId: String(s.id) },
          })),
          ...tWorkloads.map((w) => {
            const spec = w.spec as { nics?: Array<{ subnetId?: string; ipAddress?: string }> };
            const nic = spec.nics?.[0];
            return {
              id: String(w.id),
              kind: "vm",
              label: String(w.name),
              primaryAddr: nic?.ipAddress ?? "",
              secondaryAddr: String(w.nodeName),
              status: "running",
              metadata: {},
              relations: { vpcId: defaultVpcId, subnetId: nic?.subnetId ?? "" },
            };
          }),
        ],
        edges: tWorkloads.map((w) => {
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
      await ok({ workloads: workloadsForTenant(reqTenant) });
      return;
    }
    if (url.endsWith("NetworkService/ListVpcs")) {
      await ok({ vpcs: vpcsForTenant(reqTenant) });
      return;
    }
    if (url.endsWith("NetworkService/ListSubnets")) {
      await ok({ subnets: subnetsForTenant(reqTenant) });
      return;
    }
    if (url.endsWith("StorageService/ListStoragePools")) {
      await ok({ pools: [] });
      return;
    }
    if (url.endsWith("StorageService/ListVolumes")) {
      await ok({ volumes: [] });
      return;
    }
    if (url.endsWith("NodeService/ListNodes")) {
      await ok({ nodes: state.nodes, singleNodeCluster: true });
      return;
    }
    if (url.endsWith("ActivityService/ListActivities")) {
      const delayMs = state.delayRefreshMsByTenant[reqTenant] ?? 0;
      if (delayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
      await ok({ events: activitiesForTenant(reqTenant) });
      return;
    }
    if (url.endsWith("PluginService/ListPlugins")) {
      await ok({ plugins: [] });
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
      const delayMs = state.delayGetTopologyMsByTenant[reqTenant] ?? 0;
      if (delayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
      const payload = Buffer.concat([
        encodeConnectFrame({ topology: currentTopology(reqTenant) }),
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
    if (url.endsWith("NetworkDiagnosticsService/TracePacket")) {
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
      const allocatedIp = reqTenant === "staging-edge" ? "10.30.2.88" : "10.20.1.88";
      const wl = workloadsForTenant(reqTenant).find((w) => w.id === wlId);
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
      state.headRev = "rev-003";
      await ok({
        workload: wl,
        allocatedIp,
        receipt: { revision: { id: "rev-003", committedAt: "2026-12-05T09:10:00Z" } },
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
    await ok({});
  });
}

describe("Ark Patch-Bay & Time-Machine UI", () => {
  let state: PatchBayTimeMachineMockState;

  beforeEach(async ({ app, browser }) => {
    state = createMockState();
    await mountMocks(browser, state);
    await app.open("/");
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

  test("rewires selected secondary NIC eth1 via Patch-Bay", async ({ screen }) => {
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

    await screen.getByTestId("topo-node-wl-stage-01").waitFor();
    await new Promise((resolve) => setTimeout(resolve, 500));

    await expect(screen.getByTestId("topo-node-wl-api-01")).toHaveCount(0);
    await expect(screen.getByTestId("topo-node-wl-stage-01")).toBeVisible();
    await expect(screen.getByTestId("patchbay-rewire-feedback")).toHaveCount(0);

    await screen.getByTestId("patchbay-rewire-workload").selectOption({ value: "wl-stage-01" });
    await screen.getByTestId("patchbay-rewire-subnet").selectOption({ value: "sub-stage-b" });
    await expect(screen.getByTestId("patchbay-rewire-btn")).toBeEnabled();
    await screen.getByTestId("patchbay-rewire-btn").tap();
    await screen.getByTestId("patchbay-rewire-feedback").waitFor();

    await expect(screen.getByTestId("patchbay-rewire-feedback")).toContainText("10.30.2.88");
    const lastCall = state.rewireCalls[state.rewireCalls.length - 1];
    await expect(lastCall?.tenantId).toBe("staging-edge");
    await expect(lastCall?.workloadId).toBe("wl-stage-01");
    await expect(lastCall?.targetSubnetId).toBe("sub-stage-b");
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
});
