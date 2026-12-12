const reserved = new Set([
  "www",
  "admin",
  "superadmin",
  "api",
  "mail",
  "support",
  "app",
  "static",
  "assets",
  "localhost",
]);
export function validSlug(value) {
  return (
    typeof value === "string" &&
    /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(value) &&
    !reserved.has(value)
  );
}
export function tenantFromHost(host, domain) {
  if (typeof host !== "string" || /[\s/@,]/.test(host)) return null;
  const name = host.toLowerCase().replace(/:\d+$/, "");
  const base = domain.toLowerCase();
  if (!name.endsWith("." + base)) return null;
  const slug = name.slice(0, -base.length - 1);
  return validSlug(slug) ? slug : null;
}
