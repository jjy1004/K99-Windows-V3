@echo off
chcp 65001 >nul
setlocal
set "SCRIPT_DIR=%~dp0"
rem Keep %ERRORLEVEL% outside parentheses so it is read after PowerShell ends.
if not exist "%SCRIPT_DIR%launch-setup-wizard.ps1" goto run_exe
powershell.exe -NoLogo -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "%SCRIPT_DIR%launch-setup-wizard.ps1"
exit /b %ERRORLEVEL%
:run_exe
if exist "%SCRIPT_DIR%K99-V3-Verification.exe" (
  start "" "%SCRIPT_DIR%K99-V3-Verification.exe" --k99-setup-wizard
  exit /b 0
)
echo K99 스마트 접수 V3 실행 파일을 찾지 못했습니다. ZIP 전체를 같은 폴더에 푼 뒤 다시 실행해 주세요.
pause
exit /b 1
