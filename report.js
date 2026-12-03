"use strict";
/* ======================================================================
   レポートの保存（PC用A4 PDF／スマホ用 画像2枚・PDF）
   ・すべて利用者のブラウザ内で作成（住所や家族構成を外部に送らない）
   ・購入リンク（アフィリエイト）は入れない（Amazonの規約でPDF等への掲載は不可）
   ・地図は画面のLeafletを撮影せず、地理院タイルをつなぎ合わせて描き直す
   index.html のグローバル（STATE, buildPrep, readFam, checks, esc, LV_NAME, SKHB, SKHB_ICON, CFG）を使う
   ====================================================================== */

const RPT_LIBS = {
  h2c: "https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js",
  jspdf: "https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js",
};
const _libPromises = {};
function loadLib(key){
  return _libPromises[key] ||= new Promise((ok, ng) => {
    const s = document.createElement("script");
    s.src = RPT_LIBS[key]; s.async = true;
    s.onload = ok;
    s.onerror = () => { delete _libPromises[key]; ng(new Error("保存用の部品を読み込めませんでした。通信状態を確認してください。")); };
    document.head.appendChild(s);
  });
}

/* ---------- 共通の小物 ---------- */
const rptDate = d => `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`;
const rptStamp = d => `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
const rptFileBase = () => {
  const place = (STATE.title || "").replace(/（位置を手動で訂正）$/, "").replace(/[\\/:*?"<>|\s　]/g, "").slice(0, 24);
  return `防災カルテ_${place || "地点"}_${rptStamp(new Date())}`;
};
const rptDist = d => d < 1000 ? `${Math.round(d)}m` : `${(d / 1000).toFixed(1)}km`;
function rptFamText(F){
  const parts = [["大人", F.adult], ["高齢者", F.elder], ["子ども", F.child], ["乳幼児", F.infant], ["犬", F.dog], ["猫", F.cat], [F.otherKind || "その他の動物", F.other]]
    .filter(x => x[1]).map(x => `${x[0]}${x[1]}`);
  const house = {detached:"戸建て", low:"集合住宅（1〜5階）", high:"集合住宅（6階以上）"}[F.house] || "";
  return (parts.length ? parts.join("・") : "人数未入力") + (house ? ` ／ ${house}` : "");
}
const rptTags = p => SKHB.map((n, j) => p["disaster" + (j + 1)] ? `<span class="dtag"><span class="emo">${SKHB_ICON[j]}</span>${n}</span>` : "").join("");
// マーク（盾と家）。色は 白抜き（スマホ用の濃い帯）／紺（印刷用の白い帯）で使い分ける
const rptEmblem = (c = "#fff", fill = "rgba(255,255,255,.14)") => `<svg viewBox="0 0 64 64" width="44" height="44" aria-hidden="true"><path d="M32 4 L56 13 V30 C56 45 46 55 32 60 C18 55 8 45 8 30 V13 Z" fill="${fill}" stroke="${c}" stroke-width="2.5" stroke-linejoin="round"/><path d="M20 34 L32 23 L44 34" fill="none" stroke="${c}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/><path d="M24 32 V44 H40 V32" fill="none" stroke="${c}" stroke-width="3" stroke-linejoin="round"/><path d="M29 44 V37 H35 V44" fill="#ffc82c"/></svg>`;

