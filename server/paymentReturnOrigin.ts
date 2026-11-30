const trustedProductionHosts = new Set([
  "trueaxishq.com",
  "www.trueaxishq.com",
  "trueaxishq.manus.space",
  "skillbridge-gipzwtye.manus.space",
]);

/**
 * Checkout return URLs are created from a public token flow. Restrict them to
 * the known application hosts, an explicitly configured HTTPS SITE_ORIGIN,
 * and local/preview development rather than accepting any syntactically valid
 * URL as an open post-payment redirect.
 */
export function getTrustedPaymentReturnOrigin(origin: string): string | null {
  try {
    const url = new URL(origin);
    if (url.origin !== origin || url.username || url.password || url.pathname !== "/" || url.search || url.hash) return null;
    const local = url.protocol === "http:" && (url.hostname === "localhost" || url.hostname === "127.0.0.1");
    const preview = url.protocol === "https:" && url.hostname.endsWith(".manus.computer");
    const production = url.protocol === "https:" && trustedProductionHosts.has(url.hostname);
    // The checks above make this exact match safe without trusting sibling hosts
    // or normalizing a malformed SITE_ORIGIN into an allowed redirect target.
    const configured = url.protocol === "https:" && origin === process.env.SITE_ORIGIN;
    return local || preview || production || configured ? origin : null;
  } catch {
    return null;
  }
}
