// Console de campagne. Elle lit et écrit directement dans la base, sous le compte de la personne connectée :
// ce sont les règles d'accès de la base (RLS) qui décident de ce que chacun voit, pas cette page.
//   admin   : tout, et peut créer, modifier, activer une campagne
//   maison  : ses campagnes et leur entonnoir, en lecture
//   palace  : ses membres et ses rencontres, en lecture
import { $, call, cfg, clock, longDate, mountBrand, show } from "./kleis.js";
import { artworkFiles, bannerFile, drawPreview, loadImage, logoFiles, readImage } from "./habillage.js";
import { createZoneMap } from "./carte.js";

mountBrand();

/** Petit constructeur d'éléments. Tout texte passe par des nœuds de texte : rien n'est interprété comme du HTML. */
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === false || value == null) continue;
    if (key === "class") el.className = value;
    else if (key.startsWith("on")) el.addEventListener(key.slice(2), value);
    else el.setAttribute(key, value === true ? "" : value);
  }
  el.append(...kids.flat().filter((kid) => kid != null && kid !== false));
  return el;
}

const STATUS = { draft: "Brouillon", active: "En cours", paused: "En pause", ended: "Terminée" };
const DAYS = [[1, "L", "lun."], [2, "M", "mar."], [3, "M", "mer."], [4, "J", "jeu."], [5, "V", "ven."], [6, "S", "sam."], [0, "D", "dim."]];
const SAMPLE_NAME = "Camille";
const DEFAULT_NEAR = "Une attention vous attend à deux pas.";

const hour = (time) => {
  const [hh, mm] = String(time).split(":");
  return `${Number(hh)} h ${mm}`;
};
const rate = (part, whole) => (whole > 0 ? `${Math.round((part / whole) * 100)} %` : "");
const plural = (n, one, many) => `${n} ${n > 1 ? many : one}`;

let sb = null;
let role = null;
let editing = null;
let state = { campaigns: [], funnel: new Map(), palaces: [], hosts: [], scanners: [], maisons: [], destinations: [], concierge: [] };

// ---------- Connexion

async function enter(session) {
  $("#email").textContent = session.user.email ?? "";
  $("#who").hidden = false;
  const { data: me } = await sb.from("staff").select("role").eq("user_id", session.user.id).maybeSingle();
  if (!me) return show("denied");
  role = me.role;
  await load();
  show("board");
}

$("#login").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.target;
  const button = form.querySelector("button");
  $("#login-error").textContent = "";
  button.disabled = true;
  const { data, error } = await sb.auth.signInWithPassword({ email: form.email.value.trim(), password: form.password.value });
  button.disabled = false;
  form.password.value = "";
  if (error || !data.session) {
    $("#login-error").textContent = "Adresse ou mot de passe incorrect.";
    return;
  }
  await enter(data.session);
});

$("#logout").addEventListener("click", async () => {
  await sb.auth.signOut();
  role = null;
  $("#who").hidden = true;
  show("login");
});

// ---------- Lecture

async function load() {
  const admin = role === "admin";
  const concierge = admin || role === "palace";
  const [funnel, campaigns, palaces, hosts, scanners, maisons, destinations, received] = await Promise.all([
    sb.from("campaign_funnel").select("*"),
    sb.from("campaigns").select("*, maisons(name, logo_path), destinations(name), campaign_slots(*), zones(*)").order("created_at"),
    sb.from("palace_summary").select("*").order("name"),
    admin ? sb.from("palaces").select("id, slug") : { data: [] },
    admin ? sb.from("scanners").select("id, label, active, maisons(name)").order("created_at") : { data: [] },
    sb.from("maisons").select("id, name, secteur, logo_path").order("name"),
    sb.from("destinations").select("id, name").order("name"),
    concierge ? sb.rpc("kleis_conciergerie") : { data: [] },
  ]);
  const failed = [funnel, campaigns, palaces, hosts, scanners, maisons, destinations].find((r) => r.error);
  notice(failed ? `Les données n'ont pas pu être lues : ${failed.error.message}` : "");

  state = {
    campaigns: campaigns.data ?? [],
    funnel: new Map((funnel.data ?? []).map((row) => [row.campaign_id, row])),
    palaces: palaces.data ?? [],
    hosts: hosts.data ?? [],
    scanners: scanners.data ?? [],
    maisons: maisons.data ?? [],
    destinations: destinations.data ?? [],
    concierge: received.data ?? [],
  };
  $("#concierge-section").hidden = !concierge;
  if (concierge) renderConcierge();
  $("#new").hidden = !admin;
  $("#scanners-section").hidden = !admin;
  renderCampaigns();
  renderPalaces();
  if (admin) renderScanners();
}

