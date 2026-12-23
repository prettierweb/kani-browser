// URL classification and navigation security rules for Kani.

const isWeb = (u) => {
  try {
    return ['http:', 'https:'].includes(new URL(u).protocol);
  } catch {
    return false;
  }
};

// Local files (your own index.html and the like) open when you ask for them, and their links may go to other
// local files. A web page can never send you to one.
const isFile = (u) => /^file:\/\//i.test(String(u || ''));
const isMd = (u) => /^kani-md:\/\//i.test(String(u || ''));

// Links for an app on this PC (claude://, zoommtg://) go on to Chromium, which asks Kani (the openExternal
// permission) before Windows opens them. Schemes Windows has been attacked through never do.
const NEVER = /^(file|javascript|vbscript|data|blob|about|chrome|devtools|ms-msdt|search-ms|search|ms-officecmd|ms-word|ms-excel|ms-powerpoint|ms-cxh|ms-cxh-full|ms-appinstaller|shell|res|its|mk|hcp|kani|kani-mail|kani-img|kani-md)$/i;
const appLink = (u) => {
  const m = /^([a-z][a-z0-9+.-]*):/i.exec(String(u || ''));
  return !!m && !isWeb(u) && !NEVER.test(m[1]);
};
const mayNavigate = (u) => isWeb(u) || /^(about:blank|chrome-extension:\/\/)/.test(u) || appLink(u);

// Signing in. Pages on these hosts, or with a sign-in path, are never blocked: blockers break logins.
const AUTH_HOSTS = /(^|\.)(accounts\.google\.com|appleid\.apple\.com|idmsa\.apple\.com|login\.live\.com|login\.microsoftonline\.com|account\.proton\.me|auth0\.com|okta\.com)$/i;
const AUTH_PATH = /\/(login|log-in|signin|sign-in|sign_in|logon|auth|oauth2?|authorize|sso|session|onboarding|flow\/login|account\/begin|challenge|verify)(\/|\?|$|\.)/i;
// The sign-in hosts themselves (not a path that only looks like one): Kani never recolours these pages (main.js lookOf).
const signInHost = (u) => {
  try {
    return AUTH_HOSTS.test(new URL(u).hostname);
  } catch {
    return false;
  }
};
const signIn = (u) => {
  try {
    const x = new URL(u);
    return AUTH_HOSTS.test(x.hostname) || AUTH_PATH.test(x.pathname);
  } catch {
    return false;
  }
};

const ANTIBOT = /(^|\.)(arkoselabs\.com|arkoselabs\.cn|funcaptcha\.com|castle\.io|hcaptcha\.com|recaptcha\.net|challenges\.cloudflare\.com|perimeterx\.net|px-cdn\.net|px-cloud\.net|px-client\.net|pxchk\.net|protechts\.net|datadome\.co|captcha-delivery\.com|kasada\.io|fingerprint\.com|fpjs\.io|appleid\.cdn-apple\.com|gstatic\.com|apis\.google\.com)$/i;
const antiBot = (u) => {
  try {
    const x = new URL(u);
    return ANTIBOT.test(x.hostname) || (x.hostname === 'www.google.com' && /^\/recaptcha\//.test(x.pathname));
  } catch {
    return false;
  }
};

// Shopping. Store, cart and checkout pages are never blocked.
const SHOP_HOST = /^(shop|store|checkout|pay|direct|buy|cart)\./i;
const SHOP_PATH = /\/(cart|checkout|basket|bag|buy[^/]*|shop[^/]*|store|products?|payments?|pay|orders?|purchase)(\/|\?|$|\.)/i;
const shopping = (u) => {
  try {
    const x = new URL(u);
    return SHOP_HOST.test(x.hostname) || SHOP_PATH.test(x.pathname);
  } catch {
    return false;
  }
};

const PAY = /(^|\.)(paypal\.com|paypalobjects\.com|stripe\.com|stripe\.network|adyen\.com|adyenpayments\.com|braintreegateway\.com|braintree-api\.com|klarna\.com|klarnaservices\.com|klarnacdn\.net|affirm\.com|afterpay\.com|clearpay\.co\.uk|sezzle\.com|cardinalcommerce\.com|cybersource\.com|checkout\.com|authorize\.net|worldpay\.com|shopify\.com|shopifycdn\.com|shop\.app|pay\.google\.com|payments\.amazon\.com|applepay\.cdn-apple\.com|queue-it\.net|queue-it\.com|riskified\.com|signifyd\.com|forter\.com)$/i;
const payment = (u) => {
  try {
    return PAY.test(new URL(u).hostname);
  } catch {
    return false;
  }
};

module.exports = { isWeb, isFile, isMd, NEVER, appLink, mayNavigate, signIn, signInHost, antiBot, shopping, payment };
