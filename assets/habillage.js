// L'habillage de l'invitation, préparé dans le navigateur aux dimensions exactes de Wallet :
// le visuel de la campagne (bannière de la marque, titre, lieu) et le logo de la maison.
// Le serveur ne retouche aucune image : il glisse ces fichiers dans le pass le temps de l'invitation.

const INK = "#0e0e0c";
const IVORY = "#f4f1ea";
const PAPER = "#fdfcf9";
const MUTE = "#6e6c66";

/** Le visuel plein cadre du pass, en points. Wallet l'agrandit pour couvrir la carte et rogne les bords. */
export const ARTWORK = { width: 358, height: 448 };
// Ce que la carte laisse libre au-dessus du QR, dans le repère du visuel.
const BAND = { top: 48, bottom: 203, left: 36, right: 322 };
const BANNER = { top: 48, bottom: 152 };
const SCALES = [1, 2, 3];
const suffix = (k) => (k === 1 ? "" : `@${k}x`);

export function loadImage(src) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Image illisible."));
    image.src = src;
  });
}

/** Lit un fichier image choisi par l'utilisateur. */
export async function readImage(file) {
  if (!/^image\/(png|jpeg|svg\+xml|webp)$/.test(file.type)) throw new Error("Format attendu : PNG, JPEG, SVG ou WebP.");
  if (file.size > 12 * 1024 * 1024) throw new Error("Image trop lourde (12 Mo au plus).");
  const url = URL.createObjectURL(file);
  try {
    return await loadImage(url);
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
  }
}

async function fonts() {
  try {
    await Promise.all([document.fonts.load('300 28px "Jost"'), document.fonts.load('400 8px "Jost"')]);
  } catch {
    // Sans la police, le navigateur compose avec sa police par défaut : le visuel reste lisible.
  }
}

function blank(width, height, k, background) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * k);
  canvas.height = Math.round(height * k);
  const ctx = canvas.getContext("2d");
  ctx.scale(k, k);
  ctx.imageSmoothingQuality = "high";
  if (background) {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, width, height);
  }
  return { canvas, ctx };
}

const toBlob = (canvas, type = "image/png", quality) =>
  new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Image non produite."))), type, quality));

/** Largeur d'un texte en capitales espacées. */
function trackedWidth(ctx, text, tracking) {
  return [...text].reduce((w, ch) => w + ctx.measureText(ch).width + tracking, -tracking);
}

/** Capitales espacées, centrées sur x. Le corps diminue puis le texte est coupé s'il ne tient pas. */
function tracked(ctx, text, x, y, { size, min, maxWidth, color, tracking = 0.2 }) {
  let label = text.toUpperCase();
  let body = size;
  const fit = () => {
    ctx.font = `400 ${body}px "Jost", sans-serif`;
    return trackedWidth(ctx, label, body * tracking) <= maxWidth;
  };
  while (!fit() && body > min) body -= 0.25;
  while (!fit() && label.length > 4) label = label.slice(0, -2).trimEnd() + "…";
  const gap = body * tracking;
  let cursor = x - trackedWidth(ctx, label, gap) / 2;
  ctx.fillStyle = color;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  for (const ch of label) {
    ctx.fillText(ch, cursor, y);
    cursor += ctx.measureText(ch).width + gap;
  }
}

/** Coupe un titre en lignes qui tiennent dans la largeur. */
function wrap(ctx, text, maxWidth) {
  const lines = [];
  let line = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(next).width > maxWidth) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/** Le titre, centré : le plus grand corps qui tient sur le nombre de lignes permis. `fits` dit s'il tient en entier. */
