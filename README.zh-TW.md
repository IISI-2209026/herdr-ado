# Azure DevOps Ops for Herdr

[English](README.md) | 繁體中文

適用於 Herdr 桌面版的 Azure DevOps 面板，可管理 Pull Request、CI 執行紀錄、Work Item 以及選用的 Advanced Security 警示。
使用你本機的 Azure CLI 登入憑證，所有寫入操作在送出前都會跳出確認視窗。

## 螢幕截圖

以下使用虛構的測試資料（組織、人員與執行紀錄）。

<table>
  <tr>
    <td align="center" valign="top"><a href="docs/screenshots/01-prs.png"><img src="docs/screenshots/01-prs.png" width="260" alt="Pull requests"></a><br>Pull requests</td>
    <td align="center" valign="top"><a href="docs/screenshots/02-pr-detail.png"><img src="docs/screenshots/02-pr-detail.png" width="260" alt="PR detail"></a><br>PR detail</td>
    <td align="center" valign="top"><a href="docs/screenshots/03-policies.png"><img src="docs/screenshots/03-policies.png" width="260" alt="Policies"></a><br>Policies</td>
  </tr>
  <tr>
    <td align="center" valign="top"><a href="docs/screenshots/04-approve-dialog.png"><img src="docs/screenshots/04-approve-dialog.png" width="260" alt="Approve dialog"></a><br>Approve dialog</td>
    <td align="center" valign="top"><a href="docs/screenshots/05-complete-dialog.png"><img src="docs/screenshots/05-complete-dialog.png" width="260" alt="Complete dialog"></a><br>Complete dialog</td>
    <td align="center" valign="top"><a href="docs/screenshots/06-ci.png"><img src="docs/screenshots/06-ci.png" width="260" alt="CI runs"></a><br>CI runs</td>
  </tr>
  <tr>
    <td align="center" valign="top"><a href="docs/screenshots/07-run-log.png"><img src="docs/screenshots/07-run-log.png" width="260" alt="Failed run log"></a><br>Failed run log</td>
    <td align="center" valign="top"><a href="docs/screenshots/08-retry-dialog.png"><img src="docs/screenshots/08-retry-dialog.png" width="260" alt="Retry dialog"></a><br>Retry dialog</td>
    <td align="center" valign="top"><a href="docs/screenshots/09-work.png"><img src="docs/screenshots/09-work.png" width="260" alt="Work items"></a><br>Work items</td>
  </tr>
  <tr>
    <td align="center" valign="top"><a href="docs/screenshots/10-work-item-detail.png"><img src="docs/screenshots/10-work-item-detail.png" width="260" alt="Work item detail"></a><br>Work item detail</td>
    <td align="center" valign="top"><a href="docs/screenshots/11-state-picker.png"><img src="docs/screenshots/11-state-picker.png" width="260" alt="State picker"></a><br>State picker</td>
    <td align="center" valign="top"><a href="docs/screenshots/12-comment-dialog.png"><img src="docs/screenshots/12-comment-dialog.png" width="260" alt="Comment dialog"></a><br>Comment dialog</td>
  </tr>
  <tr>
    <td align="center" valign="top"><a href="docs/screenshots/13-help.png"><img src="docs/screenshots/13-help.png" width="260" alt="Help"></a><br>Help</td>
  </tr>
</table>

## 環境需求

- Herdr 桌面版（含 herdr-core）、Git，以及 Node.js 22 以上版本（終端機版使用）。
- Azure CLI 搭配 `azure-devops` 擴充套件，並已完成 `az login` 或 `az devops login`。
- `less` 或 `more`（終端機分頁瀏覽），以及 macOS 的 `open` 或 Linux 的 `xdg-open`。
- 選用：`glow`，用於終端機版彩色 Markdown 排版。
- 選用：`viu`，用於終端機版內嵌／高解析度圖片預覽（支援 macOS、Linux、Windows）。未安裝時會自動退回圖片超連結。

## 安裝

將 mod 複製到 Herdr 的 mods 資料夾並執行檢查。資料夾名稱請保持 `herdr-ado`（程式會依此路徑讀取自身檔案）：

```sh
cp -R mods/herdr-ado ~/.config/herdr-app/mods/
herdr-app check ~/.config/herdr-app/mods/herdr-ado
```

