import { createClient } from "@connectrpc/connect";
import { createConnectTransport } from "@connectrpc/connect-web";
import { ActivityService } from "@ark/proto/ark/v1/activity_pb";
import { NetworkService } from "@ark/proto/ark/v1/network_pb";
import { NodeService } from "@ark/proto/ark/v1/node_pb";
import { PluginService } from "@ark/proto/ark/v1/plugin_pb";
import { StorageService } from "@ark/proto/ark/v1/storage_pb";
import { TransactionService } from "@ark/proto/ark/v1/transaction_pb";
import { WorkloadService } from "@ark/proto/ark/v1/workload_pb";

const rawBaseUrl = import.meta.env.VITE_API_BASE_URL;
export const apiBaseUrl =
  rawBaseUrl === ""
    ? window.location.origin
    : (rawBaseUrl ?? "http://localhost:8080");

export const transport = createConnectTransport({
  baseUrl: apiBaseUrl,
});

export const workloadClient = createClient(WorkloadService, transport);
export const networkClient = createClient(NetworkService, transport);
export const storageClient = createClient(StorageService, transport);
export const nodeClient = createClient(NodeService, transport);
export const activityClient = createClient(ActivityService, transport);
export const pluginClient = createClient(PluginService, transport);
export const transactionClient = createClient(TransactionService, transport);
