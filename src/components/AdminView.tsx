import React, { useState, useCallback, useEffect } from 'react';
import {
  Users, Globe, Mail, Trash2, Loader, ShieldAlert, Key,
  HardDrive, Scroll, BarChart3, RefreshCw, Search,
  UserPlus,   Crown, CheckCircle, XCircle, Clock,
  ChevronRight, ChevronLeft, Database, Activity, Zap, Eye, EyeOff,
  AlertTriangle, Shield, Sparkles, Copy
} from 'lucide-react';

interface AdminViewProps {
  onFetchStats: () => Promise<any>;
  onFetchLogs: () => Promise<any[]>;
  onFetchUsers: () => Promise<any[]>;
  onFetchDomains: () => Promise<any[]>;
  onFetchMailboxes: (opts?: { page?: number; limit?: number; q?: string; type?: string }) => Promise<any>;
  onAdminDeleteDomain: (domainId: string) => Promise<void>;
  onAdminCreateDomain?: (data: { domain_name: string; owner_id?: string; is_public?: boolean; is_verified?: boolean }) => Promise<void>;
  onAdminDeleteMailbox: (mboxId: string) => Promise<void>;
  onAdminBulkDeleteMailboxes?: (ids: string[]) => Promise<number>;
  onAdminBulkDeleteUsers?: (ids: string[]) => Promise<number>;
  onAdminBulkDeleteDomains?: (ids: string[]) => Promise<number>;
  onAdminClearMailboxExpiry?: () => Promise<number>;
  onAdminDeleteEmptyMailboxes?: () => Promise<number>;
  onAdminUpdateUserPlan?: (userId: string, plan: string) => Promise<void>;
  onAdminCreateUser?: (email: string, password: string, plan: string) => Promise<void>;
  onAdminDeleteUser?: (userId: string) => Promise<void>;
  onAdminResetUserPassword?: (userId: string, password: string) => Promise<void>;
  onAdminMailboxLogin?: (mboxId: string) => Promise<void>;
  onAdminDomainDns?: (domainId: string) => Promise<any>;
  onAdminListApiKeys?: () => Promise<any[]>;
  onAdminCreateApiKey?: (name: string) => Promise<any>;
  onAdminRevokeApiKey?: (keyId: string) => Promise<void>;
  onFetchSettings?: () => Promise<any>;
  onSaveSettings?: (data: Record<string, unknown>) => Promise<any>;
  onApiFetch?: (data: { address: string; api_key?: string; provider?: string }) => Promise<any>;
  onProbeDomains?: () => Promise<any>;
  onProbeMe?: () => Promise<any>;
  onProbeRandomInbox?: (domain?: string) => Promise<any>;
  onProbeCreateInbox?: (domain: string, username?: string) => Promise<any>;
  onProbeInboxes?: () => Promise<any>;
  onProbeDnsVerify?: (domain: string) => Promise<any>;
}

type TabKey = 'overview' | 'logs' | 'users' | 'domains' | 'mailboxes' | 'godkey' | 'settings' | 'fetcher';

const PLAN_META: Record<string, string> = {
  free: 'free',
  paid: 'paid',
  admin: 'admin',
};

function PlanBadge({ plan }: { plan: string }) {
  const cls = PLAN_META[plan] || 'free';
  return <span className={`admin-plan-badge ${cls}`}>{plan}</span>;
}

function SearchInput({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <div className="admin-search-wrap">
      <Search />
      <input
        className="admin-search-input"
        value={value}
        onChange={e => onChange(e.target.value)}
        placeholder={placeholder}
      />
    </div>
  );
}

