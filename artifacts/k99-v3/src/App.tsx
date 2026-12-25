import { useEffect, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { startMainAppCustomerLifecycle } from "@/lib/customer-window";
import { ErrorBoundary } from "@/components/error-boundary";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/not-found";
import { Route, Switch, useLocation, Router as WouterRouter } from "wouter";
import { Shell } from "@/components/shell";
import IntakePage from "@/pages/intake";
import InspectionPage from "@/pages/inspection";
import DeliveryPage from "@/pages/delivery";
import RecentDeliveriesPage from "@/pages/recent-deliveries";
import ManagementPage from "@/pages/management";
import SettingsPage from "@/pages/settings";
import CustomerDisplay from "@/pages/customer-display";
import HelpPage from "@/pages/help";
import { SetupWizardPage } from "@/setup-wizard";
import { useTrackNavigation } from "@/hooks/use-k99-nav";
import { AccessGate } from "@/components/access/AccessGate";
import { DesktopInstallerGuard } from "@/components/desktop-installer-guard";
import { QrScannerProvider } from "@/components/qr-scanner-provider";
import { SingleWindowGuard } from "@/components/single-window-guard";

const queryClient = new QueryClient({ defaultOptions: { queries: { refetchOnWindowFocus: false, retry: 1 } } });

function Router() {
  const [loc] = useLocation();
  useTrackNavigation();
  useEffect(() => {
    if (loc !== "/customer-display") startMainAppCustomerLifecycle();
  }, [loc]);
  if (loc === "/customer-display") return <CustomerDisplay />;
  return (
    <QrScannerProvider>
      <Shell>
        <RoutedErrorBoundary>
          <Switch>
            <Route path="/" component={IntakePage} />
            <Route path="/inspection" component={InspectionPage} />
            <Route path="/delivery" component={DeliveryPage} />
            <Route path="/recent-deliveries" component={RecentDeliveriesPage} />
            <Route path="/management" component={ManagementPage} />
            <Route path="/help" component={HelpPage} />
            <Route path="/settings" component={SettingsPage} />
            <Route path="/setup-wizard" component={SetupWizardPage} />
            <Route component={NotFound} />
          </Switch>
        </RoutedErrorBoundary>
      </Shell>
    </QrScannerProvider>
  );
}

function RoutedErrorBoundary({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  return <ErrorBoundary resetKey={location}>{children}</ErrorBoundary>;
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <DesktopInstallerGuard />
      <TooltipProvider>
        <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, "")}>
          <SingleWindowGuard><AccessGate><Router /></AccessGate></SingleWindowGuard>
        </WouterRouter>
        <Toaster />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
