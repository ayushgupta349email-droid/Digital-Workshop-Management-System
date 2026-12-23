import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppProvider, useApp } from './context/AppContext';
import { Layout } from './components/Layout';
import { DashboardPage } from './pages/DashboardPage';
import { VoiceWorkRegisterPage } from './pages/VoiceWorkRegisterPage';
import { CustomersPage } from './pages/CustomersPage';
import { CustomerDetailPage } from './pages/CustomerDetailPage';
import { WorkPage } from './pages/WorkPage';
import { ItemsPage } from './pages/ItemsPage';
import { ChallansPage } from './pages/ChallansPage';
import { BillingPage } from './pages/BillingPage';
import { PaymentsPage } from './pages/PaymentsPage';
import { LedgerPage } from './pages/LedgerPage';
import { ReportsPage } from './pages/ReportsPage';
import { UsersPage } from './pages/UsersPage';
import { AuditPage } from './pages/AuditPage';
import { SettingsPage } from './pages/SettingsPage';

function AppRoutes() {
  const { ready, canAccessFinance, isAdminOrOwner } = useApp();

  if (!ready) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-950 text-white">
        <div className="text-center space-y-2">
          <div className="w-10 h-10 border-4 border-amber-500 border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-sm font-semibold text-slate-300">Loading Workshop Management System...</p>
        </div>
      </div>
    );
  }

  return (
    <Layout>
      <Routes>
        <Route path="/" element={<DashboardPage />} />
        <Route path="/voice" element={<VoiceWorkRegisterPage />} />
        <Route path="/work" element={<WorkPage />} />
        <Route path="/items" element={<ItemsPage />} />
        <Route path="/customers" element={<CustomersPage />} />
        <Route path="/customers/:id" element={<CustomerDetailPage />} />

        <Route path="/challans" element={canAccessFinance ? <ChallansPage /> : <Navigate to="/" replace />} />
        <Route path="/billing" element={canAccessFinance ? <BillingPage /> : <Navigate to="/" replace />} />
        <Route path="/payments" element={canAccessFinance ? <PaymentsPage /> : <Navigate to="/" replace />} />
        <Route path="/ledger" element={canAccessFinance ? <LedgerPage /> : <Navigate to="/" replace />} />
        <Route path="/reports" element={canAccessFinance ? <ReportsPage /> : <Navigate to="/" replace />} />
        <Route path="/audit" element={canAccessFinance ? <AuditPage /> : <Navigate to="/" replace />} />

        <Route path="/users" element={isAdminOrOwner ? <UsersPage /> : <Navigate to="/" replace />} />
        <Route path="/settings" element={isAdminOrOwner ? <SettingsPage /> : <Navigate to="/" replace />} />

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
