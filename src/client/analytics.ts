/**
 * Non-essential analytics loaders.
 * These must only be called after the user has accepted the cookie banner.
 * Replace the placeholder IDs with real values before launch.
 */
const GA_MEASUREMENT_ID = '';
const CLOUDFLARE_ANALYTICS_TOKEN = '';

export function loadAnalytics(): void {
  loadGoogleAnalytics();
  loadCloudflareAnalytics();
}

function loadGoogleAnalytics(): void {
  if (!GA_MEASUREMENT_ID || GA_MEASUREMENT_ID.startsWith('[')) return;
  if (document.querySelector(`script[src*="${GA_MEASUREMENT_ID}"]`)) return;

  const script = document.createElement('script');
  script.async = true;
  script.src = `https://www.googletagmanager.com/gtag/js?id=${GA_MEASUREMENT_ID}`;
  document.head.appendChild(script);

  const win = window as unknown as { dataLayer: unknown[]; gtag: (...args: unknown[]) => void };
  win.dataLayer = win.dataLayer || [];
  win.gtag = function gtag() {
    // Match the standard gtag.js snippet: push the arguments object.
    // eslint-disable-next-line prefer-rest-params
    win.dataLayer.push(arguments);
  };
  win.gtag('js', new Date());
  win.gtag('config', GA_MEASUREMENT_ID);
}

function loadCloudflareAnalytics(): void {
  if (!CLOUDFLARE_ANALYTICS_TOKEN || CLOUDFLARE_ANALYTICS_TOKEN.startsWith('[')) return;
  if (document.querySelector('script[data-cf-beacon]')) return;

  const script = document.createElement('script');
  script.defer = true;
  script.src = 'https://static.cloudflareinsights.com/beacon.min.js';
  script.setAttribute('data-cf-beacon', JSON.stringify({ token: CLOUDFLARE_ANALYTICS_TOKEN }));
  document.head.appendChild(script);
}