export const AdminView: React.FC<AdminViewProps> = ({
  onFetchStats, onFetchLogs, onFetchUsers, onFetchDomains, onFetchMailboxes,
  onAdminDeleteDomain, onAdminCreateDomain, onAdminDeleteMailbox,
  onAdminBulkDeleteMailboxes, onAdminBulkDeleteUsers, onAdminBulkDeleteDomains, onAdminClearMailboxExpiry,
  onAdminDeleteEmptyMailboxes,
  onAdminUpdateUserPlan, onAdminCreateUser, onAdminDeleteUser,
  onAdminResetUserPassword, onAdminMailboxLogin, onAdminDomainDns,
  onAdminListApiKeys, onAdminCreateApiKey, onAdminRevokeApiKey,
  onFetchSettings, onSaveSettings, onApiFetch,
  onProbeDomains, onProbeMe, onProbeRandomInbox, onProbeCreateInbox, onProbeInboxes, onProbeDnsVerify,
}) => {
  const [loading, setLoading] = useState(false);
  const [initialized, setInitialized] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [activeTab, setActiveTab] = useState<TabKey>('overview');

  const [stats, setStats] = useState({ users: 0, domains: 0, mailboxes: 0, emails: 0, db_size_bytes: 0 });
  const [logs, setLogs] = useState<any[]>([]);
  const [users, setUsers] = useState<any[]>([]);
  const [domains, setDomains] = useState<any[]>([]);
  const [mailboxes, setMailboxes] = useState<any[]>([]);
  const [mailboxPage, setMailboxPage] = useState(1);
  const [mailboxPages, setMailboxPages] = useState(1);
  const [mailboxTotal, setMailboxTotal] = useState(0);
  const [mailboxEmptyCount, setMailboxEmptyCount] = useState(0);
  const [mailboxLoading, setMailboxLoading] = useState(false);

  // Search states
  const [logSearch, setLogSearch] = useState('');
  const [userSearch, setUserSearch] = useState('');
  const [domainSearch, setDomainSearch] = useState('');
  const [mailboxSearch, setMailboxSearch] = useState('');
  const [mailboxTypeFilter, setMailboxTypeFilter] = useState<'all' | 'public' | 'private'>('all');
  const [selectedMailboxIds, setSelectedMailboxIds] = useState<string[]>([]);
  const [selectedUserIds, setSelectedUserIds] = useState<string[]>([]);
  const [selectedDomainIds, setSelectedDomainIds] = useState<string[]>([]);

  // Create user modal
  const [showCreateUser, setShowCreateUser] = useState(false);
  const [newUserEmail, setNewUserEmail] = useState('');
  const [newUserPass, setNewUserPass] = useState('');
  const [newUserPlan, setNewUserPlan] = useState('free');
  const [createLoading, setCreateLoading] = useState(false);

  // Edit plan inline
  const [editingUserId, setEditingUserId] = useState<string | null>(null);

  const [settings, setSettings] = useState({
    public_base_url: '',
    rate_limit_enabled: true,
    mx_host: '',
    server_ip: '',
    platform_name: 'SHOPAYMAIL',
  });
  const [settingsSaving, setSettingsSaving] = useState(false);

  const [fetchAddress, setFetchAddress] = useState('');
  const [fetchProvider, setFetchProvider] = useState('any');
  const [fetchResult, setFetchResult] = useState<any>(null);
  const [fetchLoading, setFetchLoading] = useState(false);
  const [probeLoading, setProbeLoading] = useState(false);
  const [serverOnline, setServerOnline] = useState<boolean | null>(null);
  const [probeDomain, setProbeDomain] = useState('');
  const [probeUsername, setProbeUsername] = useState('');
  const [probeResult, setProbeResult] = useState<any>(null);

  const [newDomainName, setNewDomainName] = useState('');
  const [newDomainOwner, setNewDomainOwner] = useState('');
  const [newDomainPublic, setNewDomainPublic] = useState(false);
  const [newDomainVerified, setNewDomainVerified] = useState(true);
  const [domainAdding, setDomainAdding] = useState(false);
  const [dnsCheckDomain, setDnsCheckDomain] = useState('');
  const [dnsResult, setDnsResult] = useState<any>(null);
  const [domainDnsPanel, setDomainDnsPanel] = useState<any>(null);
  const [resetPassUserId, setResetPassUserId] = useState<string | null>(null);
  const [resetPassValue, setResetPassValue] = useState('');
  const [godKeys, setGodKeys] = useState<any[]>([]);
  const [godKeyName, setGodKeyName] = useState('ShopayMail God Key');
  const [godKeyLoading, setGodKeyLoading] = useState(false);
  const [freshGodKey, setFreshGodKey] = useState<string | null>(null);
  const [showFreshKey, setShowFreshKey] = useState(true);

  const refreshData = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      // Do NOT load all mailboxes here — 7k+ rows freezes the admin UI
      const [s, l, u, d] = await Promise.all([
        onFetchStats(),
        onFetchLogs(),
        onFetchUsers(),
        onFetchDomains(),
      ]);
      setStats(s);
      setLogs(l);
      setUsers(u);
      setDomains(d);
      setServerOnline(true);
      if (onAdminListApiKeys) {
        try {
          const keys = await onAdminListApiKeys();
          setGodKeys(Array.isArray(keys) ? keys : []);
        } catch {
          setGodKeys([]);
        }
      }
      if (onFetchSettings) {
        const st = await onFetchSettings();
        setSettings({
          public_base_url: st.public_base_url || '',
          rate_limit_enabled: st.rate_limit_enabled !== false,
          mx_host: st.mx_host || '',
          server_ip: st.server_ip || '',
          platform_name: st.platform_name || 'SHOPAYMAIL',
        });
      }
      setInitialized(true);
    } catch (e: any) {
      setErrorMsg(e.message || 'Failed to load admin data.');
      setServerOnline(false);
    } finally {
      setLoading(false);
    }
  }, [onFetchStats, onFetchLogs, onFetchUsers, onFetchDomains, onFetchSettings, onAdminListApiKeys]);

  const loadMailboxesPage = useCallback(async (page = mailboxPage) => {
    setMailboxLoading(true);
    try {
      const data = await onFetchMailboxes({
        page,
        limit: 50,
        q: mailboxSearch,
        type: mailboxTypeFilter,
      });
      // Back-compat if API still returned a bare array
      if (Array.isArray(data)) {
        setMailboxes(data);
        setMailboxTotal(data.length);
        setMailboxPages(1);
        setMailboxPage(1);
        setMailboxEmptyCount(data.filter((m: any) => (m.email_count ?? 0) === 0).length);
      } else {
        setMailboxes(data.items || []);
        setMailboxTotal(data.total || 0);
        setMailboxPages(data.pages || 1);
        setMailboxPage(data.page || page);
        setMailboxEmptyCount(data.empty_count ?? 0);
      }
    } catch (e: any) {
      setErrorMsg(e.message || 'Failed to load mailboxes');
    } finally {
      setMailboxLoading(false);
    }
  }, [onFetchMailboxes, mailboxPage, mailboxSearch, mailboxTypeFilter]);

  useEffect(() => {
    refreshData();
  }, [refreshData]);

  useEffect(() => {
    if (activeTab !== 'mailboxes') return;
    const t = window.setTimeout(() => {
      loadMailboxesPage(1);
    }, mailboxSearch ? 300 : 0);
    return () => window.clearTimeout(t);
  }, [activeTab, mailboxSearch, mailboxTypeFilter]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleDeleteDomain = async (id: string) => {
    if (!confirm('Force delete this domain and all its mailboxes?')) return;
    try { await onAdminDeleteDomain(id); refreshData(); } catch {}
  };

  const handleAddDomain = async () => {
    if (!onAdminCreateDomain || !newDomainName.trim()) return;
    setDomainAdding(true);
    try {
      await onAdminCreateDomain({
        domain_name: newDomainName.trim(),
        owner_id: newDomainOwner.trim() || undefined,
        is_public: newDomainPublic,
        is_verified: newDomainVerified,
      });
      setNewDomainName('');
      setNewDomainOwner('');
      refreshData();
    } catch (e: any) {
      alert(e.message || 'Failed to add domain');
    } finally {
      setDomainAdding(false);
    }
  };

  const handleDeleteMailbox = async (id: string) => {
    if (!confirm('Force delete this mailbox and all emails?')) return;
    try { await onAdminDeleteMailbox(id); setSelectedMailboxIds([]); loadMailboxesPage(mailboxPage); refreshData(); } catch {}
  };

  const toggleSelect = (ids: string[], setIds: (v: string[]) => void, id: string) => {
    setIds(ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]);
  };

  const toggleSelectAll = (allIds: string[], selected: string[], setIds: (v: string[]) => void) => {
    setIds(selected.length === allIds.length ? [] : allIds);
  };

  const handleBulkDeleteMailboxes = async () => {
    if (!onAdminBulkDeleteMailboxes || !selectedMailboxIds.length) return;
    if (!confirm(`Delete ${selectedMailboxIds.length} mailbox(es) and all their emails?`)) return;
    try { await onAdminBulkDeleteMailboxes(selectedMailboxIds); setSelectedMailboxIds([]); loadMailboxesPage(1); refreshData(); } catch {}
  };

  const handleBulkDeleteUsers = async () => {
    if (!onAdminBulkDeleteUsers || !selectedUserIds.length) return;
    if (!confirm(`Permanently delete ${selectedUserIds.length} user(s) and all their data?`)) return;
    try { await onAdminBulkDeleteUsers(selectedUserIds); setSelectedUserIds([]); refreshData(); } catch {}
  };

  const handleBulkDeleteDomains = async () => {
    if (!onAdminBulkDeleteDomains || !selectedDomainIds.length) return;
    if (!confirm(`Delete ${selectedDomainIds.length} domain(s) and all mailboxes on them?`)) return;
    try { await onAdminBulkDeleteDomains(selectedDomainIds); setSelectedDomainIds([]); refreshData(); } catch {}
  };

  const handleClearExpiry = async () => {
    if (!onAdminClearMailboxExpiry) return;
    if (!confirm('Remove expiry dates from all mailboxes? They will stay until you delete them.')) return;
    try { await onAdminClearMailboxExpiry(); refreshData(); } catch {}
  };

  const emptyMailboxCount = mailboxEmptyCount;

  const handleDeleteEmptyMailboxes = async () => {
    if (!onAdminDeleteEmptyMailboxes) return;
    if (!emptyMailboxCount) {
      alert('No empty mailboxes to delete.');
      return;
    }
    if (!confirm(`Delete ${emptyMailboxCount} mailbox(es) that have 0 emails?`)) return;
    try { await onAdminDeleteEmptyMailboxes(); setSelectedMailboxIds([]); loadMailboxesPage(1); refreshData(); } catch {}
  };

  // Server already filters/paginates — render current page only
  const filteredMailboxes = mailboxes;

  const filteredUsers = users.filter(u =>
    !userSearch || u.email?.toLowerCase().includes(userSearch.toLowerCase()) || u.id?.includes(userSearch)
  );

  const filteredDomains = domains.filter(d =>
    !domainSearch || d.domain_name?.toLowerCase().includes(domainSearch.toLowerCase())
  );

  const handleUpdatePlan = async (userId: string, plan: string) => {
    if (!onAdminUpdateUserPlan) return;
    try { await onAdminUpdateUserPlan(userId, plan); setEditingUserId(null); refreshData(); } catch {}
  };

  const handleDeleteUser = async (id: string) => {
    if (!confirm('Permanently delete this user account and all their data?')) return;
    if (!onAdminDeleteUser) return;
    try { await onAdminDeleteUser(id); refreshData(); } catch {}
  };

  const handleResetPassword = async () => {
    if (!onAdminResetUserPassword || !resetPassUserId || resetPassValue.length < 6) {
      alert('Password must be at least 6 characters');
      return;
    }
    try {
      await onAdminResetUserPassword(resetPassUserId, resetPassValue);
      setResetPassUserId(null);
      setResetPassValue('');
    } catch (e: any) {
      alert(e.message || 'Reset failed');
    }
  };

  const handleMailboxLogin = async (id: string) => {
    if (!onAdminMailboxLogin) return;
    try { await onAdminMailboxLogin(id); } catch (e: any) { alert(e.message || 'Login failed'); }
  };

  const handleShowDomainDns = async (domainId: string) => {
    if (!onAdminDomainDns) return;
    try {
      const data = await onAdminDomainDns(domainId);
      setDomainDnsPanel(data);
      setActiveTab('domains');
    } catch (e: any) {
      alert(e.message || 'DNS fetch failed');
    }
  };

  const handleCreateGodKey = async () => {
    if (!onAdminCreateApiKey) return;
    setGodKeyLoading(true);
    try {
      const res = await onAdminCreateApiKey(godKeyName.trim() || 'ShopayMail God Key');
      setFreshGodKey(res.key || null);
      setShowFreshKey(true);
      const keys = onAdminListApiKeys ? await onAdminListApiKeys() : [];
      setGodKeys(Array.isArray(keys) ? keys : []);
    } catch (e: any) {
      alert(e.message || 'Failed to create key');
    } finally {
      setGodKeyLoading(false);
    }
  };

  const handleRevokeGodKey = async (id: string) => {
    if (!onAdminRevokeApiKey) return;
    if (!confirm('Revoke this unlimited admin key? Tools using it will stop working.')) return;
    try {
      await onAdminRevokeApiKey(id);
      setGodKeys((prev) => prev.filter((k) => k.id !== id));
      if (freshGodKey) setFreshGodKey(null);
    } catch (e: any) {
      alert(e.message || 'Revoke failed');
    }
  };

  const copyGodKey = async () => {
    if (!freshGodKey) return;
    try {
      await navigator.clipboard.writeText(freshGodKey);
    } catch {
      /* ignore */
    }
  };

  const handleCreateUser = async () => {
    if (!onAdminCreateUser || !newUserEmail || !newUserPass) return;
    setCreateLoading(true);
    try {
      await onAdminCreateUser(newUserEmail, newUserPass, newUserPlan);
      setShowCreateUser(false); setNewUserEmail(''); setNewUserPass(''); setNewUserPlan('free');
      refreshData();
    } catch (e: any) { alert(e.message || 'Failed to create user'); }
    finally { setCreateLoading(false); }
  };

  const handleSaveSettings = async () => {
    if (!onSaveSettings) return;
    setSettingsSaving(true);
    try {
      await onSaveSettings(settings);
      refreshData();
    } catch (e: any) {
      alert(e.message || 'Failed to save settings');
    } finally {
      setSettingsSaving(false);
    }
  };

  const handleApiFetch = async () => {
    if (!onApiFetch || !fetchAddress.trim()) return;
    setFetchLoading(true);
    setFetchResult(null);
    try {
      const res = await onApiFetch({
        address: fetchAddress.trim(),
        provider: fetchProvider,
      });
      setFetchResult(res);
    } catch (e: any) {
      setFetchResult({ error: e.message || 'Fetch failed' });
    } finally {
      setFetchLoading(false);
    }
  };

  const runDnsVerify = async (domainName: string) => {
    if (!onProbeDnsVerify || !domainName.trim()) return;
    setProbeLoading(true);
    setDnsResult(null);
    setProbeResult({ action: 'dns-verify', loading: true, domain: domainName });
    try {
      const res = await onProbeDnsVerify(domainName.trim());
      setDnsResult(res);
      setProbeResult({ action: 'dns-verify', ok: true, data: res });
    } catch (e: any) {
      setProbeResult({ action: 'dns-verify', ok: false, error: e.message, domain: domainName });
    } finally {
      setProbeLoading(false);
    }
  };

  const runProbe = async (label: string, fn: () => Promise<any>) => {
    setProbeLoading(true);
    setProbeResult({ action: label, loading: true });
    try {
      const res = await fn();
      setProbeResult({ action: label, ok: true, data: res });
    } catch (e: any) {
      setProbeResult({ action: label, ok: false, error: e.message });
    } finally {
      setProbeLoading(false);
    }
  };

  const formatBytes = (bytes: number) => {
    if (bytes === 0) return '0 B';
    const k = 1024, sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
  };

  const formatTime = (ts: string) => {
    try { return new Date(ts).toLocaleString(); } catch { return ts; }
  };

  // ── LOADING ──
  if (!initialized && loading) {
    return (
      <div className="admin-loading-state">
        <Loader className="animate-spin" size={20} /> Loading admin data…
      </div>
    );
  }

  if (errorMsg && !initialized) {
    return (
      <div className="admin-error-state">
        <AlertTriangle size={20} />
        {errorMsg}
        <button type="button" className="btn btn-secondary" onClick={refreshData}>
          Retry
        </button>
      </div>
    );
  }

  // ── SIDEBAR TABS ──
  const TABS: { key: TabKey; icon: React.ReactNode; label: string; count?: number }[] = [
    { key: 'overview',  icon: <BarChart3 size={17} />, label: 'Overview' },
    { key: 'logs',      icon: <Scroll size={17} />,    label: 'Audit Logs',  count: logs.length },
    { key: 'users',     icon: <Users size={17} />,     label: 'Users',       count: users.length },
    { key: 'domains',   icon: <Globe size={17} />,     label: 'Domains',     count: domains.length },
    { key: 'mailboxes', icon: <Mail size={17} />,      label: 'Mailboxes',   count: stats.mailboxes || mailboxTotal },
    { key: 'godkey',    icon: <Sparkles size={17} />,  label: 'God Key',     count: godKeys.length },
    { key: 'settings',  icon: <Database size={17} />, label: 'Settings' },
    { key: 'fetcher',   icon: <Zap size={17} />,      label: 'API Fetcher' },
  ];

  return (
    <div className="admin-layout">

      <aside className="admin-nav panel-3d">
        <div className="admin-nav-badge">
          <Crown size={14} />
          <span>Session active</span>
        </div>

        {TABS.map(tab => (
          <button
            key={tab.key}
            type="button"
            className={`admin-nav-item ${activeTab === tab.key ? 'active' : ''}`}
            onClick={() => setActiveTab(tab.key)}
          >
            <span className="admin-nav-label">
              {tab.icon} {tab.label}
            </span>
            {tab.count !== undefined && (
              <span className="admin-nav-count">{tab.count}</span>
            )}
          </button>
        ))}

        <div className="admin-nav-spacer" />

        <button type="button" className="admin-nav-refresh" onClick={refreshData} disabled={loading}>
          {loading ? <Loader className="animate-spin" size={14} /> : <RefreshCw size={14} />}
          Refresh Data
        </button>
      </aside>

      <div className="admin-main">

        {/* ═══ OVERVIEW TAB ═══ */}
        {activeTab === 'overview' && (
          <>
            <div className="admin-section-head">
              <div>
                <h3 className="admin-section-title">Server Overview</h3>
                <p className="admin-section-desc">Live stats &amp; system health</p>
              </div>
              <div className={`admin-online-badge ${serverOnline === false ? 'offline' : ''}`}>
                <span className={`admin-online-dot ${serverOnline === false ? 'offline' : ''}`} />
                {serverOnline === false ? 'API Unreachable' : serverOnline === true ? 'Server Online' : 'Checking…'}
              </div>
            </div>

            <div className="admin-stats-grid">
              {[
                { icon: <Users size={22} />, val: stats.users, label: 'Registered Users', tone: 'violet' },
                { icon: <Globe size={22} />, val: stats.domains, label: 'Custom Domains', tone: 'cyan' },
                { icon: <Mail size={22} />, val: stats.mailboxes, label: 'Active Mailboxes', tone: 'pink' },
                { icon: <Activity size={22} />, val: stats.emails ?? '—', label: 'Total Emails', tone: 'orange' },
                { icon: <HardDrive size={22} />, val: formatBytes(stats.db_size_bytes), label: 'Database Size', tone: 'lime' },
              ].map((card, i) => (
                <div key={i} className={`admin-stat-card panel-3d panel-3d-hover ${card.tone}`}>
                  <div className="admin-stat-icon-wrap">{card.icon}</div>
                  <div>
                    <div className="admin-stat-val">{card.val}</div>
                    <div className="admin-stat-lbl">{card.label}</div>
                  </div>
                </div>
              ))}
            </div>

            <div className="admin-card panel-3d">
              <div className="admin-card-head">
                <h4><Zap size={15} /> Recent Activity</h4>
                <button type="button" className="admin-link-btn" onClick={() => setActiveTab('logs')}>
                  View all <ChevronRight size={13} />
                </button>
              </div>
              {logs.slice(0, 6).map((log, i) => (
                <div key={i} className="admin-log-row">
                  <span className={`admin-log-tag ${log.action?.includes('ERROR') ? 'err' : ''}`}>{log.action}</span>
                  <span className="admin-log-detail">{log.details}</span>
                  <span className="admin-log-time">{new Date(log.created_at).toLocaleTimeString()}</span>
                </div>
              ))}
            </div>
          </>
        )}

        {/* ═══ LOGS TAB ═══ */}
        {activeTab === 'logs' && (
          <div className="admin-tab-panel">
            <div className="admin-tab-head">
              <h3><Scroll size={16} style={{ color: '#a78bfa' }} /> Audit Logs</h3>
              <span className="admin-tab-meta">{logs.length} entries</span>
            </div>
            <SearchInput value={logSearch} onChange={setLogSearch} placeholder="Search actions or details..." />
            <div className="admin-table-wrap panel-3d">
              <table className="admin-table">
                <thead>
                  <tr>
                    {['Time', 'Action', 'User', 'Details'].map(h => (
                      <th key={h}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {logs.filter(l =>
                    !logSearch || l.action?.toLowerCase().includes(logSearch.toLowerCase()) || l.details?.toLowerCase().includes(logSearch.toLowerCase())
                  ).map((log, i) => (
                    <tr key={i}>
                      <td><code style={{ fontSize: '0.78rem', color: '#6b7280' }}>{new Date(log.created_at).toLocaleTimeString()}</code></td>
                      <td><span className={`admin-log-tag ${log.action?.includes('ERROR') ? 'err' : ''}`}>{log.action}</span></td>
                      <td><code style={{ fontSize: '0.78rem', color: '#7c3aed' }}>{log.user_id?.substring(0, 8) || 'system'}</code></td>
                      <td style={{ maxWidth: '300px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: '#9ca3af' }}>{log.details}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {activeTab === 'users' && (
          <div className="admin-tab-panel">
            <div className="admin-tab-head">
              <h3><Users size={16} style={{ color: '#c084fc' }} /> User Management</h3>
              {onAdminCreateUser && (
                <button type="button" onClick={() => setShowCreateUser(true)} className="btn btn-primary">
                  <UserPlus size={14} /> Create User
                </button>
              )}
            </div>

            {showCreateUser && (
              <div className="admin-form-panel panel-3d">
                <h4><UserPlus size={15} /> New User Account</h4>
                <div className="admin-form-grid">
                  <input className="admin-input" placeholder="Email address" value={newUserEmail} onChange={e => setNewUserEmail(e.target.value)} />
                  <input className="admin-input" type="password" placeholder="Password" value={newUserPass} onChange={e => setNewUserPass(e.target.value)} />
                  <select className="admin-select" value={newUserPlan} onChange={e => setNewUserPlan(e.target.value)}>
                    <option value="free">Free</option>
                    <option value="paid">Paid</option>
                    <option value="admin">Admin</option>
                  </select>
                </div>
                <div style={{ display: 'flex', gap: '10px' }}>
                  <button type="button" onClick={handleCreateUser} disabled={createLoading || !newUserEmail || !newUserPass} className="btn btn-glow">
                    {createLoading ? <Loader className="animate-spin" size={14} /> : 'Create Account'}
                  </button>
                  <button type="button" onClick={() => setShowCreateUser(false)} className="btn btn-secondary">Cancel</button>
                </div>
              </div>
            )}

            <SearchInput value={userSearch} onChange={setUserSearch} placeholder="Search by email or ID..." />
            {onAdminBulkDeleteUsers && selectedUserIds.length > 0 && (
              <div className="admin-bulk-bar">
                <span>{selectedUserIds.length} selected</span>
                <button type="button" className="admin-delete-btn" onClick={handleBulkDeleteUsers}>
                  <Trash2 size={12} /> Bulk delete
                </button>
              </div>
            )}
            <div className="admin-table-wrap panel-3d">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th style={{ width: 36 }}>
                      <input
                        type="checkbox"
                        checked={filteredUsers.length > 0 && selectedUserIds.length === filteredUsers.length}
                        onChange={() => toggleSelectAll(filteredUsers.map(u => u.id), selectedUserIds, setSelectedUserIds)}
                      />
                    </th>
                    {['User ID', 'Email', 'Plan', 'IP / Location', 'Mailboxes', 'Joined', 'Actions'].map(h => (
                      <th key={h}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {filteredUsers.map(u => (
                    <tr key={u.id}>
                      <td>
                        <input
                          type="checkbox"
                          checked={selectedUserIds.includes(u.id)}
                          onChange={() => toggleSelect(selectedUserIds, setSelectedUserIds, u.id)}
                        />
                      </td>
                      <td><code style={{ fontSize: '0.78rem', color: '#7c3aed' }}>{u.id?.substring(0, 10)}…</code></td>
                      <td style={{ fontWeight: 600, color: '#e2e8f0' }}>{u.email}</td>
                      <td>
                        {editingUserId === u.id ? (
                          <div className="admin-inline-edit">
                            <select className="admin-select" defaultValue={u.plan} onChange={e => handleUpdatePlan(u.id, e.target.value)} style={{ height: '30px', fontSize: '0.82rem' }}>
                              <option value="free">Free</option>
                              <option value="paid">Paid</option>
                              <option value="admin">Admin</option>
                            </select>
                            <button type="button" className="admin-icon-btn danger" onClick={() => setEditingUserId(null)}>✕</button>
                          </div>
                        ) : (
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <PlanBadge plan={u.plan} />
                            {onAdminUpdateUserPlan && (
                              <button type="button" className="admin-icon-btn" onClick={() => setEditingUserId(u.id)} title="Change plan">✎</button>
                            )}
                          </div>
                        )}
                      </td>
                      <td style={{ fontSize: '0.78rem', color: '#9ca3af', maxWidth: 180 }}>
                        <div>{u.register_ip || '—'}</div>
                        <div style={{ color: '#6b7280' }}>
                          {[u.register_city, u.register_region, u.register_country].filter(Boolean).join(', ') || '—'}
                        </div>
                      </td>
                      <td style={{ fontSize: '0.82rem', color: '#c084fc', fontWeight: 600 }}>
                        {u.mailboxes_created ?? 0}
                        <span style={{ color: '#6b7280', fontWeight: 400 }}> / {u.mailboxes_active ?? 0} active</span>
                      </td>
                      <td style={{ fontSize: '0.78rem', color: '#4b5563' }}>{u.created_at ? formatTime(u.created_at) : '—'}</td>
                      <td style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        {onAdminResetUserPassword && (
                          <button type="button" className="btn btn-secondary" style={{ fontSize: '0.72rem', padding: '4px 8px' }} onClick={() => { setResetPassUserId(u.id); setResetPassValue(''); }}>
                            Reset pass
                          </button>
                        )}
                        {onAdminDeleteUser && (
                          <button type="button" className="admin-delete-btn" onClick={() => handleDeleteUser(u.id)}>
                            <Trash2 size={12} /> Delete
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {resetPassUserId && (
              <div className="admin-form-panel panel-3d" style={{ marginTop: 16 }}>
                <h4><Key size={15} /> Reset password</h4>
                <div className="admin-form-grid">
                  <input className="admin-input" type="password" placeholder="New password (min 6)" value={resetPassValue} onChange={e => setResetPassValue(e.target.value)} />
                </div>
                <div style={{ display: 'flex', gap: 10 }}>
                  <button type="button" className="btn btn-primary" onClick={handleResetPassword}>Save password</button>
                  <button type="button" className="btn btn-secondary" onClick={() => setResetPassUserId(null)}>Cancel</button>
                </div>
              </div>
            )}
          </div>
        )}

        {activeTab === 'domains' && (
          <div className="admin-tab-panel">
            <div className="admin-tab-head">
              <h3><Globe size={16} style={{ color: '#22d3ee' }} /> Domain Management</h3>
              <span className="admin-tab-meta">{domains.length} domains</span>
            </div>

            {onAdminCreateDomain && (
              <div className="admin-form-panel panel-3d">
                <h4><Globe size={15} /> Add domain</h4>
                <div className="admin-form-grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
                  <input className="admin-input" placeholder="example.com" value={newDomainName} onChange={(e) => setNewDomainName(e.target.value)} />
                  <input className="admin-input" placeholder="Owner user ID (optional)" value={newDomainOwner} onChange={(e) => setNewDomainOwner(e.target.value)} />
                </div>
                <div style={{ display: 'flex', gap: '16px', flexWrap: 'wrap' }}>
                  <label className="admin-checkbox-label">
                    <input type="checkbox" checked={newDomainVerified} onChange={(e) => setNewDomainVerified(e.target.checked)} />
                    Mark verified (skip DNS)
                  </label>
                  <label className="admin-checkbox-label">
                    <input type="checkbox" checked={newDomainPublic} onChange={(e) => setNewDomainPublic(e.target.checked)} />
                    Public domain
                  </label>
                </div>
                <button type="button" className="btn btn-primary" disabled={domainAdding || !newDomainName.trim()} onClick={handleAddDomain}>
                  {domainAdding ? <Loader className="animate-spin" size={14} /> : 'Add domain'}
                </button>
              </div>
            )}

            <SearchInput value={domainSearch} onChange={setDomainSearch} placeholder="Search domains..." />
            {onAdminBulkDeleteDomains && selectedDomainIds.length > 0 && (
              <div className="admin-bulk-bar">
                <span>{selectedDomainIds.length} selected</span>
                <button type="button" className="admin-delete-btn" onClick={handleBulkDeleteDomains}>
                  <Trash2 size={12} /> Bulk delete
                </button>
              </div>
            )}
            <div className="admin-table-wrap panel-3d">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th style={{ width: 36 }}>
                      <input
                        type="checkbox"
                        checked={filteredDomains.length > 0 && selectedDomainIds.length === filteredDomains.length}
                        onChange={() => toggleSelectAll(filteredDomains.map(d => d.id), selectedDomainIds, setSelectedDomainIds)}
                      />
                    </th>
                    {['Domain', 'Owner ID', 'Status', 'Added', 'Actions'].map(h => (
                      <th key={h}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {filteredDomains.map(d => (
                    <tr key={d.id}>
                      <td>
                        <input
                          type="checkbox"
                          checked={selectedDomainIds.includes(d.id)}
                          onChange={() => toggleSelect(selectedDomainIds, setSelectedDomainIds, d.id)}
                        />
                      </td>
                      <td style={{ fontWeight: 700, color: '#e2e8f0' }}>{d.domain_name}</td>
                      <td><code style={{ fontSize: '0.78rem', color: '#7c3aed' }}>{d.owner_id?.substring(0, 10)}…</code></td>
                      <td>
                        {d.is_verified
                          ? <span className="admin-status-verified"><CheckCircle size={13} /> Verified</span>
                          : <span className="admin-status-pending"><Clock size={13} /> Pending</span>
                        }
                      </td>
                      <td style={{ fontSize: '0.78rem', color: '#4b5563' }}>{d.created_at ? formatTime(d.created_at) : '—'}</td>
                      <td>
                        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                          {onProbeDnsVerify && (
                            <button
                              type="button"
                              className="btn btn-secondary"
                              style={{ fontSize: '0.75rem', padding: '5px 8px', height: 'auto' }}
                              disabled={probeLoading}
                              onClick={() => runDnsVerify(d.domain_name)}
                            >
                              Check DNS
                            </button>
                          )}
                          {onAdminDomainDns && (
                            <button
                              type="button"
                              className="btn btn-secondary"
                              style={{ fontSize: '0.75rem', padding: '5px 8px', height: 'auto' }}
                              onClick={() => handleShowDomainDns(d.id)}
                            >
                              Records
                            </button>
                          )}
                          <button type="button" className="admin-delete-btn" onClick={() => handleDeleteDomain(d.id)}>
                            <Trash2 size={12} /> Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {dnsResult && activeTab === 'domains' && (
              <div className="admin-dns-result panel-3d" style={{ padding: '16px', borderRadius: '12px' }}>
                <div className="admin-tab-head">
                  <h3 style={{ fontSize: '0.95rem' }}>DNS — {dnsResult.domain}</h3>
                  <span className={dnsResult.txt_token_found ? 'admin-status-verified' : 'admin-status-pending'}>
                    {dnsResult.txt_token_found ? <><CheckCircle size={13} /> TXT OK</> : <><Clock size={13} /> TXT missing</>}
                  </span>
                </div>
                {dnsResult.expected_txt_token && (
                  <p style={{ fontSize: '0.82rem', color: '#9ca3af', marginBottom: '8px' }}>
                    Expected: <code style={{ color: '#c084fc' }}>{dnsResult.expected_txt_token}</code>
                  </p>
                )}
                <pre className="admin-code-block">{JSON.stringify(dnsResult, null, 2)}</pre>
              </div>
            )}
            {domainDnsPanel && activeTab === 'domains' && (
              <div className="admin-dns-result panel-3d" style={{ padding: '16px', borderRadius: '12px', marginTop: 12 }}>
                <div className="admin-tab-head">
                  <h3 style={{ fontSize: '0.95rem' }}>DNS records — {domainDnsPanel.domain}</h3>
                  <button type="button" className="btn btn-secondary" style={{ fontSize: '0.75rem' }} onClick={() => setDomainDnsPanel(null)}>Close</button>
                </div>
                <div className="admin-table-wrap" style={{ marginTop: 8 }}>
                  <table className="admin-table">
                    <thead>
                      <tr>{['Type', 'Host', 'Value', 'Note'].map(h => <th key={h}>{h}</th>)}</tr>
                    </thead>
                    <tbody>
                      {(domainDnsPanel.records || []).map((r: any, i: number) => (
                        <tr key={i}>
                          <td><code>{r.type}</code></td>
                          <td style={{ fontSize: '0.8rem' }}>{r.host}</td>
                          <td style={{ fontSize: '0.78rem', color: '#c084fc', wordBreak: 'break-all' }}>{r.value}</td>
                          <td style={{ fontSize: '0.75rem', color: '#9ca3af' }}>{r.note}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {domainDnsPanel.live && (
                  <pre className="admin-code-block" style={{ marginTop: 12 }}>{JSON.stringify(domainDnsPanel.live, null, 2)}</pre>
                )}
              </div>
            )}
          </div>
        )}

        {activeTab === 'mailboxes' && (
          <div className="admin-tab-panel">
            <div className="admin-tab-head">
              <h3><Mail size={16} style={{ color: '#f472b6' }} /> Mailbox Management</h3>
              <span className="admin-tab-meta">
                {mailboxLoading ? 'Loading…' : `${mailboxTotal} total · page ${mailboxPage}/${mailboxPages}`}
              </span>
            </div>
            <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', marginBottom: '12px' }}>
              <select className="admin-select" value={mailboxTypeFilter} onChange={(e) => setMailboxTypeFilter(e.target.value as 'all' | 'public' | 'private')} style={{ height: '38px' }}>
                <option value="all">All types</option>
                <option value="public">Public only</option>
                <option value="private">Private only</option>
              </select>
              {onAdminClearMailboxExpiry && (
                <button type="button" className="btn btn-secondary" onClick={handleClearExpiry}>
                  Clear all expiry dates
                </button>
              )}
              {onAdminDeleteEmptyMailboxes && (
                <button
                  type="button"
                  className="admin-delete-btn"
                  onClick={handleDeleteEmptyMailboxes}
                  disabled={emptyMailboxCount === 0}
                  title="Delete mailboxes with zero emails"
                >
                  <Trash2 size={12} /> Delete 0-mail ({emptyMailboxCount})
                </button>
              )}
            </div>
            <SearchInput value={mailboxSearch} onChange={setMailboxSearch} placeholder="Search email address..." />
            {onAdminBulkDeleteMailboxes && selectedMailboxIds.length > 0 && (
              <div className="admin-bulk-bar">
                <span>{selectedMailboxIds.length} selected</span>
                <button type="button" className="admin-delete-btn" onClick={handleBulkDeleteMailboxes}>
                  <Trash2 size={12} /> Bulk delete
                </button>
              </div>
            )}
            <div className="admin-table-wrap panel-3d">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th style={{ width: 36 }}>
                      <input
                        type="checkbox"
                        checked={filteredMailboxes.length > 0 && selectedMailboxIds.length === filteredMailboxes.length}
                        onChange={() => toggleSelectAll(filteredMailboxes.map(m => m.id), selectedMailboxIds, setSelectedMailboxIds)}
                      />
                    </th>
                    {['Email Address', 'Type', 'Emails', 'Owner', 'Active', 'Actions'].map(h => (
                      <th key={h}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {mailboxLoading ? (
                    <tr><td colSpan={7} style={{ textAlign: 'center', padding: 24 }}><Loader className="animate-spin" size={18} /> Loading page…</td></tr>
                  ) : filteredMailboxes.length === 0 ? (
                    <tr><td colSpan={7} style={{ textAlign: 'center', padding: 24, color: '#9ca3af' }}>No mailboxes on this page</td></tr>
                  ) : filteredMailboxes.map(m => (
                    <tr key={m.id}>
                      <td>
                        <input
                          type="checkbox"
                          checked={selectedMailboxIds.includes(m.id)}
                          onChange={() => toggleSelect(selectedMailboxIds, setSelectedMailboxIds, m.id)}
                        />
                      </td>
                      <td style={{ fontWeight: 600, color: '#e2e8f0' }}>{m.email_address}</td>
                      <td>
                        {m.owner_id
                          ? <span className="admin-type-private">Private</span>
                          : <span className="admin-type-public">Public</span>
                        }
                      </td>
                      <td style={{ fontSize: '0.82rem', color: '#9ca3af' }}>{m.email_count ?? 0}</td>
                      <td><code style={{ fontSize: '0.78rem', color: '#7c3aed' }}>{m.owner_id ? m.owner_id.substring(0, 8) + '…' : 'anon'}</code></td>
                      <td>
                        {m.is_active
                          ? <CheckCircle size={15} style={{ color: '#4ade80' }} />
                          : <XCircle size={15} style={{ color: '#ef4444' }} />
                        }
                      </td>
                      <td style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        {onAdminMailboxLogin && (
                          <button type="button" className="btn btn-primary" style={{ fontSize: '0.72rem', padding: '4px 8px' }} onClick={() => handleMailboxLogin(m.id)}>
                            Login
                          </button>
                        )}
                        <button type="button" className="admin-delete-btn" onClick={() => handleDeleteMailbox(m.id)}>
                          <Trash2 size={12} /> Delete
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 12, marginTop: 14 }}>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={mailboxPage <= 1 || mailboxLoading}
                onClick={() => loadMailboxesPage(mailboxPage - 1)}
              >
                <ChevronLeft size={14} /> Prev
              </button>
              <span style={{ color: '#9ca3af', fontSize: '0.85rem' }}>Page {mailboxPage} / {mailboxPages}</span>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={mailboxPage >= mailboxPages || mailboxLoading}
                onClick={() => loadMailboxesPage(mailboxPage + 1)}
              >
                Next <ChevronRight size={14} />
              </button>
            </div>
          </div>
        )}

        {activeTab === 'godkey' && (
          <div className="admin-tab-panel">
            <div className="admin-godkey-hero panel-3d">
              <div className="admin-godkey-glow" />
              <div className="admin-godkey-badge">
                <Sparkles size={14} /> UNLIMITED
              </div>
              <h2>Admin God Key</h2>
              <p>
                Zero rate limits. No inbox cap. No IP throttle. One key to rule your automation —
                create mailboxes as fast as you need.
              </p>
              <div className="admin-godkey-perks">
                <span>∞ mailboxes</span>
                <span>No 10/min create limit</span>
                <span>No 30/min IP limit</span>
                <span>Full API access</span>
              </div>
            </div>

            {onAdminCreateApiKey && (
              <div className="admin-form-panel panel-3d admin-godkey-create">
                <h4><Key size={15} /> Mint new God Key</h4>
                <div className="admin-form-grid" style={{ gridTemplateColumns: '1fr auto' }}>
                  <input
                    className="admin-input"
                    value={godKeyName}
                    onChange={(e) => setGodKeyName(e.target.value)}
                    placeholder="Key name"
                  />
                  <button
                    type="button"
                    className="btn btn-glow admin-godkey-mint"
                    disabled={godKeyLoading}
                    onClick={handleCreateGodKey}
                  >
                    {godKeyLoading ? <Loader className="animate-spin" size={16} /> : <><Sparkles size={16} /> Generate</>}
                  </button>
                </div>
              </div>
            )}

            {freshGodKey && (
              <div className="admin-godkey-reveal panel-3d">
                <div className="admin-tab-head">
                  <h3 style={{ fontSize: '0.95rem' }}>Copy now — shown once</h3>
                  <button type="button" className="admin-icon-btn" onClick={() => setShowFreshKey((v) => !v)} title="Toggle visibility">
                    {showFreshKey ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
                <code className="admin-godkey-raw">
                  {showFreshKey ? freshGodKey : 'sm-••••••••••••••••••••••••••••••••'}
                </code>
                <div style={{ display: 'flex', gap: 10, marginTop: 12 }}>
                  <button type="button" className="btn btn-primary" onClick={copyGodKey}>
                    <Copy size={14} /> Copy key
                  </button>
                  <button type="button" className="btn btn-secondary" onClick={() => setFreshGodKey(null)}>
                    Done
                  </button>
                </div>
              </div>
            )}

            <div className="admin-table-wrap panel-3d" style={{ marginTop: 16 }}>
              <table className="admin-table">
                <thead>
                  <tr>
                    {['Name', 'Preview', 'Usage', 'Last used', 'Created', 'Actions'].map((h) => (
                      <th key={h}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {godKeys.length === 0 && (
                    <tr>
                      <td colSpan={6} style={{ textAlign: 'center', color: '#6b7280', padding: 28 }}>
                        No God Keys yet — mint one above.
                      </td>
                    </tr>
                  )}
                  {godKeys.map((k) => (
                    <tr key={k.id}>
                      <td style={{ fontWeight: 700, color: '#e9d5ff' }}>
                        <span className="admin-godkey-name"><Sparkles size={12} /> {k.name}</span>
                      </td>
                      <td><code style={{ color: '#c084fc' }}>{k.key_preview}</code></td>
                      <td style={{ color: '#a78bfa' }}>{k.usage_counter ?? 0}</td>
                      <td style={{ fontSize: '0.78rem', color: '#6b7280' }}>
                        {k.last_used_at ? formatTime(k.last_used_at) : 'Never'}
                      </td>
                      <td style={{ fontSize: '0.78rem', color: '#4b5563' }}>
                        {k.created_at ? formatTime(k.created_at) : '—'}
                      </td>
                      <td>
                        {onAdminRevokeApiKey && (
                          <button type="button" className="admin-delete-btn" onClick={() => handleRevokeGodKey(k.id)}>
                            <Trash2 size={12} /> Revoke
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {activeTab === 'settings' && onFetchSettings && (
          <div className="admin-settings-panel panel-3d" style={{ padding: '24px', borderRadius: '16px' }}>
            <div className="admin-tab-head">
              <h3><Database size={16} style={{ color: '#a78bfa' }} /> Server settings</h3>
            </div>
            <label className="admin-field-label">
              Public API base URL (shown in docs)
              <input
                className="admin-input"
                style={{ height: '42px' }}
                value={settings.public_base_url}
                onChange={(e) => setSettings({ ...settings, public_base_url: e.target.value })}
                placeholder="https://api.shopay.lol"
              />
            </label>
            <label className="admin-field-label">
              Platform MX host (customer MX points here)
              <input
                className="admin-input"
                style={{ height: '42px' }}
                value={settings.mx_host}
                onChange={(e) => setSettings({ ...settings, mx_host: e.target.value })}
                placeholder="mx.shopay.lol"
              />
            </label>
            <label className="admin-field-label">
              VPS public IP (A record for MX host)
              <input
                className="admin-input"
                style={{ height: '42px' }}
                value={settings.server_ip}
                onChange={(e) => setSettings({ ...settings, server_ip: e.target.value })}
                placeholder="1.2.3.4"
              />
            </label>
            <label className="admin-field-label">
              Platform tag (DNS page badge)
              <input
                className="admin-input"
                style={{ height: '42px' }}
                value={settings.platform_name}
                onChange={(e) => setSettings({ ...settings, platform_name: e.target.value })}
                placeholder="SHOPAYMAIL"
              />
            </label>
            <label className="admin-checkbox-label">
              <input
                type="checkbox"
                checked={settings.rate_limit_enabled}
                onChange={(e) => setSettings({ ...settings, rate_limit_enabled: e.target.checked })}
              />
              Enable API rate limits
            </label>
            <button
              type="button"
              className="btn btn-primary nav-admin-btn"
              onClick={handleSaveSettings}
              disabled={settingsSaving}
              style={{ width: 'fit-content' }}
            >
              {settingsSaving ? <Loader className="animate-spin" size={16} /> : 'Save settings'}
            </button>
          </div>
        )}

        {activeTab === 'fetcher' && (
          <div className="admin-fetcher-panel panel-3d" style={{ padding: '24px', borderRadius: '16px' }}>
            <div className="admin-tab-head">
              <h3><Zap size={16} style={{ color: '#fbbf24' }} /> API tools &amp; fetchers</h3>
            </div>

            <div className="admin-probe-row">
              {onProbeDomains && (
                <button type="button" className="btn btn-secondary" disabled={probeLoading} onClick={() => runProbe('domains', onProbeDomains)}>
                  List domains
                </button>
              )}
              {onProbeMe && (
                <button type="button" className="btn btn-secondary" disabled={probeLoading} onClick={() => runProbe('me', onProbeMe)}>
                  GET /me
                </button>
              )}
              {onProbeRandomInbox && (
                <button type="button" className="btn btn-secondary" disabled={probeLoading} onClick={() => runProbe('random-inbox', () => onProbeRandomInbox(probeDomain || undefined))}>
                  Random inbox
                </button>
              )}
              {onProbeInboxes && (
                <button type="button" className="btn btn-secondary" disabled={probeLoading} onClick={() => runProbe('inboxes', onProbeInboxes)}>
                  List API inboxes
                </button>
              )}
            </div>

            <div className="admin-probe-inputs">
              <input className="admin-input" value={probeDomain} onChange={(e) => setProbeDomain(e.target.value)} placeholder="domain (optional)" />
              <input className="admin-input" value={probeUsername} onChange={(e) => setProbeUsername(e.target.value)} placeholder="username (optional)" />
              {onProbeCreateInbox && probeDomain && (
                <button type="button" className="btn btn-primary nav-admin-btn" disabled={probeLoading} onClick={() => runProbe('create-inbox', () => onProbeCreateInbox(probeDomain, probeUsername || undefined))}>
                  Create inbox
                </button>
              )}
            </div>

            <hr className="admin-divider" />

            <p style={{ color: '#6b7280', fontSize: '0.88rem', margin: 0 }}>DNS TXT verification (live lookup):</p>
            <div className="admin-probe-inputs">
              <input
                className="admin-input"
                style={{ minWidth: '220px' }}
                placeholder="example.com"
                value={dnsCheckDomain}
                onChange={(e) => setDnsCheckDomain(e.target.value)}
              />
              {onProbeDnsVerify && (
                <button
                  type="button"
                  className="btn btn-glow"
                  disabled={probeLoading || !dnsCheckDomain.trim()}
                  onClick={() => runDnsVerify(dnsCheckDomain)}
                >
                  Check TXT / MX / SPF
                </button>
              )}
            </div>

            <hr className="admin-divider" />

            <p style={{ color: '#6b7280', fontSize: '0.88rem', margin: 0 }}>Read mail + extract OTP / Discord link:</p>
            <input className="admin-input" style={{ maxWidth: '400px', height: '42px' }} value={fetchAddress} onChange={(e) => setFetchAddress(e.target.value)} placeholder="inbox@yourdomain.com" />
            <select className="admin-select" style={{ maxWidth: '200px' }} value={fetchProvider} onChange={(e) => setFetchProvider(e.target.value)}>
              <option value="any">any</option>
              <option value="otp">otp</option>
              <option value="discord">discord</option>
            </select>
            {onApiFetch && (
              <button type="button" className="btn btn-glow" onClick={handleApiFetch} disabled={fetchLoading} style={{ width: 'fit-content' }}>
                {fetchLoading ? <Loader className="animate-spin" size={16} /> : 'Fetch inbox mail'}
              </button>
            )}

            {probeResult && (
              <pre className="admin-code-block">{JSON.stringify(probeResult, null, 2)}</pre>
            )}
            {fetchResult && (
              <pre className="admin-code-block">{JSON.stringify(fetchResult, null, 2)}</pre>
            )}
          </div>
        )}
      </div>
    </div>
  );
};