/* 第2版（第 23 項）：唸新聞。用 Android 內建的文字轉語音（Java 的 Speaker），網頁這邊只管按鈕和小播放列。
   可以暫停、下一篇、停止；螢幕關掉照樣唸。 */
const TTS = (() => {
  const bar = document.getElementById('ttsbar');
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let st = {};

  /** 一篇文章 → 要唸的文字（重點＋內文；圖說不唸）。 */
  function textOf(a) {
    if (!a) return '';
    const out = [];
    if (a.blocks && a.blocks.length) {
      for (const b of a.blocks) if (b.t !== 'img' && b.x) out.push(b.x);
    } else if (a.summary) out.push(...a.summary);
    return out.join('\n');
  }

  /** list：[{id, title}]（清單列，沒有內文）；從第 i 篇開始，最多唸 12 篇。 */
  function playList(list, i) {
    const q = [];
    for (let k = i; k < list.length && q.length < 12; k++) {
      const a = Native.item(list[k].id) || list[k];
      q.push({ id: a.id, title: a.title, text: textOf(a) });
    }
    if (!q.length) return;
    Native.ttsPlay(q, 0);
    show({ playing: true, has: true, i: 0, n: q.length, title: q[0].title });
  }

  /** 直接給好要唸的 [{id,title,text}]（大整理用）。 */
  function playRaw(q) {
    if (!q.length) return;
    Native.ttsPlay(q, 0);
    show({ playing: true, has: true, i: 0, n: q.length, title: q[0].title });
  }

  function show(s) {
    st = s || {};
    if (!st.has) { bar.hidden = true; bar.innerHTML = ''; return; }
    bar.hidden = false;
    bar.innerHTML = `<i class="ic">${IC.speaker}</i><div class="tt"><small>唸給我聽 · ${(st.i || 0) + 1} / ${st.n || 1}</small>${esc(st.title || '')}</div>`
      + `<button data-t="${st.playing ? 'pause' : 'resume'}" aria-label="${st.playing ? '暫停' : '繼續'}">${st.playing ? IC.pause : IC.play}</button>`
      + `<button data-t="next" aria-label="下一篇">${IC.skip}</button><button data-t="stop" aria-label="停止">${IC.close}</button>`;
  }

  bar.addEventListener('click', e => {
    const b = e.target.closest('[data-t]');
    if (!b) return;
    const t = b.dataset.t;
    if (t === 'pause') Native.ttsPause();
    if (t === 'resume') Native.ttsResume();
    if (t === 'next') Native.ttsNext();
    if (t === 'stop') Native.ttsStop();
  });

  window.ttsState = s => {
    if (s && s.error && window.App) App.toast(s.error);
    show(s);
  };
  setTimeout(() => { try { show(Native.ttsState()); } catch (e) { } }, 500);

  return { playList, playRaw, textOf, state: () => st };
})();
