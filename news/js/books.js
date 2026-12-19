/* 1.1：把文章分成一本一本的「書」。
   每個新聞類別、每個知識主題是一本，另外有「關鍵字」和「收藏」；每篇文章是一章。 */
const Books = (() => {
  const PAL = [['#FF6B4A', '#FF2D55'], ['#0A84FF', '#5E5CE6'], ['#30B0C7', '#007AFF'], ['#34C759', '#30B0C7'], ['#FF9500', '#FF6B4A'],
    ['#AF52DE', '#5856D6'], ['#5AC8FA', '#34C759'], ['#FF2D55', '#AF52DE'], ['#8E8E93', '#48484A'], ['#FFCC00', '#FF9500']];
  const hash = s => { let h = 0; for (const c of s) h = (h * 31 + c.codePointAt(0)) >>> 0; return h; };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const okSrc = s => /^img\/[0-9a-f]{6,40}\/\d+\.jpg$/.test(s || '');

  function coverPins() { try { return JSON.parse(localStorage.getItem('coverPins') || '{}') || {}; } catch (e) { return {}; } }
  function saveCoverPins(p) { try { localStorage.setItem('coverPins', JSON.stringify(p)); } catch (e) { } }

  const keyOf = it => (it.kind === 'wiki' ? 'w:' : 'n:') + (it.cat || '綜合');

  function srcNames(cfg) {
    const s = cfg.sources || {}, n = [];
    if (s.cna !== false) n.push('中央社');
    if (s.pts !== false) n.push('公視');
    if (s.gnews) n.push('Google 新聞');
    return n;
  }

  function make(key, kind, name, items, cfg, followed) {
    const b = { key, kind, name, items, followed };
    b.unread = items.filter(x => !x.read).length;
    b.lastDay = items.reduce((m, x) => x.day > m ? x.day : m, '');
    // 工廠改（12/19）：封面固定不變。第一次挑到的圖記在手機裡，只要那篇還在就一直用它；那篇過期被刪掉才換新的
    const pins = coverPins();
    let withImg = pins[key] ? items.find(x => x.thumb === pins[key] && okSrc(x.thumb)) : null;
    if (!withImg) {
      withImg = items.find(x => okSrc(x.thumb));
      if (withImg) { pins[key] = withImg.thumb; saveCoverPins(pins); }
    }
    const [c1, c2] = PAL[hash(key) % PAL.length];
    b.grad = `linear-gradient(150deg, ${c1}, ${c2})`;
    b.cv = withImg ? `url('${withImg.thumb}')` : b.grad;
    b.glyph = kind === 'wiki' ? IC.bulb : kind === 'fav' ? IC.bookmarkf : kind === 'kw' ? IC.tag : IC.news;
    b.showGlyph = !withImg;
    const sources = srcNames(cfg);
    if (kind === 'news') {
      b.sub = '新聞';
      b.author = sources.join('、') || '新聞';
      b.status = followed ? `每天更新 · ${cfg.time || '07:00'}` : '沒有追蹤（不會再抓新的）';
      b.desc = followed
        ? `${b.author}的「${name}」新聞。每天早上 ${cfg.time || '07:00'} 前後自動抓最新的幾則，整篇存在手機裡，沒網路也能看。超過 ${cfg.keepDays || 7} 天的會自動刪掉，收藏的留著。`
        : `以前抓的「${name}」新聞。這個類別已經沒有在追蹤，到期後會自動刪掉。`;
      b.tags = sources.concat(['每天自動', '整篇離線']);
    } else if (kind === 'wiki') {
      b.sub = '知識';
      b.author = '中文維基百科';
      b.status = followed ? `每天更新 · ${cfg.time || '07:00'}` : '沒有追蹤（不會再抓新的）';
      b.desc = name === '隨機'
        ? '從維基百科的典範條目和優良條目裡隨機挑，每天幾篇，內容比較完整。'
        : `中文維基百科「${name}」主題的條目，優先挑典範條目和優良條目。內容依 CC BY-SA 4.0 授權。`;
      b.tags = ['維基百科', 'CC BY-SA 4.0', '台灣正體'];
    } else if (kind === 'kw') {
      b.sub = '關鍵字';
      b.author = sources.join('、');
      b.status = (cfg.keywords || []).join('、');
      b.desc = `標題或前言有「${(cfg.keywords || []).join('、')}」的新聞都會收在這本，每天抓的時候也會排在前面。關鍵字在「設定」改。`;
      b.tags = (cfg.keywords || []).slice(0, 8);
    } else {
      b.sub = '收藏';
      b.author = '你自己';
      b.status = '不會被自動刪掉';
      b.desc = '看文章時點螢幕中間叫出選單，按書籤就會收到這裡。收藏的文章不會被自動刪掉。';
      b.tags = ['不會自動刪'];
    }
    return b;
  }

  /** 書櫃上所有的書。 */
  function all(cfg) {
    const list = Native.list('all', (cfg.keepDays || 7) + 1);
    const out = [], used = new Set();
    const byKey = {};
    for (const it of list) (byKey[keyOf(it)] = byKey[keyOf(it)] || []).push(it);
    for (const c of cfg.newsCats || []) { out.push(make('n:' + c, 'news', c, byKey['n:' + c] || [], cfg, true)); used.add('n:' + c); }
    const kws = (cfg.keywords || []).map(k => k.toLowerCase()).filter(Boolean);
    if (kws.length) {
      const hit = list.filter(it => it.kind === 'news' && kws.some(k => it.title.toLowerCase().includes(k)));
      out.push(make('kw', 'kw', '關鍵字', hit, cfg, true));
    }
    for (const t of (cfg.wikiTopics || []).concat(cfg.wikiCustom || [])) {
      if (used.has('w:' + t)) continue;
      out.push(make('w:' + t, 'wiki', t, byKey['w:' + t] || [], cfg, true));
      used.add('w:' + t);
    }
    // 沒有追蹤、但手機裡還有文章的（例如公視的「綜合」、以前選過的類別）
    for (const k of Object.keys(byKey)) if (!used.has(k)) out.push(make(k, k[0] === 'w' ? 'wiki' : 'news', k.slice(2), byKey[k], cfg, false));
    const favs = Native.list('fav');
    if (favs.length) out.push(make('fav', 'fav', '收藏', favs, cfg, true));
    return out;
  }

  function find(cfg, key) { return all(cfg).find(b => b.key === key) || null; }

  function coverHtml(b, cls) {
    return `<div class="cover ${cls || ''}" style="--cv:${b.cv}">${b.showGlyph ? `<i class="gl">${b.glyph}</i>` : ''}`
      + `<span class="un ${b.unread ? '' : 'zero'}">${b.unread}</span><div class="nm"><small>${esc(b.sub)}</small>${esc(b.name)}</div></div>`;
  }

  return { all, find, keyOf, coverHtml, srcNames };
})();
