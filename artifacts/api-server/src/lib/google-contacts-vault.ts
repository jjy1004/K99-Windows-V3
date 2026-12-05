import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

export interface GoogleGrant {
  subject: string;
  refreshToken: string;
  accessToken: string;
  expiresAt: number;
}
export interface ContactAttempt { state: "pending" | "created"; at: number }
export interface GoogleContactsData {
  version: 1;
  clientId: string;
  clientSecret: string;
  grant?: GoogleGrant;
  // Google 계정별·전화번호 해시별 기록. 응답 유실 후 중복 생성을 막는다.
  attempts: Record<string, Record<string, ContactAttempt>>;
}
export interface ContactsVault {
  read(): Promise<GoogleContactsData>;
  write(data: GoogleContactsData): Promise<void>;
}
export const emptyContactsData = (): GoogleContactsData =>
  ({ version: 1, clientId: "", clientSecret: "", attempts: {} });

/** 비밀은 인수·환경변수·로그로 보내지 않고 표준입력으로만 Windows DPAPI에 전달한다. */
async function protect(value: string, decrypt: boolean) {
  if (process.platform !== "win32") throw new Error("Windows 사용자 암호화 보관은 Windows에서만 사용할 수 있습니다.");
  const script = [
    "$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.Security;",
    "$b=[Convert]::FromBase64String([Console]::In.ReadToEnd());",
    `$r=[Security.Cryptography.ProtectedData]::${decrypt ? "Unprotect" : "Protect"}($b,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser);`,
    "[Console]::Out.Write([Convert]::ToBase64String($r));",
  ].join("");
  const executable = path.join(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  const result = await new Promise<string>((resolve, reject) => {
    const child = execFile(executable, ["-NoLogo", "-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(script, "utf16le").toString("base64")],
      { windowsHide: true, timeout: 20000, maxBuffer: 48 * 1024 * 1024 },
      (error, stdout) => error ? reject(new Error("Google 연결 정보의 Windows 사용자 암호화 처리에 실패했습니다.")) : resolve(stdout.trim()));
    child.stdin?.on("error", () => {});
    child.stdin?.end(value);
  });
  if (!result || !/^[A-Za-z0-9+/=]+$/.test(result)) throw new Error("Google 연결 정보 암호화 결과를 확인할 수 없습니다.");
  return result;
}

/** 업무 SQLite·사진·일반 설정·백업과 분리하며 다른 Windows 사용자에게 복호화되지 않는다. */
export class WindowsContactsVault implements ContactsVault {
  private readonly directory: string;
  private readonly file: string;
  private key?: Buffer;
  private wrappedKey = "";
  constructor(private readonly profileRoot: string) {
    this.directory = path.join(profileRoot, "google-contacts");
    this.file = path.join(this.directory, "connection.dpapi");
  }
  private check() {
    for (const target of [this.profileRoot, this.directory, this.file])
      if (fs.existsSync(target) && fs.lstatSync(target).isSymbolicLink())
        throw new Error("Google 연결 정보에는 연결 파일·폴더를 사용할 수 없습니다.");
  }
  async read() {
    this.check();
    if (!fs.existsSync(this.file)) return emptyContactsData();
    if (fs.statSync(this.file).size > 24 * 1024 * 1024) throw new Error("Google 연결 정보 파일 크기를 확인해 주세요.");
    try {
      const envelope = JSON.parse(fs.readFileSync(this.file, "utf8")) as { version: number; key: string; iv: string; tag: string; content: string };
      if (envelope.version !== 1 || ![envelope.key, envelope.iv, envelope.tag, envelope.content]
        .every(value => typeof value === "string" && /^[A-Za-z0-9+/=]+$/.test(value))) throw new Error();
      if (!this.key || this.wrappedKey !== envelope.key) {
        this.key = Buffer.from(await protect(envelope.key, true), "base64");
        this.wrappedKey = envelope.key;
      }
      const decipher = createDecipheriv("aes-256-gcm", this.key, Buffer.from(envelope.iv, "base64"));
      decipher.setAAD(Buffer.from("K99-Google-Contacts-v1"));
      decipher.setAuthTag(Buffer.from(envelope.tag, "base64"));
      const data = JSON.parse(Buffer.concat([decipher.update(Buffer.from(envelope.content, "base64")), decipher.final()]).toString("utf8")) as GoogleContactsData;
      if (data.version !== 1 || typeof data.clientId !== "string" || typeof data.clientSecret !== "string"
        || !data.attempts || typeof data.attempts !== "object"
        || (data.grant && (!data.grant.subject || !data.grant.refreshToken || !data.grant.accessToken || !Number.isFinite(data.grant.expiresAt))))
        throw new Error();
      return data;
    } catch {
      throw new Error("Google 연결 정보를 읽지 못했습니다. 기존 파일은 보존됩니다. 같은 Windows 사용자로 실행해 주세요.");
    }
  }
  async write(data: GoogleContactsData) {
    this.check();
    // DPAPI는 암호화 키만 감싼다. 매 연락처 기록마다 PowerShell을 실행하지 않는다.
    if (!this.key) {
      this.key = randomBytes(32);
      try { this.wrappedKey = await protect(this.key.toString("base64"), false); }
      catch (error) { this.key = undefined; throw error; }
    }
    const iv = randomBytes(12), cipher = createCipheriv("aes-256-gcm", this.key, iv);
    cipher.setAAD(Buffer.from("K99-Google-Contacts-v1"));
    const content = Buffer.concat([cipher.update(JSON.stringify(data), "utf8"), cipher.final()]).toString("base64");
    const encrypted = JSON.stringify({ version: 1, key: this.wrappedKey, iv: iv.toString("base64"), tag: cipher.getAuthTag().toString("base64"), content });
    fs.mkdirSync(this.directory, { recursive: true, mode: 0o700 });
    this.check();
    const temporary = `${this.file}.${randomBytes(12).toString("hex")}.tmp`;
    try {
      const descriptor = fs.openSync(temporary, "wx", 0o600);
      try { fs.writeFileSync(descriptor, encrypted); fs.fsyncSync(descriptor); }
      finally { fs.closeSync(descriptor); }
      fs.renameSync(temporary, this.file);
    } finally { fs.rmSync(temporary, { force: true }); }
  }
}
