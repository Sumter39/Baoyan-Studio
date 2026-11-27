/** 服务启动钩子：补齐 / 清理上次进程崩溃遗留的 .pending 文件，并清扫孤儿插图（行与磁盘双向） */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { recoverPendingFiles, pruneOrphanFigures } = await import("@/lib/files/pending-recovery");
  try {
    const result = await recoverPendingFiles();
    if (result.renamed.length || result.removed.length) {
      console.log(`[pending-recovery] 补齐 ${result.renamed.length} 个，清理 ${result.removed.length} 个临时文件`);
    }
  } catch (e) {
    console.error("[pending-recovery] 临时文件恢复失败：", e);
  }
  try {
    const orphan = await pruneOrphanFigures();
    if (orphan.rows || orphan.files) {
      console.log(`[pending-recovery] 清理孤儿插图：${orphan.rows} 行，${orphan.files} 个磁盘文件`);
    }
  } catch (e) {
    console.error("[pending-recovery] 孤儿插图清理失败：", e);
  }
}
