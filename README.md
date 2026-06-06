# Private Party — 派對遊戲平台

用手機當控制器、大螢幕當主機的即時多人派對遊戲平台。建立房間、掃 QR Code 加入，即可和朋友一起玩。

## 特色

- **主機 + 玩家分離**：電腦或平板開啟主機大廳，玩家用手機掃碼加入
- **即時同步**：基於 Socket.io，房間狀態與遊戲進度即時更新
- **多遊戲輪替**：大廳可選遊戲、設定回合數，支援多局累計結算
- **手機感測器**：搖晃偵測、陀螺儀傾斜、相機取色等互動玩法
- **QR Code 入房**：自動產生加入連結，方便現場派對使用

## 內建遊戲

| 遊戲 | 說明 | 最少人數 |
|------|------|----------|
| 🎨 色彩尋寶 | 用手機相機捕捉目標色，以 ΔE94 色差計分 | 1 |
| ⚡ 反應大賽 | 記住你的數字！主機出題，輪到你時晃動手機舉手 | 2 |
| 💣 燙手山芋 | 晃動傳遞炸彈；空手加分、持彈停分、亂晃扣分 | 2 |
| 🎬 猜猜短片 | 猜這支短片最像誰的演算法推薦，答對越快分數越高 | 2 |
| ⚖️ 平衡挑戰 | 平放手機校準後，傾斜控制氣泡；安全區會移動縮小，出圈淘汰 | 2 |

> 快問快答、你畫我猜等遊戲規劃中。

## 技術架構

- **後端**：Node.js、Express、Socket.io
- **前端**：原生 HTML / JavaScript、Tailwind CSS（CDN）
- **模組化遊戲**：每款遊戲獨立於 `games/` 目錄，由 `games/registry.js` 統一註冊

## 環境需求

- Node.js >= 18

## 快速開始

```bash
# 安裝依賴
npm install

# 啟動伺服器（預設 port 3000）
npm start
```

啟動後：

- **主機大廳**：<http://localhost:3000/>
- **玩家頁面**：<http://localhost:3000/player.html>（通常透過 QR Code 進入）

## 手機連線設定

若遊戲需要相機或感測器，手機必須透過 **HTTPS** 或區網可達的公開網址連線。

1. 使用 [ngrok](https://ngrok.com/) 等工具將本機 port 暴露為 HTTPS 網址
2. 設定環境變數後重啟伺服器：

```bash
# Windows PowerShell
$env:PUBLIC_URL = "https://your-ngrok-url.ngrok-free.app"
npm start

# macOS / Linux
PUBLIC_URL=https://your-ngrok-url.ngrok-free.app npm start
```

3. 也可在主機大廳手動貼上公開網址，QR Code 會自動更新

## 環境變數

| 變數 | 預設值 | 說明 |
|------|--------|------|
| `PORT` | `3000` | 伺服器監聽埠 |
| `PUBLIC_URL` | （空） | 對外 HTTPS 網址，用於 QR Code 與手機加入連結 |
| `MAX_PLAYERS` | `30` | 單房最大玩家數（上限 200） |

## 專案結構

```
├── server.js              # 入口：Express 靜態檔 + Socket.io
├── core/                  # 共用邏輯（房間、大廳、Socket 事件、色彩計算）
├── games/                 # 各遊戲模組
│   ├── registry.js        # 遊戲目錄與註冊
│   ├── color-hunt/        # 色彩尋寶
│   ├── reaction/          # 反應大賽
│   ├── hot-potato/        # 燙手山芋
│   ├── guess-video/       # 猜猜短片
│   └── balance/           # 平衡挑戰
└── public/                # 靜態前端
    ├── index.html         # 主機大廳
    ├── player.html        # 玩家頁面
    └── js/                # 前端腳本
```

## 遊玩流程

1. 主機開啟大廳，建立房間
2. 玩家掃描 QR Code 或輸入房號加入
3. 主機選擇遊戲與回合數，開始遊戲
4. 每局結束後可繼續下一款遊戲，最終顯示累計排名

## 授權

私人專案，僅供個人與朋友聚會使用。