/* ---------- 印刷用の避難場所地図（地理院タイルを描き直す） ---------- */
async function rptMapImage(W, H, opt = {}){
  const home = [STATE.pt.lat, STATE.pt.lon], cands = STATE.cands || [];
  const pad = 40, topPad = 58, labelRoom = opt.labelRoom ?? 150;
  const wp = (lat, lon, z) => { const n = 256 * 2 ** z, r = lat * Math.PI / 180;
    return {x:(lon + 180) / 360 * n, y:(1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n}; };
  // 地図に載せる候補：歩いて行ける1.5km以内を「近い順」に最大6か所。
  // 入りきらないときは遠いものから外す（近い避難場所が「地図の範囲外」にならないように）
  const all = cands.map((c, i) => ({...c, i})).sort((a, b) => a.d - b.d);
  let pick = all.filter(c => c.d <= 1500).slice(0, opt.max || 6);
  if (!pick.length && all.length) pick = [all[0]];
  const fit = (list, z) => {
    const pts = [wp(home[0], home[1], z), ...list.map(c => wp(c.lat, c.lon, z))];
    const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
    const minx = Math.min(...xs), maxx = Math.max(...xs), miny = Math.min(...ys), maxy = Math.max(...ys);
    return {ok:(maxx - minx) <= W - 2 * pad - labelRoom && (maxy - miny) <= H - pad - topPad, minx, maxx, miny, maxy};
  };
  // 道路が読める縮尺（minZ 以上）まで下げて入れる。入らなければ遠い候補から外し、最後の1か所でも入らなければさらに縮尺を下げる
  const minZ = opt.minZoom || 15;
  let z = 17, f = fit(pick, z);
  while (!f.ok && z > minZ){ z--; f = fit(pick, z); }
  while (!f.ok && pick.length > 1){ pick = pick.slice(0, -1); f = fit(pick, z); }
  while (!f.ok && z > 12){ z--; f = fit(pick, z); }

  const left = (f.minx + f.maxx) / 2 - W / 2, top = (f.miny + f.maxy) / 2 - 18 - H / 2;
  const S = 2;                                        // 2倍の解像度で描く
  const cv = document.createElement("canvas"); cv.width = W * S; cv.height = H * S;
  const g = cv.getContext("2d", {willReadFrequently:true});
  g.fillStyle = "#f2f2f2"; g.fillRect(0, 0, cv.width, cv.height);
  // 1段細かいズームのタイルを半分の大きさで並べると、2倍解像度でもくっきりする
  const tz = Math.min(z + 1, 18), k = 2 ** (tz - z);
  const L2 = left * k, T2 = top * k, ts = 256 / k * S;
  const jobs = [];
  for (let tx = Math.floor(L2 / 256); tx <= Math.floor((L2 + W * k) / 256); tx++)
    for (let ty = Math.floor(T2 / 256); ty <= Math.floor((T2 + H * k) / 256); ty++)
      jobs.push(new Promise(res => {
        const im = new Image(); im.crossOrigin = "anonymous";
        im.onload = () => { g.drawImage(im, (tx * 256 - L2) / k * S, (ty * 256 - T2) / k * S, ts, ts); res(); };
        im.onerror = () => res();
        im.src = `https://cyberjapandata.gsi.go.jp/xyz/pale/${tz}/${tx}/${ty}.png`;
      }));
  await Promise.all(jobs);
  // グレー化（画面の避難場所マップと同じ見た目）
  try{
    const id = g.getImageData(0, 0, cv.width, cv.height), d = id.data;
    for (let i = 0; i < d.length; i += 4){
      let v = d[i] * .299 + d[i + 1] * .587 + d[i + 2] * .114;
      v = Math.max(0, Math.min(255, (v - 128) * 1.15 + 132));
      d[i] = d[i + 1] = d[i + 2] = v;
    }
    g.putImageData(id, 0, 0);
  }catch{ /* タイルが読み込めない環境では色付きのまま */ }

  g.save(); g.scale(S, S);
  const P = (lat, lon) => { const p = wp(lat, lon, z); return {x:p.x - left, y:p.y - top}; };
  // ピン（先端が地点）
  const pin = (x, y, r, color, text, fs) => {
    const cy = y - r * 1.55;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x - r * .72, cy + r * .69); g.lineTo(x + r * .72, cy + r * .69); g.closePath();
    g.fillStyle = color; g.fill();
    g.beginPath(); g.arc(x, cy, r, 0, Math.PI * 2); g.fillStyle = color; g.fill();
    g.lineWidth = 2; g.strokeStyle = "#fff"; g.stroke();
    g.fillStyle = "#fff"; g.font = `800 ${fs}px system-ui, "Hiragino Sans", "Yu Gothic UI", Meiryo, sans-serif`;
    g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(text, x, cy + 1);
    return {x:x - r - 2, y:cy - r - 2, w:r * 2 + 4, h:r * 2 + 4 + r * .6};
  };
  const rH = opt.pinR || 13;
  const hp = P(home[0], home[1]);
  const pinBoxes = [{x:hp.x - rH - 5, y:hp.y - rH * 3.4, w:rH * 2 + 10, h:rH * 3.4}];
  const pts = pick.map(c => ({c, ...P(c.lat, c.lon)}));
  pts.forEach(p => pinBoxes.push({x:p.x - rH - 2, y:p.y - rH * 2.7, w:rH * 2 + 4, h:rH * 2.7}));
  pts.forEach(p => pin(p.x, p.y, rH, "#0a7f3f", String(p.c.i + 1), rH * 1.05));
  pin(hp.x, hp.y, rH + 3, "#c62828", "家", (rH + 3) * 1.0);

  // 名前ラベル（重ならない位置を選ぶ）
  const fsL = opt.labelFont || 13;
  g.font = `700 ${fsL}px system-ui, "Hiragino Sans", "Yu Gothic UI", Meiryo, sans-serif`;
  const ov = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  const placed = [];
  pts.forEach(p => {
    const nm = p.c.name.length > 11 ? p.c.name.slice(0, 11) + "…" : p.c.name;
    const t = `${p.c.i + 1} ${nm}`, w = g.measureText(t).width + 12, h = fsL + 8;
    const cx = p.x, cy = p.y - rH * 1.55, gp = rH + 5;
    const cs = [[cx + gp, cy - h / 2], [cx - gp - w, cy - h / 2], [cx - w / 2, cy - gp - h], [cx - w / 2, p.y + 3],
      [cx + gp - 3, cy - gp - h + 3], [cx + gp - 3, cy + gp - 4], [cx - gp - w + 3, cy - gp - h + 3], [cx - gp - w + 3, cy + gp - 4],
      [cx + gp, cy - h / 2 - h - 2], [cx + gp, cy + h / 2 + 2], [cx - gp - w, cy - h / 2 - h - 2], [cx - gp - w, cy + h / 2 + 2]];
    let best = null, bc = Infinity;
    for (const [x, y] of cs){
      const b = {x, y, w, h};
      let cost = [...pinBoxes, ...placed].reduce((s, o) => s + ov(b, o), 0);
      if (x < 2 || y < 2 || x + w > W - 2 || y + h > H - 18) cost += 5000;  // 画像の外にはみ出さない
      if (cost < bc){ best = b; bc = cost; if (!cost) break; }
    }
    placed.push(best);
    g.fillStyle = "#fff"; g.strokeStyle = "#0a7f3f"; g.lineWidth = 1.2;
    g.beginPath(); g.roundRect ? g.roundRect(best.x, best.y, w, h, 4) : g.rect(best.x, best.y, w, h); g.fill(); g.stroke();
    g.fillStyle = "#0a4f28"; g.textAlign = "left"; g.textBaseline = "middle"; g.fillText(t, best.x + 6, best.y + h / 2 + 1);
  });
  // 出典
  g.font = `500 10px system-ui, "Hiragino Sans", "Yu Gothic UI", Meiryo, sans-serif`;
  const at = "地図：国土地理院（地理院タイル）を加工して作成";
  const aw = g.measureText(at).width + 10;
  g.fillStyle = "rgba(255,255,255,.85)"; g.fillRect(W - aw, H - 16, aw, 16);
  g.fillStyle = "#333"; g.textAlign = "left"; g.textBaseline = "middle"; g.fillText(at, W - aw + 5, H - 8);
  g.restore();
  return {url:cv.toDataURL("image/png"), onMap:new Set(pick.map(p => p.i))};
}

