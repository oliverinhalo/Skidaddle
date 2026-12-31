import { useEffect, useState } from 'react';
import { LEGAL_LINKS, SITE_NAME } from '../../shared/vars';

type Consent = 'accept' | 'reject';

function storedConsent(): Consent | null {
  try {
    const stored = localStorage.getItem('skiddadle.cookie-consent');
    return stored === 'accept' || stored === 'reject' ? stored : null;
  } catch {
    return null;
  }
}

/** Asks once, then remembers the choice. Analytics load only after acceptance. */
export function CookieConsent({ onAccept }: { onAccept: () => void }) {
  const [consent, setConsent] = useState<Consent | null>(storedConsent);

  useEffect(() => {
    if (consent === 'accept') onAccept();
  }, [consent, onAccept]);

  if (consent) return null;

  const decide = (value: Consent) => {
    try {
      localStorage.setItem('skiddadle.cookie-consent', value);
    } catch {
      // Storage off: the choice still applies for this visit.
    }
    setConsent(value);
  };

  return (
    <div className="cookie-consent">
      <p>We use cookies to make {SITE_NAME} work better. <a href={LEGAL_LINKS.privacy.href}>Learn more</a>.</p>
      <div className="cookie-consent-actions">
        <button type="button" onClick={() => decide('accept')}>Accept</button>
        <button type="button" onClick={() => decide('reject')}>Reject</button>
      </div>
    </div>
  );
}
