import { DnsDhcpView } from "./DnsDhcpView";
import { ExtensionCatalogView } from "./ExtensionCatalogView";
import { KataFaasView } from "./KataFaasView";
import { WarmMigrationView } from "./WarmMigrationView";

interface ExtensionViewProps {
  hookId: string;
}

export function ExtensionView({ hookId }: ExtensionViewProps) {
  switch (hookId) {
    case "catalog":
      return <ExtensionCatalogView key={hookId} />;
    case "dns-dhcp":
      return <DnsDhcpView />;
    case "faas-kata":
      return <KataFaasView />;
    case "warm-migration":
      return <WarmMigrationView />;
    case "jev-assistant":
      return <ExtensionCatalogView key={hookId} initialSelectedId="ai-jev-mcp" />;
    default:
      return <ExtensionCatalogView key={hookId} />;
  }
}
