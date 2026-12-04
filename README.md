# 每日工作清單（林口）

放在桌面右邊的每日待辦清單：每天／每週／每月／月底／有期限的工作自動排好、一鍵開檔、提醒、下班前檢查、臨時便利貼、AI 一句話新增。

- `app/`：Windows 桌面程式（Electron）
- `firestore.rules`：雲端資料庫的權限規則（貼到 Firebase 主控台 › Firestore › 規則）

## 帳號
名字＋8 碼生日（西元年月日）登入。系統裡第一個登入的人會成為管理者，其他人的帳號由管理者在「齒輪 › 管理成員」新增。

## 發布新版
把 `app/package.json` 的 `version` 改大，推一個 `v版本號` 的 tag（例如 `v4.0.1`）。
GitHub Actions 會自動打包 Windows 安裝程式並放到 Releases，大家的程式會在背景自動更新。
