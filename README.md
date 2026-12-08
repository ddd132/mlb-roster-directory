# 球員圖鑑

繁體中文 MLB 40 人名單瀏覽器。以 MLB 球員 ID 為索引，可依球隊、聯盟或分區瀏覽，並以英文姓名、部分常用中文譯名、球隊及出生地搜尋。首屏預設洛杉磯道奇，可透過 `?team=DET` 等網址參數直接開啟球隊。

## GitHub Pages

本專案可從 `main` 分支的 `/docs` 資料夾部署。

## 網站使用的 MLB 資料

- 在名單頁開啟時向 MLB 查詢 30 隊，前景每 2 分鐘刷新。網路或來源暫時中斷時，頁面會顯示最近一次可用名單及時間。
- 個人成績依 MLB 球員 ID 即時查詢 `yearByYear`。例行賽、季後賽及小聯盟分開顯示，同季轉隊採 MLB 提供的合計並可切換各隊分項。
- 下方指令用於重建網站隨附的備用名單。

## 更新進階成績

年度的進階成績讀取 Baseball Savant 公開例行賽排行榜 CSV，以 MLB 球員 ID、球季和打擊／投球配對。用以下指令以相同欄位重新取得資料，將年份換成排行榜已提供的最新球季即可。

```bash
python scripts/update-savant.py --through 2026
```

Baseball Savant 歷史資料自 2015 年起。較早或缺少紀錄的球季由 MLB Stats API 補充可用的進階欄位。

