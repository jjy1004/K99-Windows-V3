import { Router } from "express";
import { DeleteCatalogItemBody, DeleteCatalogItemResponse, SaveCatalogItemBody, SaveCatalogItemResponse, SaveCustomerProfileBody, SaveCustomerProfileResponse,
  ImportCustomerProfilesBody, ImportCustomerProfilesResponse, RecordMessageHistoryBody, RecordMessageHistoryResponse,
  GetMessageHistoryResponse, QueryFinanceBody, QueryFinanceResponse } from "@workspace/api-zod";
import { financeReport } from "../lib/k99-finance";
import { readState } from "../lib/k99-store";
import { deleteCatalogItem, saveCatalogItem, saveCustomerProfile, importCustomerProfiles, getMessageHistory, recordMessageHistory } from "../lib/k99-management";
import { fail } from "../lib/k99-types";

const router = Router();
router.post("/management/finance/query", (req, res) => {
  const body = QueryFinanceBody.safeParse(req.body);
  if (!body.success) throw fail("집계 기간·검색 조건을 확인하세요.");
  res.setHeader("Cache-Control", "no-store");
  res.json(QueryFinanceResponse.parse(financeReport(readState(), body.data)));
});
function id(value: unknown) {
  if (typeof value !== "string" || !/^[a-zA-Z0-9_-]{1,100}$/.test(value)) throw fail("올바르지 않은 식별자입니다.");
  return value;
}
router.delete("/management/catalog/:id", (req, res) => {
  const body = DeleteCatalogItemBody.safeParse(req.body);
  if (!body.success) throw fail("삭제할 품목의 변경 버전을 확인하세요.");
  res.json(DeleteCatalogItemResponse.parse(deleteCatalogItem(id(req.params.id), body.data.expectedRevision)));
});
router.put("/management/catalog/:id", (req, res) => {
  const body = SaveCatalogItemBody.safeParse(req.body);
  if (!body.success) throw fail("품목 이름·분류·일반/프리미엄 가격을 확인하세요.");
  res.json(SaveCatalogItemResponse.parse(saveCatalogItem(id(req.params.id), body.data)));
});
router.put("/management/customers/:id", (req, res) => {
  const body = SaveCustomerProfileBody.safeParse(req.body);
  if (!body.success) throw fail("고객 기본 정보를 확인하세요.");
  res.json(SaveCustomerProfileResponse.parse(saveCustomerProfile(id(req.params.id), body.data)));
});
router.post("/management/customers/import", (req, res) => {
  const body = ImportCustomerProfilesBody.safeParse(req.body);
  if (!body.success) throw fail("고객 명부 형식 또는 행 수를 확인하세요.");
  res.json(ImportCustomerProfilesResponse.parse(importCustomerProfiles(body.data)));
});
router.get("/management/messages", (_req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.json(GetMessageHistoryResponse.parse(getMessageHistory()));
});
router.post("/management/messages", (req, res) => {
  const body = RecordMessageHistoryBody.safeParse(req.body);
  if (!body.success) throw fail("고객·안내 유형과 작업자 발송 완료 확인을 확인하세요.");
  res.json(RecordMessageHistoryResponse.parse(recordMessageHistory(body.data)));
});
export default router;
