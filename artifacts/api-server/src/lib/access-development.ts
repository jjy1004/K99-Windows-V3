import { pool } from "@workspace/db";
import { CentralAccess } from "./access-central-service";
import { AccessStore } from "./access-central-store";
import { centralTransport } from "./access-central-rpc";
import { configureAccessRuntime } from "./access-local";

// 개발 화면과 중앙 서버가 같은 공통 계정 저장소를 사용한다. 기존 SQLite는 가져오지 않는다.
export function configureDevelopmentAccess() {
  configureAccessRuntime({ mode: "development", transport: centralTransport(new CentralAccess(new AccessStore(pool))) });
}
