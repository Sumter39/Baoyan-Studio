"use client";

import { useEffect } from "react";

import { pullSettings } from "@/lib/synced-storage";

/** 应用启动拉一次服务端偏好回填 localStorage：排序/栏目/标签页/排版等跨浏览器共享 */
export function SettingsSync() {
  useEffect(() => {
    void pullSettings();
  }, []);
  return null;
}
