export const CUSTOMER_WINDOW_NOTICE = "k99-customer-window-notice";
export type CustomerScreen = { availLeft: number; availTop: number; availWidth: number; availHeight: number; isPrimary?: boolean };
export type CustomerScreens = { screens: CustomerScreen[]; currentScreen: CustomerScreen };
type ScreenWindow = Window & { getScreenDetails?: () => Promise<CustomerScreens> };
let details: Promise<CustomerScreens> | null = null;
let warned = false;

export function selectCustomerScreen(value: CustomerScreens): CustomerScreen | undefined {
  return value.screens.find(screen => screen.availLeft !== value.currentScreen.availLeft || screen.availTop !== value.currentScreen.availTop);
}

function notify(host: Window, message: string) {
  if (warned) return;
  warned = true;
  console.warn(message);
  host.dispatchEvent(new CustomEvent(CUSTOMER_WINDOW_NOTICE, { detail: message }));
}

/** 화면 관리 권한을 허용한 브라우저에서는 직원 화면과 다른 모니터를 사용한다. */
export async function positionCustomerWindow(target: Window, host: ScreenWindow = window): Promise<boolean> {
  if (target.closed) return false;
  try {
    if (!host.getScreenDetails) {
      notify(host, "이 브라우저는 보조 모니터 자동 배치를 지원하지 않습니다. 고객창을 고객 모니터로 옮겨 주세요. 큰 창 표시는 유지합니다.");
      return false;
    }
    details ??= host.getScreenDetails();
    const screen = selectCustomerScreen(await details);
    if (target.closed) return false;
    if (!screen) {
      notify(host, "직원 화면과 다른 모니터를 찾지 못했습니다. Windows 디스플레이 설정의 확장 모드와 고객 모니터 연결을 확인해 주세요.");
      return false;
    }
    target.moveTo(screen.availLeft, screen.availTop);
    target.resizeTo(screen.availWidth, screen.availHeight);
    warned = false;
    return true;
  } catch {
    details = null;
    notify(host, "고객 모니터 자동 배치를 위해 브라우저의 창 관리·화면 배치 권한을 허용해 주세요. 허용 전에는 열린 고객창을 고객 모니터로 옮겨 주세요.");
    return false;
  }
}

/** 새 창을 즉시 크게 표시한 뒤 허용된 경우 보조 모니터에 배치한다. */
export function enlargeCustomerWindow(target: Window) {
  if (target.closed) return;
  try {
    const screen = target.screen as Screen & Partial<CustomerScreen>;
    target.moveTo(screen.availLeft ?? 0, screen.availTop ?? 0);
    target.resizeTo(screen.availWidth || 1280, screen.availHeight || 800);
  } catch { /* 브라우저가 이동·크기 변경을 제한하면 최초 큰 창은 유지한다. */ }
  void positionCustomerWindow(target);
}
