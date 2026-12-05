import type { IncomingMessage, ServerResponse } from "node:http";
export const HELP_DIRECTORY_NAME: string;
export function isHelpPng(name: unknown): boolean;
export function collectHelpZipEntries(root: string): Record<string, Uint8Array>;
export function createHelpImageMiddleware(options: {
  root: string;
  externalRoot?: string;
  mode?: "project" | "bundled";
  basePath?: string;
}): (req: IncomingMessage, res: ServerResponse, next: () => void) => void;
