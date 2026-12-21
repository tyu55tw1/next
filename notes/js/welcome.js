// 1.2：iPhone、iPad 第一次打開（已經加到主畫面）時的歡迎畫面：用 Google 帳號登入，登入就開始雲端同步。
// 也可以「先不登入」，筆記只存在這台（之後在 設定 → 雲端同步 還能登入）。Fold8（Android App）不顯示，照舊在設定裡登入。
import * as db from './db.js';
import * as gd from './gdrive.js';
import { esc, toast } from './util.js';

export async function shouldWelcome() {
  if (!gd.available() || gd.status().signedIn) return false;
  return !(await db.meta('welcomeDone'));
}

export function showWelcome({ error = '' } = {}) {
  if (document.querySelector('.welcome')) return;
  const cid = gd.clientId();
  const el = document.createElement('div');
  el.className = 'welcome';
  el.innerHTML = `<div class="welcome-in">
      <img src="icons/icon-192.png" alt="" class="welcome-icon">
      <h1>讀書筆記</h1>
      <p>用 Google 帳號登入，iPhone、iPad、Fold8 的筆記會自動同步，每天也會自動備份到你的雲端硬碟。</p>
      ${error ? `<p class="warn-line">${esc(error)}</p>` : ''}
      ${cid ? '' : `<label class="field"><span>Google 登入 ID（網頁應用程式類型）</span><input class="inp" id="wl-client" autocomplete="off" spellcheck="false" placeholder="123456789012-xxxx.apps.googleusercontent.com"></label><p class="hint">登入 ID 還沒設定。照說明.md 申請後貼在這裡，或填在 sync-config.js 就不用每台貼。</p>`}
      <button class="btn primary big welcome-go" id="wl-go">用 Google 帳號登入</button>
      <p class="hint">筆記存在你自己的雲端硬碟裡這個 App 專用的資料夾，看不到你雲端硬碟裡的其他檔案。</p>
      <button class="btn ghost" id="wl-skip">先不登入，只存在這台</button>
    </div>`;
  document.body.appendChild(el);
  el.querySelector('#wl-go').onclick = () => {
    const inp = el.querySelector('#wl-client');
    const v = inp ? inp.value.trim() : cid;
    if (!gd.validClient(v)) return toast('登入 ID 的格式不對，應該像 123456-abc….apps.googleusercontent.com', 4000);
    if (inp) gd.setClientId(v);
    const r = gd.signIn(v);
    if (r !== 'ok') toast(r, 4000);
  };
  el.querySelector('#wl-skip').onclick = async () => {
    await db.setMeta('welcomeDone', Date.now());
    el.remove();
    toast('之後想同步，到「更多 → 設定 → 雲端同步」登入', 4000);
  };
}
