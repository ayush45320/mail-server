import React, { useState, useEffect, useMemo } from 'react';
import {
  Crown, Key, ArrowRight, Zap, Shield, Globe, Mail, Server,
  Terminal, RefreshCw, Inbox, Send, Lock, ChevronDown, Check,
  Radio, Database, Clock, Users, Sparkles, Star, Quote,
  HardDrive, Layers, Code2, Headphones, ArrowUpRight, X,
  Rocket, Play, Copy, Workflow, Building2, FlaskConical
} from 'lucide-react';
import { useMailServer } from '../context/MailServerContext';
import { getPublicApiBase } from '../lib/api';

interface WelcomeProps {
  onNavigate: (path: string) => void;
  onEnterDashboard: () => void;
}

const FEATURES = [
  {
    icon: Zap,
    title: 'Instant Temp Mailbox',
    desc: 'Generate a disposable inbox in one click. Perfect for sign-ups, OTP codes, and keeping your real email private.',
    tag: 'Free',
    wide: true,
  },
  {
    icon: Globe,
    title: 'Custom Domains',
    desc: 'Add your own domain, verify DNS records, and create permanent mailbox addresses on ShopayMail.',
    tag: 'Pro',
    wide: false,
  },
  {
    icon: Mail,
    title: 'Live Webmail',
    desc: 'Read incoming mail in the browser with real-time updates — no refresh needed.',
    tag: 'Real-time',
    wide: false,
  },
  {
    icon: RefreshCw,
    title: 'IMAP Sync',
    desc: 'Connect Outlook, Apple Mail, or Thunderbird and sync your ShopayMail inbox on port 1143.',
    tag: 'Standard',
    wide: false,
  },
  {
    icon: Send,
    title: 'Send Mail',
    desc: 'Compose and send emails from the web dashboard or through your favourite mail client.',
    tag: 'SMTP',
    wide: false,
  },
  {
    icon: Terminal,
    title: 'Developer API',
    desc: 'Create mailboxes, fetch messages, and automate workflows with simple REST endpoints.',
    tag: 'REST API',
    wide: false,
  },
  {
    icon: Server,
    title: 'One Dashboard',
    desc: 'Manage temp inboxes, custom domains, API keys, and mailbox passwords from a single place.',
    tag: 'Unified',
    wide: false,
  },
  {
    icon: Shield,
    title: 'Privacy First',
    desc: 'Secure mailbox passwords, JWT sessions, and no trackers — your inbox stays yours.',
    tag: 'Secure',
    wide: true,
  },
];

const STEPS = [
  { num: '01', icon: Rocket, title: 'Generate Inbox', desc: 'Create a random temporary mailbox instantly with a single click, or add your custom business domains.' },
  { num: '02', icon: Globe, title: 'Receive Emails', desc: 'Watch emails arrive instantly on the live dashboard. Perfect for OTPs, sign-ups, and newsletters.' },
  { num: '03', icon: Send, title: 'Compose & Manage', desc: 'Reply to messages, download attachments, connect third-party mail clients, or delete your inboxes.' },
];

const INTEGRATIONS = ['Temp Mail', 'Custom Domain', 'SMTP Ingress', 'IMAP Sync', 'WebSocket Push', 'REST API', 'Bcrypt Secure', 'JWT Auth'];

const USE_CASES = [
  {
    icon: FlaskConical,
    title: 'QA & Testing',
    desc: 'Provision clean disposable email accounts on the fly to test user sign-up flows, automated workflows, and OTP codes.',
    tags: ['Temp Mail', 'API Automation', 'CI/CD Flow'],
    accent: 'violet',
  },
  {
    icon: Building2,
    title: 'Teams & Startups',
    desc: 'Verify your company domain and run permanent, professional business email addresses without expensive per-seat SaaS costs.',
    tags: ['Custom Domain', 'SMTP Send', 'IMAP Client'],
    accent: 'indigo',
  },
  {
    icon: Workflow,
    title: 'Developers',
    desc: 'Integrate temporary or custom mailboxes directly into your own applications using our structured, simple developer REST API.',
    tags: ['REST endpoints', 'Auto-Provision', 'Webhooks'],
    accent: 'emerald',
  },
];

const STATS = [
  { value: '10M+', label: 'Emails Processed' },
  { value: 'Instant', label: 'WebSocket Delivery' },
  { value: '0$', label: 'Free Plan Cost' },
  { value: 'Unlimited', label: 'Mailbox Creation' },
];

const PROTOCOLS = ['Temp Mailboxes', 'Custom Domains', 'SMTP Ingress', 'WebSocket live', 'IMAP Connection', 'Developer API', 'Bcrypt Secure', 'Clean Workspace'];

const TESTIMONIALS = [
  {
    quote: 'Temp mail for Discord verify links, custom domain for my project — sab kuch ek hi site pe. Fast and free.',
    name: 'Rahul K.',
    role: 'Developer',
    rating: 5,
    accent: 'dev',
  },
  {
    quote: 'DNS verification was straightforward. Domain verify hua aur mailbox turant chal pada.',
    name: 'Sarah M.',
    role: 'Creator',
    rating: 5,
    accent: 'ops',
  },
  {
    quote: 'API se auto mailbox banate hain — clean docs, no hassle. Perfect for automation tools.',
    name: 'Alex T.',
    role: 'Builder',
    rating: 5,
    accent: 'api',
  },
];

