/** Shared product values. Edit names, prices and legal wording here. */
export const SITE_NAME = 'Skidaddle';
export const CONTACT_EMAIL = 'jacob@jacoblevy.co.uk';
/** The same website with the same games, whichever of these it is opened at. */
export const ADDRESSES = ['skidaddle.jacoblevy.co.uk', 'skiddadle.jacoblevy.co.uk', 'skiddadle.jacobelilevy.workers.dev'];
export const ACCOUNT_TITLE = 'Accounts & scores';

export const LEGAL_LINKS = {
  terms: { href: '/terms', label: 'Terms of Service', consentLabel: 'Terms of Service' },
  privacy: { href: '/privacy', label: 'Privacy Policy', consentLabel: 'Privacy Policy' },
  refunds: { href: '/refunds', label: 'Refund & Virtual Goods Policy', consentLabel: 'digital refund waiver' },
} as const;

export const LEGAL_MENU = [LEGAL_LINKS.terms, LEGAL_LINKS.privacy, LEGAL_LINKS.refunds] as const;

export const LEGAL_CONSENT_ERROR =
  `Please agree to the ${LEGAL_LINKS.terms.consentLabel}, ${LEGAL_LINKS.privacy.consentLabel}, and ${LEGAL_LINKS.refunds.consentLabel} before buying.`;

export interface HostPassInfo {
  /** Price in pence, which is how payments are stored. */
  amount: number;
  description: string;
  label: string;
}

export const HOST_PASSES = {
  game: { amount: 100, description: `${SITE_NAME} single-game hosting pass`, label: 'Buy one game' },
  lifetime: { amount: 1000, description: `${SITE_NAME} lifetime hosting pass`, label: 'Buy lifetime hosting' },
} as const satisfies Record<string, HostPassInfo>;

export type HostPass = keyof typeof HOST_PASSES;

export const passPounds = (pass: HostPass) => HOST_PASSES[pass].amount / 100;

export const formatPrice = (pence: number) => {
  const pounds = pence / 100;
  return `£${Number.isInteger(pounds) ? pounds : pounds.toFixed(2)}`;
};

export const passButtonLabel = (pass: HostPass) =>
  `${HOST_PASSES[pass].label} · ${formatPrice(HOST_PASSES[pass].amount)}`;

/** Analytics stay off while these are empty. */
export const ANALYTICS = {
  googleMeasurementId: '',
  cloudflareToken: '',
} as const;
