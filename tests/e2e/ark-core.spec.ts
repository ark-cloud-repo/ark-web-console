import { expect, test, type Page } from "@playwright/test";

function encodeConnectFrame(payload: unknown): Buffer {
  const json = Buffer.from(JSON.stringify(payload), "utf-8");
  const header = Buffer.alloc(5);
  header.writeUInt8(0, 0);
  header.writeUInt32BE(json.length, 1);
  return Buffer.concat([header, json]);
}

function encodeConnectEndFrame(): Buffer {
  const json = Buffer.from("{}", "utf-8");
  const header = Buffer.alloc(5);
  header.writeUInt8(2, 0);
  header.writeUInt32BE(json.length, 1);
  return Buffer.concat([header, json]);
}

interface MockState {
  workloads: Array<Record<string, unknown>>;
  activities: Array<Record<string, unknown>>;
  vpcs: Array<Record<string, unknown>>;
  subnets: Array<Record<string, unknown>>;
  pools: Array<Record<string, unknown>>;
  volumes: Array<Record<string, unknown>>;
  nodes: Array<Record<string, unknown>>;
  plugins: Array<Record<string, unknown>>;
}

function createInitialState(): MockState {
  return {
    workloads: [
      {
        id: "wl-vm-db-01",
        tenantId: "prod-core",
        name: "vm-db-primary-01",
        kind: 1,
        status: 2,
        statusDetail: "Running on KVM",
        nodeName: "ark-node-01",
        spec: {
          vcpu: 8,
          memoryMib: "32768",
          imageRef: "registry.ark.internal/ubuntu-24.04:lts",
          gpuProfile: "",
          nics: [
            {
              nicName: "eth0",
              subnetId: "sub-prod",
              ipAddress: "10.20.1.10",
              macAddress: "52:54:00:a1:2c:09",
              floatingIp: "203.0.113.10",
              vlanId: 20,
            },
          ],
          volumes: [],
          labels: {},
        },
        telemetry: {
          cpuPercent: 48.5,
          memoryUsedMib: "24576",
          diskIops: "12450",
          netRxBps: "1480000",
          netTxBps: "920000",
        },
        revision: {
          id: "7c4e1a",
          committedAt: "2026-12-03T00:00:00Z",
        },
        relations: {
          vpcId: "vpc-prod",
          subnetId: "sub-prod",
          nodeId: "ark-node-01",
          volumeIds: ["vol-db-01"],
        },
      },
      {
        id: "wl-pod-ing-01",
        tenantId: "prod-core",
        name: "pod-ingress-7f9b",
        kind: 2,
        status: 2,
        statusDetail: "Ready 1/1",
        nodeName: "ark-node-01",
        spec: {
          vcpu: 2,
          memoryMib: "4096",
          imageRef: "ghcr.io/ark/envoy:1.31",
          gpuProfile: "",
          nics: [
            {
              nicName: "eth0",
              subnetId: "sub-edge",
              ipAddress: "10.20.2.88",
              macAddress: "52:54:00:b2:11:04",
              floatingIp: "",
              vlanId: 30,
            },
          ],
          volumes: [],
          labels: {},
        },
        telemetry: {
          cpuPercent: 18.2,
          memoryUsedMib: "1536",
          diskIops: "320",
          netRxBps: "420000",
          netTxBps: "390000",
        },
        revision: {
          id: "7c4e1a",
          committedAt: "2026-12-03T00:00:00Z",
        },
        relations: {
          vpcId: "vpc-prod",
          subnetId: "sub-edge",
          nodeId: "ark-node-01",
          volumeIds: [],
        },
      },
    ],
    vpcs: [
      {
        id: "vpc-prod",
        tenantId: "prod-core",
        name: "vpc-prod-core",
        cidrBlock: "10.20.0.0/16",
        routerName: "ovn-cluster-router",
        vni: 10020,
        mtu: 9000,
        synced: true,
      },
    ],
    subnets: [
      {
        id: "sub-prod",
        tenantId: "prod-core",
        vpcId: "vpc-prod",
        name: "subnet-prod-app",
        cidrBlock: "10.20.1.0/24",
        gatewayIp: "10.20.1.1",
        vlanId: 20,
        mtu: 9000,
        natOutgoing: true,
        allocatedIps: 14,
        totalIps: 254,
        securityRules: [
          {
            id: "sr-1",
            direction: 1,
            verdict: 1,
            protocol: "tcp",
            portRange: "5432",
            cidr: "10.20.0.0/16",
            description: "Allow internal PostgreSQL",
          },
        ],
        synced: true,
      },
      {
        id: "sub-edge",
        tenantId: "prod-core",
        vpcId: "vpc-prod",
        name: "subnet-edge-dmz",
        cidrBlock: "10.20.2.0/24",
        gatewayIp: "10.20.2.1",
        vlanId: 30,
        mtu: 9000,
        natOutgoing: true,
        allocatedIps: 6,
        totalIps: 254,
        securityRules: [],
        synced: true,
      },
    ],
    pools: [
      {
        name: "longhorn-nvme",
        csiDriver: "driver.longhorn.io",
        totalBytes: "4398046511104",
        usedBytes: "1099511627776",
        supportsRwx: true,
        defaultPool: true,
      },
      {
        name: "rook-ceph-block",
        csiDriver: "rook-ceph.rbd.csi.ceph.com",
        totalBytes: "8796093022208",
        usedBytes: "2199023255552",
        supportsRwx: false,
        defaultPool: false,
      },
    ],
    volumes: [
      {
        id: "vol-db-01",
        tenantId: "prod-core",
        name: "pvc-db-01",
        poolName: "longhorn-nvme",
        sizeGib: "200",
        accessMode: 2,
        status: 3,
        attachedWorkloadId: "wl-vm-db-01",
        importProgressPct: 100,
      },
    ],
    nodes: [
      {
        name: "ark-node-01",
        internalIp: "192.168.10.11",
        talosVersion: "v1.9.2",
        k8sVersion: "v1.32.1",
        activeSlot: "A",
        roles: [1, 3, 4, 2],
        ready: true,
        cordoned: false,
        cpuCores: 32,
        cpuUsedPercent: 34.5,
        memoryTotalMib: "131072",
        memoryUsedMib: "49152",
        runningVms: 1,
        runningPods: 12,
      },
    ],
    activities: [
      {
        id: "act-01",
        tenantId: "prod-core",
        revisionId: "7c4e1a",
        title: "Provision vm-db-primary-01",
        actor: "operator@ark.local",
        sourceIp: "10.0.1.5",
        status: 1,
        failureReason: "",
        timing: { preflightUs: 420, dryRunMs: 14, reconcileMs: 1200 },
        actions: [
          {
            actionType: 1,
            badgeLabel: "CREATE VM",
            targetKind: "VirtualMachine",
            targetName: "vm-db-primary-01",
            summary: "8 vCPU / 32 GiB attached to subnet-prod-app (10.20.1.10)",
            deltas: [
              { field: "ipAddress", beforeValue: "", afterValue: "10.20.1.10" },
              { field: "vcpu", beforeValue: "0", afterValue: "8" },
            ],
            stateLabel: "Applied",
          },
        ],
        occurredAt: "2026-12-03T00:00:00Z",
      },
    ],
    plugins: [
      {
        id: "ext-dns-dhcp",
        displayName: "External DNS / DHCP",
        version: "1.2.0",
        description: "Syncs subnet leases to CoreDNS and Kea DHCP.",
        chartRef: "oci://registry.ark.internal/charts/ext-dns-dhcp:1.2.0",
        status: 3,
        requiredCapabilities: ["network.read", "dns.sync"],
        uiHooks: {
          sidebarMenu: [
            {
              id: "dns-dhcp",
              label: "External DNS/DHCP",
              icon: "globe",
              routePath: "/ext/dns-dhcp",
              order: 1,
            },
          ],
          inspectorTabs: [
            {
              id: "dns-dhcp-sync",
              targetDomain: "subnet",
              label: "DNS/DHCP Sync",
              schemaRef: "dns-dhcp-v1",
            },
          ],
          settingsSchemaJson: "{}",
        },
        configJson: JSON.stringify({ domain: "ark.internal" }),
      },
    ],
  };
}

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "*",
};

