// 1.2：雲端同步的 Google 登入 ID（OAuth 用戶端 ID）。不是密碼，放在公開的 GitHub 也沒關係，
// 別人拿到也打不開你的雲端硬碟。怎麼申請見 說明.md「雲端同步設定步驟」。
// 填在這裡，上傳到 GitHub Pages 後每台都會自動用；也可以不填，改在 App 的「設定 → 雲端同步」各自貼。
export const GOOGLE_CLIENT = {
  android: '',   // Android 類型的 ID（Fold8 的 App 用），例：123456789012-abcdefg….apps.googleusercontent.com
  web: '339337936544-t3r2qcvsb4ldkdfceno5l1st1022odoc.apps.googleusercontent.com',       // 網頁應用程式類型的 ID（iPhone、iPad 用）
};
