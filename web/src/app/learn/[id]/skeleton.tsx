import { Skeleton } from "@/components/ui/skeleton";

/** 课程工作台骨架：点击课程后立即显示的 shell，RSC 数据到达后由真实工作台替换。
 *  注意：React 流式 SSR 的 fallback 在 hidden 容器内，骨架从未以可见形式出现；
 *  这行脚本的唯一作用是在 HTML 解析期（早于浏览器的 load 恢复时机）禁用 history.scrollRestoration——
 *  否则 Chrome 刷新会把滚动容器恢复到上次卸载时的位置，出现「上次的位置 → 现在的位置」两次跳变。
 *  脚本不直接渲染 <script>：React 19 会报 console error 且客户端不执行；用 hidden div 的 innerHTML
 *  让它在服务端 HTML 解析时执行，客户端导航时 innerHTML 插入的脚本本就不执行（无需执行）。 */
const layoutScript = "try{history.scrollRestoration='manual'}catch(e){}";

export function WorkbenchSkeleton() {
  return (
    <div className="flex h-full min-h-[420px] gap-2">
      <div hidden dangerouslySetInnerHTML={{ __html: `<script>${layoutScript}</script>` }} />
      <div className="hidden w-[236px] shrink-0 flex-col gap-3 border-r border-border-subtle px-3 py-4 sm:flex">
        <Skeleton className="h-7 w-32" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-[86%]" />
        <Skeleton className="h-4 w-[92%]" />
        <Skeleton className="mt-4 h-4 w-20" />
        <Skeleton className="h-4 w-[78%]" />
        <Skeleton className="h-4 w-[84%]" />
        <div className="mt-auto flex flex-col gap-2">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-4 w-28" />
        </div>
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex h-[41px] shrink-0 items-center gap-3 border-b border-border-subtle px-4">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-4 w-24" />
        </div>
        <div className="flex min-h-0 flex-1">
          <div className="flex min-w-0 flex-1 flex-col gap-4 overflow-y-auto px-8 py-7 [scrollbar-gutter:stable]">
            <Skeleton className="h-6 w-56" />
            <Skeleton className="h-4 w-full max-w-[680px]" />
            <Skeleton className="h-4 w-[92%] max-w-[680px]" />
            <Skeleton className="h-4 w-[96%] max-w-[680px]" />
            <Skeleton className="mt-3 h-5 w-40" />
            <Skeleton className="h-4 w-full max-w-[680px]" />
            <Skeleton className="h-4 w-[88%] max-w-[680px]" />
            <Skeleton className="h-4 w-[94%] max-w-[680px]" />
          </div>
          <div className="hidden w-[300px] shrink-0 flex-col gap-3 border-l border-border-subtle px-3 py-4 lg:flex">
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-16 w-full rounded-lg" />
            <Skeleton className="h-4 w-[90%]" />
            <Skeleton className="h-4 w-[82%]" />
            <Skeleton className="h-4 w-[86%]" />
          </div>
        </div>
      </div>
    </div>
  );
}
