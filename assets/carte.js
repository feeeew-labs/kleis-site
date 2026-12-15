// La carte des zones. On clique pour poser une zone ; en mode « tracé », chaque clic se relie au précédent par une
// chaîne de zones, pour suivre une remontée mécanique, une plage, une rue. Les lignes de zones de l'éditeur restent
// la référence : la carte les lit pour dessiner, et en ajoute.

const INK = "#0e0e0c";

/**
 * @param element   le conteneur de la carte
 * @param getZones  () => [{ latitude, longitude, radius_m }] : les zones saisies, dans l'ordre
 * @param addZone   (zone) => void : ajoute une zone à l'éditeur
 * @param radius    () => rayon en mètres des zones posées
 * @param tracing   () => vrai si les clics se relient
 * @param max       nombre de zones qu'un pass peut surveiller
 * @param onFull    () => void : appelé quand il n'y a plus de place
 */
export function createZoneMap(element, { getZones, addZone, radius, tracing, max = 10, onFull = () => {} }) {
  const L = window.L;
  if (!L) return null;
  const map = L.map(element, { scrollWheelZoom: false, attributionControl: true }).setView([46.6, 2.4], 5);
  map.attributionControl.setPrefix(false);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap" }).addTo(map);
  const layer = L.featureGroup().addTo(map);
  // La molette ne fait défiler la carte qu'une fois qu'on a cliqué dedans : sinon elle avale le défilement de la page.
  map.on("focus", () => map.scrollWheelZoom.enable());
  map.on("blur", () => map.scrollWheelZoom.disable());

  function draw({ fit = false } = {}) {
    layer.clearLayers();
    const zones = getZones();
    for (const z of zones) {
      L.circle([z.latitude, z.longitude], { radius: z.radius_m, color: INK, weight: 1, fillColor: INK, fillOpacity: 0.14 }).addTo(layer);
      L.circleMarker([z.latitude, z.longitude], { radius: 2, color: INK, weight: 0, fillColor: INK, fillOpacity: 1 }).addTo(layer);
    }
    if (fit && zones.length) map.fitBounds(layer.getBounds().pad(0.35), { maxZoom: 16 });
  }

  map.on("click", (event) => {
    const zones = getZones();
    const room = max - zones.length;
    if (room <= 0) return onFull();
    const r = radius();
    let points = [event.latlng];
    const last = zones[zones.length - 1];
    if (tracing() && last) {
      // De la dernière zone au clic : assez de zones pour que leurs cercles se chevauchent.
      const from = L.latLng(last.latitude, last.longitude);
      const steps = Math.max(1, Math.ceil(from.distanceTo(event.latlng) / (r * 1.6)));
      points = Array.from({ length: steps }, (_, i) => {
        const k = (i + 1) / steps;
        return L.latLng(from.lat + (event.latlng.lat - from.lat) * k, from.lng + (event.latlng.lng - from.lng) * k);
      });
      // Pas assez de place : on espace, en gardant toujours le point d'arrivée.
      if (points.length > room) points = Array.from({ length: room }, (_, i) => points[Math.round(((i + 1) * points.length) / room) - 1]);
    }
    for (const p of points) addZone({ latitude: Number(p.lat.toFixed(6)), longitude: Number(p.lng.toFixed(6)), radius_m: r });
    draw();
    if (getZones().length >= max) onFull();
  });

  return {
    draw,
    resize: () => map.invalidateSize(),
    focus: (latitude, longitude, zoom = 16) => map.setView([latitude, longitude], zoom),
  };
}
