import React, { useEffect } from 'react';
import { useRouter } from 'next/router';
import { AdminView } from '../../src/components/AdminView';
import { useMailServer } from '../../src/context/MailServerContext';
import { Crown, ArrowLeft, LogOut, Info, CheckCircle, AlertTriangle } from 'lucide-react';

export default function AdminPage() {
  const router = useRouter();
  const {
    token,
    toasts,
    showToast,
    handleLogout,
    isAdmin,
    hydrated,
    adminFetchStats,
    adminFetchLogs,
    adminFetchUsers,
    adminFetchDomains,
    adminFetchMailboxes,
    adminDeleteDomain,
    adminCreateDomain,
    adminDeleteMailbox,
    adminBulkDeleteMailboxes,
    adminBulkDeleteUsers,
    adminBulkDeleteDomains,
    adminClearMailboxExpiry,
    adminDeleteEmptyMailboxes,
    adminCreateUser,
    adminUpdateUserPlan,
    adminDeleteUser,
    adminResetUserPassword,
    adminMailboxLogin,
    adminDomainDns,
    adminListApiKeys,
    adminCreateApiKey,
    adminRevokeApiKey,
    adminFetchSettings,
    adminSaveSettings,
    adminApiFetch,
    adminProbeDomains,
    adminProbeMe,
    adminProbeRandomInbox,
    adminProbeCreateInbox,
    adminProbeInboxes,
    adminProbeDnsVerify,
  } = useMailServer();

  useEffect(() => {
    if (!hydrated) return;

    const t = token || (typeof window !== 'undefined' ? localStorage.getItem('shopaymail_token') : null);
    if (!t) {
      showToast('Please log in as admin first.', 'error');
      router.push('/login');
      return;
    }

    const plan = (typeof window !== 'undefined' && localStorage.getItem('shopaymail_user_plan')) || '';
    const email = (typeof window !== 'undefined' && localStorage.getItem('shopaymail_user_email')) || '';
    const looksAdmin = isAdmin || plan === 'admin' || email === 'admin@admin.com';
    if (looksAdmin) return;

    // Wait for /user/profile to restore plan before kicking non-admins
    const timer = window.setTimeout(() => {
      const p2 = localStorage.getItem('shopaymail_user_plan') || '';
      const e2 = localStorage.getItem('shopaymail_user_email') || '';
      if (p2 !== 'admin' && e2 !== 'admin@admin.com') {
        showToast('Admin access required.', 'error');
        router.push('/en');
      }
    }, 2500);
    return () => window.clearTimeout(timer);
  }, [hydrated, token, isAdmin, router, showToast]);

  if (!hydrated) {
    return (
      <div className="admin-page-loading">
        <span>Loading admin panel…</span>
      </div>
    );
  }

  const hasToken = token || (typeof window !== 'undefined' && localStorage.getItem('shopaymail_token'));
  if (!hasToken) return null;

  if (!isAdmin) {
    return (
      <div className="admin-page-loading">
        <span>Checking admin access…</span>
      </div>
    );
  }

  return (
    <section id="admin-page" className="view-section admin-page">
      <header className="admin-topbar panel-3d">
        <div className="admin-topbar-brand" onClick={() => router.push('/en')}>
          <Crown className="icon-accent" />
          <div>
            <span className="admin-topbar-title">SHOPAY<span className="text-gradient">MAIL</span></span>
            <span className="admin-topbar-sub">Admin Console</span>
          </div>
        </div>
        <div className="admin-topbar-actions">
          <button type="button" className="btn btn-secondary" onClick={() => router.push('/en')}>
            <ArrowLeft size={16} /> Dashboard
          </button>
          <button type="button" className="btn admin-logout-btn" onClick={() => handleLogout()}>
            <LogOut size={16} /> Logout
          </button>
        </div>
      </header>

      <div className="admin-page-body panel-3d">
        <AdminView
          onFetchStats={adminFetchStats}
          onFetchLogs={adminFetchLogs}
          onFetchUsers={adminFetchUsers}
          onFetchDomains={adminFetchDomains}
          onFetchMailboxes={adminFetchMailboxes}
          onAdminDeleteDomain={adminDeleteDomain}
          onAdminCreateDomain={adminCreateDomain}
          onAdminDeleteMailbox={adminDeleteMailbox}
          onAdminBulkDeleteMailboxes={adminBulkDeleteMailboxes}
          onAdminBulkDeleteUsers={adminBulkDeleteUsers}
          onAdminBulkDeleteDomains={adminBulkDeleteDomains}
          onAdminClearMailboxExpiry={adminClearMailboxExpiry}
          onAdminDeleteEmptyMailboxes={adminDeleteEmptyMailboxes}
          onAdminCreateUser={adminCreateUser}
          onAdminUpdateUserPlan={adminUpdateUserPlan}
          onAdminDeleteUser={adminDeleteUser}
          onAdminResetUserPassword={adminResetUserPassword}
          onAdminMailboxLogin={adminMailboxLogin}
          onAdminDomainDns={adminDomainDns}
          onAdminListApiKeys={adminListApiKeys}
          onAdminCreateApiKey={adminCreateApiKey}
          onAdminRevokeApiKey={adminRevokeApiKey}
          onFetchSettings={adminFetchSettings}
          onSaveSettings={adminSaveSettings}
          onApiFetch={adminApiFetch}
          onProbeDomains={adminProbeDomains}
          onProbeMe={adminProbeMe}
          onProbeRandomInbox={adminProbeRandomInbox}
          onProbeCreateInbox={adminProbeCreateInbox}
          onProbeInboxes={adminProbeInboxes}
          onProbeDnsVerify={adminProbeDnsVerify}
        />
      </div>

      <div id="toast-container">
        {toasts.map((t) => {
          let IconComp = Info;
          if (t.type === 'success') IconComp = CheckCircle;
          if (t.type === 'error') IconComp = AlertTriangle;
          return (
            <div key={t.id} className={`toast glass ${t.type}`}>
              <IconComp />
              <span>{t.message}</span>
            </div>
          );
        })}
      </div>
    </section>
  );
}
