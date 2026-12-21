import { Router, type IRouter } from "express";
import healthRouter from "./health";
import k99Router from "./k99";
import comparisonsRouter from "./comparisons";
import monitorVideosRouter from "./k99-monitor-videos";
import diaryRouter from "./k99-diary";
import googleContactsRouter from "./google-contacts";
import customerWindowRouter from "./k99-customer-window";
import mobileQrDoctorRouter from "./mobile-qr-doctor";
import { createSetupWizardRouter } from "../setup-wizard";

const router: IRouter = Router();

router.use(healthRouter);
router.use(k99Router);
router.use(comparisonsRouter);
router.use(monitorVideosRouter);
router.use(diaryRouter);
router.use(googleContactsRouter);
router.use(customerWindowRouter);
router.use(mobileQrDoctorRouter);
router.use("/setup-wizard", createSetupWizardRouter());

export default router;