function notice(text, good = false) {
  $("#banner").textContent = text;
  $("#banner").hidden = !text;
  $("#banner").classList.toggle("ok", good);
}

// ---------- Campagnes

function slotText(slot) {
  const days = slot.weekdays ?? [];
  const when = days.length === 7 ? "tous les jours" : DAYS.filter(([d]) => days.includes(d)).map(([, , name]) => name).join(" ");
  return `${when}, ${hour(slot.start_time)} à ${hour(slot.end_time)}`;
}

function renderCampaigns() {
  const admin = role === "admin";
  const cards = state.campaigns.map((c) => {
    const f = state.funnel.get(c.id) ?? { emises: 0, remises: 0, ouvertes: 0, honorees: 0, annoncees: 0 };
    const step = (count, label, hint) => {
      const el = h("div", {}, h("b", {}, String(count)), h("span", {}, label), h("i", {}, hint));
      el.style.setProperty("--w", f.emises > 0 ? `${Math.round((count / f.emises) * 100)}%` : "0%");
      return el;
    };
    const stock = c.stock_total == null ? null : `stock ${c.stock_used} / ${c.stock_total}`;
    const meta = [
      `Du ${longDate(c.date_from)} au ${longDate(c.date_to)}`,
      ...(c.campaign_slots ?? []).map(slotText),
      plural((c.zones ?? []).length, "zone", "zones"),
      stock,
      c.party === 2 ? "pour deux" : null,
      Number(f.annoncees) > 0 ? plural(Number(f.annoncees), "venue annoncée", "venues annoncées") : null,
    ].filter(Boolean);

    return h(
      "article",
      { class: "card campaign" },
      h(
        "header",
        {},
        h("div", {}, h("h3", {}, c.name), h("p", { class: "note" }, [c.maisons?.name, c.destinations?.name, c.season].filter(Boolean).join(" · "))),
        waveOf(c)
          ? h("span", { class: "pill live" }, `En direct jusqu'à ${clock(c.instant_until)}`)
          : h("span", { class: `pill ${c.status}` }, STATUS[c.status] ?? c.status),
      ),
      h("p", { class: "quote" }, c.message.replaceAll("{prenom}", SAMPLE_NAME)),
      h(
        "div",
        { class: "funnel" },
        step(f.emises, "Émises", c.max_invitations == null ? "" : `plafond ${c.max_invitations}`),
        step(f.remises, "Remises", rate(f.remises, f.emises)),
        step(f.ouvertes, "Ouvertes", rate(f.ouvertes, f.remises)),
        step(f.honorees, "Honorées", rate(f.honorees, f.emises)),
      ),
      h("p", { class: "meta" }, meta.join(" · ")),
      h(
        "div",
        { class: "actions" },
        admin && c.status !== "ended" && h("button", { class: "btn small", type: "button", onclick: () => trigger(c) }, "Déclencher maintenant"),
        admin &&
          c.status !== "ended" &&
          h("button", { class: "btn small ghost", type: "button", onclick: () => toggle(c) }, c.status === "active" ? "Mettre en pause" : "Activer"),
        admin && h("button", { class: "btn small ghost", type: "button", onclick: () => openEditor(c) }, "Modifier"),
        h("a", { class: "btn small ghost", href: `bilan.html?c=${c.id}`, target: "_blank", rel: "noopener" }, "Bilan"),
      ),
    );
  });
  $("#campaigns").replaceChildren(...(cards.length ? cards : [h("p", { class: "empty" }, "Aucune campagne à afficher.")]));
}

// ---------- L'habillage de l'invitation : logo de la maison, visuel de la campagne

const publicUrl = (path) => `${access.url}/storage/v1/object/public/visuels/${path}`;
/** Ce que l'éditeur a en main : la bannière (image), si elle vient d'être choisie, et le logo de la maison. */
let dress = { banner: null, fresh: false, logo: null };

