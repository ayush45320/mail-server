import type { AppProps } from 'next/app';
import Head from 'next/head';
import { MailServerProvider } from '../src/context/MailServerContext';
import { BackgroundEffects } from '../src/components/BackgroundEffects';
import { DEFAULT_DESCRIPTION, DEFAULT_TITLE, SITE_NAME } from '../src/lib/seo';
import '../src/index.css';

export default function App({ Component, pageProps }: AppProps) {
  return (
    <>
      <Head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="theme-color" content="#6d28d9" />
        <meta name="title" content={DEFAULT_TITLE} />
        <meta name="description" content={DEFAULT_DESCRIPTION} />
        <meta name="apple-mobile-web-app-title" content={SITE_NAME} />
      </Head>
      <BackgroundEffects />
      <div className="app-bg" aria-hidden="true" />
      <div className="app-bg-aurora" aria-hidden="true">
        <div className="aurora-band aurora-band-1" />
        <div className="aurora-band aurora-band-2" />
        <div className="aurora-band aurora-band-3" />
      </div>
      <div className="app-bg-grid" aria-hidden="true" />
      <div className="app-bg-noise" aria-hidden="true" />
      <div className="app-bg-vignette" aria-hidden="true" />
      <div className="app-root">
        <MailServerProvider>
          <Component {...pageProps} />
        </MailServerProvider>
      </div>
    </>
  );
}

