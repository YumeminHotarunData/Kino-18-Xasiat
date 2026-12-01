/// <reference path="./kino.d.ts" />
/**
 * Xasiat — Kino plugin v1.0.1
 * Author: Hotaru Yume / hotaruyume
 * Fuente: www.xasiat.ws (mirror; xasiat.com suele estar bloqueado por CF)
 * - Listados KVS: .item + /videos/{id}/{slug}/
 * - categories: adult (solo con control parental desactivado)
 * - Resolve: flashvars video_url / video_alt_url → MP4 get_file + v-acctoken
 * - Prioriza Best Quality (_source) sobre SD
 * - Rechaza preview, embeds de ads (magsrv, myasian, pemsrv, etc.)
 * - Miniaturas 16:9 (480x270 / 504x284)
 * - MP4 progresivo (teléfono y TV)
 */

const BASE = "https://www.xasiat.ws";
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const HOME_ROW = 12;
const MAX_PAGE = 48;

/** Dominios/paths de anuncios o basura — nunca devolver como stream */
const AD_HOST_RE =
  /\b(magsrv|pemsrv|exoclick|trafficjunky|juicyads|outbrain|taboola|myasian\.live|creative\.myasian|ntvpforever|bookmsg|routr\.link|capndr|wpadmngr|adservice|doubleclick|googlesyndication|popunder|clickunder)\b/i;

const AD_TITLE_RE =
  /\b(sponsored|sponsor|advert|promo code|click here|buy now|discount|affiliate|onlyfans\.com\/|download app)\b/i;

/** Home rows */
const SECTIONS = [
  { id: "latest", title: "Recientes", path: "/latest-updates/" },
  { id: "uncensored", title: "JAV Uncensored", path: "/categories/jav-uncensored/" },
  { id: "jav", title: "JAV & AV Models", path: "/categories/jav/" },
  { id: "amateur", title: "Amateur", path: "/categories/amateur3/" },
  { id: "jav-amateur", title: "JAV Amateur", path: "/categories/jav-amateur/" },
  { id: "china", title: "China & Taiwan", path: "/categories/china-taiwan/" },
  { id: "korea", title: "South Korea", path: "/categories/korea/" },
  { id: "most-popular", title: "Más vistos", path: "/most-popular/" },
  { id: "top-rated", title: "Mejor valorados", path: "/top-rated/" },
];

function log() {
  try {
    if (typeof kino !== "undefined" && kino.log) {
      kino.log.apply(kino, arguments);
    }
  } catch (e) {}
}

function hdr(extra) {
  var h = {
    "User-Agent": UA,
    Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "en-US,en;q=0.9,es;q=0.8",
    Referer: BASE + "/",
  };
  if (extra) {
    for (var k in extra) h[k] = extra[k];
  }
  return h;
}

