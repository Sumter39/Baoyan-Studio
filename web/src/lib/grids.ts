/**
 * 经历库 / 奖励库表格的栅格列宽。
 * 单独放在无 "use client" 的模块里：服务端页面组件也要读这两个常量，
 * 从客户端模块导入普通值会跨 RSC 边界失效，表头就会退化成单列。
 * 表头与数据行必须引用同一个常量，否则列宽不一致、格子错位。
 */
export const AWARD_GRID =
  "grid-cols-[104px_minmax(0,1.2fr)_88px_88px_minmax(0,1fr)_minmax(0,1.1fr)_32px]";

export const EXP_GRID =
  "grid-cols-[72px_minmax(0,1.1fr)_252px_minmax(0,1.3fr)_minmax(0,1.1fr)_32px]";
