// Poste de scan : le personnel de la maison scanne le QR du pass, la rencontre est honorée.
// L'appareil est relié une fois par son lien de poste. Le code est redemandé à chaque ouverture.
import { $, call, mountBrand, params, show } from "./kleis.js";
import QrScanner from "./qr-scanner.min.js";

mountBrand();

const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const PASS_TOKEN = /^K1\.P\.[A-Za-z0-9-]{8,64}\.\d{1,9}\.[A-Za-z0-9_-]+$/;

const REASONS = {
  qr_inconnu: "Ce QR n'est pas un pass KLEIS.",
  pass_inconnu: "Ce pass n'est plus actif.",
  pass_perime: "Ce QR n'est plus à jour. Demandez au membre de rouvrir son pass dans Cartes.",
  deja_honoree: "L'attention a déjà été remise à ce membre.",
  aucune_invitation: "Aucune invitation en cours pour ce membre.",
  stock_epuise: "Cette attention n'est plus disponible aujourd'hui.",
  poste_en_pause: "Trop de refus à la suite. Le poste reprend dans dix minutes.",
  reseau: "Pas de connexion. Vérifiez le réseau, puis scannez à nouveau.",
  erreur: "Le scan n'a pas abouti. Réessayez.",
};

// Le stockage du navigateur peut manquer (navigation privée) : le poste fonctionne quand même, le temps de la page.
const memory = {};
const store = {
  get(area, key) {
    try {
      return area.getItem(key) ?? memory[key] ?? null;
    } catch {
      return memory[key] ?? null;
    }
  },
  set(area, key, value) {
    memory[key] = value;
    try {
      value === null ? area.removeItem(key) : area.setItem(key, value);
    } catch {
      // rien à faire : la valeur reste en mémoire
    }
  },
};

// Le lien de poste relie l'appareil, puis disparaît de la barre d'adresse.
const linked = params.get("poste");
if (linked && UUID.test(linked)) {
  store.set(localStorage, "kleis.poste", linked.toLowerCase());
  history.replaceState(null, "", location.pathname);
}
const poste = store.get(localStorage, "kleis.poste");
let pin = store.get(sessionStorage, "kleis.pin");
let scanner = null;
let busy = false;

if (poste) $("#poste-label").textContent = `Poste ${poste.slice(0, 8)}`;

function open() {
  if (!poste) return show("unlinked");
  if (!pin) return show("pin");
  return scan();
}

/** Qui a annoncé sa venue : la maison accueille par le nom. Silencieux si la liste ne peut pas être lue. */
async function expected() {
  if (!poste || !pin) return;
  const { data } = await call("redeem", { method: "POST", body: { scanner: poste, pin, attendus: true } });
  const guests = data.ok ? data.guests ?? [] : [];
  $("#expected").hidden = !guests.length;
  $("#expected-list").replaceChildren(
    ...guests.map((g) => {
      const item = document.createElement("li");
      const name = document.createElement("b");
      name.textContent = [g.firstName, g.lastName].filter(Boolean).join(" ");
      const detail = document.createElement("span");
      detail.textContent = [g.experience, g.party === 2 ? "pour deux" : null].filter(Boolean).join(" · ");
      item.append(name, detail);
      return item;
    }),
  );
}
setInterval(() => !document.hidden && !busy && expected(), 60_000);

async function scan() {
  busy = false;
  show("scan");
  expected();
  $("#scan-error").textContent = "";
  try {
    scanner ??= new QrScanner($("#video"), (result) => read(result.data), {
      preferredCamera: "environment",
      maxScansPerSecond: 8,
      returnDetailedScanResult: true,
    });
    await scanner.start();
  } catch {
    $("#scan-error").textContent = "La caméra n'est pas disponible. Autorisez-la pour ce site, ou saisissez le code à la main.";
    $("#manual").hidden = false;
  }
}

async function read(text) {
  if (busy) return;
  busy = true;
  scanner?.stop();
  const token = String(text).trim();
  // Un QR qui n'a pas la forme d'un pass n'est pas envoyé : il ne doit pas compter comme un refus du poste.
  if (!PASS_TOKEN.test(token)) return verdict(false, "qr_inconnu");

  const { status, data } = await call("redeem", { method: "POST", body: { token, scanner: poste, pin } });
  if (data.ok) return verdict(true, null, data);
  if (data.reason === "poste_inconnu") {
    pin = null;
    store.set(sessionStorage, "kleis.pin", null);
    $("#pin-error").textContent = "Code refusé. Saisissez le code de ce poste.";
    return show("pin");
  }
  return verdict(false, status === 0 ? "reseau" : data.reason);
}

function verdict(ok, reason, data = {}) {
  $("#verdict").className = `verdict ${ok ? "yes" : "no"}`;
  $("#verdict-kicker").textContent = ok ? "Rencontre honorée" : "Scan refusé";
  $("#verdict-who").textContent = ok ? [data.firstName, data.lastName].filter(Boolean).join(" ") + (data.party === 2 ? " · deux personnes" : "") : "";
  $("#verdict-who").hidden = !ok;
  $("#verdict-text").textContent = ok
    ? data.offer ? `À remettre : ${data.offer}` : ""
    : (REASONS[reason] ?? REASONS.erreur);
  show("result");
}

$("#pin-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const value = event.target.pin.value.trim();
  if (!/^\d{4,8}$/.test(value)) {
    $("#pin-error").textContent = "Le code du poste compte 4 à 8 chiffres.";
    return;
  }
  $("#pin-error").textContent = "";
  event.target.reset();
  pin = value;
  store.set(sessionStorage, "kleis.pin", value);
  scan();
});

$("#manual-toggle").addEventListener("click", () => {
  $("#manual").hidden = !$("#manual").hidden;
});
$("#manual").addEventListener("submit", (event) => {
  event.preventDefault();
  const value = event.target.token.value;
  event.target.reset();
  if (value.trim()) read(value);
});
$("#lock").addEventListener("click", () => {
  scanner?.stop();
  pin = null;
  store.set(sessionStorage, "kleis.pin", null);
  show("pin");
});
$("#next").addEventListener("click", scan);

// La caméra s'éteint quand la page passe à l'arrière-plan.
document.addEventListener("visibilitychange", () => {
  if (document.hidden) scanner?.stop();
  else if (!$('[data-view="scan"]').hidden && !busy) scan();
});

open();
