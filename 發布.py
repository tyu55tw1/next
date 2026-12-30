# 工廠用（2026-12-18）：把 Duet 四個 App 的畫面（assets/www）發布到 GitHub Pages（公開 repo tyu55tw1/next），
# 手機上的 App 打開時會自動抓新版（WebUpdate.java）。
# 用法：py 發布.py bus life        （只發指定的；不寫就四個都發）
#       py 發布.py bus --min 13     （新畫面要用到新外殼功能時：外殼 versionCode 小於 13 的手機不套用）
# 發完要自己 git add/commit/push（推之前先 git grep AIza）。
import hashlib, json, pathlib, shutil, sys

ROOT = pathlib.Path(__file__).resolve().parent
APPS = {  # 代號: (專案資料夾, 預設 minShell＝目前畫面需要的最低外殼 versionCode；12/19 第二批畫面用到新橋接，升上來)
    "bus": ("BusNext", 13),
    "life": ("LifeNext", 6),
    "meal": ("MealTable", 6),
    "trip": ("TripNext", 12),
    "news": ("NewsKnowledge", 5),  # 12/19 晚 新聞知識 2.0（Duet 第2版）：畫面用到很多新橋接，要 2.0 外殼
    "stock": ("StockNext", 1),  # 12/20 看股票 1.0（Duet 交件）
    "notes": ("ReadingNotes", 1),  # 12/21 讀書筆記 1.0（Duet 交件；iPhone 從這裡加主畫面）
    "trans": ("Translate", 1),  # 12/24 翻譯學習 1.0（工廠自己做；iPhone 從這裡加主畫面）
    "days": ("XiaoRiZi", 1),  # 12/25 小日子 1.0.1（Duet 交件、工廠修過；純 iPhone 網頁，沒有安卓外殼）
    "yearbook": ("YearAlbum", 2),  # 12/31 年年相簿 1.0（Duet 交件、工廠修過）
}

args = [a for a in sys.argv[1:]]
minv = None
if "--min" in args:
    i = args.index("--min"); minv = int(args[i + 1]); del args[i:i + 2]
for app in args or list(APPS):
    proj, shell = APPS[app]
    src = ROOT.parent / proj / "app/src/main/assets/www"
    if not src.is_dir(): src = ROOT.parent / proj / "www"  # 沒有安卓外殼的純網頁
    dst = ROOT / app
    old = {}
    if (dst / "manifest.json").is_file():
        old = json.loads((dst / "manifest.json").read_text(encoding="utf-8"))
    if dst.exists():
        shutil.rmtree(dst)
    shutil.copytree(src, dst)
    files = {}
    for f in sorted(dst.rglob("*")):
        if f.is_file() and f.name != "manifest.json":
            files[f.relative_to(dst).as_posix()] = hashlib.sha256(f.read_bytes()).hexdigest()
    ver = hashlib.sha256(json.dumps(files, sort_keys=True).encode()).hexdigest()[:12]
    m = {"ver": ver, "minShell": minv if minv is not None else max(shell, old.get("minShell", 0)), "files": files}
    (dst / "manifest.json").write_text(json.dumps(m, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"{app}: {len(files)} 個檔，版本 {ver}（{'沒變' if old.get('ver') == ver else '有更新'}），minShell {m['minShell']}")