async function deposit(path, files) {
  for (const file of files) {
    const { error } = await sb.storage
      .from("visuels")
      .upload(`${path}/${file.name}`, file.blob, { contentType: file.type ?? "image/png", cacheControl: "31536000" });
    if (error) throw new Error(error.message);
  }
}

/** Compose le visuel d'une campagne, le dépose, et l'attache à la campagne. */
async function dressCampaign(id, content, { fresh = false, bannerPath = null } = {}) {
  const path = `campagnes/${id}/${Date.now()}`;
  const files = await artworkFiles(content);
  if (content.banner && fresh) {
    const file = await bannerFile(content.banner);
    await deposit(path, [file]);
    bannerPath = `${path}/${file.name}`;
  }
  await deposit(path, files);
  const { error } = await sb.from("campaigns").update({ artwork_path: path, banner_path: content.banner ? bannerPath : null }).eq("id", id);
  if (error) throw new Error(error.message);
}

const hours = (time) => String(time || "18:00").slice(0, 5).replace(/^0?(\d+):(\d+)$/, "$1 h $2");
let drawing = 0;
function refreshPreview() {
  const turn = ++drawing;
  setTimeout(() => {
    if (turn !== drawing) return;
    const maison = state.maisons.find((m) => m.id === form.maison_id.value);
    drawPreview($("#card-preview"), {
      content: {
        banner: dress.banner,
        title: form.name.value.trim() || "Titre de l'expérience",
        place: form.place_name.value.trim(),
        address: form.place_address.value.trim(),
      },
      maison: maison?.name ?? "",
      logo: dress.logo,
      until: hours(form.end_time.value),
    }).catch(() => {});
  }, 120);
}

/** Charge le logo déjà déposé de la maison choisie, pour l'aperçu. */
async function showMaisonLogo() {
  const maison = state.maisons.find((m) => m.id === form.maison_id.value);
  dress.logo = null;
  $("#maison-name").value = maison?.name ?? "";
  $("#logo-note").textContent = maison?.logo_path
    ? "Un logo est en place pour cette maison. En choisir un autre le remplace, pour toutes ses campagnes."
    : "Sombre sur fond transparent de préférence. Il remplace le signe KLEIS en tête du pass et sur la notification, pour toutes les campagnes de cette maison.";
  if (maison?.logo_path) dress.logo = await loadImage(`${publicUrl(maison.logo_path)}/primaryLogo@3x.png`).catch(() => null);
  refreshPreview();
}

/** La vague en cours d'une campagne, si elle n'est pas refermée. */
function waveOf(campaign) {
  return campaign.instant_until && new Date(campaign.instant_until) > new Date() && campaign.status === "active";
}

/** « Déclencher maintenant » : la campagne s'ouvre sur-le-champ pour deux heures, et les invitations partent. */
async function trigger(campaign) {
  // Une campagne d'avant l'habillage n'a pas encore son visuel : on le compose avant d'inviter.
  if (!campaign.artwork_path) {
    try {
      const banner = campaign.banner_path ? await loadImage(publicUrl(campaign.banner_path)) : null;
      await dressCampaign(
        campaign.id,
        { banner, title: campaign.name, place: campaign.place_name ?? "", address: campaign.place_address ?? "" },
        { bannerPath: campaign.banner_path },
      );
    } catch {
      // Sans visuel, le pass garde son habillage par défaut : l'invitation part quand même.
    }
  }
  const { data, error } = await sb.rpc("kleis_declencher", { p_campaign: campaign.id, p_minutes: 120 });
  await load();
  if (error) return notice(error.message);
  notice(`« ${campaign.name} » est déclenchée : les invitations partent dans les secondes qui suivent. Fin à ${clock(data)}.`, true);
  // L'entonnoir se met à jour quand les téléphones ont répondu.
  setTimeout(async () => {
    const text = $("#banner").textContent;
    await load();
    notice(text, true);
  }, 9000);
}

/** Activer ou suspendre. Suspendre retire aussitôt les invitations en cours : le pass revient au repos. */
async function toggle(campaign) {
  const next = campaign.status === "active" ? "paused" : "active";
  const { error } = await sb.rpc("kleis_etat", { p_campaign: campaign.id, p_status: next });
  await load();
  if (error) return notice(error.message);
  if (next === "paused") notice(`« ${campaign.name} » est suspendue : ses invitations en cours sont retirées des téléphones.`, true);
}