function title(ctx, text, x, { size, min, maxLines, maxWidth, lineHeight }) {
  let body = size;
  let lines = [];
  let fits = false;
  for (;;) {
    ctx.font = `300 ${body}px "Jost", sans-serif`;
    lines = wrap(ctx, text, maxWidth);
    fits = lines.length <= maxLines && lines.every((l) => ctx.measureText(l).width <= maxWidth);
    if (fits || body - 0.5 < min) break;
    body -= 0.5;
  }
  if (!fits) {
    // Trop long même au plus petit corps : on coupe la dernière ligne permise, proprement.
    lines = lines.slice(0, maxLines);
    let last = lines[maxLines - 1] ?? "";
    while (last.length > 4 && ctx.measureText(`${last}…`).width > maxWidth) last = last.slice(0, -1).trimEnd();
    lines[maxLines - 1] = `${last.replace(/[\s,;:.'’-]+$/, "")}…`;
  }
  return { lines, body, fits, height: lines.length * body * lineHeight };
}

/**
 * Compose le visuel d'une campagne. Avec une bannière : elle prend le haut, le titre et le lieu tiennent dessous.
 * Sans bannière : le titre occupe l'espace, seul.
 */
export function composeArtwork({ banner = null, title: name = "", place = "", address = "" }, k = 1) {
  const { canvas, ctx } = blank(ARTWORK.width, ARTWORK.height, k, IVORY);
  const centre = ARTWORK.width / 2;
  const width = BAND.right - BAND.left;
  const where = [place, address].map((part) => (part ?? "").trim()).filter(Boolean);
  ctx.fillStyle = INK;
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";

  if (banner) {
    // Un titre court tient sur une ligne sous la bannière. Un titre long en prend deux : la bannière cède un peu de hauteur.
    let t = title(ctx, name, centre, { size: 18, min: 15, maxLines: 1, maxWidth: width, lineHeight: 1 });
    const two = !t.fits;
    if (two) t = title(ctx, name, centre, { size: 15, min: 12, maxLines: 2, maxWidth: width, lineHeight: 1.2 });
    const bottom = two && t.lines.length > 1 ? BANNER.bottom - 14 : BANNER.bottom;
    // La bannière couvre sa bande, bord à bord, recadrée au centre.
    const box = { w: ARTWORK.width, h: bottom - BANNER.top };
    const ratio = Math.max(box.w / banner.width, box.h / banner.height);
    const sw = box.w / ratio;
    const sh = box.h / ratio;
    ctx.drawImage(banner, (banner.width - sw) / 2, (banner.height - sh) / 2, sw, sh, 0, BANNER.top, box.w, box.h);
    ctx.font = `300 ${t.body}px "Jost", sans-serif`;
    ctx.fillStyle = INK;
    ctx.textAlign = "center";
    if (t.lines.length > 1) {
      ctx.fillText(t.lines[0], centre, where.length ? 160 : 166);
      ctx.fillText(t.lines[1], centre, (where.length ? 160 : 166) + t.body * 1.2);
    } else if (t.lines[0]) {
      ctx.fillText(t.lines[0], centre, where.length ? 178 : 184);
    }
    if (where.length) tracked(ctx, where.join(" · "), centre, t.lines.length > 1 ? 196 : 195, { size: 7.6, min: 6, maxWidth: width, color: MUTE });
  } else {
    const t = title(ctx, name, centre, { size: 28, min: 19, maxLines: 2, maxWidth: width, lineHeight: 1.18 });
    const block = t.height + (where.length ? 34 : 0);
    let y = BAND.top + (BAND.bottom - BAND.top - block) / 2 + t.body * 0.86;
    ctx.font = `300 ${t.body}px "Jost", sans-serif`;
    ctx.fillStyle = INK;
    ctx.textAlign = "center";
    for (const line of t.lines) {
      ctx.fillText(line, centre, y);
      y += t.body * 1.18;
    }
    if (where.length) {
      y += 2 - t.body * 0.86 + 6;
      ctx.fillStyle = INK;
      ctx.globalAlpha = 0.55;
      ctx.fillRect(centre - 12, y, 24, 0.6);
      ctx.globalAlpha = 1;
      if (where.length > 1) {
        tracked(ctx, where[0], centre, y + 16, { size: 7.6, min: 6, maxWidth: width, color: INK });
        tracked(ctx, where[1], centre, y + 28, { size: 7, min: 5.6, maxWidth: width, color: MUTE });
      } else {
        tracked(ctx, where[0], centre, y + 18, { size: 7.6, min: 6, maxWidth: width, color: MUTE });
      }
    }
  }
  return canvas;
}