/* ---------- レポートの中身（HTML） ---------- */
function rptHeader(sub, print = false){
  const F = readFam();
  // print=true（A4・印刷用）は白地に紺の文字。インクを使う塗りつぶしをなくし、紺の線と黄色のアクセントでブランドを表す
  return `<div class="rpt-head rb${print ? " rpt-head-print" : ""}">
    <div class="rpt-brand">${print ? rptEmblem("#13315c", "#fff") : rptEmblem()}<div><div class="rpt-eyebrow">${esc(sub)}</div><div class="rpt-title">${esc(CFG.siteName)}</div></div></div>
    <div class="rpt-meta"><div>📍 ${esc(STATE.title)}</div><div>👪 ${esc(rptFamText(F))}</div><div>🗓 作成日：${rptDate(new Date())}</div></div>
    ${print ? `<div class="rpt-accent"></div>` : ""}
  </div>`;
}
function rptHeadline(){
  const n = STATE.names || [];
  return n.length
    ? `この場所で特に気をつけたいのは、<b>${n.slice(0, 3).map(x => `「${esc(x)}」`).join("")}</b>${n.length > 3 ? "など" : ""}です。`
    : `公表されているデータでは、<b>特に高いリスクは見つかりませんでした</b>。ただし地震はどこでも起こりうるので、基本の備えは必要です。`;
}
function rptChecklist(mode){
  const F = readFam();
  const {G, D, dayWhy, P0} = buildPrep(STATE.H, F, STATE.shel);
  const box = id => `<span class="rck-box">${checks[id] ? "✓" : ""}</span>`;
  // 数量が長い（避難場所名など）ときは右端に置かず、項目名の下の行に出す
  const item = (i, g) => { const longQ = (i.qty || "").length > 12;
    return `<div class="rck rb${checks[i.id] ? " done" : ""}">${box(i.id)}
      <div><span class="rpri ${i.must ? "must" : "rec"}">${i.must ? "必須" : "推奨"}</span>${esc(i.name)}${g ? `<span class="rgrp">${esc(g)}</span>` : ""}
      ${longQ ? `<div class="rqty-l">▶ ${esc(i.qty)}</div>` : ""}
      ${mode === "pc" ? `<div class="rwhy">${esc(i.why)}</div>` : ""}</div>
      <div class="rqty">${longQ ? "" : esc(i.qty)}</div></div>`; };
  const intro = `<p class="rpt-intro rb">備蓄の目標：<b>${D}日分</b>（${esc(dayWhy)}）${P0 ? "" : "<br><b>※人数が未入力のため1人分で計算しています。</b>"}<br>準備できたものに ✓ を付けていきましょう。</p>`;
  if (mode === "pc"){
    return intro + Object.entries(G).map(([g, items]) =>
      `<h3 class="rb rbh">${esc(g)}</h3>` + [...items].sort((a, b) => b.must - a.must).map(i => item(i)).join("")).join("");
  }
  // スマホ：必須を先にまとめ、推奨はその後
  const flat = Object.entries(G).flatMap(([g, items]) => items.map(i => ({i, g:g.replace(/^[①-⑤]\s*/, "").replace(/（.*?）|・家族で決めておくこと/g, "")})));
  return intro +
    `<h3 class="rb rbh">まず用意したいもの（必須）</h3>` + flat.filter(x => x.i.must).map(x => item(x.i, x.g)).join("") +
    `<h3 class="rb rbh">できれば用意したいもの（推奨）</h3>` + flat.filter(x => !x.i.must).map(x => item(x.i, x.g)).join("");
}
function rptShelterRows(onMap, mode){
  const cands = STATE.cands || [];
  if (!cands.length) return `<p class="rb">周辺の避難場所データを取得できませんでした。市区町村の防災マップで確認してください。</p>`;
  return cands.map((x, i) => `<div class="rsh rb">
      <span class="rnum">${i + 1}</span>
      <div class="rsh-main"><b>${esc(x.name)}</b> <span class="rdist">${rptDist(x.d)}</span>${onMap.has(i) ? "" : `<span class="roff">地図の範囲外</span>`}
        ${x.why.length ? `<div class="rwhy2">${x.why.map(w => esc(w) + "のときの最寄り").join("・")}</div>` : ""}
        ${mode === "pc" ? `<div class="raddr">${esc(x.address)}</div>` : ""}
        <div class="rtags">${rptTags(x.p)}</div></div></div>`).join("") +
    (STATE.shelFar ? `<p class="rnote rb">⚠ 最寄りが1.5km以上離れています。データに未収録の避難場所がある可能性があります。市区町村の防災マップで確認してください。</p>` : "");
}
const RPT_FOOT = `<div class="rpt-foot rb">
  <p><b>ご注意</b>：このカルテは公開データを加工して作成した目安です。国や自治体が作成したものではなく、不動産取引の重要事項説明には使えません。色が付いていない場所も「安全」とは限りません。避難場所のデータは最新でない場合があります。最新の情報と避難の指示は、市区町村・気象庁の発表に従ってください。</p>
  <p><b>出典</b>：「ハザードマップポータルサイト」（国土交通省・国土地理院）を加工して作成／国土地理院（地理院タイル・標高・指定緊急避難場所データ）／J-SHIS（防災科学技術研究所）／20万分の1日本シームレス地質図V2（©産総研地質調査総合センター）／住所検索：CSISシンプルジオコーディング実験を利用</p>
</div>`;

