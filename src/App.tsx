import { useEffect } from "react";
import { AuditHistoryModal } from "./components/AuditHistoryModal";
import { DraftCartDrawer } from "./components/DraftCartDrawer";
import { LoginModal } from "./components/LoginModal";
import { OnDemandConsole } from "./components/OnDemandConsole";
import { QuickJumperModal } from "./components/QuickJumperModal";
import { ResourceInspector } from "./components/ResourceInspector";
import { SingleNodeUpgradeModal } from "./components/SingleNodeUpgradeModal";
import { AppShell } from "./shell/AppShell";
import { useClusterStore } from "./store/clusterStore";
import { ExtensionView } from "./views/ExtensionView";
import { NetworksView } from "./views/NetworksView";
import { NodesView } from "./views/NodesView";
import { StorageView } from "./views/StorageView";
import { WorkloadsView } from "./views/WorkloadsView";

export function App() {
  const activeTenant = useClusterStore((s) => s.activeTenant);
  const activeNav = useClusterStore((s) => s.activeNav);
  const selectedResource = useClusterStore((s) => s.selectedResource);
  const refreshAll = useClusterStore((s) => s.refreshAll);
  const startStreams = useClusterStore((s) => s.startStreams);

  useEffect(() => {
    void refreshAll();
    const stopStreams = startStreams();
    return () => {
      stopStreams();
    };
  }, [activeTenant, refreshAll, startStreams]);

  const renderMainView = () => {
    if (activeNav === "workloads") return <WorkloadsView />;
    if (activeNav === "networks") return <NetworksView />;
    if (activeNav === "storage") return <StorageView />;
    if (activeNav === "nodes") return <NodesView />;
    if (activeNav.startsWith("extension:")) {
      return <ExtensionView hookId={activeNav.slice("extension:".length)} />;
    }
    return <WorkloadsView />;
  };

  return (
    <>
      <AppShell inspector={selectedResource ? <ResourceInspector /> : undefined}>
        {renderMainView()}
      </AppShell>
      <AuditHistoryModal />
      <DraftCartDrawer />
      <SingleNodeUpgradeModal />
      <QuickJumperModal />
      <OnDemandConsole />
      <LoginModal />
    </>
  );
}

export default App;
