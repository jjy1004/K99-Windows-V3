@echo off
chcp 65001 >nul
setlocal
start "" /wait "%~dp0K99-V3-Verification.exe" --k99-shortcut-only
if errorlevel 1 goto failed
exit /b 0
:failed
echo 바탕화면 바로가기를 만들지 못했습니다. 아래 두 기록 파일을 확인해 주세요.
echo 1) "%~dp0error-log.txt"
echo 2) "%LOCALAPPDATA%\Programs\K99-Smart-Reception\error-log.txt"
pause
exit /b 1
