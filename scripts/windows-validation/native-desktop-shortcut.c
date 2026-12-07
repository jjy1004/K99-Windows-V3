#define UNICODE
#define _UNICODE
#define COBJMACROS
#define _WIN32_WINNT 0x0600
#include <windows.h>
#include <shlobj.h>
#include <knownfolders.h>
#include <objbase.h>
#include <strsafe.h>
#include <string.h>
#include <wchar.h>

/* GUI 전용 내부 도우미. 스크립트 호스트·PowerShell·업무 DB를 사용하지 않는다. */
#define CAP 32768
static void report(const wchar_t *stage, HRESULT hr) {
  wchar_t system[1024] = L"", line[2048];
  char utf8[8192];
  FormatMessageW(FORMAT_MESSAGE_FROM_SYSTEM | FORMAT_MESSAGE_IGNORE_INSERTS,
    NULL, (DWORD)hr, 0, system, 1024, NULL);
  for (wchar_t *p = system; *p; ++p) if (*p == L'\r' || *p == L'\n') *p = L' ';
  StringCchPrintfW(line, 2048, L"%ls (0x%08lX) %ls\n", stage, (unsigned long)hr, system);
  int size = WideCharToMultiByte(CP_UTF8, 0, line, -1, utf8, sizeof(utf8), NULL, NULL);
  DWORD written;
  if (size > 1) WriteFile(GetStdHandle(STD_OUTPUT_HANDLE), utf8, (DWORD)size - 1, &written, NULL);
}
static void report_path(const wchar_t *file) {
  wchar_t line[CAP + 32]; char utf8[(CAP + 32) * 3]; DWORD written;
  if (FAILED(StringCchPrintfW(line, CAP + 32, L"K99_SHORTCUT_PATH=%ls\n", file))) return;
  int size = WideCharToMultiByte(CP_UTF8, 0, line, -1, utf8, sizeof(utf8), NULL, NULL);
  if (size > 1) WriteFile(GetStdHandle(STD_OUTPUT_HANDLE), utf8, (DWORD)size - 1, &written, NULL);
}
static BOOL equal_path(const wchar_t *a, const wchar_t *b) {
  if (_wcsicmp(a, b) == 0) return TRUE;
  wchar_t first[CAP], second[CAP];
  DWORD x = GetLongPathNameW(a, first, CAP), y = GetLongPathNameW(b, second, CAP);
  return x > 0 && x < CAP && y > 0 && y < CAP && _wcsicmp(first, second) == 0;
}
static HRESULT verify(const wchar_t *file, const wchar_t *target, const wchar_t *folder, const wchar_t *icon) {
  IShellLinkW *link = NULL;
  IPersistFile *persist = NULL;
  wchar_t actual[CAP], arguments[16]; int index = -1;
  HRESULT hr = CoCreateInstance(&CLSID_ShellLink, NULL, CLSCTX_INPROC_SERVER, &IID_IShellLinkW, (void **)&link);
  if (FAILED(hr)) goto done;
  hr = IShellLinkW_QueryInterface(link, &IID_IPersistFile, (void **)&persist);
  if (FAILED(hr)) goto done;
  hr = IPersistFile_Load(persist, file, STGM_READ);
  if (FAILED(hr)) goto done;
  hr = IShellLinkW_GetPath(link, actual, CAP, NULL, SLGP_RAWPATH);
  if (FAILED(hr) || !equal_path(actual, target)) { hr = E_FAIL; goto done; }
  hr = IShellLinkW_GetWorkingDirectory(link, actual, CAP);
  if (FAILED(hr) || !equal_path(actual, folder)) { hr = E_FAIL; goto done; }
  hr = IShellLinkW_GetIconLocation(link, actual, CAP, &index);
  if (FAILED(hr) || index != 0 || !equal_path(actual, icon)) { hr = E_FAIL; goto done; }
  hr = IShellLinkW_GetArguments(link, arguments, 16);
  if (FAILED(hr) || arguments[0]) hr = E_FAIL;
done:
  if (persist) IPersistFile_Release(persist);
  if (link) IShellLinkW_Release(link);
  return hr;
}
static void notify_desktop(const wchar_t *file, const wchar_t *desktop, BOOL existed) {
  /* 해당 링크와 폴더만 즉시 통지한다. 탐색기 응답 대기·전역 아이콘 캐시 초기화는 하지 않는다. */
  const UINT flags = SHCNF_PATHW | SHCNF_FLUSHNOWAIT;
  SHChangeNotify(existed ? SHCNE_UPDATEITEM : SHCNE_CREATE, flags, file, NULL);
  SHChangeNotify(SHCNE_UPDATEDIR, flags, desktop, NULL);
}
int WINAPI WinMain(HINSTANCE instance, HINSTANCE previous, LPSTR command, int show) {
  (void)instance; (void)previous; (void)command; (void)show;
  int argc = 0, result = 1, initialized = 0;
  LPWSTR *argv = CommandLineToArgvW(GetCommandLineW(), &argc);
  const wchar_t *input = NULL, *input_icon = NULL, *test_desktop = NULL;
  const wchar_t *stage = L"바로가기 인수 확인";
  wchar_t target[CAP], folder[CAP], icon[CAP], file[CAP], temporary[CAP] = L"";
  PWSTR desktop = NULL;
  IShellLinkW *link = NULL; IPersistFile *persist = NULL;
  HRESULT hr = E_INVALIDARG;
  if (!argv) { report(stage, HRESULT_FROM_WIN32(GetLastError())); return 1; }
  for (int i = 1; i < argc; i += 2) {
    if (i + 1 >= argc) goto done;
    if (wcscmp(argv[i], L"--target") == 0) input = argv[i + 1];
    else if (wcscmp(argv[i], L"--icon") == 0) input_icon = argv[i + 1];
    else if (wcscmp(argv[i], L"--desktop-directory") == 0) test_desktop = argv[i + 1];
    else goto done;
  }
  if (!input || !input_icon) goto done;
  DWORD count = GetFullPathNameW(input, CAP, target, NULL);
  if (!count || count >= CAP) { hr = HRESULT_FROM_WIN32(count ? ERROR_FILENAME_EXCED_RANGE : GetLastError()); goto done; }
  const wchar_t *name = wcsrchr(target, L'\\');
  if (!name || _wcsicmp(name + 1, L"K99-V3-Verification.exe") != 0) goto done;
  DWORD attributes = GetFileAttributesW(target);
  if (attributes == INVALID_FILE_ATTRIBUTES) { hr = HRESULT_FROM_WIN32(GetLastError()); goto done; }
  if (attributes & FILE_ATTRIBUTE_DIRECTORY) goto done;
  StringCchCopyW(folder, CAP, target);
  wchar_t *slash = wcsrchr(folder, L'\\');
  if (slash == folder + 2 && folder[1] == L':') slash[1] = 0; else *slash = 0;
  count = GetFullPathNameW(input_icon, CAP, icon, NULL);
  if (!count || count >= CAP) goto done;
  attributes = GetFileAttributesW(icon);
  if (attributes == INVALID_FILE_ATTRIBUTES || (attributes & FILE_ATTRIBUTE_DIRECTORY)) StringCchCopyW(icon, CAP, target);
  stage = L"Windows 바로가기 API 초기화";
  hr = CoInitializeEx(NULL, COINIT_APARTMENTTHREADED);
  if (FAILED(hr)) goto done;
  initialized = 1;
  stage = L"Windows 사용자 바탕화면 경로 확인";
  if (test_desktop) {
    size_t bytes = (wcslen(test_desktop) + 1) * sizeof(wchar_t);
    desktop = CoTaskMemAlloc(bytes);
    if (!desktop) { hr = E_OUTOFMEMORY; goto done; }
    memcpy(desktop, test_desktop, bytes);
  } else {
    hr = SHGetKnownFolderPath(&FOLDERID_Desktop, KF_FLAG_DEFAULT, NULL, &desktop);
    if (FAILED(hr)) goto done;
  }
  attributes = GetFileAttributesW(desktop);
  if (attributes == INVALID_FILE_ATTRIBUTES || !(attributes & FILE_ATTRIBUTE_DIRECTORY)) { hr = HRESULT_FROM_WIN32(ERROR_PATH_NOT_FOUND); goto done; }
  hr = StringCchPrintfW(file, CAP, L"%ls\\K99 스마트 접수 V3.lnk", desktop);
  if (FAILED(hr)) goto done;
  attributes = GetFileAttributesW(file);
  if (attributes != INVALID_FILE_ATTRIBUTES && (attributes & (FILE_ATTRIBUTE_DIRECTORY | FILE_ATTRIBUTE_REPARSE_POINT))) {
    hr = HRESULT_FROM_WIN32(ERROR_ACCESS_DENIED); goto done;
  }
  BOOL existed = attributes != INVALID_FILE_ATTRIBUTES;
  /* 이미 현재 EXE·시작 위치·아이콘과 일치하면 파일을 다시 쓰지 않고 곧바로 표시를 갱신한다. */
  if (existed && SUCCEEDED(verify(file, target, folder, icon))) {
    notify_desktop(file, desktop, TRUE);
    stage = L"기존 바로가기 검증·쉘 표시 갱신 완료";
    hr = S_OK; result = 0; goto done;
  }
  stage = L"바로가기 생성";
  hr = CoCreateInstance(&CLSID_ShellLink, NULL, CLSCTX_INPROC_SERVER, &IID_IShellLinkW, (void **)&link);
  if (FAILED(hr)) goto done;
#define SET(call) do { hr = (call); if (FAILED(hr)) goto done; } while (0)
  SET(IShellLinkW_SetPath(link, target));
  SET(IShellLinkW_SetWorkingDirectory(link, folder));
  SET(IShellLinkW_SetArguments(link, L""));
  SET(IShellLinkW_SetDescription(link, L"K99 스마트 접수 V3"));
  SET(IShellLinkW_SetIconLocation(link, icon, 0));
  SET(IShellLinkW_SetShowCmd(link, SW_SHOWNORMAL));
  SET(IShellLinkW_QueryInterface(link, &IID_IPersistFile, (void **)&persist));
  stage = L"바탕화면 바로가기 임시 저장";
  if (!GetTempFileNameW(desktop, L"K99", 0, temporary)) { hr = HRESULT_FROM_WIN32(GetLastError()); goto done; }
  SET(IPersistFile_Save(persist, temporary, TRUE));
  stage = L"바로가기 대상·시작 위치·아이콘 확인";
  SET(verify(temporary, target, folder, icon));
  stage = L"현재 실행 경로로 바로가기 갱신";
  if (!MoveFileExW(temporary, file, MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH)) {
    hr = HRESULT_FROM_WIN32(GetLastError()); goto done;
  }
  temporary[0] = 0;
  SET(verify(file, target, folder, icon));
  notify_desktop(file, desktop, existed);
  stage = L"바탕화면 바로가기 저장·검증·쉘 표시 알림 완료";
  result = 0;
done:
  report(stage, hr);
  if (result == 0) report_path(file);
  if (temporary[0]) DeleteFileW(temporary);
  if (persist) IPersistFile_Release(persist);
  if (link) IShellLinkW_Release(link);
  if (desktop) CoTaskMemFree(desktop);
  if (initialized) CoUninitialize();
  LocalFree(argv);
  return result;
}