接著把本 repo `keys.json` 裡的兩個快捷鍵合併進 `~/.config/herdr-app/keys.json` 的 `global` 區塊：
- `Ctrl-Alt-A`：在目前分頁右側開啟面板（已開啟則聚焦過去）。
- `Ctrl-Alt-Shift-A`：切換浮動視窗。

## 桌面版面板

面板會自動跟隨目前聚焦終端機的目錄，解析該 space 所在機器的 Git remote；若找不到則改以名稱查詢預設 Azure DevOps 組織。
標題列提供重新整理、浮動視窗／停靠切換、開啟終端機版，以及說明與設定按鈕。
按 `Enter` 或雙擊卡片可檢視詳細內容（Vulns 分頁會直接在瀏覽器開啟警示）；按 `Escape` 或 `Backspace` 返回清單。
選取卡片後會顯示操作按鈕；所有寫入操作都會先跳出確認視窗，狀態選擇器與留言輸入也都在視窗內完成。

### Work Item 功能

- **多選篩選與排序**：支援 `Type`、`State`、`Assign To`、`Create By` 多選（含 `All` / `Clear` / `Done` 按鈕）、關鍵字搜尋（標題、`#id`、人員、Tag 與客製欄位），以及依 `Updated`、`Priority`、`ID` 排序。
- **跨專案自動適配**：透過 `wit/workItemTypes` 自動偵測並隱藏各專案的 `Completed` / `Removed` 狀態（如 `完成`、`結案`、`已刪除`），並自動抓出且顯示 `Custom.*` 客製欄位（清單卡片與詳情頁皆會顯示）。
- **詳情頁體驗**：每則留言獨立成 Markdown 卡片（自動補齊未閉合的程式碼區塊）、內文與留言穿插顯示等比例快取圖片、點擊圖片可開啟支援縮放與拖曳平移的預覽視窗，附件提供可直接點擊開啟的連結。
- **快取管理**：在 `?`（Help / Config）畫面中提供 **Clear cache** 按鈕，可清除 `mods/herdr-ado/.cache/` 內已下載的圖片快取。
- **浮動視窗拖曳**：僅限標題列可拖曳移動視窗，內容區不會誤拖視窗。

## 終端機版／手機

點擊 **Terminal** 按鈕或按 `t` 會針對本機 space 開啟一個具名的 herdr-core 終端機，因此在 Herdr 手機版也能使用；若該 repo 已有執行中的終端機會直接重複利用（桌面 App 若未繼承 nvm/fnm `PATH`，會自動透過 `/bin/zsh -ic 'command -v node'` 尋找 `node`）。

### 在 Herdr 之外單獨使用（Standalone TUI）

不需要開啟 Herdr，在任何終端機都可以直接執行：

```sh
# 在任意 Azure DevOps Git repo 目錄內執行（會自動從 git remote 偵測 repo）
node ~/.config/herdr-app/mods/herdr-ado/terminal/panel.js

# 或手動指定 repo（支援 org/project/repo 或完整 ADO URL）
node ~/.config/herdr-app/mods/herdr-ado/terminal/panel.js NYCU-SAO2/IISI-DORM-DEV/IISI-DORM-DEV-BACKEND
```

#### 設定 `ado` alias

建議在 `~/.zshrc`（或 `~/.bashrc`）加上 alias：

```sh
alias ado='node ~/.config/herdr-app/mods/herdr-ado/terminal/panel.js'
```

重新載入設定（`source ~/.zshrc`）後，在任意 ADO 專案目錄下輸入 **`ado`**，或在任何地方輸入 `ado org/project/repo` 即可啟動。

如果你是直接執行 clone 下來的 fork repo 而非 Herdr mods 目錄：

```sh
alias ado='node ~/project/side/herdr-ado/mods/herdr-ado/terminal/panel.js'
```

在 Windows PowerShell 中，可在 `$PROFILE` 加入以下函式：

```powershell
function ado { node "$HOME\.config\herdr-app\mods\herdr-ado\terminal\panel.js" @args }
```

### 終端機版 Markdown 與圖片顯示

