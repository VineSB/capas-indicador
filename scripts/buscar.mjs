// Busca capas para os títulos de pedidos.json e salva em capas/<slug>.jpg (360x540).
// Roda no GitHub Actions (internet livre). Só baixa o que ainda não existe.
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const OUT = path.join(ROOT, "capas");
const UA = "capas-indicador/1.0 (https://github.com/VineSB/capas-indicador)";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const nz = (x) => String(x || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
export const slug = (t) => String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 120);

async function getJson(url, opt = {}) {
  for (let i = 0; i < 4; i++) {
    const r = await fetch(url, { ...opt, headers: { "User-Agent": UA, ...(opt.headers || {}) }, signal: AbortSignal.timeout(20000) });
    if (r.status === 429 || r.status === 403) { await sleep(4000 * (i + 1)); continue; }
    if (!r.ok) throw new Error("HTTP " + r.status + " " + url);
    return r.json();
  }
  throw new Error("limite de requisições: " + url);
}

const fAnilist = async (q) => {
  const j = await getJson("https://graphql.anilist.co", { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify({ query: "query($s:String){Media(search:$s,type:ANIME){title{romaji english} coverImage{extraLarge large}}}", variables: { s: q } }) });
  const m = j.data && j.data.Media; return m && m.coverImage ? { url: m.coverImage.extraLarge || m.coverImage.large, matched: (m.title.english || m.title.romaji) + " (AniList)" } : null;
};
const fKitsu = async (q) => {
  const j = await getJson("https://kitsu.io/api/edge/anime?filter%5Btext%5D=" + encodeURIComponent(q) + "&page%5Blimit%5D=1", { headers: { Accept: "application/vnd.api+json" } });
  const d = j.data && j.data[0]; const a = d && d.attributes; const img = a && a.posterImage; return img ? { url: img.large || img.original || img.medium, matched: (a.titles.en || a.titles.en_jp || a.canonicalTitle) + " (Kitsu)" } : null;
};
const fTvmaze = async (q) => {
  const j = await getJson("https://api.tvmaze.com/search/shows?q=" + encodeURIComponent(q)); const d = j[0] && j[0].show;
  return d && d.image ? { url: d.image.original || d.image.medium, matched: d.name + " (TVmaze)" } : null;
};
/* série com nome comum ("You", "Lost"): só vale o nome exato, estreado no ano pedido */
const fTvmazeAno = async (q, ano) => {
  const j = await getJson("https://api.tvmaze.com/search/shows?q=" + encodeURIComponent(q)), nq = nz(q);
  const d = (j || []).map((x) => x.show).find((x) => x.image && nz(x.name) === nq && (!ano || String(x.premiered || "").slice(0, 4) === String(ano)));
  return d ? { url: d.image.original || d.image.medium, matched: d.name + " (" + String(d.premiered || "").slice(0, 4) + ") (TVmaze)" } : null;
};
const fItunes = async (q) => {
  const j = await getJson("https://itunes.apple.com/search?term=" + encodeURIComponent(q) + "&country=br&media=movie&entity=movie&limit=8");
  const rs = (j.results || []).filter((x) => x.artworkUrl100), nq = nz(q);
  const bons = rs.filter((x) => nz(x.trackName).startsWith(nq));
  const d = bons.length ? bons.sort((x, y) => String(x.releaseDate).localeCompare(String(y.releaseDate)))[0] : rs[0];
  return d ? { url: d.artworkUrl100.replace("100x100bb", "400x600bb"), matched: d.trackName + " (iTunes)" } : null;
};
const fItunesExato = async (q, pais) => {
  const j = await getJson("https://itunes.apple.com/search?term=" + encodeURIComponent(q) + "&country=" + pais + "&media=movie&entity=movie&limit=15");
  console.log("   iTunes", pais, JSON.stringify(q), (j.results || []).length, "resultados:", (j.results || []).slice(0, 6).map((x) => x.trackName).join(" | "));
  const nq = nz(q), d = (j.results || []).filter((x) => x.artworkUrl100 && nz(x.trackName) === nq).sort((x, y) => String(x.releaseDate).localeCompare(String(y.releaseDate)))[0];
  return d ? { url: d.artworkUrl100.replace("100x100bb", "600x900bb"), matched: d.trackName + " (iTunes " + pais + ", nome exato)" } : null;
};
const fWiki = async (q, lang) => {
  const j = await getJson("https://" + lang + ".wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=" + encodeURIComponent(q) + "&gsrlimit=6&prop=pageimages&piprop=thumbnail&pithumbsize=500&format=json&formatversion=2");
  const ps = ((j.query && j.query.pages) || []).filter((x) => x.thumbnail).sort((a, b) => a.index - b.index);
  const nq = nz(q.replace(/ (film|filme|série|TV series)$/i, "")), bom = ps.find((x) => nz(x.title).includes(nq));
  return bom ? { url: bom.thumbnail.source, matched: bom.title + " (Wikipedia " + lang + ")" } : null;
};
const fWikiTitulo = async (titulo, lang) => {
  const j = await getJson("https://" + lang + ".wikipedia.org/w/api.php?action=query&titles=" + encodeURIComponent(titulo) + "&redirects=1&prop=pageimages&piprop=thumbnail&pithumbsize=500&format=json&formatversion=2");
  const p = ((j.query && j.query.pages) || []).find((x) => x.thumbnail && !/\.svg/i.test(x.thumbnail.source));
  console.log("   wiki", lang, JSON.stringify(titulo), "->", p ? p.title + " | " + p.thumbnail.source.slice(0, 90) : "sem imagem");
  return p ? { url: p.thumbnail.source, matched: p.title + " (Wikipedia " + lang + ", página exata)" } : null;
};
const fWikiBusca = async (q, lang, rx) => {
  const j = await getJson("https://" + lang + ".wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=" + encodeURIComponent(q) + "&gsrlimit=10&prop=pageimages&piprop=thumbnail&pithumbsize=500&format=json&formatversion=2");
  const ps = ((j.query && j.query.pages) || []).sort((a, b) => a.index - b.index);
  console.log("   busca", lang, JSON.stringify(q), "->", ps.map((x) => x.title + (x.thumbnail ? (/\.svg/i.test(x.thumbnail.source) ? "[svg]" : "[img]") : "")).join(" | "));
  const re = rx ? new RegExp(rx, "i") : null;
  const p = ps.find((x) => x.thumbnail && !/\.svg/i.test(x.thumbnail.source) && (!re || re.test(x.title)));
  return p ? { url: p.thumbnail.source, matched: p.title + " (Wikipedia " + lang + ", busca)" } : null;
};
const fWikiImagens = async (titulo, lang) => {
  const j = await getJson("https://" + lang + ".wikipedia.org/w/api.php?action=query&titles=" + encodeURIComponent(titulo) + "&redirects=1&prop=images&imlimit=60&format=json&formatversion=2");
  const pg = ((j.query && j.query.pages) || [])[0];
  const arqs = ((pg && pg.images) || []).map((x) => x.title).filter((n) => /\.(jpe?g|png)$/i.test(n));
  console.log("   imagens", lang, JSON.stringify(titulo), "->", arqs.slice(0, 12).join(" | ") || "nenhuma");
  const bom = arqs.find((n) => /cartaz|poster|capa|cover/i.test(n)) || arqs.find((n) => !/logo|icon|flag|bandeira|commons|wiki|symbol|ambox|question|edit|padlock|star|disambig|folder|pt-wiki/i.test(n));
  if (!bom) return null;
  const k = await getJson("https://" + lang + ".wikipedia.org/w/api.php?action=query&titles=" + encodeURIComponent(bom) + "&prop=imageinfo&iiprop=url&iiurlwidth=500&format=json&formatversion=2");
  const ii = (((k.query || {}).pages || [])[0] || {}).imageinfo;
  const u = ii && ii[0] && (ii[0].thumburl || ii[0].url);
  return u ? { url: u, matched: pg.title + " / " + bom + " (Wikipedia " + lang + ", imagem da página)" } : null;
};
const fImdb = async (q, ano, rotulo, serie) => {
  const t = nz(q).replace(/ /g, "_");
  const j = await getJson("https://v2.sg.media-imdb.com/suggestion/" + (t[0] || "a") + "/" + encodeURIComponent(t) + ".json");
  const ds = (j.d || []).filter((x) => x.i && x.i.imageUrl && (serie ? /tv (mini-?)?series/i : /feature|tv movie|video|short/i).test(x.q || "") );
  console.log("   imdb", JSON.stringify(q), ano || "", "->", (j.d || []).slice(0, 6).map((x) => x.l + " (" + (x.y || "?") + ", " + (x.q || x.qid || "?") + ")" + (x.i ? "" : " [sem img]")).join(" | "));
  const nq = nz(rotulo || q);
  const exatos = ds.filter((x) => nz(x.l) === nq && (!ano || Number(x.y) === Number(ano)));
  const d = exatos[0] || (!ano ? ds.find((x) => nz(x.l) === nq) : null);
  return d ? { url: d.i.imageUrl, matched: d.l + " (" + d.y + ") (IMDb)" } : null;
};
const tryAll = async (fns) => { for (const f of fns) { try { const r = await f(); if (r) return r; } catch (e) { console.log("   fonte falhou:", String(e.message).slice(0, 120)); } } return null; };