// ---------- Maisons d'accueil et postes

function copyButton(label, url) {
  const button = h("button", { class: "link", type: "button" }, label);
  button.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(url);
      button.textContent = "Lien copié";
    } catch {
      button.replaceWith(h("a", { href: url }, url));
    }
  });
  return button;
}

function table(head, rows) {
  if (!rows.length) return h("p", { class: "empty" }, "Rien à afficher pour l'instant.");
  return h(
    "table",
    { class: "list" },
    h("thead", {}, h("tr", {}, head.map(([label, cls]) => h("th", { class: cls }, label)))),
    h("tbody", {}, rows.map((cells) => h("tr", {}, cells.map((cell, i) => h("td", { class: head[i][1] }, cell))))),
  );
}

function renderPalaces() {
  const slugs = new Map(state.hosts.map((p) => [p.id, p.slug]));
  const head = [["Maison d'accueil"], ["Membres", "num"], ["Rencontres", "num"], ...(role === "admin" ? [["Adhésion"]] : [])];
  const rows = state.palaces.map((p) => [
    p.name,
    String(p.membres),
    String(p.rencontres),
    ...(role === "admin"
      ? [slugs.has(p.palace_id) ? copyButton("Copier le lien d'adhésion", new URL(`./?p=${encodeURIComponent(slugs.get(p.palace_id))}`, location.href).href) : ""]
      : []),
  ]);
  $("#palaces").replaceChildren(table(head, rows));
}

const RECEIVED = { emise: "Envoyée", remise: "Reçue", ouverte: "Ouverte", honoree: "Honorée", expiree: "Refermée" };
/** La conciergerie : qui a reçu quoi. Le concierge peut en parler à son hôte ; il ne voit aucun chiffre. */
function renderConcierge() {
  const admin = role === "admin";
  const head = [["Hôte"], ...(admin ? [["Maison d'accueil"]] : []), ["Invitation"], ["État"], ["Reçue le"]];
  const rows = state.concierge.map((r) => [
    [r.first_name, r.last_name].filter(Boolean).join(" "),
    ...(admin ? [r.palace] : []),
    `${r.maison} · ${r.experience}`,
    (RECEIVED[r.status] ?? r.status) + (r.coming && r.status !== "honoree" && r.status !== "expiree" ? ", venue annoncée" : ""),
    `${longDate(r.sent_at)}, ${clock(r.sent_at)}`,
  ]);
  $("#concierge").replaceChildren(rows.length ? table(head, rows) : h("p", { class: "empty" }, "Aucune invitation reçue pour l'instant."));
}

function renderScanners() {
  const rows = state.scanners.map((s) => [
    s.label,
    s.maisons?.name ?? "",
    s.active ? "Ouvert" : "Fermé",
    copyButton("Copier le lien du poste", new URL(`scan.html?poste=${s.id}`, location.href).href),
  ]);
  $("#scanners").replaceChildren(table([["Poste"], ["Maison"], ["État"], ["Lien"]], rows));
}

// ---------- Éditeur de campagne

const form = $("#campaign");
const dialog = $("#editor");

function field(label, attrs) {
  return h("label", { class: "field" }, h("span", {}, label), h("input", attrs));
}

function zoneRow(zone = {}) {
  const row = h(
    "div",
    { class: "zone" },
    field("Nom", { name: "zone_name", value: zone.name ?? "", maxlength: 60 }),
    field("Latitude", { name: "zone_lat", value: zone.latitude ?? "", inputmode: "decimal" }),
    field("Longitude", { name: "zone_lng", value: zone.longitude ?? "", inputmode: "decimal" }),
    field("Rayon (m)", { name: "zone_radius", value: zone.radius_m ?? 100, type: "number", min: 10, max: 2000 }),
    h("button", { class: "link", type: "button", onclick: () => (row.remove(), zoneMap?.draw()) }, "Retirer"),
  );
  row.addEventListener("input", () => zoneMap?.draw());
  return row;
}

// ---------- La carte des zones

