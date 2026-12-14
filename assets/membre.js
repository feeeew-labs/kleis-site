// Page personnelle du membre : ce que KLEIS sait de lui, et le bouton pour tout effacer.
import { $, call, longDate, mountBrand, params, show } from "./kleis.js";

mountBrand();

const token = params.get("m") ?? "";

if (!token) {
  show("bare");
} else {
  const { status, data } = await call("member", { query: { m: token } });
  if (status !== 200 || !data.ok) {
    show("invalid");
  } else {
    $("#hello").textContent = `Bonjour ${data.firstName}.`;
    $("#name").textContent = [data.firstName, data.lastName].filter(Boolean).join(" ");
    $("#host").textContent = data.host ?? "";
    $("#destination").textContent = data.destination ?? "";
    $("#stay").textContent = `du ${longDate(data.stayFrom)} au ${longDate(data.stayTo)}`;
    $("#since").textContent = longDate(data.since);
    $("#count").textContent = String(data.invitations ?? 0);
    show("profile");
  }
}

$("#ask").addEventListener("click", () => show("confirm"));
$("#keep").addEventListener("click", () => show("profile"));
$("#erase").addEventListener("click", async () => {
  const button = $("#erase");
  button.disabled = true;
  $("#error").textContent = "";
  const { status, data } = await call("member", { method: "POST", body: { m: token, effacer: true } });
  button.disabled = false;
  if (status === 200 && data.ok) show("erased");
  else $("#error").textContent = "L'effacement n'a pas abouti. Réessayez dans un instant.";
});
