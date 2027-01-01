import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppProvider, useApp } from './context/AppContext';
import { Layout } from './components/Layout';
import { PortalGate } from './components/PortalGate';
import { DashboardPage } from './pages/DashboardPage';
import { VoiceWorkRegisterPage } from './pages/VoiceWorkRegisterPage';
import { CustomersPage } from './pages/CustomersPage';
import { CustomerDetailPage } from './pages/CustomerDetailPage';
import { WorkPage } from './pages/WorkPage';
import { InventoryPage } from './pages/InventoryPage';
import { ChallansPage } from './pages/ChallansPage';
import { BillingPage } from './pages/BillingPage';
import { PaymentsPage } from './pages/PaymentsPage';
import { LedgerPage } from './pages/LedgerPage';
import { ReportsPage } from './pages/ReportsPage';
import { UsersPage } from './pages/UsersPage';
import { AuditPage } from './pages/AuditPage';
import { SettingsPage } from './pages/SettingsPage';

function AppRoutes() {
  const { ready, activePortal, isAdmin, hasPermission } = useApp();

  if (!ready) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-950 text-white">
        <div className="text-center space-y-2">
          <div className="w-10 h-10 border-4 border-amber-500 border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-sm font-semibold text-slate-300">Loading Ayush Enterprise WMS...</p>
        </div>
      </div>
    );
  }

  if (!activePortal) {
    return <PortalGate />;
  }

  return (
    <Layout>
      <Routes>
        <Route path="/" element={<DashboardPage />} />
        <Route path="/voice" element={hasPermission('recordWork') ? <VoiceWorkRegisterPage /> : <Navigate to="/" replace />} />
        <Route path="/work" element={<WorkPage />} />
        <Route path="/customers" element={hasPermission('viewCustomers') ? <CustomersPage /> : <Navigate to="/" replace />} />
        <Route path="/customers/:id" element={hasPermission('viewCustomers') ? <CustomerDetailPage /> : <Navigate to="/" replace />} />
        <Route path="/inventory" element={hasPermission('manageInventory') ? <InventoryPage /> : <Navigate to="/" replace />} />

        {/* Live Permission-Controlled Routes (Admin always has full access) */}
        <Route path="/challans" element={hasPermission('createChallans') ? <ChallansPage /> : <Navigate to="/" replace />} />
        <Route path="/billing" element={hasPermission('viewBilling') ? <BillingPage /> : <Navigate to="/" replace />} />
        <Route path="/payments" element={hasPermission('recordPayments') ? <PaymentsPage /> : <Navigate to="/" replace />} />
        <Route path="/ledger" element={hasPermission('viewLedger') ? <LedgerPage /> : <Navigate to="/" replace />} />
        <Route path="/reports" element={hasPermission('viewReports') ? <ReportsPage /> : <Navigate to="/" replace />} />
        <Route path="/audit" element={hasPermission('viewAudit') ? <AuditPage /> : <Navigate to="/" replace />} />
        <Route path="/users" element={isAdmin ? <UsersPage /> : <Navigate to="/" replace />} />
        <Route path="/settings" element={isAdmin ? <SettingsPage /> : <Navigate to="/" replace />} />

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Layout>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AppProvider>
        <AppRoutes />
      </AppProvider>
    </BrowserRouter>
  );
}
