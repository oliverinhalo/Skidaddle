import { useEffect, useState } from 'react';

type Consent = 'accept' | 'reject' | null;

/**
 * Cookie consent banner.
 * Shows only until the user has made a choice. Once a choice is stored,
 * nothing is rendered, and non-essential analytics may load (via onAccept).
 */
export function CookieConsent({ onAccept, onReject }: { onAccept: () => void; onReject: () => void }) {
  const [shown, setShown] = useState(false);
  const [consent, setConsent] = useState<Consent>(null);

  useEffect(() => {
    const stored = localStorage.getItem('cookie-consent');
    if (stored === 'accept' || stored === 'reject') {
      setConsent(stored);
      if (stored === 'accept') onAccept();
      else onReject();
      return;
    }
    setShown(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!shown || consent) return null;

  const decide = (value: Exclude<Consent, null>) => {
    localStorage.setItem('cookie-consent', value);
    setConsent(value);
    if (value === 'accept') onAccept();
    else onReject();
  };

  return (
    <div style={{ position: 'fixed', bottom: 0, left: 0, right: 0, background: '#111', color: '#fff', padding: '1rem', textAlign: 'center', fontSize: '.9rem', zIndex: 9999 }}>
      <p>We use cookies to make Skiddadle work better. <a href="/privacy.html" style={{ color: '#ffd700' }}>Learn more</a>.</p>
      <button onClick={() => decide('accept')}>Accept</button>
      <button onClick={() => decide('reject')}>Reject</button>
    </div>
  );
}
