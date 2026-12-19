/* 把文章分成一本一本的「書」。
   第2版：
   - 書櫃只放最新一批（今天早上抓的＋之後即時進來的）；昨天以前的放「舊聞櫃」，一天一排，每排第一本是那天的大整理。
   - 書櫃最上面固定兩本：☀️ 今日大整理、⚡ 即時；再來是在地（台南）、關鍵字、各類新聞、知識主題、收藏。
   - 封面：書名一定用文字疊在封面上；每本書可以放一張固定封面圖 www/img/covers/<檔名>.jpg（有就用，沒有用漸層＋圖示）。不再拿新聞照片當封面。
   - 常看的往前排（記每類看了幾篇）；長按拖曳可以固定順序（固定的優先）。 */
const Books = (() => {
  const PAL = [['#FF6B4A', '#FF2D55'], ['#0A84FF', '#5E5CE6'], ['#30B0C7', '#007AFF'], ['#34C759', '#30B0C7'], ['#FF9500', '#FF6B4A'],
    ['#AF52DE', '#5856D6'], ['#5AC8FA', '#34C759'], ['#FF2D55', '#AF52DE'], ['#8E8E93', '#48484A'], ['#FFCC00', '#FF9500']];
  const hash = s => { let h = 0; for (const c of s) h = (h * 31 + c.codePointAt(0)) >>> 0; return h; };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const WD = ['日', '一', '二', '三', '四', '五', '六'];
  const SHOW_TOP = 8;

  const keyOf = it => (it.kind === 'wiki' ? 'w:' : 'n:') + (it.cat || '綜合');
  const hasTag = (it, t) => (',' + (it.tags || '') + ',').includes(',' + t + ',');

  // ---------- 封面圖（第 3 項）----------
  // 書的 key → 檔名：n:科技 → n_科技.jpg、w:科學 → w_科學.jpg、digest.jpg、rt.jpg、local.jpg、kw.jpg、fav.jpg
  let coverFiles = null;
  const coverName = key => key.replace(/@.*$/, '').replace(/:/g, '_') + '.jpg';
  const okCover = n => /^[\w\u4e00-\u9fff\u3400-\u4dbf-]+\.jpg$/.test(n);
  function coverUrl(key) {
    if (!coverFiles) { try { coverFiles = new Set(Native.covers ? Native.covers() : []); } catch (e) { coverFiles = new Set(); } }
    const n = coverName(key);
    return coverFiles.has(n) && okCover(n) ? 'img/covers/' + encodeURIComponent(n) : '';
  }

  // ---------- 常看的、固定順序（第 4 項）----------
  const LSJ = (k, d) => { try { return JSON.parse(localStorage.getItem(k) || '') || d; } catch (e) { return d; } };
  const readCount = () => LSJ('readCnt', {});
  function countRead(it, bookKey) {
    const c = readCount();
    const keys = new Set([keyOf(it)]);
    if (bookKey) keys.add(bookKey.replace(/@.*$/, ''));
    for (const k of keys) c[k] = (c[k] || 0) + 1;
    localStorage.setItem('readCnt', JSON.stringify(c));
  }
  const pins = () => LSJ('shelfPins', []);
  const setPins = list => localStorage.setItem('shelfPins', JSON.stringify(list));

  function srcNames(cfg) {
    const s = cfg.sources || {}, n = [];
    if (s.cna !== false) n.push('中央社');
    if (s.pts !== false) n.push('公視');
    n.push('等各家');
    return n;
  }

  const md = d => { const x = new Date(d + 'T00:00:00'); return `${x.getMonth() + 1}/${x.getDate()}`; };
  const wd = d => '星期' + WD[new Date(d + 'T00:00:00').getDay()];

  /** 排序：重要程度高的在前（同分照抓的順序）。 */
  const byImp = (a, b) => (b.imp || 0) - (a.imp || 0) || (a.rank || 0) - (b.rank || 0);

  function make(key, kind, name, items, cfg, followed, extra) {
    const b = Object.assign({ key, kind, name, items, followed }, extra || {});
    b.unread = items.filter(x => !x.read).length;
    b.lastDay = items.reduce((m, x) => x.day > m ? x.day : m, '');
    const [c1, c2] = PAL[hash(key.replace(/@.*$/, '')) % PAL.length];
    b.grad = `linear-gradient(150deg, ${c1}, ${c2})`;
    const img = coverUrl(key);
    b.cv = img ? `url('${img}')` : b.grad;
    b.showGlyph = !img;
    b.glyph = kind === 'wiki' ? IC.bulb : kind === 'fav' ? IC.bookmarkf : kind === 'kw' ? IC.tag : kind === 'digest' ? IC.sun : kind === 'rt' ? IC.bolt
      : kind === 'local' ? IC.pin : IC.news;
    const sources = srcNames(cfg).join('、');
    const time = cfg.time || '06:00';
    if (kind === 'news') {
      b.sub = '新聞';
      b.author = sources;
      b.status = followed ? `每天更新 · ${time}` : '沒有追蹤（不會再抓新的）';
      b.desc = followed
        ? `「${name}」的新聞，照重要程度排（好幾家都有報的、符合關鍵字的在前面），先顯示最重要的 ${SHOW_TOP} 則，其他按「更多」。每天早上 ${time} 前後自動抓，整篇存在手機裡。超過 ${cfg.keepDays || 7} 天的會自動刪掉，收藏的留著。`
        : `以前抓的「${name}」新聞。這個類別已經沒有在追蹤，到期後會自動刪掉。`;
      b.tags = ['每天自動', '整篇離線', '同一件事合併'];
    } else if (kind === 'wiki') {
      b.sub = '知識';
      b.author = '中文維基百科';
      b.status = followed ? `每天更新 · ${time}` : '沒有追蹤（不會再抓新的）';
      b.desc = name === '隨機'
        ? '從維基百科的典範條目和優良條目裡隨機挑，每天幾篇，內容比較完整。'
        : `中文維基百科「${name}」主題的條目，優先挑典範條目和優良條目。內容依 CC BY-SA 4.0 授權。`;
      b.tags = ['維基百科', 'CC BY-SA 4.0', '台灣正體'];
      b.name = '知識・' + name;   // 工廠改（12/20）：跟新聞的同名書（科技）分得出來
      b.sub = '維基百科';
    } else if (kind === 'kw') {
      b.sub = '關鍵字';
      b.author = sources;
      b.status = (cfg.keywords || []).join('、');
      b.desc = `標題或前言有「${(cfg.keywords || []).join('、')}」的新聞都會收在這本，每天抓的時候也會排在前面；即時進來的會跳通知（設定可關）。關鍵字在「設定」改。`;
      b.tags = (cfg.keywords || []).slice(0, 8);
    } else if (kind === 'rt') {
      b.sub = '即時';
      b.author = sources;
      b.status = cfg.rtEvery ? `每 ${cfg.rtEvery} 分鐘查一次` : '即時已關（設定可開）';
      b.desc = '早上抓完之後新進來的新聞，和氣象署的特報、地震。只先存標題和前言，點開時才抓全文（連 Wi-Fi 時會先在背景抓好）。快訊、符合關鍵字的、特報才會跳通知。';
      b.tags = ['只抓標題', '省流量'];
    } else if (kind === 'local') {
      b.sub = '在地';
      b.author = '中央社「地方」＋各家';
      b.status = `標題或前言有「${cfg.localName || '台南'}」`;
      b.desc = `中央社「地方」和各家新聞裡，標題或前言提到「${cfg.localName || '台南'}」的都收在這本。縣市在「設定」改。`;
      b.tags = [cfg.localName || '台南'];
    } else {
      b.sub = '收藏';
      b.author = '你自己';
      b.status = '不會被自動刪掉';
      b.desc = '看文章時點螢幕中間叫出選單，按書籤就會收到這裡。收藏的文章不會被自動刪掉，也可以在「設定」匯出成一個檔案。';
      b.tags = ['不會自動刪'];
    }
    return b;
  }

  /** 某一天的書（新聞類別、知識主題、在地、關鍵字、即時）。 */
  function booksForDay(cfg, list, day, latest) {
    const out = [], used = new Set();
    const items = list.filter(it => it.day === day);
    const blocked = (cfg.blockWords || []).map(k => k.toLowerCase()).filter(Boolean);
    const vis = items.filter(it => !blocked.some(k => (it.title || '').toLowerCase().includes(k)));
    const suffix = latest ? '' : '@' + day;
    const byKey = {};
    for (const it of vis) (byKey[keyOf(it)] = byKey[keyOf(it)] || []).push(it);
    const rt = vis.filter(it => hasTag(it, 'rt')).sort((a, b) => (b.fetched || 0) - (a.fetched || 0));
    if (latest && (rt.length || cfg.rtEvery)) out.push(make('rt', 'rt', '⚡ 即時', rt, cfg, true, { fixed: true }));
    else if (!latest && rt.length) out.push(make('rt' + suffix, 'rt', '⚡ 即時', rt, cfg, true));
    if (cfg.localOn !== false) {
      const loc = vis.filter(it => it.kind === 'news' && hasTag(it, 'local')).sort(byImp);
      if (loc.length || latest) out.push(make('local' + suffix, 'local', cfg.localName || '台南', loc, cfg, true));
    }
    const kws = (cfg.keywords || []).map(k => k.toLowerCase()).filter(Boolean);
    if (kws.length) {
      const hit = vis.filter(it => it.kind === 'news' && (hasTag(it, 'kw') || kws.some(k => it.title.toLowerCase().includes(k)))).sort(byImp);
      if (hit.length || latest) out.push(make('kw' + suffix, 'kw', '關鍵字', hit, cfg, true));
    }
    for (const c of cfg.newsCats || []) {
      const l = (byKey['n:' + c] || []).sort(byImp);
      if (l.length || latest) out.push(make('n:' + c + suffix, 'news', c, l, cfg, true));
      used.add('n:' + c);
    }
    for (const t of (cfg.wikiTopics || []).concat(cfg.wikiCustom || [])) {
      if (used.has('w:' + t)) continue;
      const l = byKey['w:' + t] || [];
      if (l.length || latest) out.push(make('w:' + t + suffix, 'wiki', t, l, cfg, true));
      used.add('w:' + t);
    }
    // 沒有追蹤、但有文章的類別（只因為關鍵字、在地、即時進來的不算，它們在那幾本裡）
    for (const k of Object.keys(byKey)) {
      if (used.has(k)) continue;
      const l = byKey[k].filter(it => !hasTag(it, 'kw') && !hasTag(it, 'local') && !hasTag(it, 'rt')).sort(byImp);
      if (l.length) out.push(make(k + suffix, k[0] === 'w' ? 'wiki' : 'news', k.slice(2), l, cfg, false));
    }
    return out;
  }

  let cache = null;
  function data(cfg) {
    if (cache && Date.now() - cache.at < 800) return cache;
    const list = Native.list('all', Math.max(cfg.keepDays || 7, 7) + 1);
    const digests = Native.list('digest');
    const today = Native.today();
    // 最新一批：今天有就今天，沒有就最新的那天
    const days = [...new Set(list.map(x => x.day))].sort().reverse();
    const latest = days.includes(today) ? today : days[0] || today;
    cache = { at: Date.now(), list, digests, latest, days, today };
    return cache;
  }
  const invalidate = () => { cache = null; };

  function digestBook(cfg, d, day, fixed) {
    const b = make(fixed ? 'digest' : 'digest@' + day, 'digest', fixed ? '今日大整理' : '大整理', d ? [d] : [], cfg, true, { fixed, day, digestId: d ? d.id : '' });
    b.coverDate = [md(day), wd(day)];
    b.unread = d && !d.read ? 1 : 0;
    b.sub = '大整理';
    b.author = '天氣・要聞・市場・AI・知識';
    b.status = d ? '每天早上自動做好' : '還沒做好';
    return b;
  }

  /** 書櫃上所有的書（最新一批）。 */
  function shelf(cfg) {
    const D = data(cfg);
    const out = [];
    const dg = D.digests.find(x => x.day === D.latest) || D.digests.find(x => x.day === D.today) || null;
    out.push(digestBook(cfg, dg, dg ? dg.day : D.latest, true));
    out.push(...booksForDay(cfg, D.list, D.latest, true));
    const favs = Native.list('fav');
    if (favs.length) out.push(make('fav', 'fav', '收藏', favs, cfg, true));
    // 工廠改（12/20）：空的書（還沒有內容的知識主題、即時）先不放上書櫃，有內容才出現；大整理永遠在
    return order(out.filter(b => b.kind === 'digest' || b.items.length));
  }

  /** 固定的（拖曳排過的）優先，再來常看的，最後照預設。大整理、即時永遠在最前面。 */
  function order(books) {
    const fixed = books.filter(b => b.fixed), rest = books.filter(b => !b.fixed);
    const p = pins(), rc = readCount();
    const def = new Map(rest.map((b, i) => [b.key, i]));
    rest.sort((a, b) => {
      const pa = p.indexOf(a.key), pb = p.indexOf(b.key);
      if (pa >= 0 || pb >= 0) return (pa < 0 ? 1e9 : pa) - (pb < 0 ? 1e9 : pb);
      if (a.kind === 'fav' || b.kind === 'fav') return a.kind === 'fav' ? 1 : -1;
      const ca = rc[a.key] || 0, cb = rc[b.key] || 0;
      if (ca !== cb) return cb - ca;
      return def.get(a.key) - def.get(b.key);
    });
    return fixed.concat(rest);
  }

  /** 舊聞櫃：昨天以前，一天一排；每排第一本是那天的大整理。 */
  function oldShelf(cfg) {
    const D = data(cfg);
    const days = new Set(D.days.filter(d => d < D.latest));
    for (const g of D.digests) if (g.day < D.latest) days.add(g.day);
    return [...days].sort().reverse().map(day => {
      const dg = D.digests.find(x => x.day === day);
      const books = booksForDay(cfg, D.list, day, false).filter(b => b.items.length);
      if (dg) books.unshift(digestBook(cfg, dg, day, false));
      return { day, label: `${md(day)} ${wd(day)}`, books };
    }).filter(r => r.books.length);
  }

  function find(cfg, key) {
    if (key === 'fav') return shelf(cfg).find(b => b.key === 'fav') || make('fav', 'fav', '收藏', Native.list('fav'), cfg, true);
    const at = key.indexOf('@');
    if (at < 0) return shelf(cfg).find(b => b.key === key) || null;
    const day = key.slice(at + 1);
    for (const r of oldShelf(cfg)) if (r.day === day) return r.books.find(b => b.key === key) || null;
    return null;
  }

  function coverHtml(b, cls) {
    const big = b.kind === 'digest' && b.coverDate ? `<div class="cvdate">${esc(b.coverDate[0])}<small>${esc(b.coverDate[1])}</small></div>` : '';
    return `<div class="cover ${cls || ''} ${b.kind === 'digest' ? 'dg' : ''}" style="--cv:${b.cv}">${b.showGlyph ? `<i class="gl">${b.glyph}</i>` : ''}${big}`
      + `<span class="un ${b.unread ? '' : 'zero'}">${b.unread}</span><div class="nm"><small>${esc(b.sub)}</small>${esc(b.name)}</div></div>`;
  }

  return { shelf, oldShelf, find, keyOf, hasTag, coverHtml, srcNames, countRead, pins, setPins, invalidate, data, SHOW_TOP, byImp, md, wd };
})();
