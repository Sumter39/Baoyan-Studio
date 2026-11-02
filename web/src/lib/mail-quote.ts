/** 邮件正文引文识别与切分：回复/转发底部嵌的原文引用从这里切出去，正文与引文各自返回。
 *  面板用它渲染引用条，AI 分析用它避免同一段原文随引用重复进提示词。 */

/** 引文头：Outlook 头部、中文客户端「在…写道：」、原始邮件分隔线等 */
export const QUOTE_START =
  /^[-–—\s]*(?:发件人\s*[：:]|From\s*[：:]|在\s*.+\s*写道\s*[：:]|原始邮件|邮件原文|原始消息|转发的消息|转发消息|转发邮件|Forwarded\s+message|原文\s*[：:]|On\s+.+wrote\s*:)/i;

/** 无歧义的转发分隔线（整行只有分隔线本身）：可以出现在首块/首行，普通引文头不行 */
export const QUOTE_MARK =
  /^[-–—\s]*(?:原始邮件|邮件原文|原始消息|转发的消息|转发消息|转发邮件|Forwarded\s+message)\s*[-–—\s]*$/i;

/** 按行切出正文与引文：纯转发邮件首行就是分隔线（i=0 也切），普通引文头要求 i>0 以免误切正文 */
export function splitQuoted(clean: string) {
  const lines = clean.split("\n");
  const idx = lines.findIndex((line, i) => QUOTE_MARK.test(line) || (i > 0 && QUOTE_START.test(line)));
  if (idx === -1) return { main: clean, quote: "" };
  return {
    main: lines.slice(0, idx).join("\n").trimEnd(),
    quote: lines.slice(idx).join("\n").trim(),
  };
}
