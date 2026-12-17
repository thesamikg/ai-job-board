const productionOrigin = "https://airoboticsjob.com";
const localHosts = new Set(["localhost", "127.0.0.1", "[::1]"]);

// The Supabase session lives on the callback origin. Only local development
// should inherit the current port. Hosted aliases must return to production.
export function authRedirects(location = window.location) {
  const origin = localHosts.has(location.hostname) ? location.origin : productionOrigin;
  return {
    dashboard: new URL("/dashboard", origin).href,
    recovery: new URL("/login", origin).href,
  };
}
