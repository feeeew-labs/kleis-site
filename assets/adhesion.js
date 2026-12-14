// Page d'adhésion : le client scanne le QR de sa maison d'accueil et repart avec son pass.
import { $, call, cfg, isoDay, mountBrand, params, show } from "./kleis.js";

mountBrand();

const slug = params.get("p") || cfg.defaultHost || "";
const form = $("#form");
const error = $("#error");
const button = form.querySelector("button");

const MESSAGES = {
  prenom: "Indiquez votre prénom, tel que vous souhaitez le lire sur votre pass.",
  nom: "Indiquez votre nom, tel que vous souhaitez le lire sur votre pass.",
  sejour: "Vérifiez les dates de votre séjour.",
  consentement: "Votre accord est nécessaire pour recevoir les invitations.",
  maison_inconnue: "Cette invitation n'est plus ouverte.",
  reseau: "La connexion a été interrompue. Réessayez dans un instant.",
  erreur: "Votre pass n'a pas pu être préparé. Réessayez dans un instant.",
};

form.stayFrom.value = isoDay(0);
form.stayTo.value = isoDay(7);
form.stayFrom.addEventListener("change", () => {
  if (form.stayTo.value < form.stayFrom.value) form.stayTo.value = form.stayFrom.value;
});

// Le nom de la maison d'accueil, si le service le donne. Sinon la page reste générique.
call("enroll", { query: { p: slug } }).then(({ status, data }) => {
  if (status === 404 && data.error === "maison_inconnue") show("closed");
  else if (data.ok && data.name) $("#host").textContent = [data.name, data.destination].filter(Boolean).join(" · ");
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  error.textContent = "";
  const firstName = form.firstName.value.trim();
  const lastName = form.lastName.value.trim();
  if (!firstName) return fail("prenom");
  if (!lastName) return fail("nom");
  if (!form.stayFrom.value || !form.stayTo.value || form.stayTo.value < form.stayFrom.value) return fail("sejour");
  if (!form.consent.checked) return fail("consentement");

  button.disabled = true;
  button.textContent = "Un instant";
  const { status, data } = await call("enroll", {
    method: "POST",
    body: { palace: slug, firstName, lastName, stayFrom: form.stayFrom.value, stayTo: form.stayTo.value, consent: true },
  });
  button.disabled = false;
  button.textContent = "Recevoir mon pass";

  // Le lien du pass doit venir de nos propres fonctions, jamais d'ailleurs.
  if (status === 201 && typeof data.passUrl === "string" && data.passUrl.startsWith(`${cfg.functions}/`)) {
    $("#welcome").textContent = `Votre pass est prêt, ${firstName}.`;
    $("#add").href = data.passUrl;
    $("#platform").textContent = /iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent)
      ? "Ce lien reste valable une heure."
      : "Le pass KLEIS s'installe aujourd'hui sur iPhone. Ouvrez cette page depuis votre iPhone pour l'ajouter.";
    show("ready");
    scrollTo(0, 0);
  } else {
    fail(status === 0 ? "reseau" : data.error);
  }
});

function fail(code) {
  error.textContent = MESSAGES[code] ?? MESSAGES.erreur;
}