/** Les trois fichiers du visuel, prêts à déposer. */
export async function artworkFiles(content) {
  await fonts();
  return Promise.all(
    SCALES.map(async (k) => ({ name: `artwork${suffix(k)}.png`, blob: await toBlob(composeArtwork(content, k)) })),
  );
}

/** La bannière telle que conservée, pour recomposer le visuel quand le titre change. */
export async function bannerFile(image) {
  const k = Math.min(1, 1600 / image.width);
  const { canvas, ctx } = blank(image.width * k, image.height * k, 1, "#ffffff");
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  return { name: "banniere.jpg", blob: await toBlob(canvas, "image/jpeg", 0.9), type: "image/jpeg" };
}

/** Rogne les marges transparentes d'un logo. */
function trimmed(image) {
  const k = Math.min(1, 600 / Math.max(image.width, image.height));
  const w = Math.max(1, Math.round(image.width * k));
  const h = Math.max(1, Math.round(image.height * k));
  const { ctx } = blank(w, h, 1);
  ctx.drawImage(image, 0, 0, w, h);
  let box = { x: 0, y: 0, w, h };
  try {
    const { data } = ctx.getImageData(0, 0, w, h);
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (data[(y * w + x) * 4 + 3] > 10) {
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
      }
    }
    if (x1 >= x0 && y1 >= y0) box = { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
  } catch {
    // Image d'une autre origine sans autorisation : on la prend entière.
  }
  return { sx: box.x / k, sy: box.y / k, sw: box.w / k, sh: box.h / k };
}

function contain(ctx, image, src, box) {
  const ratio = Math.min(box.w / src.sw, box.h / src.sh);
  const w = src.sw * ratio;
  const h = src.sh * ratio;
  ctx.drawImage(image, src.sx, src.sy, src.sw, src.sh, box.x + (box.w - w) / 2, box.y + (box.h - h) / 2, w, h);
  return { w, h };
}

/**
 * Les neuf fichiers d'une maison : le logo en tête du pass (deux gabarits) et l'icône des notifications.
 * Un logo sombre sur fond transparent est ce qui rend le mieux sur l'ivoire du pass.
 */
export async function logoFiles(image) {
  const src = trimmed(image);
  const files = [];
  for (const k of SCALES) {
    for (const [name, max] of [["primaryLogo", { w: 132, h: 30 }], ["logo", { w: 160, h: 44 }]]) {
      const ratio = Math.min(max.w / src.sw, max.h / src.sh);
      const size = { w: Math.max(1, src.sw * ratio), h: Math.max(1, src.sh * ratio) };
      const { canvas, ctx } = blank(size.w, size.h, k);
      contain(ctx, image, src, { x: 0, y: 0, w: size.w, h: size.h });
      files.push({ name: `${name}${suffix(k)}.png`, blob: await toBlob(canvas) });
    }
    const { canvas, ctx } = blank(29, 29, k, PAPER);
    contain(ctx, image, src, { x: 3.5, y: 3.5, w: 22, h: 22 });
    files.push({ name: `icon${suffix(k)}.png`, blob: await toBlob(canvas) });
  }
  return files;
}

/** Faux QR, pour l'aperçu seulement. */
function fakeCode(ctx, x, y, size) {
  const n = 25;
  const cell = size / n;
  let seed = 7;
  const random = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  ctx.fillStyle = INK;
  const eye = (cx, cy) => {
    ctx.fillRect(x + cx * cell, y + cy * cell, 7 * cell, 7 * cell);
    ctx.fillStyle = "#fff";
    ctx.fillRect(x + (cx + 1) * cell, y + (cy + 1) * cell, 5 * cell, 5 * cell);
    ctx.fillStyle = INK;
    ctx.fillRect(x + (cx + 2) * cell, y + (cy + 2) * cell, 3 * cell, 3 * cell);
  };
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const inEye = (r < 8 && c < 8) || (r < 8 && c > n - 9) || (r > n - 9 && c < 8);
      if (!inEye && random() > 0.52) ctx.fillRect(x + c * cell, y + r * cell, cell + 0.2, cell + 0.2);
    }
  }
  eye(0, 0);
  eye(n - 7, 0);
  eye(0, n - 7);
}