打者的 wRC+ 與投手的 ERA- 取自 [FanGraphs 例行賽排行榜](https://www.fangraphs.com/leaders/major-league)，以 MLB 球員 ID 和球季配對。同季轉隊使用 FanGraphs 的整季合計。下列指令預設從名單中最早的 MLB 初登場球季開始抓取，可用 `--since` 指定更早的年份。

```bash
python scripts/update-fangraphs.py --through 2026
```

## 更新資料

使用 Python 3.9 以上版本，在專案目錄執行以下命令。預設以台灣當日為取樣日期。若需要重新取得當日資料並核對各隊的 MLB 官網頁面，可加上 `--verify-current-pages`。歷史日期參數為 `--date YYYY-MM-DD`。

```bash
python scripts/update-rosters.py --verify-current-pages
```

- `docs/data/rosters.json` 包含取樣時間、球隊分區、名單來源、球員 ID、守備位置與球員基本資料。
- `docs/data/mlb-40-man.csv` 每位球員一列，以帶有 BOM 的 UTF-8 儲存。
- 各隊的 40 人名單直接取自 MLB Stats API `rosterType=40Man`，以 MLB 球員 ID 核對 30 隊全批資料。不占名額的項目另存，API 回傳超過 40 筆時保留原始球員。模擬登錄依遊戲的 40 人上限安排。
- 球員照片採用 MLB 提供的連結。球場照片為 Wikimedia Commons 的 [Dodger Stadium Field](https://commons.wikimedia.org/wiki/File:Dodger_Stadium_Field.jpg)，Jesuiseduardo 攝影，[CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) 授權。網站中使用縮放後的照片。
- 以靜態伺服器提供 `docs/` 即可運行。

## MLB 文字選秀對戰

用 30 隊名單選秀。新局預設為 31 隊擴編聯賽，由玩家單獨選出 40 人。雙隊對戰採蛇型選秀，第一輪玩家先選，第二輪電腦先選，依序交替。從首頁的「功能選單」進入，或直接開啟 `draft-game.html`。

```bash
python3 -m http.server 8000 --directory docs
```

在 `http://localhost:8000/draft-game.html` 開局。選秀和逐場紀錄會儲存在同一台裝置、同一個網址的 IndexedDB。背景工作逐場模擬，每場透過同一筆交易保存戰報和進度。

從遊戲下載選定的球季結果或排位結果 ZIP 後，可用 `python3 scripts/publish-draft-record.py <ZIP 路徑>` 整理成公開戰績。將產生的檔案提交到 `docs/data/public-records/`，GitHub Pages 發布後即可在 `draft-records.html` 查看和分享。

在遊戲首頁的「繼續遊戲」可逐筆刪除存檔。確認後移除該局選秀、戰報與分析。

在「32 隊擂台」選「舊隊迎戰新選秀隊」或「兩支已選隊伍對戰」。第 31 隊從已選滿 40 人的存檔或陣容庫帶入，第 32 隊可以重新選秀，也可以帶入另一支已有隊伍並直接確認開季。兩隊各自建立球員實例，30 支 MLB 球隊維持平行宇宙名單。每隊打 162 場，兩支自建隊交手 12 場，沿用前 12 名晉級、前 4 種子輪空的季後賽。兩隊的戰報與投打守數據均可查看，交手紀錄共用一份戰報。新選秀隊伍會加入本機陣容庫，可複製或貼上匯入陣容卡。擂台球季結束後會依原本的陣容代號累計 Elo，同一對組合可多次交手。

擴編聯賽確認陣容後會開始第一週。每週推進兩個系列賽，結束後可在同一頁模擬下一週、回看逐場戰報、切換球員數據與 31 隊排名。每場比賽存檔後，重開頁面可從該進度接續。

新局及未完成的選秀會直接向 MLB Stats API 核對最新完整名單。取得較新的名單時，已確認的選秀保留球員 ID 與紀錄，剩餘輪次使用新名單。連線失敗時顯示最近完整快照的日期。能力資料由 2024–2026 年 MLB 例行賽、2026 年左右拆分與 Baseball Savant 組成。較新的名單球員若沒有統計樣本，使用同季聯盟先驗估計。

```bash
python3 scripts/update-draft-data.py --season 2026
python3 scripts/update-rosters.py
node scripts/test-draft-game.mjs
node scripts/test-draft-rosters.mjs
```

擴編聯賽支援平衡賽程與指定分區。擴編抽血會將玩家選走的球員從原隊移出，並使用同球團的 3A 遞補。平行宇宙保留原隊球員，以分開的球員紀錄運算。每隊 162 場、主客各 81 場。31 隊逐日同步推進，自己的每場比賽與季後賽會逐球保存。可以每次推進一場、一個系列賽或兩個系列賽。聯盟勝率相同時先比得失分差，再比勝場與球隊 ID。

臨場守位使用近三季 MLB、AA 與 AAA 的出賽紀錄和名單守位。游擊手可支援二壘與三壘。二壘手、三壘手與游擊手都可支援一壘，跨守位時套用守備折減。外野手可在外野三個守位調度，角落外野轉中外野會降低接殺機率。模型使用各守位的 OAA、DRS、臂力和失誤樣本。先發投手按近年負荷、出賽角色與休息天數安排出賽。

擊球方向依左右打與球型分配。每球的難度由擊球和守備站位估計，站位效果以同守位 OAA 和 DRS 的差異作部分推估。模擬 OAA 累計實際出局與同難度平均出局機率的差距。模擬 DRS 用相同的擊球、情境與亂數對照平均守備，並加入外野傳球、雙殺、捕手阻殺、擋球與接捕好球的貢獻。

聯賽自動排陣會一起評估打擊對位、守備貢獻和近 12 天的先發負荷。守備評估以最近一季的同守位 DRS 為主，OAA 作為輔助，小樣本收斂至聯盟平均。DH 的評分計入打擊與負荷。備用捕手與所有健康的未先發野手都會納入當日 26 人安排。聯賽逐場和球季推演採用同一份傷病風險設定，依風險級別的預期缺陣比例與傷兵天數推算發生率。逐場模擬會降低未上場球員當日的比賽暴露。

先發野手傷停時，系統會一起比較可用球員和守位組合，採用全隊預估 DRS 最高的合法陣容。可讓健康球員換守位。若 40 人名單和已遞補球員仍排不滿守位，依守位順位選用名單外新秀。場中換守位會保留留場球員的棒次，傷退球員的棒次由上場替補接替。

陣容有缺額時先找隊內合資格且可上場的人。缺額仍在時，從本局 30 隊官方 40 人名單和模擬登錄名單之外，按 MLB Pipeline 守位榜、全聯盟 Top 100 和球團 Top 30 順序加入真人新秀。球團名次相同時依預計升上大聯盟年份、目前層級與球員 ID 決定順序。新秀整季只歸屬一支模擬球隊，遞補資訊可在戰報與球員數據中查看。

球隊例行賽和季後賽統計顯示全隊模擬 WAR，守備表列 OAA 和 DRS。WAR 使用 FanGraphs 的野手和投手公式，球場因子來自 FanGraphs Guts。比賽內的跑壘、守備和登板槓桿由模擬估算。例行賽結束後可以用原陣容、原賽程另存並重跑。

球季總結使用 162 場例行賽成績，比較球隊的得失分、OPS、ERA、FIP、OAA 和 DRS。擴編聯賽對照本局全聯盟，雙隊對戰對照同局對手。投手 FIP 以本局 ERA 校準，守備貢獻以模擬的 OAA 和 DRS 解讀。

全聯盟推演執行 1,000 次同步球季，依真實賽程與球場得分因子抽樣。基準使用 6,150 PA 和 1,445 IP。逐場實戰的總打席與局數依事件紀錄累加。雙隊對戰仍提供歷史門檻式的 162 場與七戰四勝推演。

球員預測按最新季 50%、前一季 30%、再前一季 20% 加權。沒出賽的年份不佔權重，樣本很小的年份降低比重。MLB 例行賽與 3A 至 1A 的成績按層級合併後，再做一次聯盟平均回歸。球員數據可核對各季樣本、原始權重和實際比重。

選秀候選名單的「查看數據」可切換各年例行賽成績、fWAR、守備 OAA 與 DRS，並查看該年評分用的進階數據和權重。

電腦每輪以預估單季 WAR 計算 DPS。建隊各角色按缺額與飽和程度調整，BPA 差距達 1.5 WAR 時不能跳過。前 24 輪排除預估 FIP 高於 3.10 的一般後援。勝利組 WAR 使用預定 LI 1.8 的後援角色，預估 FIP 低於 3.00 再乘 1.4。Stuff+ 至少 108 才算高球威，近兩季任一季滿 150 MLB 局與 24 場先發才算耐戰型。依各隊第二名預估價值選出前八隊，用於保留雙選額度。配額與 BPA 或牛棚紅線互斥時，完成 40 人名單並列出差異。

```bash
python3 scripts/update-draft-forecast.py
python3 scripts/update-draft-expansion.py
python3 scripts/update-draft-fielding.py
python3 scripts/update-draft-player-stats.py
node scripts/test-draft-player-stats.mjs
node scripts/test-draft-forecast.mjs --full
node scripts/test-draft-expansion.mjs --full
node scripts/test-draft-gm.mjs
node scripts/test-draft-arena.mjs
```
