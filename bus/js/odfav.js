'use strict';
/*
 * 收藏常用起訖（第 4 項）：在「查路線 → 路線規劃」把起點和終點存成一組，下次點一下就直接規劃。
 * 起點是「目前位置」的那組，點的時候會重新定位。只存在這支手機（也會跟著備份匯出）。
 * 下雨少走路（第 25 項）：打開後規劃路線會把兩頭的走路限制在 8 分鐘內，結果照走路時間由少到多排。
 */
const OdFav = {
  list() { return LS.get('odFav', []); },
  save(l) { LS.set('odFav', l.slice(0, 10)); },
  key(p) { return p ? (p.here ? 'here' : (p.name + '@' + (+p.lat).toFixed(4) + ',' + (+p.lon).toFixed(4))) : ''; },
  pack(p) { return p.name === '目前位置' ? { name: '目前位置', here: true } : { name: p.name, lat: p.lat, lon: p.lon }; },
  has(from, to) { const k = OdFav.key(OdFav.pack(from)) + '>' + OdFav.key(OdFav.pack(to)); return OdFav.list().findIndex(x => OdFav.key(x.from) + '>' + OdFav.key(x.to) === k); },
  toggle() {
    const { from, to } = RouteTab;
    if (!from || !to) { toast('起點和終點都選好才能收藏'); return; }
    const l = OdFav.list(), i = OdFav.has(from, to);
    if (i >= 0) { l.splice(i, 1); OdFav.save(l); toast('從常用起訖拿掉了'); }
    else { if (l.length >= 10) { toast('最多存 10 組，先刪掉一組'); return; } l.unshift({ from: OdFav.pack(from), to: OdFav.pack(to) }); OdFav.save(l); toast('存成常用起訖了'); }
    RouteTab.render();
  },
  chips() {
    const l = OdFav.list();
    const { from, to } = RouteTab;
    const on = from && to && OdFav.has(from, to) >= 0;
    let h = `<div class="lbl" style="display:flex;justify-content:space-between;align-items:center">常用起訖${from && to ? `<button class="lnk" data-act="odFavToggle" style="font-weight:600">${on ? '★ 已收藏' : '☆ 收藏這組'}</button>` : ''}</div>`;
    if (!l.length) return h + `<div class="small mute" style="margin:-2px 2px 10px">選好起點和終點後按「☆ 收藏這組」，下次點一下就規劃。</div>`;
    h += `<div class="dl-chips">` + l.map((x, i) => `<button class="dl-chip" data-act="odFavGo" data-arg="${i}">${esc(x.from.name)} → ${esc(x.to.name)}</button>`).join('') + `<button class="dl-chip" data-act="odFavEdit" aria-label="整理常用起訖">整理</button></div>`;
    return h;
  },
  async go(i) {
    const x = OdFav.list()[+i];
    if (!x) return;
    let from = x.from;
    if (from.here) { try { const g = await Geo.here(); from = { name: '目前位置', lat: g.lat, lon: g.lon }; } catch (e) { toast('拿不到目前位置'); return; } }
    RouteTab.from = from; RouteTab.to = x.to; RouteTab.result = null;
    RouteTab.plan();
  },
  edit() {
    const draw = () => {
      const l = OdFav.list();
      UI.sheet(`<div class="sheethead"><h2>整理常用起訖</h2><button class="roundbtn" data-act="close" aria-label="關閉">${ic('x')}</button></div>
        ${l.length ? `<div class="box">${l.map((x, i) => `<div class="row"><div class="txt"><b>${esc(x.from.name)} → ${esc(x.to.name)}</b></div>${i ? `<button class="iconbtn" data-act="odFavUp" data-arg="${i}" aria-label="往上">▲</button>` : ''}<button class="iconbtn" data-act="odFavDel" data-arg="${i}" aria-label="刪掉">${ic('trash')}</button></div>`).join('')}</div>` : '<div class="empty">沒有收藏了。</div>'}`);
    };
    UI.acts.odFavDel = a => { const l = OdFav.list(); l.splice(+a, 1); OdFav.save(l); draw(); RouteTab.render(); };
    UI.acts.odFavUp = a => { const l = OdFav.list(), k = +a; if (k > 0) { [l[k - 1], l[k]] = [l[k], l[k - 1]]; OdFav.save(l); } draw(); RouteTab.render(); };
    draw();
  },
  walkMin(p) { return p.legs.filter(l => l.kind === 'walk').reduce((a, l) => a + (l.min || 0), 0); }
};
UI.on('odFavToggle', () => OdFav.toggle());
UI.on('odFavGo', a => OdFav.go(a));
UI.on('odFavEdit', () => OdFav.edit());
UI.on('rainMode', () => { RouteTab.rain = !RouteTab.rain; LS.set('rainMode', RouteTab.rain); RouteTab.result = null; RouteTab.render(); });
