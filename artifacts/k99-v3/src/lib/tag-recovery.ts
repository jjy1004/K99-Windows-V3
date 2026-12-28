export const POWER_RESET = "프린터 전원을 끄고 10초 뒤 다시 켜세요.";
export const SLOW_PRINT_MS = 10000;

export const SPOOLER_COMMANDS = [
  "net stop spooler",
  'del /F /Q "%SystemRoot%\\System32\\spool\\PRINTERS\\*.*"',
  "net start spooler",
].join("\r\n");

/** 직원이 내려받아 ‘관리자 권한으로 실행’하는 배치 파일. 서비스가 멈춘 것을 확인한 뒤에만 대기 파일을 지운다. */
export const SPOOLER_RESET_CMD = [
  "@echo off",
  "chcp 65001 >nul",
  "net session >nul 2>&1",
  "if errorlevel 1 goto noadmin",
  "echo 이 PC의 모든 프린터 대기 작업(영수증 포함)을 지웁니다.",
  "echo 계속하려면 아무 키나 누르세요. 그만두려면 이 창을 닫으세요.",
  "pause >nul",
  "net stop spooler",
  'sc query spooler | find "STOPPED" >nul',
  "if errorlevel 1 goto notstopped",
  SPOOLER_COMMANDS.split("\r\n")[1],
  "net start spooler",
  "echo 끝났습니다. 프린터를 켜고 10초 뒤 다시 발행해 주세요.",
  "pause",
  "exit /b 0",
  ":noadmin",
  "echo 이 파일을 마우스 오른쪽 버튼으로 눌러 '관리자 권한으로 실행'해 주세요.",
  "pause",
  "exit /b 1",
  ":notstopped",
  "echo 인쇄 서비스를 멈추지 못해 아무것도 지우지 않았습니다.",
  "net start spooler",
  "pause",
  "exit /b 1",
  "",
].join("\r\n");
