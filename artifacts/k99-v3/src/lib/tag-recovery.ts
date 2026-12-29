export const POWER_RESET = "프린터 전원을 끄고 10초 뒤 다시 켜세요.";
export const SLOW_PRINT_MS = 10000;

export const SPOOLER_COMMANDS = [
  "net stop spooler",
  'del /F /Q "%SystemRoot%\\System32\\spool\\PRINTERS\\*.*"',
  "net start spooler",
].join("\r\n");