async function buildPcReport(){
  const map = await rptMapImage(714, 540, {labelRoom:90, minZoom:14});
  const rows = STATE.rows || [];
  const chips = new Map(); (STATE.top || []).forEach(r => { if (!chips.has(r.short)) chips.set(r.short, r.lv); });
  return `<div class="rpt-root rpt-pc">
    ${rptHeader("住所と家族構成から、あなたの家にぴったりの備えを", true)}
    <h2 class="rb rbh">ひとことで言うと</h2>
    <div class="rpt-box rb"><p class="rpt-headline">${rptHeadline()}</p>
      <div>${[...chips].map(([n, lv]) => `<span class="chip"><span class="dot" style="background:var(--lv${lv})"></span>${esc(n)}：${LV_NAME[lv]}</span>`).join(" ")}</div></div>
    <ul class="rpt-adv">${(STATE.advice || []).map(a => `<li class="rb">${a}</li>`).join("")}</ul>
    <h2 class="rb rbh">この土地のプロフィール</h2>
    <table class="rpt-tbl rb">${(STATE.basic || []).map(([k, v]) => `<tr><th>${k}</th><td>${v}</td></tr>`).join("")}</table>
    <h2 class="rb rbh">災害ごとのくわしい結果</h2>
    <div class="rhz-grid">${rows.map(r => `<div class="rhz rb lvb${r.lv}">
        <div class="rhz-h"><span>${r.icon} ${r.cat}</span>${lvBadge(r.lv)}</div>
        <div class="rhz-b">${r.fig || ""}<div>${r.plain}</div></div>
        ${r.src ? `<div class="rsrc">出典：${r.src}</div>` : ""}</div>`).join("")}</div>
    <h2 class="rb rbh">近くの避難場所</h2>
    <div class="rb"><img class="rpt-map" src="${map.url}" alt="避難場所の地図"></div>
    <p class="rnote rb">赤い「家」が入力した場所、緑の番号が避難場所です。避難場所は災害の種類ごとに指定されています（絵文字で表示）。距離は直線距離です。</p>
    ${rptShelterRows(map.onMap, "pc")}
    <h2 class="rb rbh">わが家の備えチェックシート</h2>
    ${rptChecklist("pc")}
    ${RPT_FOOT}
  </div>`;
}
async function buildSpReport(){
  // スマホ用は幅が狭いので、縦を広めにとり、z14（主な道路が読める縮尺）まで下げて近い避難場所を入れる
  const map = await rptMapImage(384, 460, {labelRoom:40, max:6, pinR:12, labelFont:12, minZoom:14});
  const top = (STATE.rows || []).filter(r => r.lv >= 3);
  const part1 = `<div class="rpt-root rpt-sp">
    ${rptHeader("いざというときに見るカルテ（1/2）")}
    <h2>🏃 近くの避難場所</h2>
    <img class="rpt-map" src="${map.url}" alt="避難場所の地図">
    ${rptShelterRows(map.onMap, "sp")}
    <h2>⚠ 特に気をつけたい災害</h2>
    ${top.length ? top.map(r => `<div class="rhz lvb${r.lv}"><div class="rhz-h"><span>${r.icon} ${r.cat}</span>${lvBadge(r.lv)}</div><div class="rhz-b"><div>${r.plain}</div></div></div>`).join("")
      : `<p>${rptHeadline()}</p>`}
    <div class="rpt-memo"><b>📞 家族の安否確認</b><br>災害用伝言ダイヤル <b>171</b>（「171」→「1」で録音、「2」で再生）／ web171</div>
    ${RPT_FOOT}
  </div>`;
  const part2 = `<div class="rpt-root rpt-sp">
    ${rptHeader("わが家の備えチェックシート（2/2）")}
    ${rptChecklist("sp")}
    ${RPT_FOOT}
  </div>`;
  return [part1, part2];
}

