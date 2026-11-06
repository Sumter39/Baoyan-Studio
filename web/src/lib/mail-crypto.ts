import { createCipheriv, createDecipheriv, randomBytes } from "crypto";
import { existsSync, readFileSync, writeFileSync } from "fs";

import { dataProfile } from "@/lib/data-profile";

const SECRET_FILE = dataProfile.secretFile;

/** 授权码加密密钥：首次调用时生成并落盘（不进 git） */
function secretKey(): Buffer {
  if (!existsSync(SECRET_FILE)) {
    writeFileSync(SECRET_FILE, randomBytes(32).toString("hex"));
  }
  return Buffer.from(readFileSync(SECRET_FILE, "utf8").trim(), "hex");
}

export function encryptSecret(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", secretKey(), iv);
  const enc = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return [iv.toString("base64"), enc.toString("base64"), cipher.getAuthTag().toString("base64")].join(".");
}

export function decryptSecret(payload: string): string {
  // 未填写授权码 / 密文损坏（换了密钥文件）时返回空串，交给调用方提示重新授权，
  // 不要抛异常把整个页面渲染打断
  if (!payload) return "";
  const parts = payload.split(".");
  if (parts.length !== 3) return "";
  const [iv, enc, tag] = parts;
  try {
    const decipher = createDecipheriv("aes-256-gcm", secretKey(), Buffer.from(iv, "base64"));
    decipher.setAuthTag(Buffer.from(tag, "base64"));
    return Buffer.concat([decipher.update(Buffer.from(enc, "base64")), decipher.final()]).toString("utf8");
  } catch {
    return "";
  }
}

/** 按邮箱域名推导 IMAP 配置；未识别的域名让用户手填 */
export function imapConfigFor(email: string): { host: string; port: number } | null {
  const domain = email.split("@")[1]?.toLowerCase() ?? "";
  const map: Record<string, string> = {
    "qq.com": "imap.qq.com",
    "foxmail.com": "imap.qq.com",
    "163.com": "imap.163.com",
    "126.com": "imap.126.com",
    "yeah.net": "imap.yeah.net",
    "gmail.com": "imap.gmail.com",
    "outlook.com": "outlook.office365.com",
    "hotmail.com": "outlook.office365.com",
  };
  const host = map[domain] ?? (domain ? `imap.${domain}` : "");
  return host ? { host, port: 993 } : null;
}
