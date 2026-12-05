@echo off
start "" powershell.exe -NoLogo -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "%~dp0create-desktop-shortcut.ps1" -NonInteractive -ShowMessageBox
exit /b 0