/* ---------- HTML → 画像 ---------- */
function rptMount(html){
  const wrap = document.createElement("div");
  wrap.className = "rpt-stage";
  wrap.innerHTML = html;
  document.body.appendChild(wrap);
  return wrap.firstElementChild;
}
async function rptCapture(el){
  await loadLib("h2c");
  await Promise.all([...el.querySelectorAll("img")].map(im => im.complete ? 0 : new Promise(r => { im.onload = im.onerror = r; })));
  return window.html2canvas(el, {scale:2, backgroundColor:"#ffffff", useCORS:true, logging:false,
    onclone:(doc, cl) => { const st = cl.closest(".rpt-stage"); if (st){ st.style.left = "0px"; st.style.top = "0px"; } }});
}
// 改ページ位置：区切り単位（.rb）の途中で切らない。見出し（.rbh）だけがページ末尾に残らないようにする
function rptBreaks(el, firstH, nextH){
  const base = el.getBoundingClientRect().top, total = el.scrollHeight;
  const blocks = [...el.querySelectorAll(".rb")].map(b => { const r = b.getBoundingClientRect(); return {t:r.top - base, b:r.bottom - base, h:b.classList.contains("rbh")}; });
  const out = []; let start = 0;
  while (start < total - 2){
    const avail = out.length ? nextH : firstH, limit = start + avail;
    let end = limit;
    if (limit >= total) end = total;
    else {
      const cut = blocks.filter(k => k.t < limit && k.b > limit && k.t > start + 40);
      if (cut.length) end = Math.min(...cut.map(k => k.t));
      const head = blocks.filter(k => k.h && k.t > start + 40 && k.b <= end && end - k.b < 70);
      if (head.length) end = Math.min(end, ...head.map(k => k.t));
    }
    out.push([start, end]); start = end;
  }
  return out;
}

