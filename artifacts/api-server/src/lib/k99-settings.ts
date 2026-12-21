import path from "node:path";
import { DEFAULT_MESSAGES } from "@workspace/k99-core/policies";
import { DEFAULT_STORE_INFORMATION } from "@workspace/k99-core/store-information";
import { resolveDiscountPolicy } from "@workspace/k99-core/pricing";
import type { StoreSettings } from "./k99-types";
import { archivePaths, resolveBackupFolderName, resolveIntakeFolderName } from "./k99-paths";

export function settingsDefaults(s: StoreSettings): StoreSettings {
  // 새 할인 안내 항목이 없던 구버전의 미설정 값만 보완한다.
  // 항목이 생긴 뒤 사용자가 빈 값으로 저장한 소개·전화·안내는 다시 채우지 않는다.
  const firstStoreInformation = typeof s.storeDiscountNotice !== "string";
  const policy = resolveDiscountPolicy(s);
  return {
    settingsRevision: 0,
    labelPrinter: "TSC", tagMode: "document", manualTagNextNumber: 1, numberTagNextNumber: 1, captureZoomStep: 0.25,
    xprinter424bTransport: "windows-spooler", xprinter424bAutoFallback: false, xprinter424bDpi: 203, xprinter424bScalePercent: 100, xprinter424bQueueName: "",
    customerMonitorMode: "auto", customerMonitorDisplayId: "", iriunAutoStart: true,
    captureZoomKey: "F6", captureNextKey: "F7", photoRetentionDays: 60,
    bankAccount: "", bankHolder: "",
    backupEnabled: true, backupHours: 24, backupIncludePhotos: false,
    ...s, tagEnabled: s.tagEnabled ?? true,
    discountEnabled: policy.enabled, discountTiers: policy.tiers,
    discountMinTotal: policy.tiers[0]!.minTotal, discountPercent: policy.tiers[0]!.percent,
    phone: firstStoreInformation && !s.phone?.trim() ? DEFAULT_STORE_INFORMATION.phone : s.phone,
    introduction: firstStoreInformation && !s.introduction?.trim() ? DEFAULT_STORE_INFORMATION.introduction : (s.introduction ?? ""),
    storeDiscountNotice: s.storeDiscountNotice ?? DEFAULT_STORE_INFORMATION.storeDiscountNotice,
    intakePhotoPath: s.intakePhotoPath || path.win32.join(s.archiveRoot, resolveIntakeFolderName(s.archiveRoot)),
    comparisonPhotoPath: s.comparisonPhotoPath || archivePaths(s.archiveRoot, "", "comparison"),
    backupPath: s.backupPath || path.win32.join(s.archiveRoot, resolveBackupFolderName(s.archiveRoot)),
    messages: { ...DEFAULT_MESSAGES, ...s.messages },
    videos: { ...s.videos },
  };
}
