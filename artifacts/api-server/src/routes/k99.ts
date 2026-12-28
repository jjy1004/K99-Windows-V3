import { Router, type IRouter } from "express";
import path from "node:path";
import managementRouter from "./k99-management";
import {
  CreateCustomerBody, CreateOrderBody, UpdateOrderBody, AdjustVoucherBody, RestoreDeliveryBody, RestoreDeliveryResponse, PrepareManualTagsResponse,
  SaveSettingsBody, SaveCaptureBody, CreateMobileSessionBody, InspectDatabaseBody,
  GetWorkspaceResponse, CreateCustomerResponse, CreateOrderResponse, UpdateOrderResponse,
  AdjustVoucherResponse, SaveSettingsResponse, SaveCaptureResponse, CreateMobileSessionResponse,
  InspectDatabaseResponse,
  UpdateCustomerBody, UpdateCustomerResponse,
  GetCaptureStorageResponse,
  GetVoucherCertificateResponse,
  GetPendingAutoTagsResponse, GetOrderAutoTagsResponse, ClaimAutoTagResponse,
  EnsureIriunWebcamResponse,
  GetIriunWebcamStatusResponse, GetIriunWebcamProcessResponse,
  GetPhotoLibraryResponse, SavePhotoAnnotationsBody, SavePhotoAnnotationsResponse,
  QuarantinePhotoBody, QuarantinePhotoResponse, GetBackupStatusResponse, CreateBackupResponse, VerifyBackupResponse,
  PrepareLocalMessageBody, PrepareLocalMessageResponse, OpenLocalKakaoResponse, OpenOrderPhotoFolderResponse,
  PrintSilentAutoTagBody, PrintSilentAutoTagResponse, PrintSilentItemTagBody, PrintSilentItemTagResponse, ReprintSilentItemTagBody, ReprintSilentItemTagResponse,
  TestXprinter424bRawPrintBody, TestXprinter424bRawPrintResponse,
  GetCaptureCompletionResponse, CompleteCaptureIntakeBody, CompleteCaptureIntakeResponse,
  ExportLocalContactsVcfResponse,
  OpenLocalContactsVcfFolderBody, OpenLocalContactsVcfFolderResponse,
  AssignStorageZonesBody, AssignStorageZonesResponse, AssignStorageLocationBody, AssignStorageLocationResponse,
} from "@workspace/api-zod";
import { workspace, createCustomer, updateCustomer, createOrder, updateOrder, assignStorageZones, assignStorageLocation, restoreDelivery, adjustVoucher, saveSettings, voucherCertificate } from "../lib/k99-store";
import { saveCapture, getPhoto } from "../lib/k99-photos";
import { inspectDatabase } from "../lib/k99-compatibility";
import { createMobileSession, authorizeMobileSession, mobilePage } from "../lib/k99-mobile";
import { mobileSessionAuthorization } from "../lib/access-local";
import { fail } from "../lib/k99-types";
import { readState, dataRoot } from "../lib/k99-store";
import { exportContactVcf, openContactVcfFolder } from "../lib/k99-contact-vcf";
import { startLocalUpdate, localUpdateProgress } from "../lib/k99-local-update";
import { StartLocalUpdateResponse, GetLocalUpdateProgressResponse } from "@workspace/api-zod";
import { captureStorageStatus } from "../lib/k99-capture-storage";
import { pendingAutoTags, orderAutoTags, claimAutoTag, releaseAutoTag, getAutoTagFile, prepareManualTags } from "../lib/k99-tags";
import { ensureIriun, getLastIriunStatus } from "../lib/k99-iriun";
import { isIriunProcessRunning } from "../lib/k99-iriun-process";
import { photoLibrary, annotatePhoto, quarantinePhoto } from "../lib/k99-photo-library";
import { backupStatus, createBackup, verifyBackup } from "../lib/k99-backups";
import { assertDesktopCaller, prepareMessage, openKakao, openPhotoFolder, discoverKakaoPath } from "../lib/k99-desktop";
import { printAutoTagSilently } from "../lib/k99-tag-silent";
import { printItemTagSilently } from "../lib/k99-item-tag-silent";
import { reprintItemTag } from "../lib/k99-tag-reissue";
import { test424bRawPrint } from "../lib/k99-xprinter-424b-raw";
import { ensureWindowsKoreanIme } from "../lib/k99-ime";
import { getCaptureCompletion, completeCaptureIntake } from "../lib/k99-capture-completion";

