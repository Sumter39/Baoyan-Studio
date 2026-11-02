import { NextResponse } from "next/server";
import { decryptSecret, encryptSecret } from "@/lib/mail-crypto";
import { maskKey } from "@/lib/ai";
import { prisma } from "@/lib/prisma";
import { AI_FEATURE_LABELS } from "@/lib/ai-features";

const nextSort = async (table: "aiProvider" | "aiModel") => {
  const last =
    table === "aiProvider"
      ? await prisma.aiProvider.findFirst({ orderBy: [{ sortOrder: "desc" }, { id: "desc" }] })
      : await prisma.aiModel.findFirst({ orderBy: [{ sortOrder: "desc" }, { id: "desc" }] });
  return (last?.sortOrder ?? 0) + 1;
};

const serializeProvider = (p: {
  id: number;
  name: string;
  website: string;
  baseUrl: string;
  apiKey: string;
  createdAt: Date;
}) => ({
  id: p.id,
  name: p.name,
  website: p.website,
  baseUrl: p.baseUrl,
  /** 明文回传给编辑抽屉回填（用户要求框里直接显示 Key） */
  apiKey: p.apiKey ? decryptSecret(p.apiKey) : "",
  keyMasked: p.apiKey ? maskKey(decryptSecret(p.apiKey)) : "",
  createdAt: p.createdAt.toISOString(),
});

/** 模型管理页 + 模型指派页一次拉全：服务商分组 + 模型条目 + 功能指派，均按拖动排序 */
export async function GET() {
  const [providers, entries, settings] = await Promise.all([
    prisma.aiProvider.findMany({ orderBy: [{ sortOrder: "asc" }, { id: "asc" }] }),
    prisma.aiModel.findMany({ orderBy: [{ sortOrder: "asc" }, { id: "asc" }] }),
    prisma.aiSetting.findMany({ where: { key: { startsWith: "feature:" } } }),
  ]);
  const assignment: Record<string, number | null> = {};
  for (const s of settings) {
    const feature = s.key.slice("feature:".length);
    assignment[feature] = s.value ? Number(s.value) : null;
  }
  return NextResponse.json({
    ok: true,
    providers: providers.map(serializeProvider),
    entries: entries.map((e) => ({
      id: e.id,
      model: e.model,
      providerId: e.providerId,
      createdAt: e.createdAt.toISOString(),
    })),
    assignment,
  });
}

/** 新增：{ provider: true, ... } 建服务商 / { model, providerId } 挂模型（同服务商内不允许重复） */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as {
    provider?: boolean;
    name?: string;
    website?: string;
    baseUrl?: string;
    apiKey?: string;
    model?: string;
    providerId?: number;
  } | null;

  // —— 建服务商 ——
  if (body?.provider) {
    const name = (body.name ?? "").trim();
    if (!name) {
      return NextResponse.json({ ok: false, error: "要填服务商名称" }, { status: 400 });
    }
    if (await prisma.aiProvider.findFirst({ where: { name } })) {
      return NextResponse.json({ ok: false, error: `服务商「${name}」已存在` }, { status: 400 });
    }
    const baseUrl = (body.baseUrl ?? "").trim();
    if (!baseUrl) {
      return NextResponse.json({ ok: false, error: "要填 API 请求地址" }, { status: 400 });
    }
    if (!/^https?:\/\//.test(baseUrl)) {
      return NextResponse.json({ ok: false, error: "API 请求地址要以 http(s):// 开头" }, { status: 400 });
    }
    const website = (body.website ?? "").trim();
    if (website && !/^https?:\/\//.test(website)) {
      return NextResponse.json({ ok: false, error: "官网链接要以 http(s):// 开头" }, { status: 400 });
    }
    const apiKey = (body.apiKey ?? "").trim();
    if (!apiKey) {
      return NextResponse.json({ ok: false, error: "要填 API Key" }, { status: 400 });
    }
    const provider = await prisma.aiProvider.create({
      data: {
        name,
        website,
        baseUrl,
        apiKey: encryptSecret(apiKey),
        sortOrder: await nextSort("aiProvider"),
      },
    });
    return NextResponse.json({ ok: true, provider: serializeProvider(provider) });
  }

  // —— 挂模型（同服务商内不允许重复） ——
  const model = (body?.model ?? "").trim();
  if (!model) {
    return NextResponse.json({ ok: false, error: "要选一个模型" }, { status: 400 });
  }
  const providerId = Number(body?.providerId);
  if (!Number.isInteger(providerId) || providerId <= 0) {
    return NextResponse.json({ ok: false, error: "要选所属服务商" }, { status: 400 });
  }
  if (!(await prisma.aiProvider.findUnique({ where: { id: providerId } }))) {
    return NextResponse.json({ ok: false, error: "服务商不存在" }, { status: 404 });
  }
  if (await prisma.aiModel.findFirst({ where: { providerId, model } })) {
    return NextResponse.json({ ok: false, error: "该服务商已添加过这个模型" }, { status: 400 });
  }
  const entry = await prisma.aiModel.create({
    data: { model, providerId, sortOrder: await nextSort("aiModel") },
  });
  return NextResponse.json({ ok: true, entry });
}

