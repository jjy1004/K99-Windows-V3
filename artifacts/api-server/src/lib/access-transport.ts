import type { AccessRpcInput, AccessRpcResult } from "@workspace/api-zod";
import type { AccessCredentials } from "./access-central-store";
export type AccessTransport = (input: AccessRpcInput, credentials: AccessCredentials) => Promise<AccessRpcResult>;
