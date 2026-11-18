/**
 * 删除图标：悬停时盖沿 + 提手绕左端铰链抬起 45°。
 * 盖子和罐体必须分组，Lucide 的 Trash2 是单层路径，无法只抬盖。
 * 旋转会超出 24 视框，根节点因此设 overflow visible。
 */
export function TrashIcon({
  size = 16,
  strokeWidth = 2,
  className,
}: {
  size?: number;
  strokeWidth?: number;
  className?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      style={{ overflow: "visible" }}
      aria-hidden="true"
    >
      <path d="M19 7v13a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V7" />
      <path d="M10 11v6" />
      <path d="M14 11v6" />
      <g className="trash-lid">
        <path d="M9 7V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v3" />
        <path d="M3 7h18" />
      </g>
    </svg>
  );
}
