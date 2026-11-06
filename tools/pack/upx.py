"""用 UPX 压缩 app/node.exe，可选步骤（默认关闭）。

用法：
    python upx.py "D:\\tmp\\【肖逸恺】保研Studio\\app"            # 压缩
    python upx.py "D:\\tmp\\【肖逸恺】保研Studio\\app" --restore  # 还原原始 node

背景：node.exe 约 89.6MB，占整个提交包七成，是唯一还能大幅压缩的部分。
UPX --best --lzma 实测 89.6MB → 22.3MB（24.9%），压缩耗时约 45 秒（每台机器一次，
不进每次打包流程）。

代价（这也是默认关闭的原因）：
- 启动时 stub 要在内存里解压，node 进程启动从 ~0.05s 变成 ~1.7s，
  整个应用「双击到页面能开」实测 2.9s（不压约 1.4s）。
- UPX 是杀软最常见的加壳特征，部分环境（尤其装了国内安全软件）可能误报。
  交付前建议在目标机器上双击试一次。

原始 node.exe 备份在项目 .cache/node-original.exe（不进提交包），可随时 --restore。
"""

import os
import shutil
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
UPX = os.path.join(HERE, "bin", "upx.exe")
CACHE = os.path.join(os.path.dirname(os.path.dirname(HERE)), ".cache", "node-original.exe")


def mb(n: int) -> str:
    return f"{n / 1048576:.1f} MB"


def main() -> None:
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    restore = "--restore" in sys.argv
    if not args:
        raise SystemExit(f"用法：python upx.py <app 目录> [--restore]\n  UPX: {UPX}\n  缓存: {CACHE}")
    app = args[0]
    node = os.path.join(app, "node.exe")
    if not os.path.isfile(node):
        raise SystemExit(f"找不到 {node}")

    if restore:
        if not os.path.isfile(CACHE):
            raise SystemExit(f"没有备份可还原：{CACHE}\n（只能在压过的那台机器上还原）")
        shutil.copy2(CACHE, node)
        print(f"已还原原始 node.exe：{mb(os.path.getsize(node))}")
        return

    if not os.path.isfile(UPX):
        raise SystemExit(f"找不到 UPX：{UPX}")
    if os.path.getsize(node) < 40 * 1024 * 1024:
        print(f"node.exe 已经是 {mb(os.path.getsize(node))}，看起来压过了，跳过。")
        print("要重压请先 --restore。")
        return

    os.makedirs(os.path.dirname(CACHE), exist_ok=True)
    if not os.path.isfile(CACHE):
        shutil.copy2(node, CACHE)
        print(f"原始 node 已备份到 {CACHE}（{mb(os.path.getsize(CACHE))}）")

    before = os.path.getsize(node)
    r = subprocess.run([UPX, "--best", "--lzma", "-q", node], capture_output=True, text=True)
    if r.returncode != 0:
        raise SystemExit(f"UPX 失败（{r.returncode}）：{(r.stderr or r.stdout)[-400:]}")
    after = os.path.getsize(node)
    print(f"node.exe：{mb(before)} → {mb(after)}（{after / before * 100:.1f}%）")
    print("记得验：13 条路由 200 + 附件 200 + 一次 POST 写库。")
    print("交付前请在目标机器上双击试一次，确认没被安全软件拦。")


if __name__ == "__main__":
    main()