- **`Enter`（分頁閱讀）**：透過 `glow` 渲染彩色 Markdown 並交由 `less -R` 分頁（支援 `j`/`k`/`/` 搜尋）。有裝 `viu` 時會以 ANSI 色塊模式（`-b`）顯示預覽圖，並在圖片下方同時附上完整原始網址（雙軌顯示），方便點擊或複製開啟原圖。
- **`i`（Work 分頁高解析直出）**：繞過 `less -R`，直接以 `glow` + `viu --protocol auto` 輸出到真實 TTY，在支援高解析圖形協定的終端機（如 Herdr 內建終端機）可直接看到清晰圖片。可使用終端機 scrollback 捲動，按 `Enter`、`q` 或 `Esc` 返回清單。
- 可透過環境變數 `HERDR_ADO_VIU_PROTOCOL`（`auto`、`kitty`、`iterm`、`sixel`、`blocks`）指定 `viu` 協定。
- 桌面版與終端機版共用同一個圖片快取目錄 `mods/herdr-ado/.cache/`，不會重複下載。

## 快捷鍵

| 按鍵 | 功能 |
| --- | --- |
| j/k、方向鍵、g/G | 選擇項目、移至第一筆／最後一筆 |
| 1–4、Tab | 切換分頁 |
| r、o、?、Enter | 重新整理、瀏覽器開啟、說明、檢視詳情 |
| p、t | 切換浮動視窗、開啟終端機版（桌面版） |
| c、a、m、v | PR policies、approve、complete／auto-complete、篩選待我審核 |
| R、f | 重試 CI、篩選失敗項目 |
| s、c、i | Work Item 狀態、留言、高解析直出檢視（終端機版） |

桌面版確認對話框按 `y` 或 `Enter` 確認、`n` 或 `Escape` 取消；狀態選擇可用 `j`/`k`、方向鍵、`Enter` 或滑鼠點擊。終端機版確認對話框使用 `y`/`N`，按 `q` 或 `Escape` 離開終端機面板。

## 設定

桌面版與終端機版共用 `mods/herdr-ado/config.json`，首次使用時會自動建立預設值。桌面版 `?` 說明頁的 **Config** 按鈕可直接編輯 JSON；修改 `refresh_seconds` 後請重新載入 mod。

```json
{
  "refresh_seconds": 120,
  "merge_method": "merge",
  "delete_source_branch": false,
  "run_limit": 20,
  "log_tail_lines": 300,
  "security_tab": false,
  "work_item_hidden_states": ["Closed", "Done", "Removed", "Completed", "Cut"]
}
```

- `refresh_seconds` 最小值為 30 秒。
- `merge_method` 支援 `merge` 或 `squash`。Azure CLI 無法以 `rebase` 或 `rebaseMerge` 完成 PR，若設定為這兩者（或分支原則只允許它們），Complete 會引導你改用瀏覽器操作。
- `run_limit` 範圍為 1–100，`log_tail_lines` 為 50–5000 行。
- `work_item_hidden_states` 必須為非空字串陣列；除了清單內的狀態外，程式也會透過 `wit/workItemTypes` 自動偵測並隱藏各專案的 `Completed` / `Removed` 狀態。
- 開啟 `security_tab` 即可顯示 Advanced Security 警示分頁。

## 已知限制

- 僅支援 Azure DevOps Services（`dev.azure.com` 與 `*.visualstudio.com`），不支援地端 Azure DevOps Server。
- 即使在遠端 space，Azure CLI 仍在本機執行；Git 則在該 space 的機器上執行。終端機版僅支援本機 space。
- 投票、auto-complete 與 completion 並非 commit-pinned。Approve 與 Complete 在送出前會再檢查一次最新 head，若期間有新 push 會拒絕執行，但 Azure CLI 本身無法鎖定 head。
- Stage 重試與 Advanced Security 警示功能取決於組織本身的 Azure DevOps 授權與設定。
- 桌面版的 pane、焦點與浮動視窗行為取決於安裝的 Herdr 版本。

## 開發

執行 `npm test`（不需要憑證或網路）。執行 `node mods/herdr-ado/terminal/panel.js --help` 可查看指令說明。
桌面版 mod 複製到 Herdr 後，也必須在實際執行的 Herdr 視窗內驗證。

改編自 [herdr-gh](https://github.com/bpkennedy/herdr-gh)。MIT 授權，詳見 `LICENSE`。
