import { Router } from "express";
import { CreateLaundryDiaryBody, CreateLaundryDiaryResponse, ListLaundryDiaryQueryParams, ListLaundryDiaryResponse, GetLaundryDiaryParams, GetLaundryDiaryResponse, ExportLaundryDiaryEducationQueryParams, ExportLaundryDiaryEducationResponse } from "@workspace/api-zod";
import { laundryDiary } from "../lib/k99-diary";
import { PrepareLaundryDiaryAiImportParams, PrepareLaundryDiaryAiImportResponse, GetLaundryDiaryAiImportFileParams, GetLaundryDiaryAiImportFileResponse } from "@workspace/api-zod";
import { prepareDiaryAiImport, readDiaryAiImport } from "../lib/k99-diary-ai-import";
import { fail } from "../lib/k99-types";
const router = Router();
router.use("/diary", (_req, res, next) => { res.setHeader("Cache-Control", "no-store"); next(); });
router.get("/diary", (req, res) => {
  const parsed = ListLaundryDiaryQueryParams.safeParse(req.query);
  if (!parsed.success) throw fail("일기 검색어와 검색 구분을 확인해 주세요.");
  res.json(ListLaundryDiaryResponse.parse(laundryDiary().list(parsed.data)));
});
router.post("/diary", (req, res) => {
  const parsed = CreateLaundryDiaryBody.safeParse(req.body);
  if (!parsed.success) throw fail("날짜·제목·본문과 서로 다른 키워드 3개 이상을 입력해 주세요.");
  res.status(201).json(CreateLaundryDiaryResponse.parse(laundryDiary().save(parsed.data)));
});
router.get("/diary/education", (req, res) => {
  const parsed = ExportLaundryDiaryEducationQueryParams.safeParse(req.query);
  if (!parsed.success) throw fail("교육 자료 검색 조건을 확인해 주세요.");
  res.json(ExportLaundryDiaryEducationResponse.parse(laundryDiary().education(parsed.data)));
});
router.get("/diary/:id", (req, res) => {
  const parsed = GetLaundryDiaryParams.safeParse(req.params);
  if (!parsed.success) throw fail("일기 번호가 올바르지 않습니다.");
  res.json(GetLaundryDiaryResponse.parse(laundryDiary().get(parsed.data.id)));
});
router.post("/diary/:id/ai-import", (req, res) => {
  const parsed = PrepareLaundryDiaryAiImportParams.safeParse(req.params);
  if (!parsed.success) throw fail("일기 번호가 올바르지 않습니다.");
  res.json(PrepareLaundryDiaryAiImportResponse.parse(prepareDiaryAiImport(laundryDiary(), parsed.data.id)));
});
router.get("/diary/:id/ai-import/file", (req, res) => {
  const parsed = GetLaundryDiaryAiImportFileParams.safeParse(req.params);
  if (!parsed.success) throw fail("일기 번호가 올바르지 않습니다.");
  const file = readDiaryAiImport(laundryDiary(), parsed.data.id);
  res.attachment(file.filename).json(GetLaundryDiaryAiImportFileResponse.parse(file.entries));
});
export default router;
