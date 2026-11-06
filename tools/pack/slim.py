"""提交包瘦身：删掉运行时用不到的文件。

用法：python slim.py "D:\\tmp\\【肖逸恺】保研Studio\\app"

所有规则都经过「删完跑 13 条路由 + 附件 + 一次写库」验收，不是凭体积瞎删。
每条规则后面的注释写明「为什么运行时用不到」和「靠什么确认过」。

体积现状（2026-11-05，删完约 124MB）：node.exe 89.6MB 是硬底线，占了七成，
只能靠 UPX 之类的压缩壳再往下走（有杀软误报风险，默认不做）。
"""

import os
import shutil
import sys


def human(n: int) -> str:
    return f"{n / 1048576:.1f} MB"


def prune_runtime(dir_path: str) -> int:
    """@prisma/client/runtime 下按数据库分的 query compiler + sourcemap + 类型声明。

    Prisma 7 把 5 种数据库（sqlite/postgresql/mysql/sqlserver/cockroachdb）的
    query compiler 全塞进 runtime，fast/small × js/mjs 各一份，单份约 57MB。
    本项目只用 SQLite + driver adapter，生成的 client 自带
    .prisma/client/query_compiler_fast_bg.wasm-base64.js，运行时不 require runtime 下这些
    （已全局 grep 确认零引用）。
    """
    freed = 0
    if not os.path.isdir(dir_path):
        return 0
    for name in os.listdir(dir_path):
        path = os.path.join(dir_path, name)
        if not os.path.isfile(path):
            continue
        if name.startswith("query_compiler_") or name.endswith(".map") or name.endswith(".d.ts"):
            size = os.path.getsize(path)
            os.remove(path)
            freed += size
    return freed


def prune_sqlite_sources(next_modules: str) -> int:
    """better-sqlite3 的 deps/（含 9MB 的 sqlite3.c），运行时只要 build/Release/*.node。"""
    freed = 0
    if not os.path.isdir(next_modules):
        return 0
    for name in os.listdir(next_modules):
        if not name.startswith("better-sqlite3"):
            continue
        deps = os.path.join(next_modules, name, "deps")
        if os.path.isdir(deps):
            freed += sum(
                os.path.getsize(os.path.join(r, f)) for r, _, fs in os.walk(deps) for f in fs
            )
            shutil.rmtree(deps)
    return freed


def prune_prisma_wasm(app: str) -> int:
    """`.prisma/client` 里同一份编译器的两种形态，只留 base64 那份。

    生成的 index.js 里写的是：
        require('./query_compiler_fast_bg.wasm-base64.js') → Buffer.from(wasm,'base64')
    也就是 Node 端读的是内联 base64（4.2MB 的 .js），原始 .wasm（3.15MB）只在
    wasm-worker-loader.mjs 的 `import('./query_compiler_fast_bg.wasm')` 里出现，
    那是 edge/worker 环境的分支，本包不走。实测删掉后读写都正常。
    """
    freed = 0
    base = os.path.join(app, "node_modules", ".prisma", "client")
    if not os.path.isdir(base):
        return 0
    for name in os.listdir(base):
        if name.startswith("query_compiler_") and name.endswith(".wasm"):
            path = os.path.join(base, name)
            size = os.path.getsize(path)
            os.remove(path)
            freed += size
    return freed


def prune_font_metrics(app: str) -> int:
    """next/dist/server/capsize-font-metrics.json（4.1MB）+ 只服务于它的 font-utils.js。

    这份数据是 next/font 计算「字体回退时 size-adjust 该取多少」用的，属于构建期；
    build 完之后 size-adjust 已经写死在 CSS 里（实测 CSS 里 13 个 @font-face、
    2 处 size-adjust 都在，woff2 正常 200），运行时没有代码 require font-utils
    （全 dist 目录 grep 过，只有它自己命中）。
    """
    freed = 0
    server = os.path.join(app, "node_modules", "next", "dist", "server")
    for name in ("capsize-font-metrics.json", "font-utils.js"):
        path = os.path.join(server, name)
        if os.path.isfile(path):
            size = os.path.getsize(path)
            os.remove(path)
            freed += size
    return freed


def prune_sharp(app: str) -> int:
    """sharp + @img/*（约 1.1MB）：Next 的图片优化依赖，本项目没用 next/image。

    全 src grep 过 `from "next/image"` 为零命中，运行时不会走到 image-optimizer；
    删掉后 13 条路由与附件接口全部正常。
    """
    freed = 0
    for rel in (("node_modules", "sharp"), ("node_modules", "@img")):
        path = os.path.join(app, *rel)
        if os.path.isdir(path):
            freed += sum(
                os.path.getsize(os.path.join(r, f)) for r, _, fs in os.walk(path) for f in fs
            )
            shutil.rmtree(path)
    return freed


def prune_type_decls(app: str) -> int:
    """全包 *.d.ts：TypeScript 类型声明，运行时不需要。"""
    freed = 0
    for root, _, files in os.walk(app):
        for name in files:
            if name.endswith(".d.ts"):
                path = os.path.join(root, name)
                try:
                    freed += os.path.getsize(path)
                    os.remove(path)
                except OSError:
                    pass
    return freed


def total_size(root: str) -> tuple[int, int]:
    count = 0
    size = 0
    for r, _, fs in os.walk(root):
        for f in fs:
            try:
                size += os.path.getsize(os.path.join(r, f))
                count += 1
            except OSError:
                pass
    return count, size


def main() -> None:
    if len(sys.argv) < 2:
        raise SystemExit("用法：python slim.py <app 目录>")
    app = sys.argv[1]
    if not os.path.isdir(app):
        raise SystemExit(f"目录不存在：{app}")

    before_count, before = total_size(app)

    targets = [os.path.join(app, "node_modules", "@prisma", "client", "runtime")]
    alias = os.path.join(app, ".next", "node_modules", "@prisma")
    if os.path.isdir(alias):
        for name in os.listdir(alias):
            targets.append(os.path.join(alias, name, "runtime"))

    steps = [
        ("Prisma 非 SQLite 编译器", lambda: sum(prune_runtime(d) for d in targets)),
        ("sqlite3 编译期源码", lambda: prune_sqlite_sources(os.path.join(app, ".next", "node_modules"))),
        ("Prisma wasm 原文件", lambda: prune_prisma_wasm(app)),
        ("capsize 字体度量", lambda: prune_font_metrics(app)),
        ("sharp 图片优化", lambda: prune_sharp(app)),
        ("*.d.ts 类型声明", lambda: prune_type_decls(app)),
    ]

    freed = 0
    for label, fn in steps:
        n = fn()
        freed += n
        print(f"  {human(n):>9}  {label}")

    after_count, after = total_size(app)
    print(f"\n瘦身：{human(before)} → {human(after)}，省下 {human(freed)}")
    print(f"文件：{before_count} → {after_count}")
    print("提醒：node.exe 约 89.6MB（占七成），是硬底线。")
    print("     删完必须验：13 条路由 200 + 附件接口 200 + 一次 POST 写库。")


if __name__ == "__main__":
    main()
