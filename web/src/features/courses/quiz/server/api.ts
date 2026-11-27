import "server-only";

import { NextResponse } from "next/server";

export const fail = (e: unknown, status = 400) =>
  NextResponse.json({ ok: false, error: e instanceof Error ? e.message : typeof e === "string" ? e : "操作失败" }, { status });

export const ok = <T extends object>(data: T) => NextResponse.json({ ok: true, ...data });

export function courseIdOf(url: URL): number | null {
  const n = Number(url.searchParams.get("courseId"));
  return Number.isInteger(n) && n > 0 ? n : null;
}

export async function bodyOf<T>(request: Request): Promise<T | null> {
  return (await request.json().catch(() => null)) as T | null;
}