const MAX_ZONES = 10;
/** Les zones saisies qui tiennent debout, dans l'ordre : ce que la carte dessine. */
function drawnZones() {
  const number = (input) => Number(String(input.value).trim().replace(",", "."));
  return [...$("#zones").children]
    .map((row) => {
      const [, lat, lng, radius] = row.querySelectorAll("input");
      return { latitude: number(lat), longitude: number(lng), radius_m: number(radius), filled: lat.value.trim() !== "" && lng.value.trim() !== "" };
    })
    .filter((z) => z.filled && Math.abs(z.latitude) <= 90 && Math.abs(z.longitude) <= 180 && z.radius_m > 0);
}
const ZONE_HELP = $("#zone-note").textContent;
const zoneMap = createZoneMap($("#zone-map"), {
  getZones: drawnZones,
  addZone: (zone) => {
    const label = form.place_name.value.trim() || "Zone";
    $("#zones").append(zoneRow({ ...zone, name: `${label} ${$("#zones").children.length + 1}` }));
    $("#zone-note").textContent = ZONE_HELP;
  },
  radius: () => Math.min(500, Math.max(25, Number($("#zone-radius").value) || 150)),
  tracing: () => $("#trace").checked,
  max: MAX_ZONES,
  onFull: () => {
    $("#zone-note").textContent = "Dix zones : c'est ce qu'un pass peut surveiller. Agrandissez le rayon pour couvrir plus long avec moins de zones.";
  },
});
if (!zoneMap) $("#zone-map").hidden = $(".map-tools").hidden = true;
$("#zone-undo").addEventListener("click", () => {
  $("#zones").lastElementChild?.remove();
  $("#zone-note").textContent = ZONE_HELP;
  zoneMap?.draw();
});
$("#zone-clear").addEventListener("click", () => {
  $("#zones").replaceChildren();
  $("#zone-note").textContent = ZONE_HELP;
  zoneMap?.draw();
});

const SIGNAL_NOTES = {
  notification: "L'invité reçoit une notification à l'émission et l'efface quand il veut. Rien d'autre ne s'affiche sur son téléphone.",
  approche: "Aucune notification. Le pass se montre sur l'écran verrouillé quand l'invité entre dans une zone, et s'en retire quand il en sort ou que l'invitation prend fin. L'invité ne peut pas l'écarter tant qu'il est dans la zone.",
  les_deux: "Une notification à l'émission, plus la carte Wallet tant que l'invité est dans une zone.",
};
function showSignal() {
  $("#signal-note").textContent = SIGNAL_NOTES[form.signal.value] ?? "";
  const zoned = form.signal.value !== "notification";
  $("#zone-block").hidden = !zoned;
  if (zoned) requestAnimationFrame(() => (zoneMap?.resize(), zoneMap?.draw({ fit: true })));
}
form.signal.addEventListener("change", showSignal);

function preview() {
  const text = form.message.value;
  $("#message-count").textContent = `${text.length} / 140`;
  $("#message-preview").textContent = text ? `Sur le pass : « ${text.replaceAll("{prenom}", SAMPLE_NAME)} »` : "";
}
form.message.addEventListener("input", preview);
form.maison_id.addEventListener("change", () => {
  const maison = state.maisons.find((m) => m.id === form.maison_id.value);
  if (maison && !editing) form.secteur.value = maison.secteur;
});
$("#add-zone").addEventListener("click", () => $("#zones").append(zoneRow()));

for (const name of ["name", "place_name", "place_address", "end_time"]) form[name].addEventListener("input", refreshPreview);
form.maison_id.addEventListener("change", showMaisonLogo);

$("#banner-file").addEventListener("change", async (event) => {
  const file = event.target.files[0];
  if (!file) return;
  try {
    dress.banner = await readImage(file);
    dress.fresh = true;
    $("#banner-remove").hidden = false;
    refreshPreview();
  } catch (e) {
    event.target.value = "";
    $("#campaign-error").textContent = e.message;
  }
});

$("#banner-remove").addEventListener("click", () => {
  dress.banner = null;
  dress.fresh = false;
  $("#banner-file").value = "";
  $("#banner-remove").hidden = true;
  refreshPreview();
});

