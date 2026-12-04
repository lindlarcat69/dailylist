; 安裝前：關掉正在跑的清單，清掉舊版（v2～v3 自製安裝程式、Python 版）
!macro customInit
  nsExec::Exec 'taskkill /F /IM DailyList.exe'
  Pop $0
  Sleep 600
  ; 舊版 v2～v3 裝在 Programs\DailyList，且有「解除安裝.exe」
  IfFileExists "$LOCALAPPDATA\Programs\DailyList\解除安裝.exe" 0 +3
    RMDir /r "$LOCALAPPDATA\Programs\DailyList"
    DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\DailyList"
  ; 最早的 Python 版
  RMDir /r "$LOCALAPPDATA\DailyList\python"
!macroend
