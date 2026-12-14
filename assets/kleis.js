// Outils communs aux pages KLEIS. Aucune dépendance.

export const cfg = window.KLEIS_CONFIG ?? {};
export const params = new URLSearchParams(location.search);
export const $ = (selector, root = document) => root.querySelector(selector);

/** Le signe KLEIS : cercle entrouvert au sommet, point dans l'ouverture (docs/brand.md). */
export function signe() {
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80" fill="none" aria-hidden="true">' +
    '<circle cx="40" cy="40" r="26" stroke="currentColor" stroke-width="3" pathLength="100" stroke-dasharray="86 14" transform="rotate(-64.8 40 40)"/>' +
    '<circle cx="40" cy="14" r="4" fill="currentColor"/></svg>'
  );
}

/** Pose le signe dans chaque élément marqué data-signe. */
export function mountBrand() {
  for (const el of document.querySelectorAll("[data-signe]")) el.innerHTML = signe();
}

/** Appelle une fonction KLEIS. Ne lève jamais : { status, data }, status 0 si le réseau manque. */
export async function call(name, { method = "GET", query, body } = {}) {
  try {
    const url = new URL(`${cfg.functions}/${name}`);
    for (const [k, v] of Object.entries(query ?? {})) url.searchParams.set(k, v);
    const res = await fetch(url, {
      method,
      headers: body ? { "content-type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    return { status: res.status, data: data ?? {} };
  } catch {
    return { status: 0, data: {} };
  }
}

const pad = (n) => String(n).padStart(2, "0");

/** Date du jour au format AAAA-MM-JJ, décalée de `days` jours. */
export function isoDay(days = 0) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** « 20 décembre 2026 » à partir de AAAA-MM-JJ ou d'un instant ISO. */
export function longDate(value) {
  if (!value) return "";
  const d = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T12:00:00`) : new Date(value);
  return new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", year: "numeric" }).format(d);
}

/** « 18 h 00 » à partir d'un instant ISO. */
export function clock(value) {
  const d = new Date(value);
  return `${d.getHours()} h ${pad(d.getMinutes())}`;
}

/** Affiche une seule des sections marquées data-view. */
export function show(name) {
  for (const el of document.querySelectorAll("[data-view]")) {
    el.hidden = el.dataset.view !== name;
    if (!el.hidden) {
      el.classList.remove("fade");
      void el.offsetWidth;
      el.classList.add("fade");
    }
  }
}
