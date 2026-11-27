/** 课程主页 instant 导航骨架：形状对齐 CourseHomeClient（页头 + 标题行 + 工具栏 + 列表） */
export function CourseHomeSkeleton() {
  return (
    <div data-slot="skeleton" className="flex min-h-full flex-col" aria-hidden>
      <div className="sticky top-0 flex h-16 shrink-0 items-center gap-3 border-b border-neutral-200/70 bg-white px-4 sm:px-7 lg:px-8">
        <div className="size-10 rounded-lg" />
        <div className="h-4 w-24 rounded-md bg-neutral-200/80" />
      </div>
      <div className="mx-auto w-full max-w-[1180px] px-5 pb-14 pt-8 sm:px-8 sm:pt-10 lg:px-10 lg:pt-12">
        <div className="flex items-center justify-between">
          <div className="h-9 w-44 rounded-lg bg-neutral-200/80" />
          <div className="h-9 w-28 rounded-full bg-neutral-900/85" />
        </div>
        <div className="mt-9 flex items-center justify-between">
          <div className="h-5 w-20 rounded-md bg-neutral-200/80" />
          <div className="flex gap-2">
            <div className="h-10 w-56 rounded-[9px] bg-neutral-200/60" />
            <div className="h-10 w-32 rounded-[9px] bg-neutral-200/60" />
            <div className="h-10 w-20 rounded-[9px] bg-neutral-200/60" />
          </div>
        </div>
        <div className="mt-5 flex flex-col gap-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="flex min-h-[72px] items-center gap-4 rounded-xl border border-neutral-100 bg-white px-4 py-3 sm:px-5">
              <div className="size-10 rounded-[10px] bg-neutral-100" />
              <div className="h-4 flex-1 rounded-md bg-neutral-100" />
              <div className="h-3 w-12 rounded bg-neutral-100" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