async function setupControlPlaneMocks(page: Page, state: MockState) {
  await page.route(/^http:\/\/localhost:8080\/ark\.v1\./, async (route) => {
    const req = route.request();
    if (req.method() === "OPTIONS") {
      return route.fulfill({
        status: 204,
        headers: CORS_HEADERS,
      });
    }
    const url = req.url();
    const rawBody = req.postData() ?? "{}";
    let body: Record<string, unknown> = {};
    try {
      body = JSON.parse(rawBody) as Record<string, unknown>;
    } catch {
      body = {};
    }

    const jsonOk = (payload: unknown) =>
      route.fulfill({
        status: 200,
        headers: CORS_HEADERS,
        contentType: "application/json",
        body: JSON.stringify(payload),
      });

    if (url.endsWith("WorkloadService/ListWorkloads")) {
      return jsonOk({ workloads: state.workloads });
    }
    if (url.endsWith("NetworkService/ListVpcs")) {
      return jsonOk({ vpcs: state.vpcs });
    }
    if (url.endsWith("NetworkService/ListSubnets")) {
      return jsonOk({ subnets: state.subnets });
    }
    if (url.endsWith("StorageService/ListStoragePools")) {
      return jsonOk({ pools: state.pools });
    }
    if (url.endsWith("StorageService/ListVolumes")) {
      return jsonOk({ volumes: state.volumes });
    }
    if (url.endsWith("NodeService/ListNodes")) {
      return jsonOk({ nodes: state.nodes, singleNodeCluster: true });
    }
    if (url.endsWith("ActivityService/ListActivities")) {
      return jsonOk({ events: state.activities });
    }
    if (url.endsWith("PluginService/ListPlugins")) {
      return jsonOk({ plugins: state.plugins });
    }

    if (url.endsWith("TransactionService/ValidateTransaction")) {
      const ops = (body.operations as Array<Record<string, unknown>>) ?? [];
      const firstOp = ops[0] ?? {};
      const spec = (firstOp.spec as Record<string, unknown>) ?? {};
      const nics = (spec.nics as Array<Record<string, unknown>> | undefined) ?? [];
      const requestedIp = String(nics[0]?.ip_address ?? spec.ipAddress ?? "");
      const conflict = state.workloads.some((w) => {
        const wlSpec = w.spec as { nics?: Array<{ ipAddress?: string }> };
        return wlSpec?.nics?.[0]?.ipAddress === requestedIp && requestedIp !== "";
      });
      return jsonOk({
        valid: !conflict,
        timing: { preflightUs: 380, dryRunMs: 14, reconcileMs: 0 },
        results: [
          conflict
            ? {
                operationId: firstOp.operationId ?? "op-1",
                passed: false,
                stage: "PREFLIGHT",
                field: "ipAddress",
                errorCode: "IP_CONFLICT",
                errorMessage: `IP Conflict: ${requestedIp} is already reserved by vm-db-primary-01`,
              }
            : {
                operationId: firstOp.operationId ?? "op-1",
                passed: true,
                stage: "DRY_RUN",
                field: "",
                errorCode: "",
                errorMessage: "",
              },
        ],
      });
    }

    if (url.endsWith("TransactionService/CommitTransaction")) {
      const ops = (body.operations as Array<Record<string, unknown>>) ?? [];
      const firstOp = ops[0] ?? {};
      const spec = (firstOp.spec as Record<string, unknown>) ?? {};
      const nics = (spec.nics as Array<Record<string, unknown>> | undefined) ?? [];
      const name = String(spec.name ?? firstOp.targetName ?? "vm-new");
      const ip = String(nics[0]?.ip_address ?? spec.ipAddress ?? "10.20.1.25");
      const subnetId = String(nics[0]?.subnet_id ?? spec.subnetId ?? "sub-prod");
      const newWorkload = {
        id: `wl-${name}`,
        tenantId: "prod-core",
        name,
        kind: 1,
        status: 2,
        statusDetail: "Running",
        nodeName: String(spec.node_name ?? spec.targetNode ?? "ark-node-01"),
        spec: {
          vcpu: Number(spec.vcpu ?? 4),
          memoryMib: String(spec.memory_mib ?? spec.memoryMib ?? 8192),
          imageRef: String(spec.image_ref ?? spec.imageRef ?? "registry.ark.internal/ubuntu-24.04:lts"),
          gpuProfile: "",
          nics: [
            {
              nicName: "eth0",
              subnetId,
              ipAddress: ip,
              macAddress: "52:54:00:c3:99:12",
              floatingIp: "",
              vlanId: 20,
            },
          ],
          volumes: [],
          labels: {},
        },
        telemetry: {
          cpuPercent: 5.0,
          memoryUsedMib: "1024",
          diskIops: "100",
          netRxBps: "10000",
          netTxBps: "8000",
        },
        revision: {
          id: "8f12c0",
          committedAt: "2026-12-03T00:10:00Z",
        },
        relations: {
          vpcId: "vpc-prod",
          subnetId,
          nodeId: "ark-node-01",
          volumeIds: [],
        },
      };
      state.workloads.unshift(newWorkload);
      const activity = {
        id: "act-02",
        tenantId: "prod-core",
        revisionId: "8f12c0",
        title: `Create VM ${name}`,
        actor: "operator@ark.local",
        sourceIp: "10.0.1.5",
        status: 1,
        failureReason: "",
        timing: { preflightUs: 380, dryRunMs: 14, reconcileMs: 900 },
        actions: [
          {
            actionType: 1,
            badgeLabel: "CREATE VM",
            targetKind: "VirtualMachine",
            targetName: name,
            summary: `${newWorkload.spec.vcpu} vCPU / 8 GiB -> ${ip}`,
            deltas: [{ field: "ipAddress", beforeValue: "", afterValue: ip }],
            stateLabel: "Applied",
          },
        ],
        occurredAt: "2026-12-03T00:10:00Z",
      };
      state.activities.unshift(activity);
      return jsonOk({
        receipt: {
          revision: newWorkload.revision,
          timing: activity.timing,
          activityId: activity.id,
        },
        activity,
      });
    }

    if (url.endsWith("ActivityService/SimulateRollback")) {
      return jsonOk({
        impact: {
          targetRevisionId: "7c4e1a",
          teardownEffects: ["Delete VirtualMachine vm-db-primary-01", "Release IP 10.20.1.10"],
          restoreEffects: ["Restore prior subnet IPAM state #7c4e1a"],
          safeDryRunPassed: true,
          blockerReason: "",
        },
      });
    }

    if (url.endsWith("ActivityService/ExecuteRollback")) {
      const rbEvent = {
        id: "act-rb-01",
        tenantId: "prod-core",
        revisionId: "9a3d02",
        title: "Rollback before #7c4e1a",
        actor: "operator@ark.local",
        sourceIp: "10.0.1.5",
        status: 4,
        failureReason: "",
        timing: { preflightUs: 290, dryRunMs: 11, reconcileMs: 420 },
        actions: [
          {
            actionType: 17,
            badgeLabel: "MANUAL ROLLBACK",
            targetKind: "Revision",
            targetName: "#7c4e1a",
            summary: "Restored state prior to revision #7c4e1a",
            deltas: [],
            stateLabel: "Rolled Back",
          },
        ],
        occurredAt: "2026-12-03T00:15:00Z",
      };
      state.activities.unshift(rbEvent);
      return jsonOk({
        rollbackEvent: rbEvent,
        revision: { id: "9a3d02", committedAt: "2026-12-03T00:15:00Z" },
      });
    }

    if (url.endsWith("NodeService/PlanNodeUpgrade")) {
      return jsonOk({
        plan: {
          nodeName: "ark-node-01",
          currentTalosVersion: "v1.9.2",
          targetTalosVersion: "v1.9.4",
          currentSlot: "A",
          targetSlot: "B",
          mode: 2,
          requiresShutdownConfirmation: true,
          impactedVmNames: ["vm-db-primary-01"],
          impactedPodCount: 12,
          planDigest: "9a4c11-talos-dryrun",
          steps: [
            { order: 1, title: "Confirm VM Shutdown", detail: "Verify guest agents", status: "READY" },
            { order: 2, title: "Graceful ACPI Shutdown", detail: "Signal vm-db-primary-01", status: "TIMEOUT: 180s" },
            { order: 3, title: "Cordon & Quiesce Pods", detail: "Flush CSI volumes", status: "SYNCHRONOUS" },
            { order: 4, title: "Talos A/B Reboot", detail: "Flip Slot A -> Slot B", status: "WATCHDOG ARMED" },
            { order: 5, title: "Reverse Auto-Restore", detail: "Uncordon & boot VMs", status: "ORDERED BOOT" },
          ],
        },
      });
    }

    if (url.endsWith("NodeService/StartNodeUpgrade")) {
      return jsonOk({ phase: 4, upgradeId: "upg-01" });
    }

    if (url.endsWith("NodeService/CreateJoinToken")) {
      return jsonOk({
        token: "ark-join-9f8e7d6c5b4a",
        joinUrl: "https://192.168.10.11:8443/join",
        clusterEndpoint: "https://192.168.10.11:6443",
        role: body.role ?? 3,
        expiresAtRfc3339: "2026-12-03T12:00:00Z",
        caFingerprint:
          "sha256:9d4e2f1a8c7b6e5d4c3b2a1f0e9d8c7b6a5f4e3d2c1b0a9f8e7d6c5b4a3f2e1d",
      });
    }

    if (url.endsWith("NodeService/WatchNodeUpgrade")) {
      const payload = Buffer.concat([
        encodeConnectFrame({
          event: {
            nodeName: "ark-node-01",
            phase: 10,
            activeStep: 5,
            message: "Slot B verified healthy and VMs restored",
            bootloaderRolledBack: false,
          },
        }),
        encodeConnectEndFrame(),
      ]);
      return route.fulfill({
        status: 200,
        headers: CORS_HEADERS,
        contentType: "application/connect+json",
        body: payload,
      });
    }

    if (url.endsWith("WorkloadService/OpenConsoleTicket")) {
      return jsonOk({
        ticket: "tkt-mock-123",
        wsPath: "/ws/console/wl-vm-db-01",
        expiresAt: "2026-12-03T04:00:00Z",
      });
    }

    if (
      url.endsWith("WorkloadService/WatchWorkloads") ||
      url.endsWith("ActivityService/WatchActivities")
    ) {
      return route.fulfill({
        status: 200,
        headers: CORS_HEADERS,
        contentType: "application/connect+json",
        body: encodeConnectEndFrame(),
      });
    }

    return jsonOk({});
  });

  await page.routeWebSocket("ws://localhost:8080/ws/console/**", (ws) => {
    ws.send("Ark Cloud OS 2025.1 LTS (ttyS0)\n");
    ws.onMessage((message) => {
      const text = String(message).trim();
      ws.send(`exec:${text}:ok\n`);
    });
  });
}