function strip(s) {
  return String(s || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#0*39;/g, "'")
    .replace(/&#x27;/gi, "'")
    .replace(/&apos;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function absUrl(u) {
  if (!u) return "";
  u = String(u).replace(/&amp;/g, "&").trim();
  if (!u || u.indexOf("data:") === 0) return "";
  if (u.indexOf("//") === 0) return "https:" + u;
  if (u.indexOf("http") === 0) return u;
  if (u.charAt(0) === "/") return BASE + u;
  return BASE + "/" + u;
}

function isAdTitle(title) {
  return AD_TITLE_RE.test(title || "");
}

function isAllowedStreamUrl(url) {
  if (!url) return false;
  var u = String(url);
  if (AD_HOST_RE.test(u)) return false;
  if (/preview\.mp4|preview_preview|_preview\.|_trailer|\/ads?\/|popunder/i.test(u)) return false;
  // Solo get_file del propio sitio / CDN conocido
  if (/get_file\/.+\.mp4/i.test(u) && /xasiat\.(ws|com)|xascdn/i.test(u)) return true;
  if (/\.mp4(\?|$)/i.test(u) && /xasiat\.(ws|com)|xascdn/i.test(u) && !/preview/i.test(u)) return true;
  return false;
}

/**
 * Parse listing HTML (KVS .item blocks).
 */
function parseListing(html) {
  var items = [];
  var seen = {};
  if (!html) return items;

  // Primary: div.item blocks
  var re = /<div class="item\s*">([\s\S]*?)(?=<div class="item\s*">|<\/div>\s*<\/div>\s*<div class="pagination"|$)/gi;
  var m;
  var matched = false;
  while ((m = re.exec(html)) !== null) {
    matched = true;
    var block = m[1] || "";
    var hrefM = block.match(
      /href=["'](?:https?:\/\/(?:www\.)?xasiat\.ws)?\/videos\/(\d+)\/([a-z0-9\-]+)\/?["']/i
    );
    if (!hrefM) continue;
    var id = hrefM[1];
    if (seen[id]) continue;
    seen[id] = true;
    var slug = hrefM[2];

    var titleM =
      block.match(/title=["']([^"']+)["']/i) ||
      block.match(/<strong class="title">\s*([\s\S]*?)<\/strong>/i) ||
      block.match(/alt=["']([^"']+)["']/i);
    var title = strip(titleM ? titleM[1] : slug.replace(/-/g, " "));
    if (!title || isAdTitle(title)) continue;

    var poster = "";
    var imgM =
      block.match(/data-webp=["']([^"']+\.(?:jpg|jpeg|png|webp)[^"']*)["']/i) ||
      block.match(/data-original=["']([^"']+\.(?:jpg|jpeg|png|webp)[^"']*)["']/i) ||
      block.match(/src=["'](https?:\/\/[^"']+\.(?:jpg|jpeg|png|webp)[^"']*)["']/i);
    if (imgM) poster = absUrl(imgM[1]);
    if (poster && /placeholder|svg|data:image|1x1|pixel/i.test(poster)) poster = "";

    var dur = "";
    var durM = block.match(/class="duration"[^>]*>\s*([0-9:]+)\s*</i);
    if (durM) dur = durM[1].trim();

    var item = {
      id: id,
      ref: id + "|" + slug,
      title: title.slice(0, 200),
      kind: "movie",
      poster: poster || undefined,
      adult: true,
      posterAspect: "16:9",
    };
    if (dur) item.duration = dur;
    items.push(item);
    if (items.length >= MAX_PAGE) break;
  }

  // Fallback: href+title pairs
  if (!items.length || !matched) {
    var re2 =
      /href=["'](?:https?:\/\/(?:www\.)?xasiat\.ws)?\/videos\/(\d+)\/([a-z0-9\-]+)\/?["'][^>]*title=["']([^"']+)["']/gi;
    var m2;
    while ((m2 = re2.exec(html)) !== null) {
      var id2 = m2[1];
      if (seen[id2]) continue;
      seen[id2] = true;
      var title2 = strip(m2[3]);
      if (!title2 || isAdTitle(title2)) continue;
      var poster2 = "";
      var pM = html.match(
        new RegExp(
          "videos_screenshots/\\d+/" + id2 + "/(?:504x284|480x270)/(\\d+)\\.(?:jpg|webp)",
          "i"
        )
      );
      if (pM) {
        poster2 =
          "https://pic.xascdn.li/contents/videos_screenshots/" +
          Math.floor(parseInt(id2, 10) / 1000) * 1000 +
          "/" +
          id2 +
          "/504x284/" +
          pM[1] +
          ".jpg";
      }
      items.push({
        id: id2,
        ref: id2 + "|" + m2[2],
        title: title2.slice(0, 200),
        kind: "movie",
        poster: poster2 || undefined,
        adult: true,
        posterAspect: "16:9",
      });
      if (items.length >= MAX_PAGE) break;
    }
  }

  return items;
}

/**
 * KVS pagination: /path/2/ or ?from=2
 */
function nextPageFromHtml(html, currentPath) {
  if (!html) return null;

  var curPage = 1;
  var path = String(currentPath || "");
  var pageM = path.match(/\/(\d+)\/?(?:\?|$)/);
  if (pageM) curPage = parseInt(pageM[1], 10) || 1;
  var fromM = path.match(/[?&]from=(\d+)/i);
  if (fromM) curPage = parseInt(fromM[1], 10) || 1;

  // Explicit next page link in pagination
  var nextLink = html.match(
    /<li class="page">\s*<a href=["']([^"']+)["'][^>]*>\s*(\d+)\s*<\/a>/i
  );
  // Find link for curPage+1
  var re = /<li class="page">\s*<a href=["']([^"']+)["'][^>]*>\s*(\d+)\s*<\/a>/gi;
  var m;
  while ((m = re.exec(html)) !== null) {
    var p = parseInt(m[2], 10);
    if (p === curPage + 1) {
      return absUrl(m[1].replace(/&amp;/g, "&"));
    }
  }

  // Construct /section/N/
  if (curPage >= 1 && curPage < 500) {
    var base = path.split("?")[0];
    if (/\/\d+\/?$/.test(base)) {
      return absUrl(base.replace(/\/\d+\/?$/, "/" + (curPage + 1) + "/"));
    }
    if (!/\/$/.test(base)) base += "/";
    return absUrl(base + (curPage + 1) + "/");
  }
  return null;
}

async function fetchHtml(pathOrUrl) {
  var url = pathOrUrl.indexOf("http") === 0 ? pathOrUrl : BASE + pathOrUrl;
  var r = await kino.fetch(url, {
    headers: hdr(),
    cookies: true,
    timeoutMs: 18000,
  });
  if (!r.ok) throw new Error("xasiat HTTP " + r.status);
  return await r.text();
}

async function listPage(path) {
  var html = await fetchHtml(path);
  var items = parseListing(html);
  var next = nextPageFromHtml(html, path);
  return { items: items, next: next || undefined };
}

export async function search(query) {
  var q = strip((query && query.q) || "");
  if (!q) return [];
  // Normalizar: KVS search path /search/{query}/
  var slug = q
    .toLowerCase()
    .replace(/[^\w\s\-]+/g, " ")
    .replace(/\s+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (!slug) return [];

  var page = 1;
  if (query && query.cursor) {
    var n = parseInt(String(query.cursor), 10);
    if (n > 0) page = n;
  }

  var path = "/search/" + encodeURIComponent(slug).replace(/%2D/gi, "-") + "/";
  if (page > 1) path = path.replace(/\/$/, "/" + page + "/");

  try {
    var result = await listPage(path);
    var nextPage = null;
    if (result.items && result.items.length >= 12 && page < 50) {
      nextPage = String(page + 1);
    }
    if (nextPage) return { items: result.items, next: nextPage };
    return result.items;
  } catch (e) {
    log("search failed", e && e.message);
    // fallback: try with spaces as hyphens already done; empty
    return [];
  }
}

export async function home() {
  var rows = [];
  for (var i = 0; i < SECTIONS.length; i++) {
    var sec = SECTIONS[i];
    try {
      var result = await listPage(sec.path);
      if (result.items && result.items.length) {
        rows.push({
          id: sec.id,
          title: sec.title,
          items: result.items.slice(0, HOME_ROW),
          ref: "list:" + sec.path,
        });
      }
    } catch (e) {
      log("home section", sec.id, e && e.message);
    }
  }
  return rows;
}

export async function browse(ref, cursor) {
  var path = "";
  var r = String(ref || "");
  if (r.indexOf("list:") === 0) {
    path = r.slice(5);
  } else if (r.charAt(0) === "/") {
    path = r;
  } else {
    path = "/latest-updates/";
  }

  if (cursor) {
    var c = String(cursor);
    if (c.indexOf("http") === 0) {
      path = c;
    } else if (c.charAt(0) === "/") {
      path = c;
    } else {
      var pageNum = parseInt(c, 10);
      if (pageNum > 1) {
        var base = path.split("?")[0];
        if (/\/\d+\/?$/.test(base)) {
          path = base.replace(/\/\d+\/?$/, "/" + pageNum + "/");
        } else {
          if (!/\/$/.test(base)) base += "/";
          path = base + pageNum + "/";
        }
      }
    }
  }

  try {
    var result = await listPage(path);
    return {
      items: result.items || [],
      next: result.next || undefined,
    };
  } catch (e) {
    log("browse failed", e && e.message);
    return { items: [] };
  }
}

/**
 * Score quality label for sorting (higher = better).
 */
function qualityScore(label, url) {
  var t = String(label || "").toLowerCase();
  var u = String(url || "").toLowerCase();
  if (/source|best/.test(t) || /_source\.mp4/.test(u)) return 1000;
  if (/2160|4k|uhd/.test(t) || /2160/.test(u)) return 900;
  if (/1440|2k/.test(t)) return 800;
  if (/1080|fhd|full\s*hd/.test(t) || /1080/.test(u)) return 700;
  if (/720|hd/.test(t) || /720/.test(u)) return 500;
  if (/480|sd/.test(t) || /480/.test(u)) return 300;
  if (/360|low/.test(t)) return 100;
  return 400;
}

/**
 * Resolve playable MP4 from flashvars on video page.
 * Prefer Best Quality / _source; never return ad/preview URLs.
 */
export async function resolve(ref) {
  var parts = String(ref || "").split("|");
  var id = parts[0].trim();
  var slug = (parts[1] || "video").trim();
  if (!/^\d+$/.test(id)) throw new Error("ref inválido");

  var pagePath = "/videos/" + id + "/" + slug + "/";
  var html = await fetchHtml(pagePath);

  // Collect video_url / video_alt_url(+N) with optional _text labels
  var sources = [];
  var urlRe = /(video(?:_alt)?_url\d*)\s*:\s*['"]([^'"]+)['"]/gi;
  var um;
  var urlMap = {};
  while ((um = urlRe.exec(html)) !== null) {
    urlMap[um[1].toLowerCase()] = um[2].replace(/\\/g, "");
  }
  var textRe = /(video(?:_alt)?_url_text\d*)\s*:\s*['"]([^'"]+)['"]/gi;
  var tm;
  var textMap = {};
  while ((tm = textRe.exec(html)) !== null) {
    textMap[tm[1].toLowerCase()] = tm[2];
  }

  for (var key in urlMap) {
    if (!Object.prototype.hasOwnProperty.call(urlMap, key)) continue;
    var url = absUrl(urlMap[key]);
    if (!isAllowedStreamUrl(url)) {
      log("skip stream", key, url.slice(0, 80));
      continue;
    }
    var textKey = key.replace(/_url/, "_url_text");
    // video_url → video_url_text; video_alt_url → video_alt_url_text
    if (key === "video_url") textKey = "video_url_text";
    else if (key.indexOf("video_alt_url") === 0) {
      textKey = key.replace("video_alt_url", "video_alt_url_text");
      if (textKey === "video_alt_url_text") {
        /* ok */
      } else {
        // video_alt_url1 → video_alt_url_text1
        textKey = key.replace("_url", "_url_text");
      }
    }
    var label = textMap[textKey] || textMap[key + "_text"] || key;
    sources.push({
      url: url,
      label: label,
      score: qualityScore(label, url),
    });
  }

  // Fallback: any get_file .mp4 in page (non-preview)
  if (!sources.length) {
    var loose = html.match(/https?:\/\/[^"'\\\s]+get_file\/[^"'\\\s]+\.mp4[^"'\\\s]*/gi) || [];
    for (var i = 0; i < loose.length; i++) {
      var u2 = absUrl(loose[i].replace(/\\/g, ""));
      if (!isAllowedStreamUrl(u2)) continue;
      sources.push({
        url: u2,
        label: /_source\.mp4/i.test(u2) ? "Best Quality" : "SD",
        score: qualityScore("", u2),
      });
    }
  }

  if (!sources.length) {
    throw new Error("Sin stream MP4 reproducible (posible anuncio o token caducado)");
  }

  sources.sort(function (a, b) {
    return b.score - a.score;
  });

  // Deduplicate by url
  var out = [];
  var seenUrl = {};
  for (var j = 0; j < sources.length; j++) {
    var s = sources[j];
    if (seenUrl[s.url]) continue;
    seenUrl[s.url] = true;
    out.push({
      url: s.url,
      name: String(s.label || "MP4").slice(0, 40),
      type: "mp4",
    });
  }

  log(
    "resolve",
    id,
    "streams",
    out.length,
    out[0] && out[0].name
  );

  return {
    url: out[0].url,
    type: "mp4",
    headers: {
      "User-Agent": UA,
      Referer: BASE + "/",
      Origin: BASE,
    },
    // extras for multi-quality pickers if host supports it
    sources: out.length > 1 ? out : undefined,
  };
}