// Le nom, comme le logo, appartient à la maison : il est enregistré tout de suite, pour toutes ses campagnes.
$("#maison-name").addEventListener("change", async (event) => {
  const maison = state.maisons.find((m) => m.id === form.maison_id.value);
  const name = event.target.value.trim();
  if (!maison || name === maison.name) return;
  if (name.length < 2) {
    event.target.value = maison.name;
    return;
  }
  const { error } = await sb.from("maisons").update({ name }).eq("id", maison.id);
  if (error) {
    event.target.value = maison.name;
    $("#logo-note").textContent = `Le nom n'a pas pu être enregistré : ${error.message}`;
    return;
  }
  maison.name = name;
  const option = [...form.maison_id.options].find((o) => o.value === maison.id);
  if (option) option.textContent = name;
  $("#logo-note").textContent = `Nom enregistré : « ${name} » signera les prochaines notifications de cette maison.`;
  await sb.rpc("kleis_rhabiller", { p_maison: maison.id });
  refreshPreview();
});

// Le logo appartient à la maison : il est déposé tout de suite, sans attendre l'enregistrement de la campagne.
$("#logo-file").addEventListener("change", async (event) => {
  const file = event.target.files[0];
  const maison = state.maisons.find((m) => m.id === form.maison_id.value);
  if (!file || !maison) return;
  $("#logo-note").textContent = "Un instant, le logo est préparé puis déposé.";
  try {
    const image = await readImage(file);
    const path = `maisons/${maison.id}/${Date.now()}`;
    await deposit(path, await logoFiles(image));
    const { error } = await sb.from("maisons").update({ logo_path: path }).eq("id", maison.id);
    if (error) throw new Error(error.message);
    maison.logo_path = path;
    dress.logo = image;
    await sb.rpc("kleis_rhabiller", { p_maison: maison.id });
    state.campaigns.forEach((c) => c.maison_id === maison.id && c.maisons && (c.maisons.logo_path = path));
    $("#logo-note").textContent = `Logo enregistré pour ${maison.name}. Il paraîtra sur ses prochaines invitations.`;
    refreshPreview();
  } catch (e) {
    $("#logo-note").textContent = `Le logo n'a pas pu être déposé : ${e.message}`;
  }
  event.target.value = "";
});

// Recherche d'adresse (service public de géocodage, France). On tape, on choisit : le point exact suit.
let searching = 0;
form.place_address.addEventListener("input", () => {
  form.place_lat.value = form.place_lng.value = "";
  $("#place-note").textContent = "";
  const query = form.place_address.value.trim();
  const turn = ++searching;
  if (query.length < 5) return $("#suggest").replaceChildren();
  setTimeout(async () => {
    if (turn !== searching) return;
    let features = [];
    try {
      const res = await fetch(`https://data.geopf.fr/geocodage/search?limit=5&q=${encodeURIComponent(query)}`);
      features = (await res.json()).features ?? [];
    } catch {
      $("#place-note").textContent = "Recherche d'adresse indisponible : indiquez le point dans une zone, plus bas.";
    }
    if (turn !== searching) return;
    $("#suggest").replaceChildren(
      ...features.map((f) => h("button", { class: "link", type: "button", onclick: () => choosePlace(f) }, f.properties?.label ?? "")),
    );
  }, 350);
});

function choosePlace(feature) {
  const [lng, lat] = feature.geometry?.coordinates ?? [];
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
  searching++;
  form.place_address.value = feature.properties?.label ?? form.place_address.value;
  form.place_lat.value = lat;
  form.place_lng.value = lng;
  $("#suggest").replaceChildren();
  // Sans zone, on en pose une autour du lieu : c'est là que le pass se manifestera.
  if (!$("#zones").children.length) {
    $("#zones").append(zoneRow({ name: form.place_name.value.trim() || "Autour du lieu", latitude: lat, longitude: lng, radius_m: 150 }));
    $("#place-note").textContent = `Point trouvé (${lat.toFixed(5)}, ${lng.toFixed(5)}). Une zone de 150 m a été posée autour.`;
  } else {
    $("#place-note").textContent = `Point trouvé (${lat.toFixed(5)}, ${lng.toFixed(5)}). Les zones existantes ne sont pas modifiées.`;
  }
  zoneMap?.focus(lat, lng);
  zoneMap?.draw();
}
$("#cancel").addEventListener("click", () => dialog.close());
$("#new").addEventListener("click", () => openEditor(null));

