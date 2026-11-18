/** 密钥加解密：邮件授权码与 AI API Key 共用同一把落盘密钥（.mail-secret，不进 git）。 */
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
