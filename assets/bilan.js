// Le bilan d'une campagne, sur une page : ce que la maison peut lire, imprimer, transmettre.
// La page se lit avec la session de la console ; elle ne montre que des compteurs, aucun membre.
import { $, call, cfg, clock, longDate, mountBrand, params, show } from "./kleis.js";

mountBrand();

const SIGNAL = { notification: "Une notification", approche: "La carte Wallet à l'approche", les_deux: "Une notification et la carte Wallet à l'approche" };
const pct = (part, whole) => (whole > 0 ? `${Math.round((part / whole) * 100)} %` : "");
const plural = (n, one, many) => `${n} ${n > 1 ? many : one}`;

function step(count, label, hint, total) {
  const el = document.createElement("div");
  const b = document.createElement("b");
  b.textContent = String(count);
  const span = document.createElement("span");
  span.textContent = label;
  const i = document.createElement("i");
  i.textContent = hint;
  el.append(b, span, i);
  el.style.setProperty("--w", total > 0 ? `${Math.round((count / total) * 100)}%` : "0%");
  return el;
}

function fact(label, value) {
  const row = document.createElement("div");
  const dt = document.createElement("dt");
  dt.textContent = label;
  const dd = document.createElement("dd");
  dd.textContent = value;
  row.append(dt, dd);
  return row;
}

async function client() {
  let access = { url: cfg.supabaseUrl, key: cfg.publishableKey };
  if (!access.key) {
    const { data } = await call("enroll", { query: { console: "1" } });
    if (data.ok) access = { url: data.url || cfg.supabaseUrl, key: data.key };
  }
  return access.key && access.url && window.supabase ? window.supabase.createClient(access.url, access.key) : null;
}

const id = params.get("c") ?? "";
const sb = /^[0-9a-f-]{36}$/i.test(id) ? await client() : null;
const session = sb ? (await sb.auth.getSession()).data.session : null;

if (!session) {
  show("denied");
} else {
  const [campaign, funnel] = await Promise.all([
    sb.from("campaigns").select("*, maisons(name), destinations(name), campaign_slots(start_time, end_time), zones(id)").eq("id", id).maybeSingle(),
    sb.from("campaign_funnel").select("*").eq("campaign_id", id).maybeSingle(),
  ]);
  const c = campaign.data;
  if (!c) {
    show("denied");
  } else {
    const f = { emises: 0, remises: 0, ouvertes: 0, annoncees: 0, honorees: 0, ...(funnel.data ?? {}) };
    for (const key of ["emises", "remises", "ouvertes", "annoncees", "honorees"]) f[key] = Number(f[key]) || 0;
    document.title = `KLEIS · Bilan · ${c.name}`;
    $("#b-maison").textContent = [c.maisons?.name, c.destinations?.name].filter(Boolean).join(" · ");
    $("#b-title").textContent = c.name;
    $("#b-period").textContent = `Du ${longDate(c.date_from)} au ${longDate(c.date_to)}.`;
    $("#b-funnel").replaceChildren(
      step(f.emises, "Émises", c.max_invitations == null ? "" : `plafond ${c.max_invitations}`, f.emises),
      step(f.remises, "Remises", pct(f.remises, f.emises), f.emises),
      step(f.ouvertes, "Ouvertes", pct(f.ouvertes, f.remises), f.emises),
      step(f.annoncees, "Annoncées", pct(f.annoncees, f.ouvertes), f.emises),
      step(f.honorees, "Honorées", pct(f.honorees, f.emises), f.emises),
    );
    $("#b-read").textContent = f.emises
      ? `Sur ${plural(f.emises, "invitation émise", "invitations émises")}, ${plural(f.honorees, "rencontre a été honorée", "rencontres ont été honorées")} en maison${f.honorees ? `, soit ${pct(f.honorees, f.emises)}` : ""}.`
      : "Aucune invitation n'a encore été émise pour cette campagne.";
    const slot = (c.campaign_slots ?? [])[0];
    const hour = (t) => String(t).slice(0, 5).replace(/^0?(\d+):(\d+)$/, "$1 h $2");
    $("#b-facts").replaceChildren(
      fact("L'attention", c.offer ?? ""),
      fact("Le signal", SIGNAL[c.signal] ?? SIGNAL.notification),
      ...(c.party === 2 ? [fact("Invitation", "Pour deux")] : []),
      ...(c.place_address ? [fact("Le lieu", [c.place_name, c.place_address].filter(Boolean).join(", "))] : []),
      ...(slot ? [fact("Le créneau", `${hour(slot.start_time)} à ${hour(slot.end_time)}`)] : []),
      ...(c.stock_total == null ? [] : [fact("Attentions remises", `${c.stock_used} sur ${c.stock_total}`)]),
    );
    const now = new Date();
    $("#b-date").textContent = `Bilan édité le ${longDate(now)} à ${clock(now)}`;
    $("#print").addEventListener("click", () => window.print());
    show("report");
  }
}
