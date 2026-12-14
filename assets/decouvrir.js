// « Découvrir » : le membre touche l'action sous son pass. L'ouverture de cette page est la seule que l'on mesure.
import { $, call, clock, longDate, mountBrand, params, show } from "./kleis.js";

mountBrand();

const token = params.get("t") ?? "";
const { status, data } = token ? await call("action", { query: { t: token } }) : { status: 404, data: {} };

if (status !== 200 || !data.ok) {
  show("invalid");
} else if (data.status === "honoree") {
  $("#maison-done").textContent = data.maison ?? "KLEIS";
  show("done");
} else if (data.status === "expiree" || new Date(data.until) < new Date()) {
  show("over");
} else {
  const until = new Date(data.until);
  const today = new Date().toDateString() === until.toDateString();
  $("#maison").textContent = data.maison ?? "KLEIS";
  $("#text").textContent = data.text;
  $("#offer").textContent = data.offer ?? "";
  $("#until").textContent = today ? clock(data.until) : `${longDate(data.until)}, ${clock(data.until)}`;
  show("invitation");
}