/** 编辑服务商（抽屉自动保存才调）：{ providerId, name?, website?, baseUrl?, apiKey? } */
export async function PATCH(req: Request) {
  const body = (await req.json().catch(() => null)) as {
    providerId?: number;
    name?: string;
    website?: string;
    baseUrl?: string;
    apiKey?: string;
  } | null;
  const pid = Number(body?.providerId);
  if (!Number.isInteger(pid)) {
    return NextResponse.json({ ok: false, error: "bad id" }, { status: 400 });
  }
  const existing = await prisma.aiProvider.findUnique({ where: { id: pid } });
  if (!existing) {
    return NextResponse.json({ ok: false, error: "服务商不存在" }, { status: 404 });
  }
  const name = (body?.name ?? existing.name).trim();
  if (!name) {
    return NextResponse.json({ ok: false, error: "要填服务商名称" }, { status: 400 });
  }
  const clash = await prisma.aiProvider.findFirst({ where: { name, id: { not: pid } } });
  if (clash) {
    return NextResponse.json({ ok: false, error: `服务商「${name}」已存在` }, { status: 400 });
  }
  const website = (body?.website ?? existing.website).trim();
  if (website && !/^https?:\/\//.test(website)) {
    return NextResponse.json({ ok: false, error: "官网链接要以 http(s):// 开头" }, { status: 400 });
  }
  const baseUrl = (body?.baseUrl ?? existing.baseUrl).trim();
  if (!baseUrl) {
    return NextResponse.json({ ok: false, error: "要填 API 请求地址" }, { status: 400 });
  }
  if (!/^https?:\/\//.test(baseUrl)) {
    return NextResponse.json({ ok: false, error: "API 请求地址要以 http(s):// 开头" }, { status: 400 });
  }
  const apiKeyIn = (body?.apiKey ?? "").trim();
  const provider = await prisma.aiProvider.update({
    where: { id: pid },
    data: {
      name,
      website,
      baseUrl,
      apiKey: apiKeyIn ? encryptSecret(apiKeyIn) : existing.apiKey,
    },
  });
  return NextResponse.json({ ok: true, provider: serializeProvider(provider) });
}

/** 删除：?providerId= 删服务商（其模型一并删除、相关指派清空）| ?id= 删单条模型（指派清空） */
export async function DELETE(req: Request) {
  const params = new URL(req.url).searchParams;
  const providerId = Number(params.get("providerId"));
  if (Number.isInteger(providerId) && providerId > 0) {
    const entries = await prisma.aiModel.findMany({ where: { providerId }, select: { id: true } });
    const ids = entries.map((e) => e.id);
    await prisma.$transaction([
      prisma.aiSetting.deleteMany({
        where: { key: { startsWith: "feature:" }, value: { in: ids.map(String) } },
      }),
      prisma.aiProvider.deleteMany({ where: { id: providerId } }),
    ]);
    return NextResponse.json({ ok: true, removedModels: ids.length });
  }
  const id = Number(params.get("id"));
  if (!Number.isInteger(id)) {
    return NextResponse.json({ ok: false, error: "bad id" }, { status: 400 });
  }
  const settings = await prisma.aiSetting.findMany({
    where: { key: { startsWith: "feature:" }, value: String(id) },
  });
  await prisma.$transaction([
    prisma.aiSetting.deleteMany({ where: { key: { in: settings.map((s) => s.key) } } }),
    prisma.aiModel.deleteMany({ where: { id } }),
  ]);
  return NextResponse.json({ ok: true, unassigned: settings.map((s) => s.key.slice("feature:".length)) });
}

/** 功能指派：PUT { feature, id }（id 为 null = 取消指派） */
export async function PUT(req: Request) {
  const body = (await req.json().catch(() => null)) as {
    feature?: string;
    id?: number | null;
  } | null;
  const feature = body?.feature ?? "";
  if (!(feature in AI_FEATURE_LABELS)) {
    return NextResponse.json({ ok: false, error: "未知功能" }, { status: 400 });
  }
  const id = body?.id ?? null;
  if (id !== null) {
    const entry = await prisma.aiModel.findUnique({ where: { id: Number(id) } });
    if (!entry) {
      return NextResponse.json({ ok: false, error: "模型不存在" }, { status: 404 });
    }
  }
  const key = `feature:${feature}`;
  if (id === null) {
    await prisma.aiSetting.deleteMany({ where: { key } });
  } else {
    await prisma.aiSetting.upsert({
      where: { key },
      update: { value: String(id) },
      create: { key, value: String(id) },
    });
  }
  return NextResponse.json({ ok: true });
}
