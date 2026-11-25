import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ThemeProvider } from "next-themes";
import { BrowserRouter, Routes, Route, Navigate, useLocation } from "react-router-dom";
import { AuthProvider } from "@/contexts/AuthContext";
import { OrganizationProvider } from "@/contexts/OrganizationContext";
import CompaniesPage from "./pages/CompaniesPage";
import CompanyDetailPage from "./pages/CompanyDetailPage";
import ContactsPage from "./pages/ContactsPage";
import { PrivateRoute } from "@/components/shared/PrivateRoute";
import { OnboardingRoute } from "@/components/shared/OnboardingRoute";
import { PublicRoute } from "@/components/shared/PublicRoute";
import { MainLayout } from "@/components/layout/MainLayout";
import LoginPage from "@/pages/LoginPage";
import RegisterPage from "@/pages/RegisterPage";
import OnboardingPage from "@/pages/OnboardingPage";
import DashboardPage from "@/pages/DashboardPage";
import FunnelEditPage from "@/pages/FunnelEditPage";
import LeadsPage from "@/pages/LeadsPage";
import TasksPage from "@/pages/TasksPage";
import InboundWebhookEditPage from "@/pages/InboundWebhookEditPage";
import InboundWebhookLogsPage from "@/pages/InboundWebhookLogsPage";
import SettingsPage from "@/pages/SettingsPage";
import AutomationsPage from "@/pages/AutomationsPage";
import AcceptInvitePage from "@/pages/AcceptInvitePage";
import NotFound from "@/pages/NotFound";
import OAuthConsentPage from "@/pages/OAuthConsentPage";
import ConexoesPage from "@/pages/ConexoesPage";


const queryClient = new QueryClient();

// A raiz vai para o dashboard levando a query: o link_crm do Chatvolt é /?lead=<id>.
function RootRedirect() {
  const { search } = useLocation();
  return <Navigate to={`/dashboard${search}`} replace />;
}

const App = () => (
  <ThemeProvider attribute="class" defaultTheme="system" enableSystem storageKey="crm_theme" disableTransitionOnChange>
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Toaster />
      <Sonner />
      <BrowserRouter>
        <AuthProvider>
          <OrganizationProvider>
            <Routes>
              {/* Public */}
              <Route path="/login" element={<PublicRoute><LoginPage /></PublicRoute>} />
              <Route path="/register" element={<PublicRoute><RegisterPage /></PublicRoute>} />
              <Route path="/invite/:token" element={<AcceptInvitePage />} />
              {/* Consentimento do conector MCP: só precisa de login, não de organização */}
              <Route path="/oauth/consent" element={<OAuthConsentPage />} />

              {/* Onboarding — auth required, no org */}
              <Route path="/onboarding" element={<OnboardingRoute><OnboardingPage /></OnboardingRoute>} />

              {/* Protected — auth + org required */}
              <Route path="/dashboard" element={
                <PrivateRoute><MainLayout><DashboardPage /></MainLayout></PrivateRoute>
              } />
              <Route path="/leads" element={
                <PrivateRoute><MainLayout><LeadsPage /></MainLayout></PrivateRoute>
              } />
              <Route path="/companies" element={
                <PrivateRoute><MainLayout><CompaniesPage /></MainLayout></PrivateRoute>
              } />
              <Route path="/companies/:id" element={
                <PrivateRoute><MainLayout><CompanyDetailPage /></MainLayout></PrivateRoute>
              } />
              <Route path="/contacts" element={
                <PrivateRoute><MainLayout><ContactsPage /></MainLayout></PrivateRoute>
              } />
              <Route path="/tasks" element={
                <PrivateRoute><MainLayout><TasksPage /></MainLayout></PrivateRoute>
              } />
              <Route path="/settings/funnels" element={<Navigate to="/settings?tab=funnels" replace />} />
              <Route path="/settings/funnels/:id" element={
                <PrivateRoute><MainLayout><FunnelEditPage /></MainLayout></PrivateRoute>
              } />
              <Route path="/settings" element={
                <PrivateRoute><MainLayout><SettingsPage /></MainLayout></PrivateRoute>
              } />
              <Route path="/settings/automations" element={
                <PrivateRoute><MainLayout><AutomationsPage /></MainLayout></PrivateRoute>
              } />
              <Route path="/settings/inbound-webhooks/logs" element={
                <PrivateRoute><MainLayout><InboundWebhookLogsPage /></MainLayout></PrivateRoute>
              } />
              <Route path="/settings/inbound-webhooks/:id" element={
                <PrivateRoute><MainLayout><InboundWebhookEditPage /></MainLayout></PrivateRoute>
              } />

              <Route path="/conta/conexoes" element={
                <PrivateRoute><MainLayout><ConexoesPage /></MainLayout></PrivateRoute>
              } />

              {/* Redirect root */}
              <Route path="/" element={<RootRedirect />} />
              <Route path="*" element={<NotFound />} />
            </Routes>
          </OrganizationProvider>
        </AuthProvider>
      </BrowserRouter>
    </TooltipProvider>
  </QueryClientProvider>
  </ThemeProvider>
);

export default App;