/* ---------- 保存の実行 ---------- */
let rptBusy = false;
async function rptRun(kind){
  if (rptBusy) return;
  if (!STATE || !STATE.pt){ rptMsg("先にカルテを作ってください。", true); return; }
  rptBusy = true; document.querySelectorAll(".save").forEach(b => b.disabled = true);
  rptMsg("作成中です…（数秒かかります）");
  const mounted = [];
  try{
    await Promise.all([loadLib("h2c"), kind !== "img" ? loadLib("jspdf") : null]);
    if (kind === "pc"){
      const el = rptMount(await buildPcReport()); mounted.push(el);
      const cv = await rptCapture(el);
      const W = 794, mm = 210 / W;                        // 1px あたりの mm
      const pages = rptBreaks(el, (297 - 10) / mm, (297 - 22) / mm);
      const {jsPDF} = window.jspdf;
      const pdf = new jsPDF({unit:"mm", format:"a4", orientation:"portrait", compress:true});
      const sx = cv.width / W;
      pages.forEach(([a, b], n) => {
        if (n) pdf.addPage("a4", "portrait");
        const pc = document.createElement("canvas");
        pc.width = cv.width; pc.height = Math.max(1, Math.round((b - a) * sx));
        const pg = pc.getContext("2d"); pg.fillStyle = "#fff"; pg.fillRect(0, 0, pc.width, pc.height);
        pg.drawImage(cv, 0, Math.round(a * sx), cv.width, pc.height, 0, 0, pc.width, pc.height);
        pdf.addImage(pc.toDataURL("image/jpeg", .9), "JPEG", 0, n ? 12 : 0, 210, (b - a) * mm);
        pdf.setFontSize(8); pdf.setTextColor(120); pdf.text(`${n + 1} / ${pages.length}`, 200, 291, {align:"right"});
      });
      pdf.save(rptFileBase() + "_A4.pdf");
      rptMsg(`PDF（A4・${pages.length}ページ）を保存しました。`);
    } else {
      const parts = await buildSpReport();
      const canvases = [];
      for (const html of parts){ const el = rptMount(html); mounted.push(el); canvases.push(await rptCapture(el)); }
      if (kind === "img"){
        rptShowImages(canvases);
        rptMsg("スマホ用の画像を2枚作りました。");
      } else {
        const {jsPDF} = window.jspdf;
        const w = 105;                                      // 幅105mm（スマホで読みやすい細長いページ）
        let pdf = null;
        canvases.forEach(cv => {
          const h = cv.height / cv.width * w;
          if (!pdf) pdf = new jsPDF({unit:"mm", format:[w, h], orientation:"portrait", compress:true});
          else pdf.addPage([w, h], "portrait");
          pdf.addImage(cv.toDataURL("image/jpeg", .9), "JPEG", 0, 0, w, h);
        });
        pdf.save(rptFileBase() + "_スマホ.pdf");
        rptMsg("スマホ用PDF（2ページ）を保存しました。");
      }
    }
  }catch(err){
    rptMsg("保存できませんでした：" + (err && err.message ? err.message : err), true);
  }finally{
    mounted.forEach(el => el.parentElement && el.parentElement.remove());
    rptBusy = false; document.querySelectorAll(".save").forEach(b => b.disabled = false);
  }
}
function rptMsg(s, warn){ const el = document.getElementById("saveMsg"); if (!el) return; el.textContent = s; el.classList.toggle("warn", !!warn); }

