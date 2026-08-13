import React, { createContext, useContext, useState, useEffect, useRef, useCallback } from 'react';
import { useRouter } from 'next/router';
import { getApiBase, getWsUrl, getPublicApiBase, formatApiNetworkError } from '../lib/api';

interface Toast {
  id: string;
  message: string;
  type: 'success' | 'error' | 'info';
}

interface MailServerContextType {
  token: string | null;
  userEmail: string | null;
  userPlan: string | null;
  setToken: (t: string | null) => void;
  setUserEmail: (e: string | null) => void;
  handleLogout: () => void;
  handleLoginSubmit: (email: string, pass: string) => Promise<void>;
  handleRegisterSubmit: (email: string, pass: string) => Promise<void>;

  activeMailbox: any;
  setActiveMailbox: (m: any) => void;
  publicDomains: string[];
  verifiedDomains: any[];
  myMailboxes: any[];
  createMailbox: (username: string, subdomain: string, domainSelected: string, pass: string) => Promise<void>;
  deleteMailbox: (id: string) => Promise<void>;
  resetMailboxPassword: (id: string, newPass: string) => Promise<void>;
  mailboxLogin: (email: string, pass: string) => Promise<void>;
  generateRandomMailbox: () => void;
  loadUserDomains: () => Promise<void>;
  loadUserMailboxes: () => Promise<void>;
  addDomain: (domainName: string, isPublic?: boolean) => Promise<void>;
  updateDomainVisibility: (id: string, isPublic: boolean) => Promise<void>;
  removeDomain: (id: string) => Promise<void>;
  verifyDns: (id: string) => Promise<any>;
  handleCreateBusinessMailbox: () => Promise<void>;

  emails: any[];
  setEmails: (emails: any[]) => void;
  activeEmail: any;
  setActiveEmail: (e: any) => void;
  selectEmail: (id: string) => Promise<void>;
  deleteEmail: () => Promise<void>;
  refreshEmailList: () => Promise<void>;
  refreshEmailListSilent: () => Promise<void>;

  apiKeys: any[];
  apiBaseUrl: string;
  mailMxHost: string;
  serverIp: string;
  platformName: string;
  generateApiKey: (name: string) => Promise<string | null>;
  revokeApiKey: (id: string) => Promise<void>;
  renameApiKey: (id: string, name: string) => Promise<void>;
  fetchApiKeyLogs: () => Promise<any[]>;
  adminFetchStats: () => Promise<any>;
  adminFetchLogs: () => Promise<any>;
  adminFetchUsers: () => Promise<any>;
  adminFetchDomains: () => Promise<any>;
  adminFetchMailboxes: (opts?: { page?: number; limit?: number; q?: string; type?: string }) => Promise<any>;
  adminFetchSettings: () => Promise<any>;
  adminSaveSettings: (data: Record<string, unknown>) => Promise<any>;
  loadPublicConfig: () => Promise<void>;
  adminApiFetch: (data: { address: string; api_key?: string; provider?: string }) => Promise<any>;
  adminProbeDomains: () => Promise<any>;
  adminProbeMe: () => Promise<any>;
  adminProbeRandomInbox: (domain?: string) => Promise<any>;
  adminProbeCreateInbox: (domain: string, username?: string) => Promise<any>;
  adminProbeInboxes: () => Promise<any>;
  adminProbeDnsVerify: (domain: string) => Promise<any>;
  adminCreateUser: (email: string, password: string, plan: string) => Promise<void>;
  adminUpdateUserPlan: (userId: string, plan: string) => Promise<void>;
  adminDeleteUser: (userId: string) => Promise<void>;
  adminResetUserPassword: (userId: string, password: string) => Promise<void>;
  adminMailboxLogin: (mboxId: string) => Promise<void>;
  adminDomainDns: (domainId: string) => Promise<any>;
  adminListApiKeys: () => Promise<any[]>;
  adminCreateApiKey: (name: string) => Promise<any>;
  adminRevokeApiKey: (keyId: string) => Promise<void>;
  adminDeleteDomain: (domainId: string) => Promise<void>;
  adminCreateDomain: (data: { domain_name: string; owner_id?: string; is_public?: boolean; is_verified?: boolean }) => Promise<void>;
  adminDeleteMailbox: (mboxId: string) => Promise<void>;
  adminBulkDeleteMailboxes: (ids: string[]) => Promise<number>;
  adminBulkDeleteUsers: (ids: string[]) => Promise<number>;
  adminBulkDeleteDomains: (ids: string[]) => Promise<number>;
  adminClearMailboxExpiry: () => Promise<number>;
  adminDeleteEmptyMailboxes: () => Promise<number>;
  isAdmin: boolean;
  hydrated: boolean;

  toasts: Toast[];
  showToast: (msg: string, type?: 'success' | 'error' | 'info') => void;
  searchQuery: string;
  setSearchQuery: (q: string) => void;
  autoRefresh: boolean;
  setAutoRefresh: (b: boolean) => void;

  showMailboxModal: boolean;
  setShowMailboxModal: (b: boolean) => void;
  showComposeModal: boolean;
  setShowComposeModal: (b: boolean) => void;
  showHeadersModal: boolean;
  setShowHeadersModal: (b: boolean) => void;

