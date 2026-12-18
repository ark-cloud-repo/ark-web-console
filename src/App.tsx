import { useEffect } from "react";
import { checkAuthStatus, getAuthToken } from "./api/client";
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
import { ImagesView } from "./views/ImagesView";
import { NetworksView } from "./views/NetworksView";
import { NodesView } from "./views/NodesView";
import { StorageView } from "./views/StorageView";
import { WorkloadsView } from "./views/WorkloadsView";

export function App() {
  const activeTenant = useClusterStore((s) => s.activeTenant);
  const activeNav = useClusterStore((s) => s.activeNav);
  const selectedResource = useClusterStore((s) => s.selectedResource);
  const authChecked = useClusterStore((s) => s.authChecked);
  const authRequired = useClusterStore((s) => s.authRequired);
  const sessionEpoch = useClusterStore((s) => s.sessionEpoch);
  const setAuthChecked = useClusterStore((s) => s.setAuthChecked);
  const setAuthRequired = useClusterStore((s) => s.setAuthRequired);
  const setAuthUser = useClusterStore((s) => s.setAuthUser);
  const setAuthTokenPresent = useClusterStore((s) => s.setAuthTokenPresent);
  const refreshAll = useClusterStore((s) => s.refreshAll);
  const startStreams = useClusterStore((s) => s.startStreams);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const status = await checkAuthStatus();
      if (cancelled) return;
      if (status.requiresAuth) {
        setAuthRequired(true);
        setAuthUser(null);
        setAuthTokenPresent(false);
      } else {
        setAuthRequired(false);
        setAuthUser(status.username ?? null);
        setAuthTokenPresent(Boolean(getAuthToken()));
      }
      setAuthChecked(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [setAuthChecked, setAuthRequired, setAuthTokenPresent, setAuthUser]);

  useEffect(() => {
    if (!authChecked || authRequired) return;
    void refreshAll();
    const stopStreams = startStreams();
    return () => {
      stopStreams();
    };
  }, [activeTenant, authChecked, authRequired, sessionEpoch, refreshAll, startStreams]);

  const renderMainView = () => {
    if (activeNav === "workloads") return <WorkloadsView />;
    if (activeNav === "images") return <ImagesView />;
    if (activeNav === "networks") return <NetworksView />;
    if (activeNav === "storage") return <StorageView />;
    if (activeNav === "nodes") return <NodesView />;
    if (activeNav.startsWith("extension:")) {
      return <ExtensionView hookId={activeNav.slice("extension:".length)} />;
    }
    return <WorkloadsView />;
  };

  return (
    <div className="min-h-screen bg-[#09090b] text-[#fafafa]">
      {authChecked && !authRequired && (
        <div key={sessionEpoch} className="contents">
          <AppShell inspector={selectedResource ? <ResourceInspector /> : undefined}>
            {renderMainView()}
          </AppShell>
          <AuditHistoryModal />
          <DraftCartDrawer />
          <SingleNodeUpgradeModal />
          <QuickJumperModal />
          <OnDemandConsole />
        </div>
      )}
      <LoginModal />
    </div>
  );
}

export default App;