const COMPARE_ROWS = [
  { feature: 'Temp disposable mailboxes', temp: true, pro: true, ent: true },
  { feature: 'Custom domain hosting', temp: false, pro: true, ent: true },
  { feature: 'IMAP client sync', temp: true, pro: true, ent: true },
  { feature: 'Developer REST API', temp: false, pro: true, ent: true },
  { feature: 'Admin audit logs', temp: false, pro: false, ent: true },
  { feature: 'Multi-user management', temp: false, pro: false, ent: true },
];

const FAQS = [
  {
    q: 'What is a temporary email address?',
    a: 'A temporary email address is a disposable, auto-expiring inbox that you can generate instantly in one click. It is perfect for signing up to services, protecting your personal account from marketing spam, and keeping your inbox clean.',
  },
  {
    q: 'Can I receive verification codes and attachments?',
    a: 'Yes! The live inbox uses WebSockets, meaning activation links, OTP codes, and attachments will arrive and display on your dashboard instantly.',
  },
  {
    q: 'How do custom domains work?',
    a: 'You can hook up your custom domain (e.g., yourname.com) by adding the MX and TXT DNS records shown in our dashboard. Once verified, you can create and manage permanent, professional mailboxes.',
  },
  {
    q: 'Can I send emails from this platform?',
    a: 'Absolutely! You can compose and send outbound emails directly from the webmail client, or connect standard IMAP/SMTP clients to send mail from your verified domain.',
  },
  {
    q: 'Why does Chrome say this site is deceptive?',
    a: 'Chrome Safe Browsing sometimes flags temp-mail and login pages because they look similar to phishing. ShopayMail is a real mail platform — not a fake Discord or Google login. Always use mail.shopay.lol or your verified custom domain. If you trust this site, click "Site is legitimate" in Chrome.',
  },
];

const DEFAULT_API_BASE = 'https://api.shopay.lol/api/v1';
const DEFAULT_WEB_HOST = 'mail.shopay.lol';