/* スマホ用画像：プレビューを出し、長押しで写真に保存 or ボタンでダウンロード */
function rptShowImages(canvases){
  const ov = document.getElementById("imgOverlay"), box = ov.querySelector(".ovl-imgs");
  box.querySelectorAll("img").forEach(im => im.src.startsWith("blob:") && URL.revokeObjectURL(im.src));
  box.innerHTML = "";
  const names = ["1_避難場所と注意する災害", "2_備えチェックシート"];
  // 枠を先に順番どおり並べてから画像を入れる（変換の終わる順に関係なく 1枚目→2枚目 の順になる）
  canvases.forEach((cv, i) => {
    const fig = document.createElement("figure");
    box.appendChild(fig);
    cv.toBlob(blob => {
      const url = URL.createObjectURL(blob);
      fig.innerHTML = `<img src="${url}" alt="スマホ用カルテ ${i + 1}枚目"><figcaption>${i + 1}枚目　<a class="dl" href="${url}" download="${rptFileBase()}_${names[i]}.png">この画像を保存</a></figcaption>`;
    }, "image/png");
  });
  ov.classList.remove("hidden");
  document.body.style.overflow = "hidden";
}
function rptCloseImages(){ document.getElementById("imgOverlay").classList.add("hidden"); document.body.style.overflow = ""; }

/* ---------- ボタンの取り付け・端末に合わせた出し分け ---------- */
(function(){
  const sp = matchMedia("(max-width: 700px), (pointer: coarse)").matches;
  document.body.classList.toggle("is-sp", sp);
  document.getElementById("btnPdfPc").addEventListener("click", () => rptRun("pc"));
  document.getElementById("btnImgSp").addEventListener("click", () => rptRun("img"));
  document.getElementById("btnPdfSp").addEventListener("click", () => rptRun("sppdf"));
  document.getElementById("ovlClose").addEventListener("click", rptCloseImages);
  document.getElementById("imgOverlay").addEventListener("click", e => { if (e.target.id === "imgOverlay") rptCloseImages(); });
  document.addEventListener("keydown", e => { if (e.key === "Escape") rptCloseImages(); });
})();
