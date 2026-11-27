import { WorkbenchSkeleton } from "./skeleton";

/** 整页加载兜底（刷新 / 直达）；客户端导航的骨架见 page.tsx 的 Suspense shell */
export default function Loading() {
  return <WorkbenchSkeleton />;
}