export const Welcome: React.FC<WelcomeProps> = ({ onNavigate, onEnterDashboard }) => {
  const { apiBaseUrl } = useMailServer();
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [copied, setCopied] = useState(false);
  const [mockTab, setMockTab] = useState<'inbox' | 'domains' | 'api'>('inbox');
  const [selectedMockEmail, setSelectedMockEmail] = useState<number | null>(null);
  const [displayApiBase, setDisplayApiBase] = useState(DEFAULT_API_BASE);
  const [displayWebHost, setDisplayWebHost] = useState(DEFAULT_WEB_HOST);

  const words = useMemo(() => ['for quick sign-ups', 'for OTP & verify links', 'with custom domains', 'in seconds — free'], []);
  const [currentWordIdx, setCurrentWordIdx] = useState(0);
  const [currentText, setCurrentText] = useState("");
  const [isDeleting, setIsDeleting] = useState(false);
  const [typingSpeed, setTypingSpeed] = useState(100);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const handleType = () => {
      const fullWord = words[currentWordIdx];
      if (!isDeleting) {
        setCurrentText(fullWord.substring(0, currentText.length + 1));
        setTypingSpeed(80);
        if (currentText === fullWord) {
          timer = setTimeout(() => setIsDeleting(true), 1500);
          return;
        }
      } else {
        setCurrentText(fullWord.substring(0, currentText.length - 1));
        setTypingSpeed(45);
        if (currentText === "") {
          setIsDeleting(false);
          setCurrentWordIdx((prev) => (prev + 1) % words.length);
        }
      }
      timer = setTimeout(handleType, typingSpeed);
    };
    timer = setTimeout(handleType, typingSpeed);
    return () => clearTimeout(timer);
  }, [currentText, isDeleting, currentWordIdx, words, typingSpeed]);

  const mockMails = useMemo(() => [
    { id: 1, subject: 'Welcome — your inbox is ready', sender: 'shopaymail', time: 'just now', unread: true, body: 'Welcome to ShopayMail! Your free temp inbox is live. Open Temp Mail anytime for a new address, or log in with your mailbox email and password.' },
    { id: 2, subject: 'Verify your account', sender: 'noreply@service.io', time: '2m ago', unread: true, body: 'Please click the link inside this email to confirm your developer sandbox registration. If you did not request this, you can safely ignore this email.' },
    { id: 3, subject: 'Your order confirmation', sender: 'store@shop.com', time: '14m ago', unread: false, body: 'Thanks for purchasing the Premium plan license. The transaction was successful. Your API limits have been upgraded to 100,000 requests per month.' }
  ], []);

  const apiBase = displayApiBase;

  const webHost = displayWebHost;

  useEffect(() => {
    const fromCtx = (apiBaseUrl || '').replace(/\/$/, '');
    let base = DEFAULT_API_BASE;
    if (fromCtx && !fromCtx.includes('localhost')) {
      base = fromCtx;
    } else {
      const pub = getPublicApiBase().replace(/\/$/, '');
      if (pub && pub.startsWith('http')) base = pub;
      else if (typeof window !== 'undefined' && window.location.hostname.startsWith('mail.')) {
        base = `${window.location.protocol}//api.${window.location.hostname.slice(5)}/api/v1`;
      }
    }
    setDisplayApiBase(base);
    if (typeof window !== 'undefined') {
      setDisplayWebHost(
        window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'
          ? DEFAULT_WEB_HOST
          : window.location.host,
      );
    }
  }, [apiBaseUrl]);

  const devSnippet = useMemo(
    () =>
      `curl -X POST ${apiBase}/inbox \\\n` +
      `  -H "x-api-key: sm-YOUR_API_KEY" \\\n` +
      `  -H "Content-Type: application/json" \\\n` +
      `  -d '{"domain":"yourdomain.com","username":"mybox","days":0}'`,
    [apiBase],
  );

  useEffect(() => {
    const els = document.querySelectorAll('.reveal');
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) entry.target.classList.add('visible');
        });
      },
      { threshold: 0.1, rootMargin: '0px 0px -50px 0px' }
    );
    els.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, []);

  const scrollToSection = (id: string) => {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' });
  };

  const copySnippet = async () => {
    try {
      await navigator.clipboard.writeText(devSnippet);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard unavailable */
    }
  };

  return (
    <section id="landing-page" className="view-section">
      <div className="nav-container">
        <header className="navbar glass pill-nav">
          <div className="logo" onClick={() => onNavigate('/')} style={{ cursor: 'pointer' }}>
            <Crown className="icon-accent" />
            <span>SHOPAY<span className="text-gradient">MAIL</span></span>
          </div>
          <nav className="nav-links">
            <a href="#hero" onClick={(e) => { e.preventDefault(); scrollToSection('hero'); }}>Home</a>
            <a href="#features" onClick={(e) => { e.preventDefault(); scrollToSection('features'); }}>Features</a>
            <a href="#pricing" onClick={(e) => { e.preventDefault(); scrollToSection('pricing'); }}>Pricing</a>
            <a href="#faq" onClick={(e) => { e.preventDefault(); scrollToSection('faq'); }}>FAQ</a>
          </nav>
          <div className="nav-buttons welcome-nav-actions">
            <button type="button" className="btn btn-secondary nav-admin-btn" onClick={() => onNavigate('/en')} title="Open temp mail inbox">
              <Inbox size={15} /> Temp Mail
            </button>
            <button type="button" className="btn btn-secondary nav-admin-btn welcome-nav-mailbox" onClick={() => onNavigate('/en/mail-login')} title="Log into your mailbox">
              <Mail size={15} /> Mailbox Login
            </button>
            <button type="button" className="btn btn-secondary nav-admin-btn" onClick={() => onNavigate('/login')}>
              Account
            </button>
            <button type="button" className="btn btn-primary nav-admin-btn" onClick={() => onNavigate('/register')}>
              Register
            </button>
          </div>
        </header>
      </div>

      {/* Hero — full viewport */}
      <section className="home-hero-screen" id="hero">
        <div className="home-hero-inner">
          <div className="home-hero-copy">
            <div className="home-eyebrow">
              <Sparkles size={14} />
              <span>Free temp mail &amp; custom inboxes</span>
            </div>
            <h1>
              ShopayMail — get disposable email
              <br />
              <span className="text-gradient-purple" style={{ borderRight: '3px solid #c084fc', paddingRight: '6px', animation: 'blink 0.75s step-end infinite' }}>
                {currentText}
              </span>
            </h1>
            <p className="home-hero-lead">
              ShopayMail is a shared mail platform — everyone can use it. Need a quick inbox? Open Temp Mail.
              Already have a mailbox? Use Mailbox Login. Want your own domain? Register free.
            </p>
            <div className="home-hero-cta">
              <button type="button" className="btn btn-glow btn-lg btn-shopay-glow" onClick={onEnterDashboard}>
                <Inbox className="icon-action-shopay" /> Open Temp Mail
              </button>
              <button type="button" className="btn btn-secondary btn-lg btn-shopay-outline welcome-mailbox-cta" onClick={() => onNavigate('/en/mail-login')}>
                <Mail className="icon-action-shopay" /> Mailbox Login
              </button>
            </div>
            <div className="home-quick-start">
              <button type="button" className="home-quick-card" onClick={onEnterDashboard}>
                <span className="home-quick-icon violet"><Inbox size={20} /></span>
                <span className="home-quick-title">Temp Mail</span>
                <span className="home-quick-desc">Instant inbox — no signup</span>
              </button>
              <button type="button" className="home-quick-card highlight" onClick={() => onNavigate('/en/mail-login')}>
                <span className="home-quick-icon pink"><Key size={20} /></span>
                <span className="home-quick-title">Mailbox Login</span>
                <span className="home-quick-desc">Email + password you already have</span>
              </button>
              <button type="button" className="home-quick-card" onClick={() => onNavigate('/login')}>
                <span className="home-quick-icon cyan"><Globe size={20} /></span>
                <span className="home-quick-title">Account Login</span>
                <span className="home-quick-desc">Domains, API keys, settings</span>
              </button>
            </div>
            <div className="home-trust-row">
              <span><Check size={14} /> No credit card for temp mail</span>
              <span><Check size={14} /> Mailbox login for API inboxes</span>
              <span><Check size={14} /> Custom domains on free plan</span>
            </div>
          </div>

          <div className="home-hero-visual glass home-hero-float">
            <div className="home-mock-chrome">
              <span className="home-mock-dot" />
              <span className="home-mock-dot" />
              <span className="home-mock-dot" />
              <span className="home-mock-url" suppressHydrationWarning>{webHost}</span>
            </div>
            <div className="home-mock-body">
              <div className="home-mock-sidebar">
                <div className="home-mock-logo"><Crown size={16} /></div>
                <div 
                  className={`home-mock-nav-item ${mockTab === 'inbox' ? 'active' : ''}`}
                  onClick={() => { setMockTab('inbox'); setSelectedMockEmail(null); }}
                  style={{ cursor: 'pointer' }}
                >
                  <Inbox size={14} /> Inbox <em style={{ fontSize: '0.7rem', padding: '1px 5px', borderRadius: '10px', background: 'var(--accent-primary)', color: 'white', marginLeft: 'auto', fontStyle: 'normal' }}>3</em>
                </div>
                <div 
                  className={`home-mock-nav-item ${mockTab === 'domains' ? 'active' : ''}`}
                  onClick={() => setMockTab('domains')}
                  style={{ cursor: 'pointer' }}
                >
                  <Globe size={14} /> Domains
                </div>
                <div 
                  className={`home-mock-nav-item ${mockTab === 'api' ? 'active' : ''}`}
                  onClick={() => setMockTab('api')}
                  style={{ cursor: 'pointer' }}
                >
                  <Terminal size={14} /> API
                </div>
              </div>
              <div className="home-mock-main" style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: '230px' }}>
                <div className="home-mock-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 14px', borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
                  <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                    {mockTab === 'inbox' && (selectedMockEmail !== null ? 'Reading Email' : 'inbox@yourdomain.com')}
                    {mockTab === 'domains' && 'Configured Domains'}
                    {mockTab === 'api' && 'REST API Preview'}
                  </span>
                  <span className="home-mock-live" style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '0.7rem', color: '#10b981', background: 'rgba(16,185,129,0.1)', padding: '2px 8px', borderRadius: '12px', fontWeight: 600 }}>
                    <Radio size={10} style={{ animation: 'pulse 1.5s infinite' }} /> Live
                  </span>
                </div>
                <div className="home-mock-content" style={{ flex: 1, padding: '12px', overflowY: 'auto' }}>
                  {mockTab === 'inbox' && (
                    selectedMockEmail === null ? (
                      <div className="home-mock-mails" style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                        {mockMails.map((mail) => (
                          <div 
                            key={mail.id} 
                            className={`home-mock-mail ${mail.unread ? 'unread' : ''}`}
                            onClick={() => setSelectedMockEmail(mail.id)}
                            style={{ 
                              cursor: 'pointer', 
                              padding: '10px', 
                              borderRadius: '8px', 
                              background: 'rgba(255,255,255,0.02)', 
                              border: '1px solid rgba(255,255,255,0.04)',
                              transition: 'all 0.2s ease',
                              textAlign: 'left'
                            }}
                            onMouseEnter={(e) => { e.currentTarget.style.background = 'rgba(255,255,255,0.05)'; e.currentTarget.style.borderColor = 'rgba(53,199,192,0.25)'; }}
                            onMouseLeave={(e) => { e.currentTarget.style.background = 'rgba(255,255,255,0.02)'; e.currentTarget.style.borderColor = 'rgba(255,255,255,0.04)'; }}
                          >
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '2px' }}>
                              <strong style={{ fontSize: '0.82rem', color: mail.unread ? '#fff' : 'var(--text-secondary)', fontWeight: mail.unread ? 600 : 500 }}>{mail.subject}</strong>
                              <small style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>{mail.time}</small>
                            </div>
                            <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              {mail.sender} · {mail.body}
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div style={{ textAlign: 'left' }}>
                        <button 
                          onClick={() => setSelectedMockEmail(null)}
                          style={{ 
                            background: 'rgba(255,255,255,0.05)', 
                            border: '1px solid rgba(255,255,255,0.08)', 
                            color: '#fff', 
                            fontSize: '0.72rem', 
                            padding: '4px 8px', 
                            borderRadius: '4px', 
                            cursor: 'pointer',
                            marginBottom: '10px',
                            fontWeight: 500
                          }}
                        >
                          ← Back to Inbox
                        </button>
                        {(() => {
                          const mail = mockMails.find(m => m.id === selectedMockEmail);
                          if (!mail) return null;
                          return (
                            <div>
                              <h4 style={{ fontSize: '0.9rem', color: '#fff', marginBottom: '4px' }}>{mail.subject}</h4>
                              <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginBottom: '12px', borderBottom: '1px solid rgba(255,255,255,0.04)', paddingBottom: '6px' }}>
                                From: <span style={{ color: 'var(--accent-primary)' }}>{mail.sender}</span> · {mail.time}
                              </div>
                              <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', lineHeight: 1.5 }}>{mail.body}</p>
                            </div>
                          );
                        })()}
                      </div>
                    )
                  )}

                  {mockTab === 'domains' && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', textAlign: 'left' }}>
                      <div style={{ padding: '8px 12px', borderRadius: '8px', background: 'rgba(16,185,129,0.03)', border: '1px solid rgba(16,185,129,0.15)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <div>
                          <span style={{ fontSize: '0.8rem', color: '#fff', fontWeight: 600 }}>yourdomain.com</span>
                          <div style={{ fontSize: '0.68rem', color: 'var(--text-secondary)', display: 'flex', gap: '8px', marginTop: '2px' }}>
                            <span>MX: Ok</span> <span>SPF: Ok</span> <span>DKIM: Ok</span>
                          </div>
                        </div>
                        <span style={{ fontSize: '0.65rem', background: '#10b981', color: '#fff', padding: '2px 6px', borderRadius: '10px', fontWeight: 600 }}>VERIFIED</span>
                      </div>
                      <div style={{ padding: '8px 12px', borderRadius: '8px', background: 'rgba(245,158,11,0.03)', border: '1px solid rgba(245,158,11,0.15)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <div>
                          <span style={{ fontSize: '0.8rem', color: '#fff', fontWeight: 600 }}>app-sandbox.dev</span>
                          <div style={{ fontSize: '0.68rem', color: 'var(--text-secondary)', display: 'flex', gap: '8px', marginTop: '2px' }}>
                            <span>MX: Pending</span> <span>TXT: Ok</span>
                          </div>
                        </div>
                        <span style={{ fontSize: '0.65rem', background: '#f59e0b', color: '#fff', padding: '2px 6px', borderRadius: '10px', fontWeight: 600 }}>VERIFYING</span>
                      </div>
                    </div>
                  )}

                  {mockTab === 'api' && (
                    <div style={{ textAlign: 'left' }}>
                      <div style={{ background: 'rgba(0,0,0,0.2)', padding: '8px', borderRadius: '6px', border: '1px solid rgba(255,255,255,0.04)', fontFamily: 'monospace', fontSize: '0.72rem', overflowX: 'auto' }}>
                        <span style={{ color: '#34d399' }}>POST</span> <span style={{ color: 'var(--signal-teal-light)' }}>/api/v1/inbox</span>
                        <pre style={{ margin: '4px 0 0', color: 'var(--text-secondary)', whiteSpace: 'pre-wrap' }}>
{`{
  "username": "tester",
  "domain": "yourdomain.com"
}`}
                        </pre>
                      </div>
                      <div style={{ background: 'rgba(0,0,0,0.2)', padding: '8px', borderRadius: '6px', border: '1px solid rgba(255,255,255,0.04)', fontFamily: 'monospace', fontSize: '0.72rem', marginTop: '8px', overflowX: 'auto' }}>
                        <span style={{ color: '#3b82f6' }}>RESPONSE</span> <span style={{ color: '#34d399' }}>200 OK</span>
                        <pre style={{ margin: '4px 0 0', color: 'var(--text-secondary)', whiteSpace: 'pre-wrap' }}>
{`{
  "email": "tester@yourdomain.com",
  "token": "tok_8ab7d9ce23",
  "expires_in": 86400
}`}
                        </pre>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
            <div className="home-mock-glow" />
          </div>
        </div>
      </section>

      <div className="home-body">

        {/* Stats strip */}
        <section className="home-stats glass home-card-premium reveal">
          {STATS.map((s) => (
            <div key={s.label} className="home-stat">
              <span className="home-stat-value">{s.value}</span>
              <span className="home-stat-label">{s.label}</span>
            </div>
          ))}
        </section>

        {/* Tech stack strip */}
        <section className="home-integrations reveal">
          <p className="home-integrations-label">Everything available on ShopayMail</p>
          <div className="home-integrations-track">
            {[...INTEGRATIONS, ...INTEGRATIONS].map((name, i) => (
              <span key={`${name}-${i}`} className="home-integration-pill">
                <Sparkles size={11} /> {name}
              </span>
            ))}
          </div>
        </section>

        <div className="home-divider reveal" />

        {/* How it works */}
        <section className="home-section reveal">
          <div className="home-section-head">
            <span className="section-badge">HOW IT WORKS</span>
            <h2>Up and running in <span className="text-gradient-rainbow">three steps</span></h2>
            <p>Three simple steps — no setup, no install. Just open and use.</p>
          </div>
          <div className="home-steps">
            {STEPS.map((step, i) => {
              const StepIcon = step.icon;
              return (
                <div key={step.num} className="home-step glass home-card-premium" style={{ transitionDelay: `${i * 80}ms` }}>
                  <div className="home-step-header">
                    <div className="home-step-icon"><StepIcon size={20} /></div>
                    <div className="home-step-num">{step.num}</div>
                  </div>
                  {i < STEPS.length - 1 && <div className="home-step-line" />}
                  <h3>{step.title}</h3>
                  <p>{step.desc}</p>
                </div>
              );
            })}
          </div>
        </section>

        {/* Use cases */}
        <section className="home-section reveal" id="use-cases">
          <div className="home-section-head">
            <span className="section-badge">USE CASES</span>
            <h2>Built for <span className="text-gradient-purple">every mail workflow</span></h2>
            <p>Whether you test, team up, or ship SaaS — ShopayMail adapts to your stack.</p>
          </div>
          <div className="home-usecases">
            {USE_CASES.map((uc, i) => {
              const Icon = uc.icon;
              return (
                <div key={uc.title} className={`home-usecase glass home-card-premium accent-${uc.accent}`} style={{ transitionDelay: `${i * 100}ms` }}>
                  <div className="home-usecase-glow" />
                  <div className="home-usecase-icon"><Icon size={22} /></div>
                  <h3>{uc.title}</h3>
                  <p>{uc.desc}</p>
                  <div className="home-usecase-tags">
                    {uc.tags.map((tag) => (
                      <span key={tag}>{tag}</span>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Bento features */}
        <section className="home-section reveal" id="features">
          <div className="home-section-head">
            <span className="section-badge">PLATFORM</span>
            <h2>Everything in <span className="text-gradient-rainbow">one place</span></h2>
            <p>Receive, read, send, and manage mail — temp inboxes, custom domains, and API access on ShopayMail.</p>
          </div>
          <div className="home-bento">
            {FEATURES.map((f, i) => {
              const Icon = f.icon;
              return (
                <div
                  key={f.title}
                  className={`home-bento-card glass home-card-premium ${f.wide ? 'wide' : ''}`}
                  style={{ transitionDelay: `${(i % 3) * 60}ms` }}
                >
                  <div className="home-bento-shine" />
                  <div className="home-bento-top">
                    <div className="home-bento-icon"><Icon size={20} /></div>
                    <span className="home-bento-tag">{f.tag}</span>
                  </div>
                  <h3>{f.title}</h3>
                  <p>{f.desc}</p>
                </div>
              );
            })}
          </div>
        </section>

        {/* Architecture highlight */}
        <section className="home-section reveal">
          <div className="home-arch glass home-card-premium">
            <div className="home-arch-copy">
              <span className="section-badge">SECURITY & PRIVACY</span>
              <h2>Built for absolute <span className="text-gradient-purple">inbox protection</span></h2>
              <p>
                A high-performance mail engine designed to shield your personal details.
                Create disposable mailboxes, verify domains on-the-fly, and purge messages when done.
              </p>
              <ul className="home-arch-list">
                <li><Lock size={16} /> Isolated Mailbox Accounts</li>
                <li><Radio size={16} /> WebSocket Live Push Ingress</li>
                <li><Shield size={16} /> Inbound Spam Shielding</li>
                <li><Clock size={16} /> Auto-Purging Systems</li>
              </ul>
            </div>
            <div className="home-arch-diagram">
              <div className="home-arch-node"><Send size={18} /> SMTP Ingress</div>
              <div className="home-arch-arrow">↓</div>
              <div className="home-arch-node center"><Shield size={18} /> Spam Filter Gateway</div>
              <div className="home-arch-row">
                <div className="home-arch-node sm"><Mail size={16} /> Webmail</div>
                <div className="home-arch-node sm"><RefreshCw size={16} /> Client Sync</div>
                <div className="home-arch-node sm"><Terminal size={16} /> API Integration</div>
              </div>
            </div>
          </div>
        </section>

        {/* Developer API preview */}
        <section className="home-section reveal">
          <div className="home-dev-panel glass home-card-premium">
            <div className="home-dev-copy">
              <span className="section-badge">DEVELOPER API</span>
              <h2>Automate everything <span className="text-gradient-rainbow">via REST API</span></h2>
              <p>
                Create mailboxes, fetch messages, manage domains, and send mail programmatically.
                Full API access with scoped keys — no SDK lock-in.
              </p>
              <div className="home-dev-actions">
                <button className="btn btn-glow btn-shopay-glow" onClick={() => onNavigate('/en/api')}>
                  <Terminal size={16} /> View API Docs
                </button>
                <button className="btn btn-secondary btn-shopay-outline" onClick={onEnterDashboard}>
                  <Play size={16} /> Try Live Demo
                </button>
              </div>
              <ul className="home-dev-list">
                <li><Check size={14} /> Mailbox CRUD endpoints</li>
                <li><Check size={14} /> Real-time WebSocket events</li>
                <li><Check size={14} /> Domain DNS verification API</li>
              </ul>
            </div>
            <div className="home-dev-code">
              <div className="home-dev-code-bar">
                <span className="home-mock-dot" />
                <span className="home-mock-dot" />
                <span className="home-mock-dot" />
                <span className="home-dev-code-title">create-mailbox.sh</span>
                <button type="button" className="home-dev-copy-btn" onClick={copySnippet} aria-label="Copy snippet">
                  {copied ? <Check size={14} /> : <Copy size={14} />}
                  {copied ? 'Copied' : 'Copy'}
                </button>
              </div>
              <pre className="home-dev-snippet" suppressHydrationWarning><code suppressHydrationWarning>{devSnippet}</code></pre>
            </div>
          </div>
        </section>

        {/* Protocol marquee */}
        <section className="home-marquee-wrap reveal">
          <div className="home-marquee-track">
            {[...PROTOCOLS, ...PROTOCOLS].map((label, i) => (
              <span key={`${label}-${i}`} className="home-marquee-pill">
                <Sparkles size={12} /> {label}
              </span>
            ))}
          </div>
        </section>

        {/* ── Lower page — premium finish ── */}
        <div className="home-lower">

          {/* Testimonials */}
          <section className="home-section reveal" id="reviews">
            <div className="home-section-head">
              <span className="section-badge">TRUSTED BY BUILDERS</span>
              <h2>Loved by developers &amp; operators</h2>
              <p>Real workflows from people using ShopayMail every day — temp mail, verify links, and custom domains.</p>
            </div>
            <div className="home-testimonials">
              {TESTIMONIALS.map((t) => (
                <div key={t.name} className={`home-testi-card glass home-card-premium accent-${t.accent}`}>
                  <Quote className="home-testi-quote-icon" size={28} />
                  <div className="home-testi-stars">
                    {Array.from({ length: t.rating }).map((_, i) => (
                      <Star key={i} size={14} fill="#f59e0b" color="#f59e0b" />
                    ))}
                  </div>
                  <p className="home-testi-text">&ldquo;{t.quote}&rdquo;</p>
                  <div className="home-testi-author">
                    <div className={`home-testi-avatar accent-${t.accent}`} />
                    <div>
                      <strong>{t.name}</strong>
                      <span>{t.role}</span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Pricing + comparison */}
          <section className="home-section home-pricing-section reveal" id="pricing">
            <div className="home-pricing-bg" />
            <div className="home-section-head">
              <span className="section-badge">PRICING</span>
              <h2>Choose how you use ShopayMail</h2>
              <p>Free for everyone. Temp mail instantly, custom domains with a free account.</p>
            </div>

            <div className="home-pricing">
              <div className="home-price-card glass home-card-premium">
                <div className="home-price-icon"><Zap size={22} /></div>
                <div className="home-price-tier">Temp Mail</div>
                <div className="home-price-amount">$0<span>/forever</span></div>
                <p className="home-price-desc">Anonymous inboxes for quick sign-ups and testing.</p>
                <div className="home-price-divider" />
                <ul className="home-price-features">
                  <li><Check size={15} /> Instant disposable addresses</li>
                  <li><Check size={15} /> Shared public domains</li>
                  <li><Check size={15} /> Real-time inbox updates</li>
                  <li><Check size={15} /> Permanent until admin delete</li>
                </ul>
                <button className="btn btn-secondary btn-shopay-outline w-full" onClick={onEnterDashboard}>
                  Open Temp Mail
                </button>
              </div>

              <div className="home-price-card glass home-card-premium featured">
                <div className="home-price-badge">Most Popular</div>
                <div className="home-price-icon featured-icon"><Globe size={22} /></div>
                <div className="home-price-tier">Custom Domain</div>
                <div className="home-price-amount">$0<span>/free</span></div>
                <p className="home-price-desc">Permanent mail on domains you add and verify via DNS.</p>
                <div className="home-price-divider" />
                <ul className="home-price-features">
                  <li><Check size={15} /> Unlimited custom domains</li>
                  <li><Check size={15} /> Permanent mailboxes + passwords</li>
                  <li><Check size={15} /> Live DNS verification tool</li>
                  <li><Check size={15} /> IMAP + outbound SMTP relay</li>
                  <li><Check size={15} /> Developer API keys</li>
                </ul>
                <button className="btn btn-primary nav-admin-btn w-full" onClick={() => onNavigate('/register')}>
                  Create Free Account
                </button>
              </div>

              <div className="home-price-card glass home-card-premium">
                <div className="home-price-icon"><Shield size={22} /></div>
                <div className="home-price-tier">Admin</div>
                <div className="home-price-amount">Free<span>/access</span></div>
                <p className="home-price-desc">Platform admin panel for domains, users, mailboxes, and audit logs.</p>
                <div className="home-price-divider" />
                <ul className="home-price-features">
                  <li><Check size={15} /> Server admin panel</li>
                  <li><Check size={15} /> User &amp; domain oversight</li>
                  <li><Check size={15} /> Audit log history</li>
                  <li><Check size={15} /> Mailbox management</li>
                </ul>
                <button className="btn btn-secondary btn-shopay-outline w-full" onClick={() => onNavigate('/login')}>
                  Admin Login
                </button>
              </div>
            </div>

            {/* Feature comparison table */}
            <div className="home-compare glass home-card-premium">
              <div className="home-compare-head">
                <span>Feature</span>
                <span>Temp</span>
                <span className="highlight-col">Pro</span>
                <span>Enterprise</span>
              </div>
              {COMPARE_ROWS.map((row) => (
                <div key={row.feature} className="home-compare-row">
                  <span className="home-compare-feature">{row.feature}</span>
                  <span>{row.temp ? <Check size={16} className="check-yes" /> : <X size={16} className="check-no" />}</span>
                  <span className="highlight-col">{row.pro ? <Check size={16} className="check-yes" /> : <X size={16} className="check-no" />}</span>
                  <span>{row.ent ? <Check size={16} className="check-yes" /> : <X size={16} className="check-no" />}</span>
                </div>
              ))}
            </div>
          </section>

          {/* Why choose — trust grid */}
          <section className="home-section reveal">
            <div className="home-trust-grid">
              <div className="home-trust-card glass home-card-premium">
                <HardDrive size={24} />
                <h4>Privacy focused</h4>
                <p>No ads, no trackers. Temp mail and mailbox login stay separate and secure.</p>
              </div>
              <div className="home-trust-card glass home-card-premium">
                <Layers size={24} />
                <h4>All-in-one platform</h4>
                <p>Temp mail, webmail, custom domains, API, and admin — one site, open to all.</p>
              </div>
              <div className="home-trust-card glass home-card-premium">
                <Code2 size={24} />
                <h4>API-first</h4>
                <p>Automate mailbox creation, fetch messages, and send mail from your apps.</p>
              </div>
              <div className="home-trust-card glass home-card-premium">
                <Headphones size={24} />
                <h4>Easy to start</h4>
                <p>Open Temp Mail in one click, or register and add your domain with DNS guides.</p>
              </div>
            </div>
          </section>

          {/* Premium CTA */}
          <section className="home-section reveal">
            <div className="home-cta-v2 glass home-card-premium">
              <div className="home-cta-v2-glow" />
              <div className="home-cta-v2-grid">
                <div className="home-cta-v2-copy">
                  <span className="section-badge">GET STARTED</span>
                  <h2>Your inbox. <span className="text-gradient-purple">Instant access.</span> Free.</h2>
                  <p>
                    Launch a temp mailbox in seconds — or register free, add your custom domain,
                    and get DNS verification, IMAP sync, and API access on ShopayMail.
                  </p>
                  <div className="home-cta-v2-actions">
                    <button className="btn btn-glow btn-shopay-glow" onClick={onEnterDashboard}>
                      <Inbox size={16} /> Launch Webmail
                    </button>
                    <button className="btn btn-secondary btn-shopay-outline" onClick={() => onNavigate('/register')}>
                      Register Free <ArrowUpRight size={16} />
                    </button>
                  </div>
                </div>
                <div className="home-cta-v2-stats">
                  <div className="home-cta-stat-box">
                    <span className="val">2525</span>
                    <span className="lbl">SMTP Port</span>
                  </div>
                  <div className="home-cta-stat-box">
                    <span className="val">1143</span>
                    <span className="lbl">IMAP Port</span>
                  </div>
                  <div className="home-cta-stat-box">
                    <span className="val">8000</span>
                    <span className="lbl">HTTP API</span>
                  </div>
                  <div className="home-cta-stat-box highlight">
                    <span className="val">$0</span>
                    <span className="lbl">Platform cost</span>
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* FAQ + support split */}
          <section className="home-section home-faq-section reveal" id="faq">
            <div className="home-faq-split">
              <div className="home-faq-left">
                <span className="section-badge">SUPPORT</span>
                <h2>Questions? We&apos;ve got answers.</h2>
                <p>Common questions about temp mail, mailbox login, and custom domains on ShopayMail.</p>
                <div className="home-support-card glass home-card-premium">
                  <Headphones size={28} className="home-support-icon" />
                  <h4>Need help?</h4>
                  <p>Open Temp Mail for a quick inbox, or log in to manage domains, API keys, and mailboxes.</p>
                  <button className="btn btn-secondary btn-shopay-outline" onClick={onEnterDashboard}>
                    Open Dashboard <ArrowRight size={14} />
                  </button>
                </div>
              </div>
              <div className="home-faq-list">
                {FAQS.map((item, i) => (
                  <div
                    key={item.q}
                    className={`home-faq-item glass home-card-premium ${openFaq === i ? 'open' : ''}`}
                    onClick={() => setOpenFaq(openFaq === i ? null : i)}
                  >
                    <div className="home-faq-q">
                      <span className="home-faq-num">{String(i + 1).padStart(2, '0')}</span>
                      <span className="home-faq-q-text">{item.q}</span>
                      <ChevronDown size={18} className="home-faq-chevron" />
                    </div>
                    <div className={`home-faq-a-wrap ${openFaq === i ? 'expanded' : ''}`}>
                      <p className="home-faq-a">{item.a}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </section>

          {/* Premium footer */}
          <footer className="home-footer-v2">
            <div className="home-footer-v2-glow" />
            <div className="home-footer-v2-top">
              <div className="home-footer-v2-brand">
                <Crown className="icon-accent" size={24} />
                <div>
                  <span className="home-footer-logo">SHOPAY<span className="text-gradient">MAIL</span></span>
                  <p>Free temp mail and custom inbox platform — open for everyone on ShopayMail.</p>
                </div>
              </div>
              <div className="home-footer-v2-cols">
                <div className="home-footer-col">
                  <h5>Product</h5>
                  <button type="button" onClick={onEnterDashboard}>Webmail</button>
                  <button type="button" onClick={() => scrollToSection('features')}>Features</button>
                  <button type="button" onClick={() => scrollToSection('pricing')}>Pricing</button>
                </div>
                <div className="home-footer-col">
                  <h5>Account</h5>
                  <button type="button" onClick={() => onNavigate('/login')}>Login</button>
                  <button type="button" onClick={() => onNavigate('/register')}>Register</button>
                  <button type="button" onClick={() => onNavigate('/en')}>Dashboard</button>
                </div>
                <div className="home-footer-col">
                  <h5>Legal</h5>
                  <button type="button" onClick={() => onNavigate('/privacy')}>Privacy</button>
                  <button type="button" onClick={() => onNavigate('/terms')}>Terms</button>
                  <button type="button" onClick={() => onNavigate('/en/mail-login')}>Mailbox Login</button>
                </div>
              </div>
            </div>
            <div className="home-footer-v2-bottom">
              <p>&copy; {new Date().getFullYear()} ShopayMail. Free temp mail &amp; custom inboxes for everyone.</p>
              <div className="home-footer-v2-badges">
                <span><Lock size={12} /> Encrypted auth</span>
                <span><Server size={12} /> Self-hosted</span>
                <span><Shield size={12} /> Open stack</span>
              </div>
            </div>
          </footer>
        </div>
      </div>
    </section>
  );
};