  composeFrom: string;
  setComposeFrom: (s: string) => void;
  composeTo: string;
  setComposeTo: (s: string) => void;
  composeSubject: string;
  setComposeSubject: (s: string) => void;
  composeBody: string;
  setComposeBody: (s: string) => void;
  composeModeWarning: string;
  handleComposeSubmit: (e: React.FormEvent | React.MouseEvent) => Promise<void>;
  triggerOpenCompose: () => void;

  mboxPrefix: string;
  setMboxPrefix: (s: string) => void;
  mboxDomain: string;
  setMboxDomain: (s: string) => void;
  mboxPassword: string;
  setMboxPassword: (s: string) => void;

  activeDnsDomain: any;
  setActiveDnsDomain: (d: any) => void;
  mailboxPassword: string;
}

const MailServerContext = createContext<MailServerContextType | undefined>(undefined);

export const MailServerProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const router = useRouter();

  const [token, setTokenState] = useState<string | null>(null);
  const [userEmail, setUserEmailState] = useState<string | null>(null);
  const [userPlan, setUserPlan] = useState<string | null>(null);
  const [hydrated, setHydrated] = useState(false);

  const [activeMailbox, setActiveMailbox] = useState<any>(null);
  const [emails, setEmails] = useState<any[]>([]);
  const [activeEmail, setActiveEmail] = useState<any>(null);
  const [publicDomains, setPublicDomains] = useState<string[]>([]);
  const [verifiedDomains, setVerifiedDomains] = useState<any[]>([]);
  const [myMailboxes, setMyMailboxes] = useState<any[]>([]);
  const [apiKeys, setApiKeys] = useState<any[]>([]);
  const [apiBaseUrl, setApiBaseUrl] = useState(getPublicApiBase());
  const [mailMxHost, setMailMxHost] = useState('');
  const [serverIp, setServerIp] = useState('');
  const [platformName, setPlatformName] = useState('SHOPAYMAIL');
  const [activeDnsDomain, setActiveDnsDomain] = useState<any>(null);
  const [mailboxPassword, setMailboxPasswordState] = useState('');

  const mailboxPasswordRef = useRef('');

  const [toasts, setToasts] = useState<Toast[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [autoRefresh, setAutoRefresh] = useState(true);

  const [showMailboxModal, setShowMailboxModal] = useState(false);
  const [showComposeModal, setShowComposeModal] = useState(false);
  const [showHeadersModal, setShowHeadersModal] = useState(false);

  const [sendMode, setSendMode] = useState<'dry-run' | 'relay'>('dry-run');
  const [composeFrom, setComposeFrom] = useState('');
  const [composeTo, setComposeTo] = useState('');
  const [composeSubject, setComposeSubject] = useState('');
  const [composeBody, setComposeBody] = useState('');
  const [composeModeWarning, setComposeModeWarning] = useState('');

  const [mboxPrefix, setMboxPrefix] = useState('info');
  const [mboxDomain, setMboxDomain] = useState('');
  const [mboxPassword, setMboxPassword] = useState('');

  const wsRef = useRef<WebSocket | null>(null);
  const searchTimeoutRef = useRef<any>(null);

  // Hydrate from localStorage after mount (prevents SSR mismatch)
  useEffect(() => {
    const storedToken = localStorage.getItem('shopaymail_token');
    const storedEmail = localStorage.getItem('shopaymail_user_email');
    const storedPlan = localStorage.getItem('shopaymail_user_plan');
    if (storedToken) setTokenState(storedToken);
    if (storedEmail) setUserEmailState(storedEmail);
    if (storedPlan) setUserPlan(storedPlan);
    const storedMailbox = localStorage.getItem('shopaymail_active_mailbox');
    const storedDns = sessionStorage.getItem('shopaymail_dns_domain');
    if (storedMailbox) {
      try { setActiveMailbox(JSON.parse(storedMailbox)); } catch { /* ignore */ }
    }
    if (storedDns) {
      try { setActiveDnsDomain(JSON.parse(storedDns)); } catch { /* ignore */ }
    }
    const storedMboxPass = sessionStorage.getItem('shopaymail_mailbox_password');
    if (storedMboxPass) {
      setMailboxPasswordState(storedMboxPass);
      mailboxPasswordRef.current = storedMboxPass;
    }
    setHydrated(true);
  }, []);

  const persistMailboxPassword = useCallback((pass: string | null) => {
    const value = pass || '';
    setMailboxPasswordState(value);
    mailboxPasswordRef.current = value;
    if (value) sessionStorage.setItem('shopaymail_mailbox_password', value);
    else sessionStorage.removeItem('shopaymail_mailbox_password');
  }, []);

  const persistMailbox = useCallback((mailbox: any, password?: string | null) => {
    if (mailbox) {
      let prevAddr = '';
      try {
        prevAddr = JSON.parse(localStorage.getItem('shopaymail_active_mailbox') || 'null')?.email_address || '';
      } catch { /* ignore */ }
      const switched = Boolean(prevAddr && prevAddr !== mailbox.email_address);
      localStorage.setItem('shopaymail_active_mailbox', JSON.stringify(mailbox));
      setActiveMailbox(mailbox);
      if (password !== undefined) persistMailboxPassword(password);
      else if (switched) persistMailboxPassword(null);
      // same mailbox refresh → keep existing password
    } else {
      setActiveMailbox(null);
      localStorage.removeItem('shopaymail_active_mailbox');
      persistMailboxPassword(null);
    }
  }, [persistMailboxPassword]);

  const setActiveDnsDomainPersisted = useCallback((domain: any) => {
    setActiveDnsDomain(domain);
    if (domain) {
      sessionStorage.setItem('shopaymail_dns_domain', JSON.stringify(domain));
    } else {
      sessionStorage.removeItem('shopaymail_dns_domain');
    }
  }, []);

  const setToken = (t: string | null) => {
    setTokenState(t);
    if (t) localStorage.setItem('shopaymail_token', t);
    else localStorage.removeItem('shopaymail_token');
  };

  const setUserEmail = (e: string | null) => {
    setUserEmailState(e);
    if (e) localStorage.setItem('shopaymail_user_email', e);
    else localStorage.removeItem('shopaymail_user_email');
  };

  const setUserPlanStored = (plan: string | null) => {
    setUserPlan(plan);
    if (plan) localStorage.setItem('shopaymail_user_plan', plan);
    else localStorage.removeItem('shopaymail_user_plan');
  };

  const clearSession = useCallback(() => {
    setTokenState(null);
    setUserEmailState(null);
    setUserPlan(null);
    localStorage.removeItem('shopaymail_token');
    localStorage.removeItem('shopaymail_user_email');
    localStorage.removeItem('shopaymail_user_plan');
    persistMailbox(null);
    persistMailboxPassword(null);
    setEmails([]);
    setActiveEmail(null);
    if (wsRef.current) wsRef.current.close();
  }, [persistMailbox, persistMailboxPassword]);

  const isAdmin = userPlan === 'admin' || userEmail === 'admin@admin.com';

  const getActiveToken = useCallback(() => {
    if (token) return token;
    if (typeof window === 'undefined') return null;
    return localStorage.getItem('shopaymail_token');
  }, [token]);

  const saveReturnUrl = useCallback((path: string) => {
    if (typeof window === 'undefined') return;
    if (path && path !== '/login' && path !== '/register' && !path.startsWith('/login?')) {
      sessionStorage.setItem('shopaymail_return_url', path);
    }
  }, []);

  const consumeReturnUrl = useCallback((fallback: string) => {
    if (typeof window === 'undefined') return fallback;
    const saved = sessionStorage.getItem('shopaymail_return_url');
    sessionStorage.removeItem('shopaymail_return_url');
    if (saved && saved.startsWith('/') && !saved.startsWith('//')) return saved;
    return fallback;
  }, []);

  // Route guard — only runs after hydration to avoid false redirects
  useEffect(() => {
    if (!hydrated) return;
    const activeToken = getActiveToken();
    const isProPath = ['/en/domains', '/en/mailboxes', '/en/api', '/en/api-docs', '/en/admin', '/en/dns-verify'].includes(router.pathname);
    if (isProPath && !activeToken) {
      saveReturnUrl(router.asPath);
      showToast('Please log in to access this page.', 'info');
      router.push('/login');
      return;
    }
    if (activeToken) {
      if (router.pathname === '/en/domains' || router.pathname === '/en/dns-verify') loadUserDomains();
      if (router.pathname === '/en/mailboxes') loadUserMailboxes();
      if (router.pathname === '/en/api' || router.pathname === '/en/api-docs') loadApiKeys();
    }
  }, [router.pathname, router.asPath, token, hydrated, getActiveToken, saveReturnUrl]);

  useEffect(() => {
    loadPublicDomains();
    loadPublicConfig();
  }, []);

  // Already logged in → skip login/register pages
  useEffect(() => {
    if (!hydrated) return;
    const t = token || localStorage.getItem('shopaymail_token');
    if (!t) return;
    if (router.pathname === '/login' || router.pathname === '/register') {
      const plan = userPlan || localStorage.getItem('shopaymail_user_plan');
      const email = userEmail || localStorage.getItem('shopaymail_user_email');
      const adminLike = plan === 'admin' || email === 'admin@admin.com';
      router.replace(adminLike ? '/en/admin' : '/en');
    }
  }, [hydrated, token, userPlan, router.pathname]);

  useEffect(() => {
    if (!hydrated) return;
    if (token) loadUserProfile();
    // Don't wipe plan on first mount (token is null until hydrate finishes)
  }, [token, hydrated]);

  useEffect(() => {
    let interval: any = null;
    if (autoRefresh && activeMailbox && router.pathname === '/en') {
      // WS pushes NEW_EMAIL; keep a slow backup poll only
      interval = setInterval(() => { refreshEmailListSilent(); }, 45000);
    }
    return () => { if (interval) clearInterval(interval); };
  }, [autoRefresh, activeMailbox, router.pathname]);

  useEffect(() => {
    if (activeMailbox) connectWebSocket(activeMailbox.email_address);
    return () => { if (wsRef.current) wsRef.current.close(); };
  }, [activeMailbox, token, mailboxPassword]);

  useEffect(() => {
    if (activeMailbox && hydrated) {
      refreshEmailList();
    }
  }, [activeMailbox?.email_address, hydrated]);

  useEffect(() => {
    if (activeMailbox) {
      if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current);
      searchTimeoutRef.current = setTimeout(() => { refreshEmailListSilent(); }, 350);
    }
  }, [searchQuery]);

  const playBeep = () => {
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(587.33, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(880.00, ctx.currentTime + 0.1);
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.25);
    } catch (e) {}
  };

  const showToast = (message: string, type: 'success' | 'error' | 'info' = 'success') => {
    const id = Math.random().toString(36).substring(2, 9);
    setToasts((prev) => [...prev, { id, message, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4300);
  };

  const apiFetch = async (endpoint: string, method = 'GET', body: any = null, options: { silentAuth?: boolean } = {}) => {
    const headers: HeadersInit = { 'Content-Type': 'application/json' };
    const activeToken = token || localStorage.getItem('shopaymail_token');
    if (activeToken) headers['Authorization'] = `Bearer ${activeToken}`;

    const mboxPass = mailboxPasswordRef.current;
    if (mboxPass && (endpoint.startsWith('/emails') || endpoint.startsWith('/attachments'))) {
      headers['x-mailbox-password'] = mboxPass;
    }

    const config: RequestInit = { method, headers };
    if (body) config.body = JSON.stringify(body);

    const url = `${getApiBase()}${endpoint}`;
    try {
      const res = await fetch(url, config);
      let data: any = null;
      const text = await res.text();
      try {
        data = text ? JSON.parse(text) : {};
      } catch {
        const looksHtml = /^\s*</.test(text || '');
        if (looksHtml) {
          throw new Error(
            `Got HTML instead of JSON (${url}). Point the site to Python backend port 8000 (not Next.js on 3000).`,
          );
        }
        throw new Error(`Invalid JSON from API at ${url} (HTTP ${res.status})`);
      }
      if (!res.ok) {
        const isAccountEndpoint =
          endpoint.startsWith('/auth') ||
          endpoint.startsWith('/domains') ||
          // Mailbox *account* endpoints — but NOT the public mailbox login, whose
          // 401 (wrong/missing mailbox password) must never wipe the web session.
          (endpoint.startsWith('/mailboxes') &&
            !endpoint.startsWith('/mailboxes/login') &&
            !endpoint.includes('?email=')) ||
          endpoint.startsWith('/keys') ||
          endpoint.startsWith('/user');
        if (!options.silentAuth && (res.status === 401 || res.status === 403) && isAccountEndpoint && activeToken) {
          clearSession();
        }
        const detail = data?.error || data?.detail;
        const detailStr = typeof detail === 'string' ? detail : detail ? JSON.stringify(detail) : `HTTP ${res.status}`;
        throw new Error(detailStr);
      }
      return data;
    } catch (err: any) {
      if (!options.silentAuth) {
        showToast(formatApiNetworkError(err, getApiBase()), 'error');
      }
      throw err;
    }
  };

  const connectWebSocket = (email: string) => {
    if (wsRef.current) {
      try { wsRef.current.onclose = null; wsRef.current.close(); } catch { /* ignore */ }
    }
    let retries = 0;
    const maxRetries = 8;

    const open = () => {
      const ws = new WebSocket(getWsUrl(email, token, mailboxPasswordRef.current || null));
      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === 'NEW_EMAIL') {
            playBeep();
            showToast(`📬 New email from ${msg.email.from}`, 'info');
            refreshEmailListSilent();
          }
        } catch {
          /* ignore malformed WS payload */
        }
      };
      ws.onopen = () => { retries = 0; };
      ws.onerror = () => { /* non-fatal */ };
      ws.onclose = () => {
        if (wsRef.current !== ws) return;
        if (retries >= maxRetries) return;
        const delay = Math.min(30000, 1000 * Math.pow(2, retries));
        retries += 1;
        setTimeout(() => {
          if (activeMailbox?.email_address === email) open();
        }, delay);
      };
      wsRef.current = ws;
    };
    open();
  };

  const loadPublicDomains = async () => {
    try {
      const data = await apiFetch('/public/domains', 'GET', null, { silentAuth: true });
      setPublicDomains(data.domains || []);
      if (data.domains?.length > 0) setMboxDomain(data.domains[0]);
    } catch (e) {
      showToast('Could not load public domains — API may be unreachable.', 'error');
    }
  };

  const loadPublicConfig = async () => {
    try {
      const data = await apiFetch('/public/config', 'GET', null, { silentAuth: true });
      const mode = data.send_mode === 'relay' ? 'relay' : 'dry-run';
      setSendMode(mode);
      if (data.api_base_url) setApiBaseUrl(data.api_base_url);
      else if (data.public_base_url) setApiBaseUrl(`${data.public_base_url.replace(/\/$/, '')}/api/v1`);
      // Always apply (so DNS page updates after Admin → Settings save)
      setMailMxHost(String(data.mx_host || '').toLowerCase().replace(/\.$/, ''));
      setServerIp(String(data.server_ip || '').trim());
      setPlatformName(String(data.platform_name || 'SHOPAYMAIL'));

      if (data.server_boot_id) {
        const storedBoot = localStorage.getItem('shopaymail_server_boot_id');
        const hasToken = localStorage.getItem('shopaymail_token');
        if (hasToken && storedBoot && storedBoot !== data.server_boot_id) {
          saveReturnUrl(router.asPath || '/en/admin');
          clearSession();
          if (router.pathname.startsWith('/en')) {
            showToast('Server session reset — please log in again.', 'info');
            router.push('/login');
          }
        }
        localStorage.setItem('shopaymail_server_boot_id', data.server_boot_id);
      }

      setComposeModeWarning(
        mode === 'relay'
          ? 'Relay mode — messages are sent via external SMTP.'
          : 'Simulation mode — messages are logged locally, not delivered externally.'
      );
    } catch (e) {}
  };

  const loadUserProfile = async () => {
    try {
      const data = await apiFetch('/user/profile', 'GET', null, { silentAuth: true });
      setUserPlanStored(data.plan || 'free');
      if (data.email) setUserEmail(data.email);
    } catch (e: any) {
      const msg = String(e?.message || '');
      // Only wipe plan on real auth failure — not network blips
      if (/401|unauthorized|access token/i.test(msg)) {
        clearSession();
      }
    }
  };

  const loadUserDomains = async () => {
    try {
      const data = await apiFetch('/domains?owned=1');
      setVerifiedDomains(data || []);
    } catch (e) {}
  };

  const addDomain = async (domainName: string, isPublic = false) => {
    try {
      await apiFetch('/domains', 'POST', { domain_name: domainName, is_public: isPublic });
      showToast('Domain added successfully!', 'success');
      loadUserDomains();
    } catch (e) {}
  };

  const updateDomainVisibility = async (id: string, isPublic: boolean) => {
    try {
      await apiFetch(`/domains/${id}`, 'PATCH', { is_public: isPublic });
      showToast(isPublic ? 'Domain is now public — anyone can create mailboxes on it' : 'Domain is now private', 'success');
      loadUserDomains();
      loadPublicDomains();
    } catch (e) {}
  };

  const removeDomain = async (id: string) => {
    if (!confirm('Delete this custom domain? All associated mailboxes will be removed!')) return;
    try {
      await apiFetch(`/domains/${id}`, 'DELETE');
      showToast('Domain deleted', 'success');
      loadUserDomains();
    } catch (e) {}
  };

  const verifyDns = async (id: string) => {
    try {
      const res = await apiFetch(`/domains/${id}/verify`, 'POST');
      if (res.is_verified) {
        showToast('🎉 Domain verified and active!', 'success');
        loadUserDomains();
      } else {
        const parts: string[] = [];
        if (!res.txt_token_found) parts.push('ownership TXT token not found');
        if (!res.mx_valid) parts.push('MX not pointing to mx.{yourdomain} or platform MX host');
        showToast(
          parts.length ? `DNS check: ${parts.join('; ')}.` : 'DNS check failed — verify A, MX, and TXT records.',
          'error',
        );
      }
      return res;
    } catch (e) { throw e; }
  };

  const loadUserMailboxes = async () => {
    try {
      const data = await apiFetch('/mailboxes');
      setMyMailboxes(data || []);
    } catch (e) {}
  };

  const createMailbox = async (username: string, subdomain: string, domainSelected: string, pass: string) => {
    const domainName = subdomain ? `${subdomain}.${domainSelected}` : domainSelected;
    try {
      const mailbox = await apiFetch('/mailboxes', 'POST', {
        mailbox_name: username,
        domain_name: domainName,
        password: pass || undefined,
      });
      persistMailbox(mailbox, pass || null);
      setEmails([]);
      setActiveEmail(null);
      showToast(`Active mailbox: ${mailbox.email_address}`, 'success');
    } catch (e) {}
  };

  const handleCreateBusinessMailbox = async () => {
    if (!mboxPrefix || !mboxDomain) return;
    if (!mboxPassword.trim()) {
      showToast('Password is required for business mailboxes', 'error');
      return;
    }
    try {
      await apiFetch('/mailboxes', 'POST', {
        mailbox_name: mboxPrefix.trim().toLowerCase(),
        domain_name: mboxDomain,
        password: mboxPassword || undefined,
      });
      showToast('Business mailbox created!', 'success');
      setShowMailboxModal(false);
      setMboxPrefix('info');
      setMboxPassword('');
      loadUserMailboxes();
    } catch (e) {}
  };

  const deleteMailbox = async (id: string) => {
    if (!confirm('Delete this mailbox? All stored emails will be erased!')) return;
    try {
      await apiFetch(`/mailboxes/${id}`, 'DELETE');
      showToast('Mailbox deleted', 'success');
      loadUserMailboxes();
    } catch (e) {}
  };

  const resetMailboxPassword = async (mailboxId: string, newPass: string) => {
    try {
      await apiFetch(`/mailboxes/${mailboxId}/password`, 'PATCH', { password: newPass });
      showToast('Mailbox password reset successfully!', 'success');
      loadUserMailboxes();
    } catch (e) {}
  };

  const mailboxLogin = async (email: string, pass: string) => {
    try {
      const res = await apiFetch('/mailboxes/login', 'POST', {
        email_address: email,
        password: pass || undefined,
      });
      if (res.success) {
        persistMailbox(res.mailbox, pass || null);
        setEmails([]);
        setActiveEmail(null);
        showToast(`Logged into mailbox: ${res.mailbox.email_address}`, 'success');
        router.push('/en');
      }
    } catch (e) {}
  };

  const loadApiKeys = async () => {
    try {
      const data = await apiFetch('/keys');
      setApiKeys(data || []);
    } catch (e) {}
  };

  const generateApiKey = async (name: string): Promise<string | null> => {
    try {
      const created = await apiFetch('/keys', 'POST', { name });
      showToast('API key created — copy it now, it won’t be shown again.', 'success');
      loadApiKeys();
      return created?.key || created?.key_hash || null;
    } catch (e) {
      return null;
    }
  };

  const revokeApiKey = async (id: string) => {
    if (!confirm('Revoke this API Key? External apps using it will lose access immediately!')) return;
    try {
      await apiFetch(`/keys/${id}`, 'DELETE');
      showToast('API Key revoked', 'info');
      loadApiKeys();
    } catch (e) {}
  };

  const renameApiKey = async (id: string, name: string) => {
    try {
      await apiFetch(`/keys/${id}`, 'PATCH', { name });
      showToast('Key renamed', 'success');
      loadApiKeys();
    } catch (e) {}
  };

  const fetchApiKeyLogs = useCallback(
    () => apiFetch('/keys/logs', 'GET', null, { silentAuth: true }),
    [token],
  );

  const adminFetchStats = () => apiFetch('/admin/stats');
  const adminFetchLogs = () => apiFetch('/admin/logs');
  const adminFetchUsers = () => apiFetch('/admin/users');
  const adminFetchDomains = () => apiFetch('/admin/domains');
  const adminFetchMailboxes = (opts: { page?: number; limit?: number; q?: string; type?: string } = {}) => {
    const params = new URLSearchParams();
    params.set('page', String(opts.page || 1));
    params.set('limit', String(opts.limit || 50));
    if (opts.q) params.set('q', opts.q);
    if (opts.type && opts.type !== 'all') params.set('type', opts.type);
    return apiFetch(`/admin/mailboxes?${params.toString()}`);
  };

  const adminDeleteDomain = async (domainId: string) => {
    await apiFetch(`/admin/domains/${domainId}`, 'DELETE');
    showToast('Domain deleted by admin', 'success');
  };

  const adminCreateDomain = async (data: { domain_name: string; owner_id?: string; is_public?: boolean; is_verified?: boolean }) => {
    await apiFetch('/admin/domains', 'POST', data);
    showToast('Domain added', 'success');
  };

  const adminDeleteMailbox = async (mboxId: string) => {
    await apiFetch(`/admin/mailboxes/${mboxId}`, 'DELETE');
    showToast('Mailbox deleted by admin', 'success');
  };

  const adminBulkDeleteMailboxes = async (ids: string[]) => {
    const res = await apiFetch('/admin/mailboxes/bulk-delete', 'POST', { ids });
    showToast(`Deleted ${res.deleted || ids.length} mailbox(es)`, 'success');
    return res.deleted || 0;
  };

  const adminBulkDeleteUsers = async (ids: string[]) => {
    const res = await apiFetch('/admin/users/bulk-delete', 'POST', { ids });
    showToast(`Deleted ${res.deleted || ids.length} user(s)`, 'success');
    return res.deleted || 0;
  };

  const adminBulkDeleteDomains = async (ids: string[]) => {
    const res = await apiFetch('/admin/domains/bulk-delete', 'POST', { ids });
    showToast(`Deleted ${res.deleted || ids.length} domain(s)`, 'success');
    return res.deleted || 0;
  };

  const adminClearMailboxExpiry = async () => {
    const res = await apiFetch('/admin/mailboxes/clear-expiry', 'POST', {});
    showToast(`Cleared expiry on ${res.updated || 0} mailbox(es)`, 'success');
    return res.updated || 0;
  };

  const adminDeleteEmptyMailboxes = async () => {
    const res = await apiFetch('/admin/mailboxes/delete-empty', 'POST', {});
    const n = res.deleted_count || 0;
    showToast(`Deleted ${n} empty mailbox(es) (0 emails)`, 'success');
    return n;
  };

  const adminFetchSettings = () => apiFetch('/admin/settings');
  const adminSaveSettings = async (data: Record<string, unknown>) => {
    const updated = await apiFetch('/admin/settings', 'PUT', data);
    if (data.mx_host != null) {
      setMailMxHost(String(data.mx_host || '').toLowerCase().replace(/\.$/, ''));
    }
    if (data.server_ip != null) {
      setServerIp(String(data.server_ip || '').trim());
    }
    if (data.platform_name != null) {
      setPlatformName(String(data.platform_name || 'SHOPAYMAIL'));
    }
    if (data.public_base_url) {
      const base = String(data.public_base_url).replace(/\/$/, '');
      setApiBaseUrl(`${base}/api/v1`);
    }
    showToast('Settings saved', 'success');
    return updated;
  };
  const adminApiFetch = (data: { address: string; api_key?: string; provider?: string }) =>
    apiFetch('/admin/api-fetch', 'POST', data);
  const adminProbeDomains = () => apiFetch('/admin/probe/domains');
  const adminProbeMe = () => apiFetch('/admin/probe/me');
  const adminProbeRandomInbox = (domain?: string) =>
    apiFetch('/admin/probe/random-inbox', 'POST', domain ? { domain } : {});
  const adminProbeCreateInbox = (domain: string, username?: string) =>
    apiFetch('/admin/probe/create-inbox', 'POST', { domain, username, days: 0 });
  const adminProbeInboxes = () => apiFetch('/admin/probe/inboxes');
  const adminProbeDnsVerify = (domain: string) =>
    apiFetch(`/admin/probe/dns-verify?domain=${encodeURIComponent(domain)}`);
  const adminCreateUser = async (email: string, password: string, plan: string) => {
    await apiFetch('/admin/users', 'POST', { email, password, plan });
    showToast('User created', 'success');
  };
  const adminUpdateUserPlan = async (userId: string, plan: string) => {
    await apiFetch(`/admin/users/${userId}`, 'PATCH', { plan });
    showToast('Plan updated', 'success');
  };
  const adminDeleteUser = async (userId: string) => {
    await apiFetch(`/admin/users/${userId}`, 'DELETE');
    showToast('User deleted', 'success');
  };

  const adminResetUserPassword = async (userId: string, password: string) => {
    await apiFetch(`/admin/users/${userId}/reset-password`, 'POST', { password });
    showToast('Password reset', 'success');
  };

  const adminMailboxLogin = async (mboxId: string) => {
    const res = await apiFetch(`/admin/mailboxes/${mboxId}/login`, 'POST', {});
    if (res?.success && res.mailbox) {
      persistMailbox(res.mailbox, null);
      setEmails([]);
      setActiveEmail(null);
      showToast(`Opened ${res.mailbox.email_address}`, 'success');
      router.push('/en');
    }
  };

  const adminDomainDns = (domainId: string) =>
    apiFetch(`/admin/domains/${domainId}/dns`);

  const adminListApiKeys = () => apiFetch('/admin/api-keys');
  const adminCreateApiKey = async (name: string) => {
    const res = await apiFetch('/admin/api-keys', 'POST', { name });
    showToast('Unlimited admin API key created', 'success');
    return res;
  };
  const adminRevokeApiKey = async (keyId: string) => {
    await apiFetch(`/admin/api-keys/${keyId}`, 'DELETE');
    showToast('Admin API key revoked', 'success');
  };

  const handleComposeSubmit = async (e: React.FormEvent | React.MouseEvent) => {
    e.preventDefault();
    if (!composeFrom || !composeTo || !composeSubject || !composeBody) return;
    try {
      const res = await apiFetch('/emails/send', 'POST', {
        from_email: composeFrom,
        to_email: composeTo,
        subject: composeSubject,
        body: composeBody,
      });
      if (res.success) {
        showToast(
          res.mode === 'dry-run'
            ? 'Message sent! Logged in Outbox (Simulation).'
            : 'Email relayed via SMTP!',
          'success'
        );
        setShowComposeModal(false);
        setComposeTo('');
        setComposeSubject('');
        setComposeBody('');
      }
    } catch (e) {}
  };

  const triggerOpenCompose = () => {
    if (!activeMailbox) return showToast('Please activate a mailbox first', 'error');
    setComposeFrom(activeMailbox.email_address);
    setComposeModeWarning(
      sendMode === 'relay'
        ? 'Relay mode — message will be sent via SMTP.'
        : 'Simulation mode — message is logged locally only.'
    );
    setShowComposeModal(true);
  };

  const refreshEmailList = async () => {
    if (!activeMailbox) return;
    setActiveEmail(null);
    let query = `?email=${encodeURIComponent(activeMailbox.email_address)}&folder=inbox&limit=50`;
    if (searchQuery.trim()) query += `&search=${encodeURIComponent(searchQuery.trim())}`;
    try {
      const data = await apiFetch(`/emails${query}`, 'GET', null, { silentAuth: true });
      setEmails(data || []);
    } catch (e) {
      if (e instanceof Error && /403|forbidden/i.test(e.message)) {
        showToast('Mailbox access denied — log in with the mailbox password.', 'error');
      }
    }
  };

  const refreshEmailListSilent = async () => {
    if (!activeMailbox) return;
    let query = `?email=${encodeURIComponent(activeMailbox.email_address)}&folder=inbox&limit=50`;
    if (searchQuery.trim()) query += `&search=${encodeURIComponent(searchQuery.trim())}`;
    try {
      const data = await apiFetch(`/emails${query}`, 'GET', null, { silentAuth: true });
      setEmails(data || []);
    } catch {
      /* silent poll */
    }
  };

  const selectEmail = async (id: string) => {
    if (!activeMailbox) return;
    try {
      const q = `?email=${encodeURIComponent(activeMailbox.email_address)}`;
      const data = await apiFetch(`/emails/${id}${q}`, 'GET', null, { silentAuth: true });
      setActiveEmail(data);
      refreshEmailListSilent();
    } catch (e) {
      if (e instanceof Error && /403|forbidden/i.test(e.message)) {
        showToast('Cannot read email — mailbox password required.', 'error');
      }
    }
  };

  const deleteEmail = async () => {
    if (!activeEmail || !activeMailbox) return;
    try {
      const q = `?email=${encodeURIComponent(activeMailbox.email_address)}`;
      await apiFetch(`/emails/${activeEmail.id}${q}`, 'DELETE', null, { silentAuth: true });
      showToast('Email deleted', 'success');
      setActiveEmail(null);
      refreshEmailList();
    } catch (e) {}
  };

  const generateRandomMailbox = () => {
    if (publicDomains.length === 0) {
      // Without this the address became "name@" and the API answered with a
      // confusing 400 instead of telling the user what is actually missing.
      showToast('No public domains available yet — add one in Admin → Domains.', 'error');
      return;
    }
    const names = ['alex','sam','kelly','chris','taylor','jordan','morgan','casey',
      'jamie','blake','robin','quinn','logan','avery','parker','rowan',
      'hayden','finley','emerson','dakota','skyler','phoenix','dallas','skye'];
    let user = '';
    if (Math.random() < 0.5) {
      const name = names[Math.floor(Math.random() * names.length)];
      const num = Math.floor(Math.random() * 900) + 10;
      user = `${name}${num}`;
    } else {
      const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
      for (let i = 0; i < 8; i++) user += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    const randDom = publicDomains[Math.floor(Math.random() * publicDomains.length)];
    createMailbox(user, '', randDom, '');
  };

  const handleLoginSubmit = async (email: string, pass: string) => {
    try {
      const res = await apiFetch('/auth/login', 'POST', { email, password: pass });
      setToken(res.token);
      setUserEmail(res.email);
      setUserPlanStored(res.plan || 'free');
      if (res.server_boot_id) {
        localStorage.setItem('shopaymail_server_boot_id', res.server_boot_id);
      }
      showToast('Successfully logged in!', 'success');
      if (res.plan === 'admin' || res.email === 'admin@admin.com') {
        router.push(consumeReturnUrl('/en/admin'));
      } else {
        router.push(consumeReturnUrl('/en/domains'));
      }
    } catch (err) {}
  };

  const handleRegisterSubmit = async (email: string, pass: string) => {
    try {
      const res = await apiFetch('/auth/register', 'POST', { email, password: pass });
      setToken(res.token);
      setUserEmail(res.email);
      setUserPlanStored(res.plan || 'free');
      if (res.server_boot_id) {
        localStorage.setItem('shopaymail_server_boot_id', res.server_boot_id);
      }
      showToast('Account registered!', 'success');
      router.push(consumeReturnUrl('/en/domains'));
    } catch (err) {}
  };

  const handleLogout = () => {
    clearSession();
    showToast('Logged out', 'info');
    router.push('/login');
  };

  return (
    <MailServerContext.Provider
      value={{
        token, userEmail, userPlan, setToken, setUserEmail,
        handleLogout, handleLoginSubmit, handleRegisterSubmit,
        activeMailbox, setActiveMailbox: persistMailbox, publicDomains, verifiedDomains, myMailboxes,
        createMailbox, deleteMailbox, resetMailboxPassword, mailboxLogin, generateRandomMailbox,
        loadUserDomains, loadUserMailboxes, addDomain, updateDomainVisibility, removeDomain, verifyDns,
        handleCreateBusinessMailbox,
        emails, setEmails, activeEmail, setActiveEmail,
        selectEmail, deleteEmail, refreshEmailList, refreshEmailListSilent,
        apiKeys, apiBaseUrl, mailMxHost, serverIp, platformName,
        generateApiKey, revokeApiKey, renameApiKey, fetchApiKeyLogs,
        adminFetchStats, adminFetchLogs, adminFetchUsers,
        adminFetchDomains, adminFetchMailboxes,
        adminFetchSettings, adminSaveSettings, loadPublicConfig, adminApiFetch,
        adminProbeDomains, adminProbeMe, adminProbeRandomInbox,
        adminProbeCreateInbox, adminProbeInboxes, adminProbeDnsVerify,
        adminCreateUser, adminUpdateUserPlan, adminDeleteUser,
        adminResetUserPassword, adminMailboxLogin, adminDomainDns,
        adminListApiKeys, adminCreateApiKey, adminRevokeApiKey,
        adminDeleteDomain, adminCreateDomain, adminDeleteMailbox,
        adminBulkDeleteMailboxes, adminBulkDeleteUsers, adminBulkDeleteDomains, adminClearMailboxExpiry,
        adminDeleteEmptyMailboxes,
        isAdmin, hydrated,
        toasts, showToast, searchQuery, setSearchQuery, autoRefresh, setAutoRefresh,
        showMailboxModal, setShowMailboxModal,
        showComposeModal, setShowComposeModal,
        showHeadersModal, setShowHeadersModal,
        composeFrom, setComposeFrom, composeTo, setComposeTo,
        composeSubject, setComposeSubject, composeBody, setComposeBody,
        composeModeWarning, handleComposeSubmit, triggerOpenCompose,
        mboxPrefix, setMboxPrefix, mboxDomain, setMboxDomain,
        mboxPassword, setMboxPassword,
        activeDnsDomain, setActiveDnsDomain: setActiveDnsDomainPersisted,
        mailboxPassword,
      }}
    >
      {children}
    </MailServerContext.Provider>
  );
};

export const useMailServer = () => {
  const context = useContext(MailServerContext);
  if (!context) throw new Error('useMailServer must be used within a MailServerProvider');
  return context;
};
