import React, { useMemo, useState } from 'react';

const KNOWN_DOMAINS = {
  razorpay: 'razorpay.com',
  swiggy: 'swiggy.com',
  zomato: 'zomato.com',
  zepto: 'zeptonow.com',
  phonepe: 'phonepe.com',
  cred: 'cred.club',
  meesho: 'meesho.com',
  flipkart: 'flipkart.com',
  groww: 'groww.in',
  'ather energy': 'atherenergy.com',
  blinkit: 'blinkit.com',
  'urban company': 'urbancompany.com',
  nykaa: 'nykaa.com',
  delhivery: 'delhivery.com',
  porter: 'porter.in',
  shiprocket: 'shiprocket.in',
  postman: 'postman.com',
  browserstack: 'browserstack.com',
  chargebee: 'chargebee.com',
  freshworks: 'freshworks.com',
  lenskart: 'lenskart.com',
  cars24: 'cars24.com',
  atlassian: 'atlassian.com',
  stripe: 'stripe.com',
  uber: 'uber.com',
  airbnb: 'airbnb.com',
  rippling: 'rippling.com',
  deel: 'deel.com',
  coinbase: 'coinbase.com',
  adobe: 'adobe.com',
  cisco: 'cisco.com',
  salesforce: 'salesforce.com',
  servicenow: 'servicenow.com',
  intuit: 'intuit.com',
  paypal: 'paypal.com',
  bureau: 'bureau.id',
  sprinto: 'sprinto.com',
  atlan: 'atlan.com',
  hasura: 'hasura.io',
  '1mg (tata 1mg)': '1mg.com',
  zoho: 'zoho.com',
  zerodha: 'zerodha.com',
  'goldman sachs': 'goldmansachs.com',
};

const MUTED_GRADIENTS = [
  'from-indigo-500/25 via-slate-500/15 to-sky-500/25 text-indigo-700 dark:text-indigo-200',
  'from-teal-500/25 via-slate-500/15 to-emerald-500/25 text-teal-700 dark:text-teal-200',
  'from-amber-500/25 via-slate-500/15 to-orange-500/25 text-amber-700 dark:text-amber-200',
  'from-violet-500/25 via-slate-500/15 to-fuchsia-500/25 text-violet-700 dark:text-violet-200',
  'from-sky-500/25 via-slate-500/15 to-cyan-500/25 text-sky-700 dark:text-sky-200',
  'from-rose-500/25 via-slate-500/15 to-amber-500/25 text-rose-700 dark:text-rose-200',
];

function hashString(str) {
  let h = 0;
  for (let i = 0; i < str.length; i += 1) {
    h = (h << 5) - h + str.charCodeAt(i);
    h |= 0;
  }
  return Math.abs(h);
}

function getInitials(name) {
  const words = (name || '?')
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return '?';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[1][0]}`.toUpperCase();
}

function resolveDomain(name, url) {
  const lower = (name || '').trim().toLowerCase();
  if (KNOWN_DOMAINS[lower]) return KNOWN_DOMAINS[lower];
  if (url) {
    try {
      const host = new URL(url).hostname.replace(/^www\./, '');
      const isAtsHost =
        host.includes('greenhouse.io') ||
        host.includes('lever.co') ||
        host.includes('ashbyhq.com') ||
        host.includes('smartrecruiters.com') ||
        host.includes('myworkdayjobs.com') ||
        host.includes('workable.com') ||
        host.includes('recruitee.com') ||
        host.includes('breezy.hr') ||
        host.includes('pinpointhq.com') ||
        host.includes('remotive.com') ||
        host.includes('jobicy.com') ||
        host.includes('weworkremotely.com');
      if (!isAtsHost && host.includes('.')) {
        return host;
      }
    } catch {
      // ignore invalid URL
    }
  }
  const slug = lower.replace(/[^a-z0-9]/g, '');
  return slug ? `${slug}.com` : '';
}

export default function CompanyAvatar({ name, url, size = 'md' }) {
  const [imgFailed, setImgFailed] = useState(false);

  const domain = useMemo(() => resolveDomain(name, url), [name, url]);
  const initials = useMemo(() => getInitials(name), [name]);
  const gradientClass = useMemo(
    () => MUTED_GRADIENTS[hashString(name || '') % MUTED_GRADIENTS.length],
    [name]
  );

  const sizeClass = size === 'sm' ? 'h-9 w-9 rounded-xl text-xs' : 'h-11 w-11 rounded-[14px] text-sm';
  const imgSizeClass = size === 'sm' ? 'h-5 w-5' : 'h-6 w-6';
  const logoSrc = domain ? `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=128` : '';

  return (
    <div
      data-symbiote-ignore
      className={`relative flex shrink-0 items-center justify-center overflow-hidden border border-slate-900/10 bg-white/80 shadow-sm dark:border-white/15 dark:bg-white/[0.06] ${sizeClass}`}
      aria-hidden="true"
    >
      {!imgFailed && logoSrc ? (
        <img
          src={logoSrc}
          alt=""
          loading="lazy"
          className={`${imgSizeClass} rounded-md object-contain`}
          onLoad={(e) => {
            if (e.currentTarget.naturalWidth <= 16) {
              setImgFailed(true);
            }
          }}
          onError={() => setImgFailed(true)}
        />
      ) : (
        <div
          className={`flex h-full w-full items-center justify-center bg-gradient-to-br font-display font-bold tracking-tight ${gradientClass}`}
        >
          {initials}
        </div>
      )}
    </div>
  );
}