export async function achar(it) {
  const q = it.q || it.t;
  if (it.tp === "anime") return tryAll([() => fAnilist(q), () => fKitsu(q), () => fTvmaze(q)]);
  if (it.tp === "serie" && it.imdb) return tryAll([() => fImdb(it.imdb, it.ano, it.imdbl, true), () => fTvmazeAno(it.q || it.imdb, it.ano)]);
  if (it.tp === "serie") return tryAll([() => fTvmaze(q), () => fWiki(q + " série", "pt"), () => fWiki(q + " TV series", "en")]);
  if (it.imdb) return tryAll([() => fImdb(it.imdb, it.ano, it.imdbl)]);
  if (it.wi) return tryAll([].concat(it.wi).map((t) => () => fWikiImagens(t, it.wl || "pt")));
  if (it.wb) return tryAll([].concat(it.wb).map((q) => () => fWikiBusca(q, it.wl || "pt", it.wm)));
  if (it.wp) return tryAll([].concat(it.wp).map((t) => () => fWikiTitulo(t, it.wl || "pt")));
  return tryAll([() => fWiki(q + " filme", "pt"), () => fWiki(q + " film", "pt")]);
}

async function salvar(url, file, larg = 360) {
  const r = await fetch(url, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error("imagem HTTP " + r.status);
  const buf = Buffer.from(await r.arrayBuffer());
  let sharp = null; try { sharp = (await import("sharp")).default; } catch {}
  if (sharp) fs.writeFileSync(file, await sharp(buf).resize(larg, Math.round(larg * 1.5), { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 78, mozjpeg: true }).toBuffer());
  else fs.writeFileSync(file, buf);
}

async function main() {
  const pedidos = JSON.parse(fs.readFileSync(path.join(ROOT, "pedidos.json"), "utf8"));
  fs.mkdirSync(OUT, { recursive: true });
  const mf = path.join(ROOT, "manifest.json");
  const manifest = fs.existsSync(mf) ? JSON.parse(fs.readFileSync(mf, "utf8")) : {};
  const wait = { anime: 800, serie: 500, filme: 1200 };
  let ok = 0, falta = [];
  for (const it of pedidos) {
    /* "pasta" guarda a versão grande à parte (capas/_match/<slug>.jpg, usada nas cartas do Match); "w" é a largura */
    const s = it.s || slug(it.t), dir = it.pasta ? path.join(OUT, it.pasta) : OUT, nome = (it.pasta ? it.pasta + "/" : "") + s, file = path.join(dir, s + ".jpg");
    fs.mkdirSync(dir, { recursive: true });
    if (fs.existsSync(file) && !it.refazer) { ok++; continue; }
    try {
      const f = await achar(it);
      if (!f) { falta.push(it.t); console.log("não achei:", it.t); }
      else { await salvar(f.url, file, it.w); manifest[nome] = { titulo: it.t, achou: f.matched }; ok++; console.log("ok:", it.t, "->", f.matched); }
    } catch (e) { falta.push(it.t); console.log("erro:", it.t, String(e.message).slice(0, 160)); }
    await sleep(wait[it.tp] || 800);
  }
  fs.writeFileSync(mf, JSON.stringify(manifest, null, 1));
  fs.writeFileSync(path.join(ROOT, "faltando.json"), JSON.stringify(falta, null, 1));
  console.log(`Pronto. Com capa: ${ok}. Sem capa: ${falta.length}${falta.length ? " (" + falta.join(", ") + ")" : ""}`);
}
if (process.argv[1] && process.argv[1].endsWith("buscar.mjs")) main();
