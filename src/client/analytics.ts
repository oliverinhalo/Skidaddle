/**
 * Non-essential analytics loaders.
 * These are only called after the user accepts the cookie banner.
 * Empty IDs keep the scripts off.
 */
const GA_MEASUREMENT_ID = '';
const CLOUDFLARE_ANALYTICS_TOKEN = '';

export function loadAnalytics(): void {
  if (GA_MEASUREMENT_ID) loadGoogleAnalytics(GA_MEASUREMENT_ID);
  if (CLOUDFLARE_ANALYTICS_TOKEN) loadCloudflareAnalytics(CLOUDFLARE_ANALYTICS_TOKEN);
}

function loadGoogleAnalytics(id: string): void {
  if (document.querySelector(`script[src*="${id}"]`)) return;

  const script = document.createElement('script');
  script.async = true;
  script.src = `https://www.googletagmanager.com/gtag/js?id=${id}`;
  document.head.appendChild(script);

  const win = window as Window & { dataLayer?: unknown[]; gtag?: (...args: unknown[]) => void };
  const layer = win.dataLayer ??= [];
  win.gtag = (...args: unknown[]) => {
    layer.push(args);
  };
  win.gtag('js', new Date());
  win.gtag('config', id);
}

function loadCloudflareAnalytics(token: string): void {
  if (document.querySelector('script[data-cf-beacon]')) return;

  const script = document.createElement('script');
  script.defer = true;
  script.src = 'https://static.cloudflareinsights.com/beacon.min.js';
  script.setAttribute('data-cf-beacon', JSON.stringify({ token }));
  document.head.appendChild(script);
}