function openEditor(campaign) {
  editing = campaign;
  form.reset();
  $("#campaign-error").textContent = "";
  $("#suggest").replaceChildren();
  $("#place-note").textContent = "";
  form.place_lat.value = form.place_lng.value = "";
  $("#editor-title").textContent = campaign ? campaign.name : "Nouvelle campagne";
  form.maison_id.replaceChildren(...state.maisons.map((m) => h("option", { value: m.id }, m.name)));
  form.destination_id.replaceChildren(...state.destinations.map((d) => h("option", { value: d.id }, d.name)));

  const slots = campaign?.campaign_slots ?? [];
  const slot = slots[0] ?? { weekdays: [0, 1, 2, 3, 4, 5, 6], start_time: "15:30", end_time: "18:00" };
  const manySlots = slots.length > 1;
  $("#slot-note").hidden = !manySlots;
  $("#slot-fields").hidden = manySlots;
  form.start_time.disabled = form.end_time.disabled = manySlots;
  $("#days").replaceChildren(
    ...DAYS.map(([value, letter, name]) =>
      h("label", { title: name }, h("input", { type: "checkbox", name: "weekday", value, checked: slot.weekdays.includes(value) }), h("span", {}, letter)),
    ),
  );

  if (campaign) {
    for (const key of ["name", "maison_id", "destination_id", "secteur", "season", "offer", "message", "date_from", "date_to"]) {
      form[key].value = campaign[key] ?? "";
    }
    form.signal.value = campaign.signal ?? "notification";
    form.party.checked = campaign.party === 2;
    form.place_name.value = campaign.place_name ?? "";
    form.place_address.value = campaign.place_address ?? "";
    form.place_lat.value = campaign.place_lat ?? "";
    form.place_lng.value = campaign.place_lng ?? "";
    form.stock_total.value = campaign.stock_total ?? "";
    form.max_invitations.value = campaign.max_invitations ?? "";
  } else if (state.maisons[0]) {
    form.secteur.value = state.maisons[0].secteur;
  }
  form.start_time.value = String(slot.start_time).slice(0, 5);
  form.end_time.value = String(slot.end_time).slice(0, 5);
  const zones = campaign?.zones ?? [];
  form.relevant_text.value = zones[0]?.relevant_text ?? "";
  $("#zones").replaceChildren(...zones.map(zoneRow));
  preview();
  dress = { banner: null, fresh: false, logo: null };
  $("#banner-file").value = $("#logo-file").value = "";
  $("#banner-remove").hidden = !campaign?.banner_path;
  $("#trace").checked = false;
  $("#zone-note").textContent = ZONE_HELP;
  dialog.showModal();
  showSignal();
  // Sans zone, la carte s'ouvre sur le lieu de l'expérience s'il est connu.
  if (!drawnZones().length && form.place_lat.value !== "") zoneMap?.focus(Number(form.place_lat.value), Number(form.place_lng.value), 15);
  showMaisonLogo();
  if (campaign?.banner_path) {
    loadImage(publicUrl(campaign.banner_path)).then((image) => {
      if (editing === campaign && !dress.fresh && !$("#banner-remove").hidden) dress.banner = image;
      refreshPreview();
    }, () => {});
  }
}

