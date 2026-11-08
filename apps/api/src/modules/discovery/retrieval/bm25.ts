/**
 * BM25（Okapi BM25）—— 稀疏检索通道的排序函数。
 *
 * 为什么不直接用 PostgreSQL 全文检索：
 *   `simple` 分词器按空白切分，中文整句会变成单个 token，全文检索对中文基本不可用；
 *   要真正支持中文需 zhparser / pg_jieba / pgroonga 等需编译安装的扩展，
 *   而托管 PG（Neon / Supabase）是否支持、能否装上都未验证。
 *   自己实现约 40 行、零依赖，且可解释。当前语料规模（百级）内存计算是毫秒级；
 *   到百万级再换 PG 全文索引或 Elasticsearch（演进路径见 design.md D1.1）。
 *
 * 公式：
 *   score(D,Q) = Σ  IDF(q) · ( f(q,D)·(k1+1) ) / ( f(q,D) + k1·(1-b+b·|D|/avgdl) )
 *   IDF(q)      = ln( (N - n(q) + 0.5) / (n(q) + 0.5) + 1 )
 */

export interface BM25Options {
  /** 词频饱和系数，越大词频影响越弱。经验值 1.2–2.0 */
  k1?: number;
  /** 文档长度归一化系数，0=不归一，1=完全归一。经验值 0.75 */
  b?: number;
}

export interface BM25Document {
  id: string;
  /** 参与检索的文本字段（标题权重可更高，通过重复拼接实现） */
  text: string;
}

export interface BM25Hit {
  id: string;
  score: number;
}

/**
 * 分词器：中文按字符二元组（bigram），西文/数字按词。
 *
 * 用 bigram 而非词级分词，是因为中文没有空格，而引入 jieba/zhparser 之类分词器
 * 会带来部署依赖（见文件头说明）。bigram 对「羽毛球」「手冲咖啡」这类短查询效果良好。
 */
export function tokenize(text: string): string[] {
  const tokens: string[] = [];
  const normalized = text.toLowerCase();

  for (const chunk of normalized.split(/[^\p{L}\p{N}]+/u)) {
    if (!chunk) continue;

    const cjkRuns = chunk.match(/[\p{Script=Han}]+/gu) ?? [];
    const otherRuns = chunk.match(/[^\p{Script=Han}]+/gu) ?? [];

    for (const run of cjkRuns) {
      if (run.length === 1) {
        tokens.push(run);
        continue;
      }
      for (let i = 0; i < run.length - 1; i++) {
        tokens.push(run.slice(i, i + 2));
      }
    }

    for (const run of otherRuns) {
      if (run.length > 1 || /\d/.test(run)) tokens.push(run);
    }
  }

  return tokens;
}

/** 单个文档的词频表 */
function termFrequencies(tokens: string[]): Map<string, number> {
  const tf = new Map<string, number>();
  for (const token of tokens) {
    tf.set(token, (tf.get(token) ?? 0) + 1);
  }
  return tf;
}

export class BM25Index {
  private readonly k1: number;
  private readonly b: number;

  /** 文档 id -> 词频表 */
  private readonly docTf = new Map<string, Map<string, number>>();
  /** 文档 id -> 文档长度（token 数） */
  private readonly docLength = new Map<string, number>();
  /** 词 -> 出现过该词的文档数 */
  private readonly docFrequency = new Map<string, number>();

  private totalLength = 0;

  constructor(options: BM25Options = {}) {
    this.k1 = options.k1 ?? 1.5;
    this.b = options.b ?? 0.75;
  }

  /** 用语料构建索引 */
  build(documents: BM25Document[]): void {
    this.docTf.clear();
    this.docLength.clear();
    this.docFrequency.clear();
    this.totalLength = 0;

    for (const doc of documents) {
      const tokens = tokenize(doc.text);
      const tf = termFrequencies(tokens);

      this.docTf.set(doc.id, tf);
      this.docLength.set(doc.id, tokens.length);
      this.totalLength += tokens.length;

      for (const term of tf.keys()) {
        this.docFrequency.set(term, (this.docFrequency.get(term) ?? 0) + 1);
      }
    }
  }

  get size(): number {
    return this.docTf.size;
  }

  /** IDF：词在越多文档中出现，贡献越低 */
  private idf(term: string): number {
    const n = this.docFrequency.get(term) ?? 0;
    const N = this.docTf.size;
    return Math.log((N - n + 0.5) / (n + 0.5) + 1);
  }

  /**
   * 检索。
   * @param query 查询串
   * @param topK 返回条数
   */
  search(query: string, topK = 50): BM25Hit[] {
    if (this.docTf.size === 0) return [];

    const queryTokens = [...new Set(tokenize(query))];
    if (queryTokens.length === 0) return [];

    const N = this.docTf.size;
    const avgLength = this.totalLength / N;

    const hits: BM25Hit[] = [];

    for (const [id, tf] of this.docTf) {
      const length = this.docLength.get(id) ?? 0;
      let score = 0;

      for (const term of queryTokens) {
        const f = tf.get(term);
        if (!f) continue;

        const numerator = f * (this.k1 + 1);
        const denominator =
          f + this.k1 * (1 - this.b + (this.b * length) / (avgLength || 1));
        score += this.idf(term) * (numerator / denominator);
      }

      if (score > 0) hits.push({ id, score });
    }

    hits.sort((a, z) => z.score - a.score);
    return hits.slice(0, topK);
  }
}