/**
 * Aperçu de la carte telle que Wallet la présente (gabarit plein cadre) : indicatif, le rendu final est celui de l'iPhone.
 * `logo` : image du logo de la maison, ou null pour son nom en toutes lettres.
 */
export async function drawPreview(canvas, { content, maison = "", logo = null, until = "18 h 00", member = "Camille Delaunay", host = "Palace des Cimes" }) {
  await fonts();
  const card = { w: 363, h: 493 };
  const k = Math.min(3, window.devicePixelRatio || 1) * (canvas.clientWidth ? canvas.clientWidth / card.w : 1);
  canvas.width = Math.round(card.w * k);
  canvas.height = Math.round(card.h * k);
  const ctx = canvas.getContext("2d");
  ctx.setTransform(k, 0, 0, k, 0, 0);
  ctx.imageSmoothingQuality = "high";
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(0, 0, card.w, card.h, 16);
  ctx.clip();
  // Le visuel couvre la carte : agrandi à sa hauteur, rogné sur les côtés.
  const zoom = card.h / ARTWORK.height;
  const art = composeArtwork(content, Math.min(3, Math.ceil(k * zoom)));
  ctx.drawImage(art, (card.w - ARTWORK.width * zoom) / 2, 0, ARTWORK.width * zoom, card.h);
  const veil = ctx.createLinearGradient(0, 0, 0, 150);
  veil.addColorStop(0, "rgba(14,14,12,0.26)");
  veil.addColorStop(1, "rgba(14,14,12,0)");
  ctx.fillStyle = veil;
  ctx.fillRect(0, 0, card.w, 150);
  // En-tête : la maison à gauche, l'heure de fin à droite.
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  if (logo) {
    const src = trimmed(logo);
    const ratio = Math.min(132 / src.sw, 24 / src.sh);
    ctx.drawImage(logo, src.sx, src.sy, src.sw, src.sh, 16, 28 - (src.sh * ratio) / 2, src.sw * ratio, src.sh * ratio);
  } else {
    ctx.fillStyle = "rgba(14,14,12,0.6)";
    ctx.font = '600 15px -apple-system, "Helvetica Neue", sans-serif';
    ctx.fillText(maison.length > 22 ? maison.slice(0, 21) + "…" : maison, 16, 28);
  }
  ctx.textAlign = "right";
  ctx.fillStyle = "rgba(14,14,12,0.55)";
  ctx.font = '700 11px -apple-system, "Helvetica Neue", sans-serif';
  ctx.fillText("JUSQU'À", card.w - 16, 19);
  ctx.fillStyle = INK;
  ctx.font = "13px ui-monospace, Menlo, monospace";
  ctx.fillText(until, card.w - 16, 36);
  // Le bas de la carte et le QR.
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 372, card.w, card.h - 372);
  ctx.fillStyle = "#fff";
  ctx.beginPath();
  ctx.roundRect(105.5, 230, 152, 152, 4);
  ctx.fill();
  fakeCode(ctx, 115.5, 240, 132);
  const column = (label, value, x, align) => {
    ctx.textAlign = align;
    ctx.fillStyle = MUTE;
    ctx.font = "11px ui-monospace, Menlo, monospace";
    ctx.fillText(label, x, 418);
    ctx.fillStyle = INK;
    ctx.font = "9.5px ui-monospace, Menlo, monospace";
    ctx.fillText(value, x, 433);
  };
  column("Membre", member, 16, "left");
  column("Invité par", host, card.w / 2, "center");
  column("Valable", "Une fois", card.w - 16, "right");
  ctx.textAlign = "left";
  ctx.fillStyle = INK;
  ctx.font = "11px ui-monospace, Menlo, monospace";
  ctx.fillText("KLEIS", 16, 474);
  ctx.restore();
}
