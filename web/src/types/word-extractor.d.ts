/** word-extractor 无自带类型声明：本项目只用到 .doc 文字提取 */
declare module "word-extractor" {
  export default class WordExtractor {
    extract(source: Buffer | string): Promise<{
      getBody(): string;
      getFootnotes(): string;
      getEndnotes(): string;
      getHeaders(): string;
      getFooters(): string;
    }>;
  }
}
