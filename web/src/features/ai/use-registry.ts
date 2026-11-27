"use client";

import { useCallback, useEffect, useState } from "react";

/** 服务商（GET /api/ai/model-registry 序列化结果，密钥已解密回传） */
export type Provider = {
  id: number;
  name: string;
  website: string;
  baseUrl: string;
  /** 明文（GET 时解密回传，编辑抽屉直接回填显示） */
  apiKey: string;
  keyMasked: string;
  createdAt: string;
};

/** 模型条目（完整 model id 即其身份） */
export type Entry = {
  id: number;
  model: string;
  providerId: number;
  createdAt: string;
};

/** 表单输入统一样式（服务商抽屉等处的文本框） */
export const INPUT =
  "h-9 w-full rounded-lg border border-border-subtle bg-white px-2.5 text-[13px] text-content-default outline-none transition-colors placeholder:text-neutral-300 focus:border-neutral-400";

const fetchRegistry = () =>
  fetch("/api/ai/model-registry")
    .then((r) => r.json())
    .catch(() => ({ ok: false }));

/**
 * 模型管理 / 模型指派两页共享的注册表加载：一次拉全服务商 + 模型条目 + 功能指派。
 * load 失败静默（保留现有数据）；首次挂载即拉取，结束时置 loading = false。
 */
export function useAiRegistry() {
  const [loading, setLoading] = useState(true);
  const [providers, setProviders] = useState<Provider[]>([]);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [assignment, setAssignment] = useState<Record<string, number | null>>({});

  const applyRegistry = useCallback((res: Awaited<ReturnType<typeof fetchRegistry>>) => {
    if (res.ok) {
      setProviders(res.providers);
      setEntries(res.entries);
      setAssignment(res.assignment);
    }
    setLoading(false);
  }, []);

  const load = useCallback(async () => {
    applyRegistry(await fetchRegistry());
  }, [applyRegistry]);

  useEffect(() => {
    let active = true;
    void fetchRegistry().then((res) => {
      if (active) applyRegistry(res);
    });
    return () => {
      active = false;
    };
  }, [applyRegistry]);

  return { loading, providers, setProviders, entries, assignment, setAssignment, load };
}
