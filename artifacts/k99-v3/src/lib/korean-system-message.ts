/**
 * 시스템이 만든 안내·오류의 표시 전용 변환.
 * 고객 이름·메모·입력값·주소·파일 경로·API 데이터에는 적용하지 않는다.
 * 원본 오류와 서버 상태는 변경하지 않는다.
 */
export function koreanSystemMessage(value: string | null | undefined, fallback = "요청을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요."): string {
  if (typeof value !== "string" || !value.trim()) return fallback;
  if (/^(?:https?:\/\/\S+|[A-Z]:[\\/][^\r\n]+|\\\\[^\r\n]+|[^/\\\r\n]+\.(?:zip|exe|csv|vcf|xlsx?|json|db|sqlite3?|mp4|webm|png|jpe?g))$/i.test(value.trim())) return value;
  // 통신 오류 접두어만 제거한다. 서버가 보낸 한글 업무 차단 사유는 보존한다.
  const response = value.match(/^HTTP\s+(\d{3})(?:\s+[^:\n]+)?(?::\s*([\s\S]+))?$/i);
  if (response) {
    const message = koreanSystemMessage(response[2] || response[1], fallback);
    return `${message} (오류 번호 ${response[1]})`;
  }
  if (/failed to fetch|networkerror|network request failed|load failed|fetch failed|ECONNREFUSED|ENOTFOUND|ERR_NETWORK/i.test(value))
    return "서버에 연결하지 못했습니다. 연결 상태를 확인한 뒤 다시 시도해 주세요.";
  if (/ENOSPC|disk (?:is )?full|quota exceeded|QuotaExceededError/i.test(value))
    return "저장 공간이 부족합니다. 컴퓨터의 남은 공간을 확인해 주세요.";
  if (/EACCES|EPERM|permission denied|access denied|NotAllowedError/i.test(value))
    return "접근 권한이 없습니다. 해당 장치·폴더의 사용 권한을 확인해 주세요.";
  if (/ENOENT|NotFoundError|no such file|file not found/i.test(value))
    return "필요한 파일이나 장치를 찾지 못했습니다. 연결 및 저장 경로를 확인해 주세요.";
  if (/SQLITE_BUSY|database is locked/i.test(value))
    return "자료를 처리 중입니다. 다른 작업이 끝난 뒤 다시 시도해 주세요.";
  if (/SQLITE_CORRUPT|database disk image is malformed/i.test(value))
    return "저장 자료의 상태를 확인해야 합니다. 덮어쓰거나 초기화하지 말고 담당자에게 문의해 주세요.";
  if (/timeout|timed out|AbortError|aborted/i.test(value))
    return "응답 대기 시간이 지났거나 요청이 중단되었습니다. 처리 결과를 확인한 뒤 다시 시도해 주세요.";
  if (/unexpected token|unexpected end|invalid json|JSON.parse|SyntaxError|failed to parse|unable to parse/i.test(value))
    return "받은 응답을 읽지 못했습니다. 연결 상태를 확인한 뒤 다시 시도해 주세요.";
  if (/^(required|invalid input|invalid email|expected .+received|too (?:small|big)|invalid_type)\b/i.test(value.trim()))
    return "입력한 내용을 확인해 주세요. 필수 항목과 입력 형식을 다시 확인해 주세요.";
  if (/^(?:HTTP\s*)?(401|403)\b|unauthorized|forbidden/i.test(value.trim()))
    return "사용 권한을 확인하지 못했습니다. 로그인 상태와 관리자 승인을 확인해 주세요.";
  if (/^(?:HTTP\s*)?(?:400|404|429|5\d\d)\b|bad request|internal server error|service unavailable/i.test(value.trim()))
    return "서버가 요청을 완료하지 못했습니다. 입력 내용과 연결 상태를 확인한 뒤 다시 시도해 주세요.";
  if (!/[가-힣]/.test(value) && /\p{L}/u.test(value)) return fallback;
  // 한글 안내는 유지하되 뒤에 붙은 영문 런타임 오류는 표시하지 않는다.
  if (/\b(?:TypeError|ReferenceError|RangeError|SQLITE_ERROR|EIO)\b/.test(value)) return fallback;
  if (/\b(?:Error|Exception):\s*\S/.test(value)) return value.replace(/\b(?:Error|Exception):[\s\S]*$/, fallback);
  return value;
}