/** Lit les zones saisies. Lève une erreur lisible si une ligne est incomplète. */
function readZones() {
  const number = (input) => Number(String(input.value).trim().replace(",", "."));
  const zones = [];
  for (const row of $("#zones").children) {
    const [name, lat, lng, radius] = row.querySelectorAll("input");
    if (!name.value.trim() && !lat.value.trim() && !lng.value.trim()) continue;
    const zone = { name: name.value.trim(), latitude: number(lat), longitude: number(lng), radius_m: Math.round(number(radius)) };
    const valid =
      zone.name && lat.value.trim() && lng.value.trim() &&
      Math.abs(zone.latitude) <= 90 && Math.abs(zone.longitude) <= 180 && zone.radius_m >= 10 && zone.radius_m <= 2000;
    if (!valid) throw new Error(`Vérifiez la zone « ${zone.name || "sans nom"} » : nom, latitude, longitude, rayon de 10 à 2000 m.`);
    zones.push(zone);
  }
  return zones;
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const fail = (text) => {
    $("#campaign-error").textContent = text;
  };
  fail("");

  const missing = [...form.querySelectorAll("[required]")].find((el) => !el.disabled && !el.value.trim());
  if (missing) {
    missing.focus();
    return fail("Renseignez tous les champs de la campagne.");
  }
  if (form.message.value.trim().length < 10) return fail("Le message compte 10 à 140 caractères.");
  if (form.date_to.value < form.date_from.value) return fail("La date de fin précède la date de début.");
  const optional = (input) => (input.value.trim() === "" ? null : Math.max(0, Math.round(Number(input.value))));

  let zones;
  try {
    zones = readZones();
  } catch (error) {
    return fail(error.message);
  }
  const weekdays = [...form.querySelectorAll('[name="weekday"]:checked')].map((box) => Number(box.value));
  const manySlots = (editing?.campaign_slots ?? []).length > 1;
  if (!manySlots && !weekdays.length) return fail("Choisissez au moins un jour.");
  if (!manySlots && form.end_time.value <= form.start_time.value) return fail("L'heure de fin précède l'heure de début.");
  const near = form.relevant_text.value.trim() || DEFAULT_NEAR;
  if (zones.length && near.length < 3) return fail("Le texte à l'approche est trop court.");

  const row = {
    name: form.name.value.trim(),
    maison_id: form.maison_id.value,
    destination_id: form.destination_id.value,
    secteur: form.secteur.value.trim(),
    season: form.season.value.trim(),
    offer: form.offer.value.trim(),
    message: form.message.value.trim(),
    date_from: form.date_from.value,
    date_to: form.date_to.value,
    signal: form.signal.value,
    party: form.party.checked ? 2 : 1,
    place_name: form.place_name.value.trim() || null,
    place_address: form.place_address.value.trim() || null,
    place_lat: form.place_lat.value === "" ? null : Number(form.place_lat.value),
    place_lng: form.place_lng.value === "" ? null : Number(form.place_lng.value),
    stock_total: optional(form.stock_total),
    max_invitations: optional(form.max_invitations),
  };

  const button = form.querySelector('button[type="submit"]');
  button.disabled = true;
  let id = editing?.id;
  let error = null;
  if (id) {
    ({ error } = await sb.from("campaigns").update(row).eq("id", id));
  } else {
    const created = await sb.from("campaigns").insert(row).select("id").single();
    error = created.error;
    id = created.data?.id;
  }
  if (!error && !manySlots) {
    ({ error } = await sb.from("campaign_slots").delete().eq("campaign_id", id));
    if (!error) ({ error } = await sb.from("campaign_slots").insert({ campaign_id: id, weekdays, start_time: form.start_time.value, end_time: form.end_time.value }));
  }
  if (!error) {
    ({ error } = await sb.from("zones").delete().eq("campaign_id", id));
    if (!error && zones.length) ({ error } = await sb.from("zones").insert(zones.map((zone) => ({ ...zone, campaign_id: id, relevant_text: near }))));
  }
  if (!error) {
    // Le visuel du pass est recomposé à chaque enregistrement : il porte le titre et le lieu.
    try {
      await dressCampaign(
        id,
        { banner: dress.banner, title: row.name, place: row.place_name ?? "", address: row.place_address ?? "" },
        { fresh: dress.fresh, bannerPath: editing?.banner_path ?? null },
      );
      // Un pass qui montre déjà cette invitation reprend le nouveau visuel dans la minute.
      await sb.rpc("kleis_rhabiller", { p_campaign: id });
    } catch (e) {
      error = { message: `La campagne est enregistrée, mais son visuel n'a pas pu être déposé : ${e.message}` };
    }
  }
  button.disabled = false;
  if (error) {
    // La campagne a pu être créée avant l'échec : on rouvre sur elle pour ne pas la créer deux fois.
    if (id && !editing) editing = { id, campaign_slots: [], zones: [] };
    return fail(error.message);
  }
  dialog.close();
  await load();
});

// ---------- Démarrage

// La clé publique du projet vient du serveur lui-même : rien à recopier dans le site.
let access = { url: cfg.supabaseUrl, key: cfg.publishableKey };
if (!access.key) {
  const { data } = await call("enroll", { query: { console: "1" } });
  if (data.ok) access = { url: data.url || cfg.supabaseUrl, key: data.key };
}

if (!access.key || !access.url || !window.supabase) {
  show("unconfigured");
} else {
  sb = window.supabase.createClient(access.url, access.key);
  const { data } = await sb.auth.getSession();
  if (data.session) await enter(data.session);
  else show("login");
}