const router: IRouter = Router();
router.use(managementRouter);
const idParam = (value: unknown) => {
  if (typeof value !== "string" || !/^[a-zA-Z0-9_-]{1,100}$/.test(value)) throw fail("올바르지 않은 식별자입니다.");
  return value;
};
router.post("/orders/storage-zones", (req, res) => {
  const body = AssignStorageZonesBody.safeParse(req.body);
  if (!body.success) throw fail("보관 구역(A·B·C·D)과 스캔된 의류 목록을 확인해 주세요.");
  res.json(AssignStorageZonesResponse.parse(assignStorageZones(body.data.zone, body.data.items)));
});
router.post("/orders/storage-location", (req, res) => {
  const body = AssignStorageLocationBody.safeParse(req.body);
  if (!body.success) throw fail("보관 위치(20자 이내)와 의류 목록을 확인해 주세요.");
  res.json(AssignStorageLocationResponse.parse(assignStorageLocation(body.data.location, body.data.items)));
});
router.post("/orders/:id/manual-tags", (req, res) => {
  res.json(PrepareManualTagsResponse.parse(prepareManualTags(idParam(req.params.id))));
});

router.get("/workspace", async (_req, res) => {
  res.setHeader("Cache-Control", "no-store");
  await discoverKakaoPath();
  res.json(GetWorkspaceResponse.parse(workspace()));
});
router.post("/orders/:id/delivery-restore", (req, res) => {
  const body = RestoreDeliveryBody.safeParse(req.body);
  if (!body.success) throw fail("복구할 출고 시각을 확인해 주세요.");
  res.json(RestoreDeliveryResponse.parse(restoreDelivery(idParam(req.params.id), body.data.expectedDeliveredAt, body.data.expectedEventId)));
});
router.use(["/local", "/orders/:id/photo-folder"], (req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  if (process.platform === "win32") assertDesktopCaller(req.socket.remoteAddress ?? "", req.headers.origin, req.headers.host ?? "", req.headers["sec-fetch-site"] as string | undefined);
  next();
});
router.post("/local/messages/prepare", async (req, res): Promise<void> => {
  const body = PrepareLocalMessageBody.safeParse(req.body);
  if (!body.success) throw fail("고객 전화번호·메시지·문서 이미지를 확인해 주세요.");
  res.json(PrepareLocalMessageResponse.parse(await prepareMessage(body.data)));
});
router.post("/local/kakao/open", async (_req, res): Promise<void> => {
  res.json(OpenLocalKakaoResponse.parse(await openKakao()));
});
router.post("/local/ime/korean", async (_req, res): Promise<void> => {
  res.json(await ensureWindowsKoreanIme());
});
router.post("/local/update/start", (_req, res): void => {
  res.json(StartLocalUpdateResponse.parse(startLocalUpdate()));
});
router.get("/local/update/progress", (_req, res): void => {
  res.json(GetLocalUpdateProgressResponse.parse(localUpdateProgress()));
});
router.post("/local/contacts/export-vcf", async (_req, res): Promise<void> => {
  res.json(ExportLocalContactsVcfResponse.parse(await exportContactVcf(path.join(dataRoot, "preview.sqlite"))));
});
router.post("/local/contacts/open-vcf-folder", async (req, res): Promise<void> => {
  const body = OpenLocalContactsVcfFolderBody.safeParse(req.body ?? {});
  if (!body.success) throw fail("연락처 파일 정보를 확인해 주세요.");
  res.json(OpenLocalContactsVcfFolderResponse.parse(await openContactVcfFolder({ filename: body.data.filename })));
});
router.post("/local/auto-tags/:id/print", async (req, res): Promise<void> => {
  const body = PrintSilentAutoTagBody.safeParse(req.body);
  if (!body.success) throw fail("30mm 태그 이미지와 무인 출력 요청을 확인해 주세요.");
  res.json(PrintSilentAutoTagResponse.parse(await printAutoTagSilently(idParam(req.params.id), body.data)));
});
router.post("/local/orders/:id/items/:itemId/print-tag", async (req, res): Promise<void> => {
  const body = PrintSilentItemTagBody.safeParse(req.body);
  if (!body.success) throw fail("선택 품목 1장의 태그 이미지와 무인 출력 요청을 확인해 주세요.");
  res.json(PrintSilentItemTagResponse.parse(await printItemTagSilently(idParam(req.params.id), idParam(req.params.itemId), body.data)));
});
router.post("/local/orders/:id/items/:itemId/reprint-tag", async (req, res): Promise<void> => {
  const body = ReprintSilentItemTagBody.safeParse(req.body);
  if (!body.success) throw fail("다시 출력할 태그 1장의 요청을 확인해 주세요.");
  res.json(ReprintSilentItemTagResponse.parse(await reprintItemTag(idParam(req.params.id), idParam(req.params.itemId), body.data)));
});
router.post("/local/printers/424b/test-raw", async (req, res): Promise<void> => {
  const body = TestXprinter424bRawPrintBody.safeParse(req.body ?? {});
  if (!body.success) throw fail("424B 직접 전송 테스트 설정(DPI·배율·매수)을 확인해 주세요.");
  res.json(TestXprinter424bRawPrintResponse.parse(await test424bRawPrint(body.data, readState().settings)));
});
router.post("/orders/:id/photo-folder", async (req, res): Promise<void> => {
  res.json(OpenOrderPhotoFolderResponse.parse(await openPhotoFolder(idParam(req.params.id))));
});
router.get("/photo-library", (_req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.json(GetPhotoLibraryResponse.parse(photoLibrary()));
});
router.put("/photos/:id/annotations", (req, res) => {
  const body = SavePhotoAnnotationsBody.safeParse(req.body);
  if (!body.success) throw fail("도형 좌표·색상·글자 크기를 확인해 주세요.");
  res.json(SavePhotoAnnotationsResponse.parse(annotatePhoto(idParam(req.params.id), body.data.annotations)));
});
router.post("/photos/:id/quarantine", (req, res) => {
  const body = QuarantinePhotoBody.safeParse(req.body);
  if (!body.success) throw fail("격리·복원 요청을 확인해 주세요.");
  res.json(QuarantinePhotoResponse.parse(quarantinePhoto(idParam(req.params.id), body.data.restore)));
});
router.get("/backups", (_req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.json(GetBackupStatusResponse.parse(backupStatus()));
});
router.post("/backups", async (_req, res, next) => {
  try { res.json(CreateBackupResponse.parse(await createBackup())); } catch (e) { next(e); }
});
router.post("/backups/:id/verify", (req, res) => {
  res.json(VerifyBackupResponse.parse(verifyBackup(idParam(req.params.id))));
});
router.get("/camera/iriun/status", (_req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const autoStart = readState().settings.iriunAutoStart !== false;
  res.json(GetIriunWebcamStatusResponse.parse(getLastIriunStatus(autoStart)));
});
router.get("/camera/iriun/process", async (_req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.json(GetIriunWebcamProcessResponse.parse({ running: await isIriunProcessRunning() }));
});
router.post("/camera/iriun/ensure", async (_req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const autoStart = readState().settings.iriunAutoStart !== false;
  res.json(EnsureIriunWebcamResponse.parse({ ...(await ensureIriun()), autoStartEnabled: autoStart }));
});
router.get("/capture-storage", (_req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const s = readState().settings;
  res.json(GetCaptureStorageResponse.parse(captureStorageStatus(s.archiveRoot, undefined, undefined, s)));
});
router.post("/customers", (req, res) => {
  const parsed = CreateCustomerBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: "고객명과 전화번호를 확인해 주세요." }); return; }
  res.status(201).json(CreateCustomerResponse.parse(createCustomer(parsed.data)));
});
router.post("/orders", (req, res) => {
  const parsed = CreateOrderBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: "고객, 품목 수량·금액과 결제 구분을 확인해 주세요." }); return; }
  res.status(201).json(CreateOrderResponse.parse(createOrder(parsed.data)));
});
router.patch("/customers/:id", (req, res) => {
  const parsed = UpdateCustomerBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: "주소와 특이사항 길이를 확인해 주세요." }); return; }
  res.json(UpdateCustomerResponse.parse(updateCustomer(idParam(req.params.id), parsed.data)));
});
router.get("/orders/:id/capture-completion", (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.json(GetCaptureCompletionResponse.parse(getCaptureCompletion(idParam(req.params.id))));
});
router.post("/orders/:id/capture-completion", (req, res) => {
  const parsed = CompleteCaptureIntakeBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: "접수 완료 요청과 현재 품목 확인값을 다시 확인해 주세요." }); return; }
  res.json(CompleteCaptureIntakeResponse.parse(completeCaptureIntake(idParam(req.params.id), parsed.data)));
});
router.patch("/orders/:id", (req, res) => {
  const parsed = UpdateOrderBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: "변경할 품목이나 상태를 확인해 주세요." }); return; }
  res.json(UpdateOrderResponse.parse(updateOrder(idParam(req.params.id), parsed.data)));
});
router.post("/customers/:id/voucher", (req, res) => {
  const parsed = AdjustVoucherBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: "충전·차감 금액과 사유를 확인해 주세요." }); return; }
  res.json(AdjustVoucherResponse.parse(adjustVoucher(idParam(req.params.id), parsed.data.amount, parsed.data.reason, parsed.data.requestId)));
});
router.get("/customers/:id/voucher-certificate", (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.json(GetVoucherCertificateResponse.parse(voucherCertificate(idParam(req.params.id))));
});
router.get("/auto-tags/pending", (_req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.json(GetPendingAutoTagsResponse.parse(pendingAutoTags()));
});
router.get("/orders/:id/tags", (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.json(GetOrderAutoTagsResponse.parse(orderAutoTags(idParam(req.params.id))));
});
router.post("/auto-tags/:id/claim", (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.json(ClaimAutoTagResponse.parse(claimAutoTag(idParam(req.params.id))));
});
router.post("/auto-tags/:id/release", (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.json(releaseAutoTag(idParam(req.params.id)));
});
router.get("/auto-tags/:id/document", (req, res) => {
  const file = getAutoTagFile(idParam(req.params.id));
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.download(file.path, file.filename);
});
router.put("/settings", (req, res) => {
  const parsed = SaveSettingsBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: "매장명, 경로와 설정값을 확인해 주세요." }); return; }
  res.json(SaveSettingsResponse.parse(saveSettings(parsed.data)));
});
router.post("/orders/:id/capture", (req, res) => {
  const parsed = SaveCaptureBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: "품목, 사진, 소재와 색상을 확인해 주세요." }); return; }
  res.status(201).json(SaveCaptureResponse.parse(saveCapture(idParam(req.params.id), parsed.data)));
});
router.post("/orders/:id/mobile-session", (req, res) => {
  const parsed = CreateMobileSessionBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: "품목, 소재와 색상을 먼저 선택해 주세요." }); return; }
  res.status(201).json(CreateMobileSessionResponse.parse(createMobileSession(idParam(req.params.id), parsed.data, mobileSessionAuthorization(req))));
});
router.post("/compatibility/inspect", (req, res) => {
  const parsed = InspectDatabaseBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: "32MB 이하 SQLite 사본을 선택해 주세요." }); return; }
  res.json(InspectDatabaseResponse.parse(inspectDatabase(parsed.data.filename, parsed.data.base64)));
});
router.get("/photos/:id", (req, res) => {
  const file = getPhoto(idParam(req.params.id));
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.type(file.mime).sendFile(file.path);
});
router.get("/mobile/:token", async (req, res) => {
  const token = idParam(req.params.token);
  await authorizeMobileSession(token);
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.type("html").send(mobilePage(token));
});
router.post("/mobile/:token/capture", async (req, res) => {
  const session = await authorizeMobileSession(idParam(req.params.token));
  const parsed = SaveCaptureBody.safeParse({
    itemId: session.itemId, material: session.material, color: session.color, dataUrl: req.body?.dataUrl,
    kind: session.kind ?? "intake",
  });
  if (!parsed.success) { res.status(400).json({ error: "올바른 촬영 사진이 필요합니다." }); return; }
  res.status(201).json(SaveCaptureResponse.parse(saveCapture(session.orderId, parsed.data)));
});

export default router;
