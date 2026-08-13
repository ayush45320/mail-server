export const SITE_URL = 'https://mail.shopay.lol';

export const SITE_NAME = 'ShopayMail';

export const DEFAULT_TITLE =
  'ShopayMail — Free Temp Mail & Custom Inboxes | Shopay Mail Server';

export const DEFAULT_DESCRIPTION =
  'ShopayMail (Shopay Mail) is a free mail platform — instant temp email, mailbox login, custom domains, IMAP sync and developer API. Visit mail.shopay.lol.';

export const DEFAULT_KEYWORDS = [
  'ShopayMail',
  'Shopay Mail',
  'Shopay Mails',
  'Shopay mail server',
  'shopaymail',
  'temp mail',
  'disposable email',
  'free temp inbox',
  'custom domain email',
  'mail.shopay.lol',
].join(', ');

export type SeoProps = {
  title?: string;
  description?: string;
  path?: string;
  noindex?: boolean;
};

export function buildCanonical(path = '/') {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  if (normalized === '/') return SITE_URL;
  return `${SITE_URL}${normalized}`;
}

export function buildWebSiteJsonLd() {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: SITE_NAME,
    alternateName: ['Shopay Mail', 'Shopay Mails', 'Shopay Mail Server', 'shopaymail'],
    url: SITE_URL,
    description: DEFAULT_DESCRIPTION,
    inLanguage: 'en',
  };
}

export function buildOrganizationJsonLd() {
  return {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: SITE_NAME,
    alternateName: ['Shopay Mail', 'Shopay Mails'],
    url: SITE_URL,
    logo: `${SITE_URL}/favicon.svg`,
  };
}