test.describe("Ark Web Console Phase 1 Classic Core", () => {
  test("workloads table, onBlur IP conflict vs valid VM creation, and zero-green check", async ({
    page,
  }) => {
    const state = createInitialState();
    await setupControlPlaneMocks(page, state);
    await page.goto("/");

    await expect(page.getByRole("cell", { name: "vm-db-primary-01", exact: true })).toBeVisible();
    await expect(page.getByRole("cell", { name: "pod-ingress-7f9b", exact: true })).toBeVisible();
    await expect(page.getByTestId("sync-status-pill")).toContainText("Synced · #7c4e1a");

    const htmlContent = await page.content();
    expect(htmlContent).not.toMatch(/#10b981|#34d399|emerald|green-|lime-/i);

    await page.getByRole("button", { name: "New Workload" }).click();
    await page.getByLabel("Workload Name").fill("vm-api-02");
    await page.getByLabel("Static IP").fill("10.20.1.10");
    await page.getByLabel("Static IP").blur();

    await expect(page.getByTestId("workload-validation-banner")).toContainText(
      "IP Conflict: 10.20.1.10 is already reserved"
    );

    await page.getByLabel("Static IP").fill("10.20.1.25");
    await page.getByLabel("Static IP").blur();

    await expect(page.getByTestId("workload-validation-banner")).toContainText(
      "Dry-Run Passed"
    );

    await page.getByRole("button", { name: "Commit & Deploy" }).click();
    await expect(page.getByRole("cell", { name: "vm-api-02", exact: true })).toBeVisible();
    await expect(page.getByTestId("sync-status-pill")).toContainText("Synced · #8f12c0");
  });

  test("audit history semantic actions and rollback preview/execution", async ({
    page,
  }) => {
    const state = createInitialState();
    await setupControlPlaneMocks(page, state);
    await page.goto("/");

    await page.getByRole("button", { name: "Audit History" }).click();
    const dialog = page.locator("dialog[open]");
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("Provision vm-db-primary-01");
    await expect(dialog).toContainText("CREATE VM");
    await expect(dialog).not.toContainText("apiVersion:");

    await dialog.getByRole("button", { name: "Simulate Rollback" }).click();
    await expect(dialog).toContainText("Delete VirtualMachine vm-db-primary-01");

    await dialog.getByRole("button", { name: /Rollback Before #7c4e1a/ }).click();
    await expect(dialog).toContainText("Rollback before #7c4e1a");
  });

  test("Cmd+K quick jumper navigates to subnet and renders plugin inspector tab", async ({
    page,
  }) => {
    const state = createInitialState();
    await setupControlPlaneMocks(page, state);
    await page.goto("/");
    await expect(page.getByRole("cell", { name: "vm-db-primary-01", exact: true })).toBeVisible();

    await page.keyboard.press("Control+k");
    const jumper = page.getByPlaceholder("Jump to VM, Pod, Subnet, IP, Volume, or Node...");
    await expect(jumper).toBeVisible();
    await jumper.fill("10.20.1.0");
    await page.keyboard.press("Enter");

    await expect(page.getByText("Networks — Kube-OVN VPC & Subnets")).toBeVisible();
    await expect(page.getByRole("button", { name: "DNS/DHCP Sync" })).toBeVisible();
    await expect(page.getByText("vm-db-primary-01.ark.internal")).toBeVisible();
  });

  test("single-node upgrade confirmation gate and live phase streaming", async ({
    page,
  }) => {
    const state = createInitialState();
    await setupControlPlaneMocks(page, state);
    await page.goto("/");

    await page.getByRole("button", { name: /Nodes/ }).click();
    await expect(page.getByText("Single-Node Mode")).toBeVisible();

    await page.getByRole("button", { name: "Upgrade Node" }).click();
    await expect(page.getByTestId("single-node-warning")).toBeVisible();

    const confirmBtn = page.getByRole("button", { name: "Confirm & Start Upgrade" });
    await expect(confirmBtn).toBeDisabled();

    await page
      .getByLabel("I confirm all running VMs may be gracefully shut down")
      .check();
    await expect(confirmBtn).toBeEnabled();

    await confirmBtn.click();
    await expect(page.getByTestId("upgrade-live-phase")).toContainText(
      "Completed — Slot B verified healthy"
    );
  });

  test("on-demand floating console opens via terminal trigger and streams WebSocket", async ({
    page,
  }) => {
    const state = createInitialState();
    await setupControlPlaneMocks(page, state);
    await page.goto("/");

    await expect(page.getByTestId("on-demand-console")).toHaveCount(0);
    await page.getByRole("button", { name: "Open console for vm-db-primary-01" }).click();

    const consoleWin = page.getByTestId("on-demand-console");
    await expect(consoleWin).toBeVisible();
    await expect(consoleWin).toContainText("Ark Cloud OS 2025.1 LTS");

    const cmdInput = consoleWin.getByLabel("Console command input");
    await cmdInput.fill("uname -r");
    await cmdInput.press("Enter");
    await expect(consoleWin).toContainText("exec:uname -r:ok");

    await consoleWin.getByRole("button", { name: "Close Console" }).click();
    await expect(page.getByTestId("on-demand-console")).toHaveCount(0);
  });

  test("add node modal generates worker join token and displays TLS CA fingerprint", async ({
    page,
  }) => {
    const state = createInitialState();
    await setupControlPlaneMocks(page, state);
    await page.goto("/");

    await page.getByRole("button", { name: /Nodes/ }).click();
    await page.getByRole("button", { name: "Add Node" }).click();

    const modal = page.getByTestId("add-node-modal");
    await expect(modal).toBeVisible();

    const workerRadio = modal.getByRole("radio", { name: /Worker Only/ });
    await workerRadio.check();
    await expect(workerRadio).toBeChecked();

    await modal.getByRole("button", { name: "Generate Join Token" }).click();

    const result = modal.getByTestId("join-token-result");
    await expect(result).toBeVisible();
    await expect(result).toContainText("ark-join-9f8e7d6c5b4a");
    await expect(result).toContainText("https://192.168.10.11:8443/join");
    await expect(result).toContainText(
      "sha256:9d4e2f1a8c7b6e5d4c3b2a1f0e9d8c7b6a5f4e3d2c1b0a9f8e7d6c5b4a3f2e1d"
    );
    await expect(result).toContainText("ark-installer --mode join");
  });

  test("login dialog opens on 401 Unauthenticated and authenticates via JWT endpoint", async ({
    page,
  }) => {
    const state = createInitialState();
    let authed = false;

    await page.route("http://localhost:8080/api/v1/auth/login", async (route) => {
      const req = route.request();
      if (req.method() === "OPTIONS") {
        return route.fulfill({ status: 204, headers: CORS_HEADERS });
      }
      authed = true;
      return route.fulfill({
        status: 200,
        headers: CORS_HEADERS,
        contentType: "application/json",
        body: JSON.stringify({ token: "jwt-mock-token-v020", username: "admin" }),
      });
    });

    await setupControlPlaneMocks(page, state);
    await page.route(/^http:\/\/localhost:8080\/ark\.v1\./, async (route) => {
      const req = route.request();
      if (req.method() === "OPTIONS") {
        return route.fulfill({ status: 204, headers: CORS_HEADERS });
      }
      const authHeader = req.headers()["authorization"] ?? "";
      if (!authed || authHeader !== "Bearer jwt-mock-token-v020") {
        return route.fulfill({
          status: 401,
          headers: CORS_HEADERS,
          contentType: "application/json",
          body: JSON.stringify({ code: "unauthenticated", message: "JWT required" }),
        });
      }
      return route.fallback();
    });

    await page.goto("/");

    const loginModal = page.getByTestId("login-modal");
    await expect(loginModal).toBeVisible();

    await loginModal.getByLabel("Username").fill("admin");
    await loginModal.getByLabel("Password").fill("ark-secret");
    await loginModal.getByRole("button", { name: "Sign In" }).click();

    await expect(loginModal).not.toBeVisible();
    await expect(
      page.getByRole("cell", { name: "vm-db-primary-01", exact: true })
    ).toBeVisible();
  });

  test("storage view dynamically classifies local, NFS, iSCSI/SAN, and Ceph CSI backends", async ({
    page,
  }) => {
    const state = createInitialState();
    state.pools = [
      {
        name: "local-path",
        csiDriver: "rancher.io/local-path",
        totalBytes: "0",
        usedBytes: "0",
        supportsRwx: false,
        defaultPool: true,
      },
      {
        name: "nfs-nas",
        csiDriver: "nfs.csi.k8s.io",
        totalBytes: "4398046511104",
        usedBytes: "549755813888",
        supportsRwx: true,
        defaultPool: false,
      },
      {
        name: "iscsi-san",
        csiDriver: "org.democratic-csi.iscsi",
        totalBytes: "8796093022208",
        usedBytes: "1099511627776",
        supportsRwx: false,
        defaultPool: false,
      },
      {
        name: "ceph-rbd",
        csiDriver: "rook-ceph.rbd.csi.ceph.com",
        totalBytes: "8796093022208",
        usedBytes: "2199023255552",
        supportsRwx: false,
        defaultPool: false,
      },
    ];
    await setupControlPlaneMocks(page, state);
    await page.goto("/");

    await page.getByRole("button", { name: /Storage/ }).click();
    await expect(page.getByText("DEFAULT", { exact: true })).toBeVisible();
    await expect(page.getByText("rancher.io/local-path · Dynamic CSI")).toBeVisible();

    const filterGroup = page.getByRole("group", { name: "Active CSI Adapter" });
    for (const label of ["All", "Local", "NFS", "iSCSI / SAN", "Ceph"]) {
      await expect(filterGroup.getByRole("button", { name: label })).toBeVisible();
    }

    await filterGroup.getByRole("button", { name: "iSCSI / SAN" }).click();
    await expect(page.getByText("org.democratic-csi.iscsi")).toBeVisible();
    await expect(page.getByText("nfs.csi.k8s.io")).toHaveCount(0);

    await filterGroup.getByRole("button", { name: "All" }).click();
    await page.getByRole("button", { name: "New Volume" }).click();
    const poolSelect = page.getByLabel("Storage Pool");
    await expect(poolSelect).toHaveValue("local-path");
    await expect(poolSelect.locator("option")).toHaveCount(4);
  });
});
