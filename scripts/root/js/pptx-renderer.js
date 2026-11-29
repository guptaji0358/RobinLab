/**
 * pptx-renderer.js — Zero-dependency client-side .pptx parser, slide renderer,
 * and animation/transition player.
 *
 * Parses standard Office Open XML (.pptx) ZIP archives using the browser's
 * native DecompressionStream('deflate-raw') and DOMParser, then renders slides
 * as scaled DOM/SVG elements preserving original backgrounds, layouts, shapes,
 * text formatting, images, tables, transitions, and <p:timing> animations.
 */
window.PPTXRenderer = (() => {
  "use strict";

  const EMU_PER_PX = 9525; // 914400 EMU/inch ÷ 96 px/inch
  const MIME_BY_EXT = {
    png: "image/png",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    gif: "image/gif",
    svg: "image/svg+xml",
    webp: "image/webp",
    bmp: "image/bmp",
    tif: "image/tiff",
    tiff: "image/tiff",
    emf: "image/x-emf",
    wmf: "image/x-wmf",
  };

  /* ------------------------------------------------------------------ */
  /* Minimal ZIP Reader (Stored + Deflate-Raw via DecompressionStream)   */
  /* ------------------------------------------------------------------ */

  function readU16(view, off) {
    return view.getUint16(off, true);
  }

  function readU32(view, off) {
    return view.getUint32(off, true);
  }

  async function inflateRaw(bytes) {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  async function unzipPptx(buffer) {
    const bytes = new Uint8Array(buffer);
    const view = new DataView(buffer);

    // Locate End of Central Directory (0x06054b50)
    let eocdOffset = -1;
    const minOffset = Math.max(0, bytes.length - 65557);
    for (let i = bytes.length - 22; i >= minOffset; i--) {
      if (readU32(view, i) === 0x06054b50) {
        eocdOffset = i;
        break;
      }
    }
    if (eocdOffset < 0) throw new Error("Invalid .pptx archive (EOCD not found)");

    const cdCount = readU16(view, eocdOffset + 10);
    const cdOffset = readU32(view, eocdOffset + 16);
    const decoder = new TextDecoder("utf-8");
    const entries = new Map();

    let ptr = cdOffset;
    for (let i = 0; i < cdCount; i++) {
      if (readU32(view, ptr) !== 0x02014b50) break;
      const method = readU16(view, ptr + 10);
      const compSize = readU32(view, ptr + 20);
      const nameLen = readU16(view, ptr + 28);
      const extraLen = readU16(view, ptr + 30);
      const commentLen = readU16(view, ptr + 32);
      const localHeaderOffset = readU32(view, ptr + 42);
      const name = decoder.decode(bytes.subarray(ptr + 46, ptr + 46 + nameLen));

      entries.set(name, { method, compSize, localHeaderOffset });
      ptr += 46 + nameLen + extraLen + commentLen;
    }

    const rawCache = new Map();
    const xmlCache = new Map();
    const blobUrls = new Map();
    const domParser = new DOMParser();

    async function getBytes(path) {
      const norm = normalizePath(path);
      if (rawCache.has(norm)) return rawCache.get(norm);
      const meta = entries.get(norm);
      if (!meta) return null;

      const lfh = meta.localHeaderOffset;
      if (readU32(view, lfh) !== 0x04034b50) return null;
      const lfhNameLen = readU16(view, lfh + 26);
      const lfhExtraLen = readU16(view, lfh + 28);
      const dataStart = lfh + 30 + lfhNameLen + lfhExtraLen;
      const slice = bytes.subarray(dataStart, dataStart + meta.compSize);

      let out;
      if (meta.method === 0) out = slice;
      else if (meta.method === 8) out = await inflateRaw(slice);
      else throw new Error(`Unsupported ZIP compression method ${meta.method} for ${norm}`);

      rawCache.set(norm, out);
      return out;
    }

    async function getText(path) {
      const data = await getBytes(path);
      return data ? decoder.decode(data) : null;
    }

    async function getXml(path) {
      const norm = normalizePath(path);
      if (xmlCache.has(norm)) return xmlCache.get(norm);
      const text = await getText(norm);
      if (!text) return null;
      const doc = domParser.parseFromString(text, "application/xml");
      xmlCache.set(norm, doc);
      return doc;
    }

    async function getBlobUrl(path) {
      const norm = normalizePath(path);
      if (blobUrls.has(norm)) return blobUrls.get(norm);
      const data = await getBytes(norm);
      if (!data) return null;
      const ext = norm.split(".").pop().toLowerCase();
      const mime = MIME_BY_EXT[ext] || "application/octet-stream";
      const url = URL.createObjectURL(new Blob([data], { type: mime }));
      blobUrls.set(norm, url);
      return url;
    }

    function dispose() {
      for (const url of blobUrls.values()) URL.revokeObjectURL(url);
      blobUrls.clear();
    }

    return { entries, getBytes, getText, getXml, getBlobUrl, dispose };
  }

  function normalizePath(path) {
    const parts = path.replace(/\\/g, "/").split("/");
    const stack = [];
    for (const p of parts) {
      if (!p || p === ".") continue;
      if (p === "..") stack.pop();
      else stack.push(p);
    }
    return stack.join("/");
  }

  function resolveRelTarget(baseFile, target) {
    if (!target) return null;
    if (target.startsWith("/")) return normalizePath(target.slice(1));
    const dir = baseFile.includes("/") ? baseFile.slice(0, baseFile.lastIndexOf("/") + 1) : "";
    return normalizePath(dir + target);
  }

  function relsPathFor(filePath) {
    const idx = filePath.lastIndexOf("/");
    if (idx < 0) return `_rels/${filePath}.rels`;
    return `${filePath.slice(0, idx + 1)}_rels/${filePath.slice(idx + 1)}.rels`;
  }

  async function readRels(zip, filePath) {
    const doc = await zip.getXml(relsPathFor(filePath));
    const map = new Map();
    if (!doc) return map;
    for (const rel of doc.getElementsByTagName("Relationship")) {
      const id = rel.getAttribute("Id");
      const target = rel.getAttribute("Target");
      const type = rel.getAttribute("Type") || "";
      const mode = rel.getAttribute("TargetMode") || "";
      map.set(id, {
        id,
        type,
        target: mode === "External" ? target : resolveRelTarget(filePath, target),
        external: mode === "External",
      });
    }
    return map;
  }

  /* ------------------------------------------------------------------ */
  /* XML Helpers                                                         */
  /* ------------------------------------------------------------------ */

  function localName(el) {
    return el.localName || el.nodeName.split(":").pop();
  }

  function childByName(parent, name) {
    if (!parent) return null;
    for (let n = parent.firstElementChild; n; n = n.nextElementSibling) {
      if (localName(n) === name) return n;
    }
    return null;
  }

  function childrenByName(parent, name) {
    const out = [];
    if (!parent) return out;
    for (let n = parent.firstElementChild; n; n = n.nextElementSibling) {
      if (localName(n) === name) out.push(n);
    }
    return out;
  }

  function findFirst(parent, name) {
    if (!parent) return null;
    const all = parent.getElementsByTagName("*");
    for (let i = 0; i < all.length; i++) {
      if (localName(all[i]) === name) return all[i];
    }
    return null;
  }

  function emuToPx(val) {
    const n = Number(val);
    return Number.isFinite(n) ? n / EMU_PER_PX : 0;
  }

  /* ------------------------------------------------------------------ */
  /* Color & Theme Resolution                                            */
  /* ------------------------------------------------------------------ */

  const PRESET_COLORS = {
    black: "000000", white: "ffffff", red: "ff0000", green: "008000", blue: "0000ff",
    yellow: "ffff00", cyan: "00ffff", magenta: "ff00ff", gray: "808080", grey: "808080",
    darkGray: "a9a9a9", lightGray: "d3d3d3", orange: "ffa500", purple: "800080",
    dkBlue: "00008b", ltBlue: "add8e6", dkGreen: "006400", ltGreen: "90ee90",
  };

  function hexToRgb(hex) {
    const clean = hex.replace(/^#/, "");
    return {
      r: parseInt(clean.slice(0, 2), 16) || 0,
      g: parseInt(clean.slice(2, 4), 16) || 0,
      b: parseInt(clean.slice(4, 6), 16) || 0,
    };
  }

  function rgbToHsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    let h = 0, s = 0;
    const l = (max + min) / 2;
    if (max !== min) {
      const d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
      else if (max === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h /= 6;
    }
    return { h, s, l };
  }

  function hslToRgb(h, s, l) {
    if (s === 0) {
      const v = Math.round(l * 255);
      return { r: v, g: v, b: v };
    }
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    const hue2rgb = (t) => {
      if (t < 0) t += 1;
      if (t > 1) t -= 1;
      if (t < 1 / 6) return p + (q - p) * 6 * t;
      if (t < 1 / 2) return q;
      if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
      return p;
    };
    return {
      r: Math.round(hue2rgb(h + 1 / 3) * 255),
      g: Math.round(hue2rgb(h) * 255),
      b: Math.round(hue2rgb(h - 1 / 3) * 255),
    };
  }

  function applyColorMods(rgb, colorNode) {
    let { r, g, b } = rgb;
    let alpha = 1;

    for (let mod = colorNode.firstElementChild; mod; mod = mod.nextElementSibling) {
      const name = localName(mod);
      const val = Number(mod.getAttribute("val")) / 100000;
      if (name === "alpha") {
        alpha = val;
      } else if (name === "tint") {
        r = Math.round(r * val + 255 * (1 - val));
        g = Math.round(g * val + 255 * (1 - val));
        b = Math.round(b * val + 255 * (1 - val));
      } else if (name === "shade") {
        r = Math.round(r * val);
        g = Math.round(g * val);
        b = Math.round(b * val);
      } else if (name === "lumMod" || name === "lumOff" || name === "satMod") {
        const hsl = rgbToHsl(r, g, b);
        if (name === "lumMod") hsl.l = Math.min(1, Math.max(0, hsl.l * val));
        if (name === "lumOff") hsl.l = Math.min(1, Math.max(0, hsl.l + val));
        if (name === "satMod") hsl.s = Math.min(1, Math.max(0, hsl.s * val));
        const out = hslToRgb(hsl.h, hsl.s, hsl.l);
        r = out.r; g = out.g; b = out.b;
      }
    }

    r = Math.min(255, Math.max(0, r));
    g = Math.min(255, Math.max(0, g));
    b = Math.min(255, Math.max(0, b));
    return alpha < 1 ? `rgba(${r},${g},${b},${alpha.toFixed(3)})` : `rgb(${r},${g},${b})`;
  }

  function resolveColorNode(colorNode, ctx, phColor) {
    if (!colorNode) return null;
    const name = localName(colorNode);
    let hex = null;

    if (name === "srgbClr") {
      hex = colorNode.getAttribute("val");
    } else if (name === "sysClr") {
      hex = colorNode.getAttribute("lastClr") || "000000";
    } else if (name === "prstClr") {
      hex = PRESET_COLORS[colorNode.getAttribute("val")] || "000000";
    } else if (name === "schemeClr") {
      let key = colorNode.getAttribute("val");
      if (key === "phClr" && phColor) {
        return phColor;
      }
      if (ctx.colorMap && ctx.colorMap[key]) key = ctx.colorMap[key];
      hex = (ctx.theme.colors && ctx.theme.colors[key]) || null;
      if (!hex) {
        if (key === "tx1" || key === "dk1") hex = "000000";
        else if (key === "bg1" || key === "lt1") hex = "ffffff";
        else hex = "808080";
      }
    }

    if (!hex) return null;
    return applyColorMods(hexToRgb(hex), colorNode);
  }

  function resolveSolidFill(parent, ctx, phColor) {
    const sf = childByName(parent, "solidFill");
    if (!sf || !sf.firstElementChild) return null;
    return resolveColorNode(sf.firstElementChild, ctx, phColor);
  }

  async function resolveFillCss(spPr, ctx, rels, phColor) {
    if (!spPr) return null;
    if (childByName(spPr, "noFill")) return { type: "none" };

    const solid = resolveSolidFill(spPr, ctx, phColor);
    if (solid) return { type: "solid", css: solid };

    const grad = childByName(spPr, "gradFill");
    if (grad) {
      const gsLst = childByName(grad, "gsLst");
      const stops = [];
      for (const gs of childrenByName(gsLst, "gs")) {
        const pos = Math.round((Number(gs.getAttribute("pos") || 0) / 100000) * 100);
        const col = gs.firstElementChild ? resolveColorNode(gs.firstElementChild, ctx, phColor) : "transparent";
        stops.push(`${col} ${pos}%`);
      }
      stops.sort((a, b) => parseFloat(a.split(" ").pop()) - parseFloat(b.split(" ").pop()));
      const lin = childByName(grad, "lin");
      const path = childByName(grad, "path");
      let css;
      if (path) {
        css = `radial-gradient(circle, ${stops.join(", ")})`;
      } else {
        const ang = lin ? Number(lin.getAttribute("ang") || 0) / 60000 : 0;
        const cssDeg = (ang + 90) % 360;
        css = `linear-gradient(${cssDeg}deg, ${stops.join(", ")})`;
      }
      return { type: "gradient", css };
    }

    const blipFill = childByName(spPr, "blipFill");
    if (blipFill && rels) {
      const blip = childByName(blipFill, "blip");
      const rId = blip && (blip.getAttribute("r:embed") || blip.getAttribute("embed"));
      if (rId && rels.has(rId)) {
        const url = await ctx.zip.getBlobUrl(rels.get(rId).target);
        if (url) return { type: "image", url };
      }
    }

    return null;
  }

  function resolveFontFace(typeface, ctx) {
    if (!typeface) return null;
    if (typeface === "+mj-lt" || typeface === "+mj-ea") return ctx.theme.majorFont || "sans-serif";
    if (typeface === "+mn-lt" || typeface === "+mn-ea") return ctx.theme.minorFont || "sans-serif";
    return typeface;
  }

  function parseTheme(doc) {
    const theme = { colors: {}, majorFont: "Calibri, sans-serif", minorFont: "Calibri, sans-serif" };
    if (!doc) return theme;
    const clrScheme = findFirst(doc, "clrScheme");
    if (clrScheme) {
      for (let n = clrScheme.firstElementChild; n; n = n.nextElementSibling) {
        const key = localName(n);
        const child = n.firstElementChild;
        if (!child) continue;
        const cname = localName(child);
        if (cname === "srgbClr") theme.colors[key] = child.getAttribute("val");
        else if (cname === "sysClr") theme.colors[key] = child.getAttribute("lastClr") || "000000";
      }
    }
    const fontScheme = findFirst(doc, "fontScheme");
    if (fontScheme) {
      const mj = childByName(fontScheme, "majorFont");
      const mn = childByName(fontScheme, "minorFont");
      const mjLatin = mj && childByName(mj, "latin");
      const mnLatin = mn && childByName(mn, "latin");
      if (mjLatin && mjLatin.getAttribute("typeface")) theme.majorFont = mjLatin.getAttribute("typeface");
      if (mnLatin && mnLatin.getAttribute("typeface")) theme.minorFont = mnLatin.getAttribute("typeface");
    }
    return theme;
  }

  function parseColorMap(el) {
    const map = {};
    if (!el) return map;
    for (const attr of el.attributes) {
      map[attr.name] = attr.value;
    }
    return map;
  }

  /* ------------------------------------------------------------------ */
  /* Transform & Placeholder Helpers                                     */
  /* ------------------------------------------------------------------ */

  function parseXfrm(xfrm) {
    if (!xfrm) return null;
    const off = childByName(xfrm, "off");
    const ext = childByName(xfrm, "ext");
    if (!off || !ext) return null;
    const chOff = childByName(xfrm, "chOff");
    const chExt = childByName(xfrm, "chExt");
    return {
      x: emuToPx(off.getAttribute("x")),
      y: emuToPx(off.getAttribute("y")),
      w: emuToPx(ext.getAttribute("cx")),
      h: emuToPx(ext.getAttribute("cy")),
      rot: Number(xfrm.getAttribute("rot") || 0) / 60000,
      flipH: xfrm.getAttribute("flipH") === "1",
      flipV: xfrm.getAttribute("flipV") === "1",
      chX: chOff ? emuToPx(chOff.getAttribute("x")) : 0,
      chY: chOff ? emuToPx(chOff.getAttribute("y")) : 0,
      chW: chExt ? emuToPx(chExt.getAttribute("cx")) : 0,
      chH: chExt ? emuToPx(chExt.getAttribute("cy")) : 0,
    };
  }

  function getPhInfo(sp) {
    const nv = childByName(sp, "nvSpPr") || childByName(sp, "nvPicPr") || childByName(sp, "nvGraphicFramePr");
    const nvPr = nv && childByName(nv, "nvPr");
    const ph = nvPr && childByName(nvPr, "ph");
    if (!ph) return null;
    return {
      type: ph.getAttribute("type") || "",
      idx: ph.getAttribute("idx") || "",
    };
  }

  function getShapeId(node) {
    const nv =
      childByName(node, "nvSpPr") ||
      childByName(node, "nvPicPr") ||
      childByName(node, "nvGrpSpPr") ||
      childByName(node, "nvCxnSpPr") ||
      childByName(node, "nvGraphicFramePr");
    const cNvPr = nv && childByName(nv, "cNvPr");
    return cNvPr ? cNvPr.getAttribute("id") : null;
  }

  function indexPlaceholders(spTree) {
    const byKey = new Map();
    if (!spTree) return byKey;
    for (const sp of childrenByName(spTree, "sp")) {
      const ph = getPhInfo(sp);
      if (!ph) continue;
      if (ph.idx) byKey.set(`idx:${ph.idx}`, sp);
      if (ph.type) byKey.set(`type:${ph.type}`, sp);
    }
    return byKey;
  }

  function findInheritedPh(ph, layoutPhs, masterPhs) {
    if (!ph) return [];
    const chain = [];
    const tryFind = (map) => {
      if (!map) return null;
      if (ph.idx && map.has(`idx:${ph.idx}`)) return map.get(`idx:${ph.idx}`);
      if (ph.type && map.has(`type:${ph.type}`)) return map.get(`type:${ph.type}`);
      if (ph.type === "ctrTitle" && map.has("type:title")) return map.get("type:title");
      if (ph.type === "subTitle" && map.has("type:body")) return map.get("type:body");
      return null;
    };
    const l = tryFind(layoutPhs);
    if (l) chain.push(l);
    const m = tryFind(masterPhs);
    if (m) chain.push(m);
    return chain;
  }

  /* ------------------------------------------------------------------ */
  /* Slide Transitions & <p:timing> Animations Parser                    */
  /* ------------------------------------------------------------------ */

  const SPEED_MS = { slow: 1000, med: 650, fast: 350 };

  function parseTransition(sld) {
    const tr = childByName(sld, "transition");
    if (!tr) return null;

    const spd = tr.getAttribute("spd") || "med";
    const durAttr = tr.getAttribute("dur") || tr.getAttribute("p14:dur");
    const dur = durAttr ? Number(durAttr) : SPEED_MS[spd] || 650;
    const advTmAttr = tr.getAttribute("advTm");
    const advTm = advTmAttr != null ? Number(advTmAttr) : null;

    let type = "none";
    let dir = "l";
    for (let n = tr.firstElementChild; n; n = n.nextElementSibling) {
      const name = localName(n);
      if (name === "sndAc" || name === "extLst") continue;
      type = name;
      dir = n.getAttribute("dir") || n.getAttribute("orient") || "l";
      break;
    }

    if (type === "none" && advTm == null) return null;
    return { type, dir, dur, advTm };
  }

  function parseDelayMs(cTn) {
    const st = childByName(cTn, "stCondLst");
    if (!st) return 0;
    for (const cond of childrenByName(st, "cond")) {
      const d = cond.getAttribute("delay");
      if (d && d !== "indefinite") {
        const n = Number(d);
        if (Number.isFinite(n)) return n;
      }
    }
    return 0;
  }

  function extractEffectFromPar(parNode, trigger, inheritedPreset) {
    const cTn = childByName(parNode, "cTn");
    if (!cTn) return [];

    const ownClass = cTn.getAttribute("presetClass") || "";
    const ownId = Number(cTn.getAttribute("presetID") || 0);
    const ownSub = Number(cTn.getAttribute("presetSubtype") || 0);
    const presetClass = ownClass || (inheritedPreset ? inheritedPreset.presetClass : "");
    const presetID = ownId || (inheritedPreset ? inheritedPreset.presetID : 0);
    const presetSubtype = ownSub || (inheritedPreset ? inheritedPreset.presetSubtype : 0);

    const durAttr = cTn.getAttribute("dur");
    const dur = durAttr && durAttr !== "indefinite" ? Number(durAttr) : 500;
    const delay = parseDelayMs(cTn);
    const nodeType = cTn.getAttribute("nodeType") || "";
    const effectiveTrigger =
      nodeType === "clickEffect"
        ? "click"
        : nodeType === "afterEffect"
          ? "after"
          : nodeType === "withEffect"
            ? "with"
            : trigger;

    const childLst = childByName(cTn, "childTnLst");
    if (!childLst) return [];

    // Look for direct target behaviors inside this par
    let targetId = null;
    let pRg = null;
    let filter = "";
    let transitionDir = "";
    let setVis = null;
    let motionPath = null;
    let hasAnimNode = false;
    let animKind = "";

    for (let n = childLst.firstElementChild; n; n = n.nextElementSibling) {
      const name = localName(n);
      if (name === "set" || name === "animEffect" || name === "anim" || name === "animScale" || name === "animRot" || name === "animMotion" || name === "animClr") {
        hasAnimNode = true;
        const cBhvr = childByName(n, "cBhvr");
        const tgtEl = cBhvr && childByName(cBhvr, "tgtEl");
        const spTgt = tgtEl && childByName(tgtEl, "spTgt");
        if (spTgt && !targetId) {
          targetId = spTgt.getAttribute("spid");
          const txEl = childByName(spTgt, "txEl");
          const rg = txEl && childByName(txEl, "pRg");
          if (rg) {
            pRg = {
              st: Number(rg.getAttribute("st") || 0),
              end: Number(rg.getAttribute("end") || 0),
            };
          }
        }

        if (name === "animEffect") {
          filter = n.getAttribute("filter") || filter;
          transitionDir = n.getAttribute("transition") || transitionDir;
        } else if (name === "set") {
          const to = childByName(n, "to");
          const strVal = to && childByName(to, "strVal");
          if (strVal) setVis = strVal.getAttribute("val");
        } else if (name === "animMotion") {
          motionPath = n.getAttribute("path") || null;
          animKind = "motion";
        } else if (name === "animRot") {
          animKind = "spin";
        } else if (name === "animScale") {
          animKind = "scale";
        }
      }
    }

    if (targetId && (presetClass || filter || setVis || motionPath || hasAnimNode)) {
      return [
        {
          targetId,
          pRg,
          presetClass: presetClass || (transitionDir === "out" || setVis === "hidden" ? "exit" : "entr"),
          presetID,
          presetSubtype,
          filter,
          transitionDir,
          setVis,
          motionPath,
          animKind,
          dur,
          delay,
          trigger: effectiveTrigger,
        },
      ];
    }

    // Otherwise recurse into nested <p:par> or <p:seq>
    const nextInherited = presetClass ? { presetClass, presetID, presetSubtype } : inheritedPreset;
    const out = [];
    for (let c = childLst.firstElementChild; c; c = c.nextElementSibling) {
      const cn = localName(c);
      if (cn === "par" || cn === "seq") {
        out.push(...extractEffectFromPar(c, effectiveTrigger, nextInherited));
      }
    }
    return out;
  }

  function parseTiming(sld) {
    const timing = childByName(sld, "timing");
    if (!timing) return [];
    const tnLst = childByName(timing, "tnLst");
    if (!tnLst) return [];

    // Find mainSeq
    let mainSeq = null;
    for (const seq of tnLst.getElementsByTagName("*")) {
      if (localName(seq) === "seq") {
        const cTn = childByName(seq, "cTn");
        if (cTn && cTn.getAttribute("nodeType") === "mainSeq") {
          mainSeq = seq;
          break;
        }
      }
    }
    if (!mainSeq) return [];

    const seqCTn = childByName(mainSeq, "cTn");
    const mainChildren = seqCTn && childByName(seqCTn, "childTnLst");
    if (!mainChildren) return [];

    // Each top-level <p:par> inside mainSeq is a click-step (or auto-step)
    const steps = [];
    for (const stepPar of childrenByName(mainChildren, "par")) {
      const effects = extractEffectFromPar(stepPar, "click");
      if (effects.length) steps.push(effects);
    }
    return steps;
  }

  /* ------------------------------------------------------------------ */
  /* Slide & Shape DOM/SVG Renderer                                      */
  /* ------------------------------------------------------------------ */

  function createSvgEl(tag, attrs) {
    const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [k, v] of Object.entries(attrs || {})) el.setAttribute(k, String(v));
    return el;
  }

  function prstGeomSvgPath(prst, w, h, sp) {
    const cx = w / 2, cy = h / 2;
    switch (prst) {
      case "ellipse":
        return `M ${cx} 0 A ${cx} ${cy} 0 1 0 ${cx} ${h} A ${cx} ${cy} 0 1 0 ${cx} 0 Z`;
      case "triangle":
        return `M ${cx} 0 L ${w} ${h} L 0 ${h} Z`;
      case "rtTriangle":
        return `M 0 0 L ${w} ${h} L 0 ${h} Z`;
      case "diamond":
        return `M ${cx} 0 L ${w} ${cy} L ${cx} ${h} L 0 ${cy} Z`;
      case "pentagon":
        return `M ${cx} 0 L ${w} ${h * 0.38} L ${w * 0.81} ${h} L ${w * 0.19} ${h} L 0 ${h * 0.38} Z`;
      case "hexagon":
        return `M ${w * 0.25} 0 L ${w * 0.75} 0 L ${w} ${cy} L ${w * 0.75} ${h} L ${w * 0.25} ${h} L 0 ${cy} Z`;
      case "rightArrow":
        return `M 0 ${h * 0.25} L ${w * 0.65} ${h * 0.25} L ${w * 0.65} 0 L ${w} ${cy} L ${w * 0.65} ${h} L ${w * 0.65} ${h * 0.75} L 0 ${h * 0.75} Z`;
      case "leftArrow":
        return `M ${w} ${h * 0.25} L ${w * 0.35} ${h * 0.25} L ${w * 0.35} 0 L 0 ${cy} L ${w * 0.35} ${h} L ${w * 0.35} ${h * 0.75} L ${w} ${h * 0.75} Z`;
      case "upArrow":
        return `M ${cx} 0 L ${w} ${h * 0.35} L ${w * 0.75} ${h * 0.35} L ${w * 0.75} ${h} L ${w * 0.25} ${h} L ${w * 0.25} ${h * 0.35} L 0 ${h * 0.35} Z`;
      case "downArrow":
        return `M ${w * 0.25} 0 L ${w * 0.75} 0 L ${w * 0.75} ${h * 0.65} L ${w} ${h * 0.65} L ${cx} ${h} L 0 ${h * 0.65} L ${w * 0.25} ${h * 0.65} Z`;
      case "star5": {
        const pts = [];
        const rOut = Math.min(cx, cy), rIn = rOut * 0.382;
        for (let i = 0; i < 10; i++) {
          const r = i % 2 === 0 ? rOut : rIn;
          const a = -Math.PI / 2 + (i * Math.PI) / 5;
          pts.push(`${i === 0 ? "M" : "L"} ${(cx + r * Math.cos(a)).toFixed(1)} ${(cy + r * Math.sin(a)).toFixed(1)}`);
        }
        return pts.join(" ") + " Z";
      }
      case "roundRect": {
        const avLst = sp && childByName(childByName(sp, "prstGeom"), "avLst");
        const gd = avLst && childByName(avLst, "gd");
        let adj = 0.16667;
        if (gd) {
          const fmla = gd.getAttribute("fmla") || "";
          const m = fmla.match(/val\s+(\d+)/);
          if (m) adj = Number(m[1]) / 100000;
        }
        const r = Math.min(w, h) * Math.min(0.5, adj);
        return `M ${r} 0 L ${w - r} 0 Q ${w} 0 ${w} ${r} L ${w} ${h - r} Q ${w} ${h} ${w - r} ${h} L ${r} ${h} Q 0 ${h} 0 ${h - r} L 0 ${r} Q 0 0 ${r} 0 Z`;
      }
      default:
        return null;
    }
  }

  function renderTextBody(txBody, ctx, inheritedShapes) {
    if (!txBody) return null;
    const bodyPr = childByName(txBody, "bodyPr");
    const lstStyle = childByName(txBody, "lstStyle");

    const wrap = document.createElement("div");
    wrap.className = "pptx-tx";

    const anchor = bodyPr ? bodyPr.getAttribute("anchor") : "t";
    wrap.style.justifyContent = anchor === "ctr" ? "center" : anchor === "b" ? "flex-end" : "flex-start";

    const lIns = bodyPr && bodyPr.getAttribute("lIns") != null ? emuToPx(bodyPr.getAttribute("lIns")) : 9.6;
    const rIns = bodyPr && bodyPr.getAttribute("rIns") != null ? emuToPx(bodyPr.getAttribute("rIns")) : 9.6;
    const tIns = bodyPr && bodyPr.getAttribute("tIns") != null ? emuToPx(bodyPr.getAttribute("tIns")) : 4.8;
    const bIns = bodyPr && bodyPr.getAttribute("bIns") != null ? emuToPx(bodyPr.getAttribute("bIns")) : 4.8;
    wrap.style.padding = `${tIns}px ${rIns}px ${bIns}px ${lIns}px`;

    // Inherited default run/p properties from layout/master placeholder
    const inheritedDefRPr = [];
    const inheritedAlgn = [];
    for (const inh of inheritedShapes || []) {
      const inhTx = childByName(inh, "txBody");
      const inhLst = inhTx && childByName(inhTx, "lstStyle");
      if (inhLst) {
        const lvl1 = childByName(inhLst, "lvl1pPr");
        if (lvl1) {
          if (lvl1.getAttribute("algn")) inheritedAlgn.push(lvl1.getAttribute("algn"));
          const dr = childByName(lvl1, "defRPr");
          if (dr) inheritedDefRPr.push(dr);
        }
      }
    }

    const paragraphs = childrenByName(txBody, "p");
    for (let pi = 0; pi < paragraphs.length; pi++) {
      const p = paragraphs[pi];
      const pPr = childByName(p, "pPr");
      const lvl = Number((pPr && pPr.getAttribute("lvl")) || 0);
      const lvlName = `lvl${lvl + 1}pPr`;
      const lstLvl = lstStyle && childByName(lstStyle, lvlName);

      const pEl = document.createElement("p");
      pEl.className = "pptx-p";
      pEl.dataset.pIdx = String(pi);

      const algn =
        (pPr && pPr.getAttribute("algn")) ||
        (lstLvl && lstLvl.getAttribute("algn")) ||
        inheritedAlgn[0] ||
        "l";
      pEl.style.textAlign = algn === "ctr" ? "center" : algn === "r" ? "right" : algn === "just" ? "justify" : "left";

      if (lvl > 0) pEl.style.paddingLeft = `${lvl * 22}px`;

      // Bullets
      const buNone = pPr && childByName(pPr, "buNone");
      const buChar = !buNone && ((pPr && childByName(pPr, "buChar")) || (lstLvl && childByName(lstLvl, "buChar")));
      const buAutoNum = !buNone && ((pPr && childByName(pPr, "buAutoNum")) || (lstLvl && childByName(lstLvl, "buAutoNum")));

      if (buChar) {
        const bSpan = document.createElement("span");
        bSpan.className = "pptx-bu";
        bSpan.textContent = (buChar.getAttribute("char") || "•") + " ";
        pEl.appendChild(bSpan);
      } else if (buAutoNum) {
        const bSpan = document.createElement("span");
        bSpan.className = "pptx-bu";
        bSpan.textContent = `${pi + 1}. `;
        pEl.appendChild(bSpan);
      }

      const runs = [];
      for (let n = p.firstElementChild; n; n = n.nextElementSibling) {
        const ln = localName(n);
        if (ln === "r" || ln === "fld") runs.push(n);
        else if (ln === "br") runs.push({ isBr: true });
      }

      if (!runs.length) {
        const br = document.createElement("br");
        pEl.appendChild(br);
      }

      for (const r of runs) {
        if (r.isBr) {
          pEl.appendChild(document.createElement("br"));
          continue;
        }
        const t = childByName(r, "t");
        if (!t) continue;
        const rPr = childByName(r, "rPr");
        const span = document.createElement("span");
        span.textContent = t.textContent;

        const lstDefRPr = lstLvl && childByName(lstLvl, "defRPr");
        const szAttr =
          (rPr && rPr.getAttribute("sz")) ||
          (lstDefRPr && lstDefRPr.getAttribute("sz")) ||
          inheritedDefRPr.map((d) => d.getAttribute("sz")).find(Boolean);
        const pt = szAttr ? Number(szAttr) / 100 : 18;
        span.style.fontSize = `${(pt * 96) / 72}px`;

        const bAttr = (rPr && rPr.getAttribute("b")) || (lstDefRPr && lstDefRPr.getAttribute("b"));
        if (bAttr === "1") span.style.fontWeight = "700";

        const iAttr = (rPr && rPr.getAttribute("i")) || (lstDefRPr && lstDefRPr.getAttribute("i"));
        if (iAttr === "1") span.style.fontStyle = "italic";

        const uAttr = rPr && rPr.getAttribute("u");
        if (uAttr && uAttr !== "none") span.style.textDecoration = "underline";

        const strikeAttr = rPr && rPr.getAttribute("strike");
        if (strikeAttr && strikeAttr !== "noStrike") span.style.textDecoration = "line-through";

        const latin = (rPr && childByName(rPr, "latin")) || (lstDefRPr && childByName(lstDefRPr, "latin"));
        const fontFace = resolveFontFace(latin && latin.getAttribute("typeface"), ctx);
        if (fontFace) span.style.fontFamily = `"${fontFace}", sans-serif`;

        const color =
          resolveSolidFill(rPr, ctx) ||
          resolveSolidFill(lstDefRPr, ctx) ||
          inheritedDefRPr.map((d) => resolveSolidFill(d, ctx)).find(Boolean) ||
          ctx.defaultTextColor ||
          "#111111";
        span.style.color = color;

        pEl.appendChild(span);
      }

      wrap.appendChild(pEl);
    }
    return wrap;
  }

  async function renderShapeNode(node, ctx, rels, layoutPhs, masterPhs) {
    const tag = localName(node);
    const id = getShapeId(node);

    if (tag === "grpSp") {
      const grpSpPr = childByName(node, "grpSpPr");
      const xfrm = parseXfrm(grpSpPr && childByName(grpSpPr, "xfrm"));
      if (!xfrm) return null;
      const el = document.createElement("div");
      el.className = "pptx-el pptx-grp";
      if (id) el.dataset.spid = id;
      applyBoxTransform(el, xfrm);

      const inner = document.createElement("div");
      inner.style.position = "relative";
      inner.style.width = `${xfrm.chW || xfrm.w}px`;
      inner.style.height = `${xfrm.chH || xfrm.h}px`;
      if (xfrm.chW && xfrm.chH && (xfrm.chW !== xfrm.w || xfrm.chH !== xfrm.h)) {
        inner.style.transformOrigin = "0 0";
        inner.style.transform = `scale(${xfrm.w / xfrm.chW}, ${xfrm.h / xfrm.chH})`;
      }
      if (xfrm.chX || xfrm.chY) {
        inner.style.left = `${-xfrm.chX}px`;
        inner.style.top = `${-xfrm.chY}px`;
      }

      for (let c = node.firstElementChild; c; c = c.nextElementSibling) {
        const cn = localName(c);
        if (cn === "sp" || cn === "pic" || cn === "grpSp" || cn === "cxnSp" || cn === "graphicFrame") {
          const childEl = await renderShapeNode(c, ctx, rels, layoutPhs, masterPhs);
          if (childEl) inner.appendChild(childEl);
        }
      }
      el.appendChild(inner);
      return el;
    }

    if (tag === "pic") {
      const spPr = childByName(node, "spPr");
      const xfrm = parseXfrm(spPr && childByName(spPr, "xfrm"));
      if (!xfrm) return null;
      const blipFill = childByName(node, "blipFill");
      const blip = blipFill && childByName(blipFill, "blip");
      const rId = blip && (blip.getAttribute("r:embed") || blip.getAttribute("embed"));
      const url = rId && rels.has(rId) ? await ctx.zip.getBlobUrl(rels.get(rId).target) : null;
      if (!url) return null;

      const el = document.createElement("div");
      el.className = "pptx-el pptx-pic";
      if (id) el.dataset.spid = id;
      applyBoxTransform(el, xfrm);

      const prstGeom = spPr && childByName(spPr, "prstGeom");
      const prst = prstGeom && prstGeom.getAttribute("prst");
      if (prst === "ellipse") el.style.borderRadius = "50%";
      else if (prst === "roundRect") el.style.borderRadius = "12px";

      const img = document.createElement("img");
      img.src = url;
      img.alt = "";
      img.draggable = false;
      img.style.width = "100%";
      img.style.height = "100%";
      img.style.objectFit = "fill";
      img.style.display = "block";
      el.appendChild(img);
      return el;
    }

    if (tag === "graphicFrame") {
      const xfrm = parseXfrm(childByName(node, "xfrm"));
      const tbl = findFirst(node, "tbl");
      if (!xfrm || !tbl) return null;
      const el = document.createElement("div");
      el.className = "pptx-el pptx-tbl-wrap";
      if (id) el.dataset.spid = id;
      applyBoxTransform(el, xfrm);

      const table = document.createElement("table");
      table.className = "pptx-tbl";
      const gridCols = childrenByName(childByName(tbl, "tblGrid"), "gridCol").map((c) => emuToPx(c.getAttribute("w")));
      const totalColW = gridCols.reduce((a, b) => a + b, 0) || xfrm.w;

      for (const tr of childrenByName(tbl, "tr")) {
        const rowEl = document.createElement("tr");
        const rh = emuToPx(tr.getAttribute("h"));
        if (rh) rowEl.style.height = `${rh}px`;
        const cells = childrenByName(tr, "tc");
        for (let ci = 0; ci < cells.length; ci++) {
          const tc = cells[ci];
          const td = document.createElement("td");
          if (gridCols[ci]) td.style.width = `${((gridCols[ci] / totalColW) * 100).toFixed(2)}%`;
          const tcPr = childByName(tc, "tcPr");
          const fill = await resolveFillCss(tcPr, ctx, rels);
          if (fill && fill.css) td.style.background = fill.css;
          const tx = renderTextBody(childByName(tc, "txBody"), ctx, []);
          if (tx) td.appendChild(tx);
          rowEl.appendChild(td);
        }
        table.appendChild(rowEl);
      }
      el.appendChild(table);
      return el;
    }

    if (tag === "sp" || tag === "cxnSp") {
      const spPr = childByName(node, "spPr");
      const ph = getPhInfo(node);
      const inherited = findInheritedPh(ph, layoutPhs, masterPhs);

      let xfrm = parseXfrm(spPr && childByName(spPr, "xfrm"));
      if (!xfrm) {
        for (const inh of inherited) {
          const inhSpPr = childByName(inh, "spPr");
          xfrm = parseXfrm(inhSpPr && childByName(inhSpPr, "xfrm"));
          if (xfrm) break;
        }
      }
      if (!xfrm) return null;

      const el = document.createElement("div");
      el.className = "pptx-el pptx-sp";
      if (id) el.dataset.spid = id;
      applyBoxTransform(el, xfrm);

      // Style reference (<p:style><a:fillRef><a:schemeClr ...>)
      const styleNode = childByName(node, "style");
      const fillRef = styleNode && childByName(styleNode, "fillRef");
      const fillRefIdx = fillRef ? Number(fillRef.getAttribute("idx") || 0) : 0;
      const fillRefClr = fillRef && fillRef.firstElementChild ? resolveColorNode(fillRef.firstElementChild, ctx) : null;

      let fill = await resolveFillCss(spPr, ctx, rels, fillRefClr);
      if (!fill && fillRefIdx > 0 && fillRefClr) {
        fill = { type: "solid", css: fillRefClr };
      }

      const ln = spPr && childByName(spPr, "ln");
      const lnW = ln && ln.getAttribute("w") ? Math.max(1, emuToPx(ln.getAttribute("w"))) : ln ? 1 : 0;
      const lnColor = ln && !childByName(ln, "noFill") ? resolveSolidFill(ln, ctx) : null;

      const prstGeom = spPr && childByName(spPr, "prstGeom");
      const prst = prstGeom ? prstGeom.getAttribute("prst") : "rect";

      if (tag === "cxnSp" || prst === "line" || prst === "straightConnector1") {
        const svg = createSvgEl("svg", {
          viewBox: `0 0 ${Math.max(1, xfrm.w)} ${Math.max(1, xfrm.h)}`,
          width: "100%",
          height: "100%",
          style: "position:absolute;inset:0;overflow:visible",
        });
        const line = createSvgEl("line", {
          x1: 0,
          y1: 0,
          x2: xfrm.w,
          y2: xfrm.h,
          stroke: lnColor || "#333",
          "stroke-width": lnW || 2,
        });
        svg.appendChild(line);
        el.appendChild(svg);
        return el;
      }

      const svgPath = prst !== "rect" ? prstGeomSvgPath(prst, xfrm.w, xfrm.h, spPr) : null;
      if (svgPath) {
        const svg = createSvgEl("svg", {
          viewBox: `0 0 ${Math.max(1, xfrm.w)} ${Math.max(1, xfrm.h)}`,
          width: "100%",
          height: "100%",
          preserveAspectRatio: "none",
          style: "position:absolute;inset:0;overflow:visible",
        });
        const pathEl = createSvgEl("path", {
          d: svgPath,
          fill: fill && fill.type === "solid" ? fill.css : "none",
          stroke: lnColor || "none",
          "stroke-width": lnColor ? lnW : 0,
        });
        svg.appendChild(pathEl);
        el.appendChild(svg);
      } else {
        if (fill && fill.type !== "none") {
          if (fill.type === "image") {
            el.style.backgroundImage = `url("${fill.url}")`;
            el.style.backgroundSize = "cover";
            el.style.backgroundPosition = "center";
          } else if (fill.css) {
            el.style.background = fill.css;
          }
        }
        if (lnColor) {
          el.style.border = `${lnW}px solid ${lnColor}`;
        }
      }

      const txBody = childByName(node, "txBody");
      const txEl = renderTextBody(txBody, ctx, inherited);
      if (txEl) el.appendChild(txEl);

      return el;
    }

    return null;
  }

  function applyBoxTransform(el, xfrm) {
    el.style.left = `${xfrm.x}px`;
    el.style.top = `${xfrm.y}px`;
    el.style.width = `${xfrm.w}px`;
    el.style.height = `${xfrm.h}px`;
    const transforms = [];
    if (xfrm.rot) transforms.push(`rotate(${xfrm.rot}deg)`);
    if (xfrm.flipH) transforms.push("scaleX(-1)");
    if (xfrm.flipV) transforms.push("scaleY(-1)");
    if (transforms.length) el.style.transform = transforms.join(" ");
  }

  async function resolveBackgroundCss(doc, ctx, rels) {
    if (!doc) return null;
    const cSld = findFirst(doc, "cSld");
    const bg = cSld && childByName(cSld, "bg");
    if (!bg) return null;
    const bgPr = childByName(bg, "bgPr");
    if (bgPr) return resolveFillCss(bgPr, ctx, rels);
    const bgRef = childByName(bg, "bgRef");
    if (bgRef && bgRef.firstElementChild) {
      const css = resolveColorNode(bgRef.firstElementChild, ctx);
      if (css) return { type: "solid", css };
    }
    return null;
  }

  async function renderSpTreeInto(container, spTree, ctx, rels, layoutPhs, masterPhs, skipPlaceholders) {
    if (!spTree) return;
    for (let n = spTree.firstElementChild; n; n = n.nextElementSibling) {
      const name = localName(n);
      if (name !== "sp" && name !== "pic" && name !== "grpSp" && name !== "cxnSp" && name !== "graphicFrame") continue;
      if (skipPlaceholders && getPhInfo(n)) continue;
      const el = await renderShapeNode(n, ctx, rels, layoutPhs, masterPhs);
      if (el) container.appendChild(el);
    }
  }

  /* ------------------------------------------------------------------ */
  /* Public API: parseDeck(arrayBuffer) & renderSlide(deck, idx, host)   */
  /* ------------------------------------------------------------------ */

  async function parseDeck(arrayBuffer) {
    const zip = await unzipPptx(arrayBuffer);
    const rootRels = await readRels(zip, "");
    let presPath = "ppt/presentation.xml";
    for (const r of rootRels.values()) {
      if (r.type.endsWith("/officeDocument")) {
        presPath = r.target;
        break;
      }
    }

    const presDoc = await zip.getXml(presPath);
    if (!presDoc) throw new Error("Missing ppt/presentation.xml");
    const presRels = await readRels(zip, presPath);

    const sldSz = findFirst(presDoc, "sldSz");
    const width = sldSz ? emuToPx(sldSz.getAttribute("cx")) : 960;
    const height = sldSz ? emuToPx(sldSz.getAttribute("cy")) : 540;

    let theme = { colors: {}, majorFont: "Calibri, sans-serif", minorFont: "Calibri, sans-serif" };
    for (const r of presRels.values()) {
      if (r.type.endsWith("/theme")) {
        const themeDoc = await zip.getXml(r.target);
        theme = parseTheme(themeDoc);
        break;
      }
    }

    const slidePaths = [];
    const sldIdLst = findFirst(presDoc, "sldIdLst");
    if (sldIdLst) {
      for (const sldId of childrenByName(sldIdLst, "sldId")) {
        const rId = sldId.getAttribute("r:id") || sldId.getAttribute("id");
        if (rId && presRels.has(rId)) slidePaths.push(presRels.get(rId).target);
      }
    }

    const slides = [];
    for (let i = 0; i < slidePaths.length; i++) {
      const sp = slidePaths[i];
      const sldDoc = await zip.getXml(sp);
      const sldRels = await readRels(zip, sp);

      let layoutPath = null;
      for (const r of sldRels.values()) {
        if (r.type.endsWith("/slideLayout")) {
          layoutPath = r.target;
          break;
        }
      }
      const layoutDoc = layoutPath ? await zip.getXml(layoutPath) : null;
      const layoutRels = layoutPath ? await readRels(zip, layoutPath) : new Map();

      let masterPath = null;
      for (const r of layoutRels.values()) {
        if (r.type.endsWith("/slideMaster")) {
          masterPath = r.target;
          break;
        }
      }
      const masterDoc = masterPath ? await zip.getXml(masterPath) : null;
      const masterRels = masterPath ? await readRels(zip, masterPath) : new Map();

      const clrMap = parseColorMap(findFirst(masterDoc, "clrMap"));
      const sldEl = sldDoc ? findFirst(sldDoc, "sld") : null;
      const transition = sldEl ? parseTransition(sldEl) : null;
      const animations = sldEl ? parseTiming(sldEl) : [];

      slides.push({
        index: i,
        path: sp,
        doc: sldDoc,
        rels: sldRels,
        layoutDoc,
        layoutRels,
        masterDoc,
        masterRels,
        clrMap,
        transition,
        animations,
      });
    }

    return {
      width,
      height,
      aspectRatio: width / height,
      theme,
      zip,
      slides,
      dispose: () => zip.dispose(),
    };
  }

  /**
   * Renders a single slide inside `hostElement`, scaling the native slide
   * dimensions (`deck.width x deck.height`) to fit `hostElement` cleanly.
   */
  async function renderSlide(deck, slideIndex, hostElement, opts = {}) {
    const slide = deck.slides[slideIndex];
    if (!slide) return null;

    const ctx = {
      zip: deck.zip,
      theme: deck.theme,
      colorMap: slide.clrMap,
      defaultTextColor: "#111111",
    };

    const canvas = document.createElement("div");
    canvas.className = "pptx-slide";
    canvas.style.width = `${deck.width}px`;
    canvas.style.height = `${deck.height}px`;

    // Background inheritance: slide -> layout -> master -> #ffffff
    const bg =
      (await resolveBackgroundCss(slide.doc, ctx, slide.rels)) ||
      (await resolveBackgroundCss(slide.layoutDoc, ctx, slide.layoutRels)) ||
      (await resolveBackgroundCss(slide.masterDoc, ctx, slide.masterRels)) ||
      { type: "solid", css: "#ffffff" };

    if (bg.type === "image") {
      canvas.style.backgroundImage = `url("${bg.url}")`;
      canvas.style.backgroundSize = "cover";
      canvas.style.backgroundPosition = "center";
    } else if (bg.css && bg.type !== "none") {
      canvas.style.background = bg.css;
    } else {
      canvas.style.background = "#ffffff";
    }

    const masterTree = slide.masterDoc && findFirst(slide.masterDoc, "spTree");
    const layoutTree = slide.layoutDoc && findFirst(slide.layoutDoc, "spTree");
    const slideTree = slide.doc && findFirst(slide.doc, "spTree");

    const masterPhs = indexPlaceholders(masterTree);
    const layoutPhs = indexPlaceholders(layoutTree);

    const sldRoot = slide.doc && findFirst(slide.doc, "sld");
    const showMaster = !sldRoot || sldRoot.getAttribute("showMasterSp") !== "0";

    if (showMaster && masterTree) {
      await renderSpTreeInto(canvas, masterTree, ctx, slide.masterRels, layoutPhs, masterPhs, true);
    }
    if (layoutTree) {
      await renderSpTreeInto(canvas, layoutTree, ctx, slide.layoutRels, layoutPhs, masterPhs, true);
    }
    if (slideTree) {
      await renderSpTreeInto(canvas, slideTree, ctx, slide.rels, layoutPhs, masterPhs, false);
    }

    // If this slide has entrance animations and we're in interactive/playback mode,
    // hide entrance-targeted shapes (or specific paragraphs) until their step plays.
    if (opts.prepareAnimations && slide.animations.length) {
      for (const step of slide.animations) {
        for (const eff of step) {
          if (eff.presetClass !== "entr") continue;
          const shapeEl = canvas.querySelector(`[data-spid="${CSS.escape(eff.targetId)}"]`);
          if (!shapeEl) continue;
          if (eff.pRg) {
            for (let pi = eff.pRg.st; pi <= eff.pRg.end; pi++) {
              const pEl = shapeEl.querySelector(`.pptx-p[data-p-idx="${pi}"]`);
              if (pEl) pEl.classList.add("pptx-anim-hidden");
            }
          } else {
            shapeEl.classList.add("pptx-anim-hidden");
          }
        }
      }
    }

    const fit = () => {
      const rect = hostElement.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const scale = Math.min(rect.width / deck.width, rect.height / deck.height);
      canvas.style.transform = `translate(-50%, -50%) scale(${scale})`;
    };

    // Enforce strictly one active slide element inside hostElement
    while (hostElement.firstChild) {
      const old = hostElement.firstChild;
      if (old._ro) old._ro.disconnect();
      hostElement.removeChild(old);
    }
    hostElement.appendChild(canvas);
    fit();

    if (typeof ResizeObserver !== "undefined") {
      const ro = new ResizeObserver(fit);
      ro.observe(hostElement);
      canvas._ro = ro;
    }

    return canvas;
  }

  function resolveAnimationKeyframes(eff) {
    const filter = (eff.filter || "").toLowerCase();
    const cls = eff.presetClass || "entr";
    const id = eff.presetID || 0;
    const sub = eff.presetSubtype || 0;

    if (cls === "exit") {
      if (id === 1 && !filter) return ""; // Disappear
      if (id === 2 || filter.includes("fly")) {
        if (sub === 8 || filter.includes("left")) return "pptx-fly-out-left";
        if (sub === 2 || filter.includes("right")) return "pptx-fly-out-right";
        if (sub === 1 || filter.includes("up")) return "pptx-fly-out-up";
        return "pptx-fly-out-down";
      }
      if (id === 23 || filter.includes("zoom")) return "pptx-zoom-out";
      return "pptx-fade-out";
    }

    if (cls === "emph") {
      if (id === 8 || eff.animKind === "spin") return "pptx-emph-spin";
      if (id === 6 || eff.animKind === "scale") return "pptx-emph-grow";
      return "pptx-emph-pulse";
    }

    if (id === 1 && !filter && eff.setVis === "visible") return ""; // Appear
    if (id === 2 || id === 14 || id === 22 || filter.includes("fly") || filter.includes("wipe")) {
      if (sub === 8 || filter.includes("left")) return "pptx-fly-left";
      if (sub === 2 || filter.includes("right")) return "pptx-fly-right";
      if (sub === 1 || filter.includes("up")) return "pptx-fly-up";
      return "pptx-fly-down";
    }
    if (id === 23 || id === 17 || filter.includes("zoom") || filter.includes("grow")) {
      return "pptx-zoom-in";
    }
    return "pptx-fade-in";
  }

  function resolveEffectTargets(canvas, eff) {
    const shapeEl = canvas.querySelector(`[data-spid="${CSS.escape(eff.targetId)}"]`);
    if (!shapeEl) return [];
    if (!eff.pRg) return [shapeEl];
    const out = [];
    for (let pi = eff.pRg.st; pi <= eff.pRg.end; pi++) {
      const pEl = shapeEl.querySelector(`.pptx-p[data-p-idx="${pi}"]`);
      if (pEl) out.push(pEl);
    }
    return out.length ? out : [shapeEl];
  }

  /**
   * Plays one animation step (an array of effects from `slide.animations[stepIdx]`)
   * using only the original effect type, duration, and delay from the .pptx XML.
   */
  function playAnimationStep(canvas, effects, opts = {}) {
    if (!canvas || !effects || !effects.length) return Promise.resolve();
    const speed = opts.speed || 1;
    const maxDurMs = opts.maxDurMs || Infinity;
    const maxDelayMs = opts.maxDelayMs || Infinity;

    let maxEndMs = 0;
    let chainOffset = 0;

    for (const eff of effects) {
      const targets = resolveEffectTargets(canvas, eff);
      if (!targets.length) continue;

      const rawDelay = eff.delay || 0;
      const scaledDelay = speed > 1 ? Math.round(rawDelay / speed) : rawDelay;
      const delay = (eff.trigger === "after" ? chainOffset : 0) + Math.min(maxDelayMs, scaledDelay);

      const rawDur = eff.dur != null ? eff.dur : 500;
      const scaledDur = rawDur <= 50 ? rawDur : speed > 1 ? Math.max(120, Math.round(rawDur / speed)) : rawDur;
      const dur = Math.min(maxDurMs, scaledDur);

      chainOffset = delay + dur;
      if (chainOffset > maxEndMs) maxEndMs = chainOffset;

      const animName = resolveAnimationKeyframes(eff);

      setTimeout(() => {
        for (const el of targets) {
          if (eff.presetClass !== "exit") el.classList.remove("pptx-anim-hidden");
          if (animName) {
            el.style.animation = "none";
            void el.offsetWidth;
            el.style.animation = `${animName} ${dur}ms ease both`;
          }
          if (eff.presetClass === "exit") {
            setTimeout(() => el.classList.add("pptx-anim-hidden"), dur);
          }
        }
      }, delay);
    }

    return new Promise((resolve) => setTimeout(resolve, maxEndMs));
  }

  function applySlideTransition(stageEl, transition, opts = {}) {
    if (!transition || transition.type === "none" || transition.type === "cut") return;
    const speed = opts.speed || 1;
    const rawDur = transition.dur || 650;
    const dur = speed > 1 ? Math.max(180, Math.round(rawDur / speed)) : rawDur;
    let anim = "pptx-tr-fade";
    if (transition.type === "push" || transition.type === "cover" || transition.type === "wipe") {
      if (transition.dir === "r") anim = "pptx-tr-slide-right";
      else if (transition.dir === "u") anim = "pptx-tr-slide-up";
      else if (transition.dir === "d") anim = "pptx-tr-slide-down";
      else anim = "pptx-tr-slide-left";
    } else if (transition.type === "zoom") {
      anim = "pptx-tr-zoom";
    }
    stageEl.style.animation = "none";
    void stageEl.offsetWidth; // trigger reflow for replay
    stageEl.style.animation = `${anim} ${dur}ms ease both`;
  }

  function computeAdaptiveDwell(canvas, baseDwellMs, minDwellMs, maxDwellMs) {
    if (!canvas) return baseDwellMs;
    const chars = (canvas.textContent || "").trim().length;
    const ratio = Math.min(1, chars / 220);
    return Math.round(minDwellMs + (maxDwellMs - minDwellMs) * ratio);
  }

  /**
   * Shared playback controller used by both the deck preview cards and the
   * full deck viewer. Plays slides in original order with their original
   * <p:timing> animations and <p:transition> effects.
   */
  function createPlayer(deck, hostElement, opts = {}) {
    const onStateChange = typeof opts.onStateChange === "function" ? opts.onStateChange : () => {};
    const onDebug = typeof opts.onDebug === "function" ? opts.onDebug : null;
    const previewMode = Boolean(opts.previewMode);
    const speed = opts.speed ?? 1;
    const defaultDwellMs = opts.dwellMs ?? 4000;
    const postAnimDwellMs = opts.postAnimDwellMs ?? defaultDwellMs;
    const animDwellMs = opts.animDwellMs ?? 1200;
    const maxAnimDurMs = opts.maxAnimDurMs ?? Infinity;
    const maxAnimDelayMs = opts.maxAnimDelayMs ?? Infinity;
    const loop = Boolean(opts.loop);

    let slideIdx = 0;
    let animStep = 0;
    let canvas = null;
    let isPlaying = false;
    let isBusy = false;
    let playTimer = null;
    let seq = 0;
    let destroyed = false;

    function notify() {
      if (destroyed) return;
      onStateChange({
        slideIdx,
        totalSlides: deck.slides.length,
        animStep,
        totalAnimSteps: deck.slides[slideIdx]?.animations.length || 0,
        isPlaying,
      });
    }

    function clearTimer() {
      if (playTimer) {
        clearTimeout(playTimer);
        playTimer = null;
      }
    }

    function animOpts() {
      return { speed, maxDurMs: maxAnimDurMs, maxDelayMs: maxAnimDelayMs };
    }

    async function showSlide(index, { withTransition = true, prepareAnimations = true } = {}) {
      if (destroyed || !deck.slides.length) return;
      const clamped = Math.max(0, Math.min(index, deck.slides.length - 1));
      const mySeq = ++seq;
      isBusy = true;
      slideIdx = clamped;
      animStep = 0;

      if (onDebug) onDebug({ type: "slide_start", slideIdx: clamped, t: Date.now() });

      try {
        if (canvas && canvas._ro) canvas._ro.disconnect();
        const slide = deck.slides[clamped];
        hostElement.style.aspectRatio = `${deck.width} / ${deck.height}`;
        const rendered = await renderSlide(deck, clamped, hostElement, { prepareAnimations });
        if (destroyed || mySeq !== seq) {
          if (rendered && rendered._ro) rendered._ro.disconnect();
          return;
        }
        canvas = rendered;

        if (withTransition && slide.transition) {
          applySlideTransition(hostElement, slide.transition, { speed });
        } else {
          hostElement.style.animation = "";
        }

        notify();

        while (
          animStep < slide.animations.length &&
          slide.animations[animStep][0]?.trigger !== "click"
        ) {
          const stepNum = animStep;
          const effects = slide.animations[animStep++];
          if (onDebug) onDebug({ type: "anim_start", slideIdx: clamped, step: stepNum, t: Date.now() });
          await playAnimationStep(canvas, effects, animOpts());
          if (onDebug) onDebug({ type: "anim_end", slideIdx: clamped, step: stepNum, t: Date.now() });
          if (destroyed || mySeq !== seq) return;
          notify();
        }
      } finally {
        if (mySeq === seq) isBusy = false;
      }
    }

    async function stepForward() {
      if (destroyed || !deck.slides.length || isBusy) return false;
      const slide = deck.slides[slideIdx];
      const mySeq = seq;

      if (animStep < slide.animations.length) {
        isBusy = true;
        try {
          const stepNum = animStep;
          const effects = slide.animations[animStep++];
          notify();
          if (onDebug) onDebug({ type: "anim_start", slideIdx, step: stepNum, t: Date.now() });
          await playAnimationStep(canvas, effects, animOpts());
          if (onDebug) onDebug({ type: "anim_end", slideIdx, step: stepNum, t: Date.now() });
          return !destroyed && mySeq === seq;
        } finally {
          if (mySeq === seq) isBusy = false;
        }
      }

      if (slideIdx < deck.slides.length - 1) {
        const targetIdx = slideIdx + 1;
        await showSlide(targetIdx, { withTransition: true, prepareAnimations: true });
        return !destroyed && slideIdx === targetIdx;
      }

      return false;
    }

    async function stepBackward() {
      if (destroyed || slideIdx <= 0) return;
      pause();
      await showSlide(slideIdx - 1, { withTransition: false, prepareAnimations: true });
    }

    function getSlideDwell(slide) {
      if (previewMode) {
        return slide.animations.length ? postAnimDwellMs : defaultDwellMs;
      }
      if (slide.transition && slide.transition.advTm != null) {
        return slide.transition.advTm;
      }
      return defaultDwellMs;
    }

    function scheduleTick() {
      clearTimer();
      if (!isPlaying || destroyed || !deck.slides.length) return;

      const slide = deck.slides[slideIdx];
      const hasMoreAnims = animStep < slide.animations.length;
      const dwell = hasMoreAnims ? animDwellMs : getSlideDwell(slide);
      const mySeq = seq;

      if (onDebug) onDebug({ type: "schedule_next", slideIdx, hasMoreAnims, dwell, t: Date.now() });

      playTimer = setTimeout(async () => {
        playTimer = null;
        if (!isPlaying || destroyed || mySeq !== seq) return;
        if (isBusy) {
          scheduleTick();
          return;
        }

        const s = deck.slides[slideIdx];
        const atEnd = slideIdx >= deck.slides.length - 1 && animStep >= s.animations.length;
        if (atEnd) {
          if (loop) {
            await showSlide(0, { withTransition: true, prepareAnimations: true });
            if (isPlaying && !destroyed) scheduleTick();
          } else {
            pause();
          }
          return;
        }

        const advanced = await stepForward();
        if (!advanced || !isPlaying || destroyed) {
          if (!loop) pause();
          return;
        }

        const cur = deck.slides[slideIdx];
        if (!loop && slideIdx >= deck.slides.length - 1 && animStep >= cur.animations.length) {
          playTimer = setTimeout(pause, getSlideDwell(cur));
        } else {
          scheduleTick();
        }
      }, dwell);
    }

    async function play() {
      if (destroyed || !deck.slides.length || isPlaying) return;
      isPlaying = true;
      notify();
      const lastIdx = deck.slides.length - 1;
      if (
        !loop &&
        slideIdx >= lastIdx &&
        animStep >= (deck.slides[lastIdx]?.animations.length || 0)
      ) {
        await showSlide(0, { withTransition: false, prepareAnimations: true });
      }
      if (isPlaying && !destroyed) scheduleTick();
    }

    function pause() {
      clearTimer();
      if (!isPlaying) return;
      isPlaying = false;
      notify();
    }

    function destroy() {
      destroyed = true;
      clearTimer();
      seq++;
      if (canvas && canvas._ro) canvas._ro.disconnect();
      canvas = null;
    }

    return {
      showSlide,
      stepForward,
      stepBackward,
      play,
      pause,
      destroy,
      get isPlaying() {
        return isPlaying;
      },
      get slideIndex() {
        return slideIdx;
      },
    };
  }

  return {
    parseDeck,
    renderSlide,
    playAnimationStep,
    applySlideTransition,
    createPlayer,
  };
})();
