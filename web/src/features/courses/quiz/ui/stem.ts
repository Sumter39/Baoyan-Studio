/** 列表行只放纯文本摘录：去掉 Markdown 记号，公式压成可读文本，别让 **、$、\sim 露在一行摘要里。 */

const TEX_GREEK: Record<string, string> = {
  alpha: "α",
  beta: "β",
  lambda: "λ",
  mu: "μ",
  sigma: "σ",
  varepsilon: "ε",
  chi: "χ",
};

function texToText(tex: string) {
  return tex
    .replace(/\\operatorname\{(tr|Var|Cov|Exp)\}/g, "$1")
    .replace(/\\[dt]?frac\{([^{}]*)\}\{([^{}]*)\}/g, "$1/$2")
    .replace(/\\sqrt\{([^{}]*)\}/g, "√$1")
    .replace(/\\bar\{([^{}]*)\}/g, "$1̄")
    .replace(/\\(alpha|beta|lambda|mu|sigma|varepsilon|chi)/g, (m, name: string) => TEX_GREEK[name] ?? m)
    .replace(/\\leq/g, "≤")
    .replace(/\\geq/g, "≥")
    .replace(/\\le/g, "≤")
    .replace(/\\ge/g, "≥")
    .replace(/\\neq/g, "≠")
    .replace(/\\Rightarrow/g, "⇒")
    .replace(/\\iff/g, "⇔")
    .replace(/\\sim/g, "∼")
    .replace(/\\sum/g, "Σ")
    .replace(/\\prod/g, "Π")
    .replace(/\\times/g, "×")
    .replace(/\\cdot/g, "·")
    .replace(/\\(ldots|cdots|dots)/g, "…")
    .replace(/\^\{?2\}?/g, "²")
    .replace(/\^\{?3\}?/g, "³")
    .replace(/\^\{?n\}?/g, "ⁿ")
    .replace(/\^\{?T\}?/g, "ᵀ")
    .replace(/[_^]\{?([^{}])/g, "$1")
    .replace(/[{}]/g, "");
}

export function plainStem(text: string) {
  return text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^\s*>\s?/gm, "")
    .replace(/\${1,2}([^$]*)\${1,2}/g, (_m, tex: string) => texToText(tex))
    .replace(/[*_~#]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}