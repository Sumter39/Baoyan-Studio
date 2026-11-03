import { cn } from "@/lib/utils";

type Kind = "pdf" | "word" | "excel" | "ppt" | "image" | "zip" | "text" | "video" | "audio" | "generic";

const EXT_KIND: Record<string, Kind> = {
  pdf: "pdf",
  doc: "word",
  docx: "word",
  xls: "excel",
  xlsx: "excel",
  csv: "excel",
  ppt: "ppt",
  pptx: "ppt",
  jpg: "image",
  jpeg: "image",
  png: "image",
  webp: "image",
  gif: "image",
  bmp: "image",
  heic: "image",
  zip: "zip",
  rar: "zip",
  "7z": "zip",
  tar: "zip",
  gz: "zip",
  txt: "text",
  md: "text",
  mp4: "video",
  mov: "video",
  mkv: "video",
  avi: "video",
  webm: "video",
  mp3: "audio",
  wav: "audio",
  m4a: "audio",
  flac: "audio",
};

const COLORS: Record<Kind, { page: string; fold: string }> = {
  pdf: { page: "#E12C29", fold: "#B01F1E" },
  word: { page: "#185ABD", fold: "#0F3E86" },
  excel: { page: "#107C41", fold: "#0A562D" },
  ppt: { page: "#C43E1C", fold: "#952D13" },
  image: { page: "#2E7DD1", fold: "#1F5EA8" },
  zip: { page: "#E9A23B", fold: "#C07F1F" },
  text: { page: "#FFFFFF", fold: "#DDE3EA" },
  video: { page: "#7C3AED", fold: "#5B21B6" },
  audio: { page: "#DB2777", fold: "#9D174D" },
  generic: { page: "#94A3B8", fold: "#64748B" },
};

/** 文件类型图标：折角文档页 + 程序色 + 字形，观感对齐 Windows 资源管理器 */
export function FileTypeIcon({ ext, size = 14, className }: { ext: string; size?: number; className?: string }) {
  const key = (ext || "").toLowerCase().replace(/^\./, "");
  const kind = EXT_KIND[key] ?? "generic";
  const { page, fold } = COLORS[kind];
  const h = size;
  const w = Math.round(size * 0.875 * 100) / 100;
  const label = key.toUpperCase().slice(0, 4);
  return (
    <svg viewBox="0 0 14 16" width={w} height={h} className={cn("shrink-0", className)} aria-hidden>
      {/* 页身 */}
      <path
        d="M2.2 1.6 Q2.2 1 2.8 1 H7.8 Q8.1 1 8.3 1.2 L12.3 5.2 Q12.5 5.4 12.5 5.7 V14.4 Q12.5 15 11.9 15 H2.8 Q2.2 15 2.2 14.4 Z"
        fill={page}
        stroke={kind === "text" ? "#CBD5E1" : "none"}
        strokeWidth={kind === "text" ? 0.6 : 0}
      />
      {/* 折角 */}
      <path d="M8 1.2 V4.9 Q8 5.5 8.6 5.5 H12.3 Z" fill={fold} />
      {kind === "pdf" ? (
        <text x="7" y="11.3" textAnchor="middle" fontSize="3.4" fontWeight="700" fill="#fff" fontFamily="Segoe UI, system-ui, sans-serif">
          PDF
        </text>
      ) : null}
      {kind === "word" ? (
        <text x="7" y="11.6" textAnchor="middle" fontSize="5" fontWeight="700" fill="#fff" fontFamily="Segoe UI, system-ui, sans-serif">
          W
        </text>
      ) : null}
      {kind === "excel" ? (
        <text x="7" y="11.6" textAnchor="middle" fontSize="5" fontWeight="700" fill="#fff" fontFamily="Segoe UI, system-ui, sans-serif">
          X
        </text>
      ) : null}
      {kind === "ppt" ? (
        <text x="7" y="11.6" textAnchor="middle" fontSize="5" fontWeight="700" fill="#fff" fontFamily="Segoe UI, system-ui, sans-serif">
          P
        </text>
      ) : null}
      {kind === "image" ? (
        <>
          <circle cx="9.6" cy="7.9" r="0.85" fill="#fff" />
          <path d="M3.6 12.2 L6 9 L7.9 11.1 L9.3 9.8 L10.9 12.2 Z" fill="#fff" />
        </>
      ) : null}
      {kind === "zip" ? (
        <>
          <path d="M6.6 1.8 V8.6" stroke="#fff" strokeWidth="1.1" strokeDasharray="1.1 0.7" />
          <rect x="5.9" y="6.4" width="2.2" height="1.7" rx="0.4" fill="#fff" />
        </>
      ) : null}
      {kind === "text" ? (
        <>
          <path d="M4 8.4 H10" stroke={kind === "text" ? "#94A3B8" : "#fff"} strokeWidth="0.9" strokeLinecap="round" />
          <path d="M4 10.4 H10" stroke={kind === "text" ? "#94A3B8" : "#fff"} strokeWidth="0.9" strokeLinecap="round" />
          <path d="M4 12.4 H8.2" stroke={kind === "text" ? "#94A3B8" : "#fff"} strokeWidth="0.9" strokeLinecap="round" />
        </>
      ) : null}
      {kind === "video" ? <path d="M5.6 6.6 L10.2 9.2 L5.6 11.8 Z" fill="#fff" /> : null}
      {kind === "audio" ? (
        <>
          <path d="M6.2 11 V6.6 L9.4 6 V10" stroke="#fff" strokeWidth="0.9" fill="none" strokeLinecap="round" />
          <circle cx="5.4" cy="11.2" r="1" fill="#fff" />
          <circle cx="8.6" cy="10.6" r="1" fill="#fff" />
        </>
      ) : null}
      {/* 兜底类型的扩展名缩写 */}
      {kind === "generic" && key ? (
        <text x="7" y="11.3" textAnchor="middle" fontSize="3.2" fontWeight="700" fill="#fff" fontFamily="Segoe UI, system-ui, sans-serif">
          {label}
        </text>
      ) : null}
    </svg>
  );
}
