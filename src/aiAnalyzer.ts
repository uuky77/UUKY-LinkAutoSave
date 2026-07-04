import { requestUrl } from "obsidian";
import { LinkAutoSaveSettings } from "./settings";
import { FetchedArticle } from "./fetcher";
import { normalizeChatEndpoint } from "./aiUtils";

/**
 * AI 五维分析结果
 */
export interface AIAnalysisResult {
    /** 分类 */
    category: string;
    /** 标签（AI 补充） */
    tags: string[];
    /** 写作角度分析 */
    angle: string;
    /** 爆点分析 */
    hotPoints: string;
    /** 二创评分（1-10） */
    recreationScore: number;
    /** 二创评分理由 */
    recreationReason: string;
}

/**
 * 调用 AI 对文章进行五维分析
 */
export async function analyzeArticle(
    article: FetchedArticle,
    settings: LinkAutoSaveSettings
): Promise<AIAnalysisResult> {
    if (!settings.aiApiKey) {
        throw new Error("未配置 AI API Key，请在设置中填写");
    }

    const systemPrompt = `你是一个专业的内容分析专家。请对以下网页文章进行五维度分析，返回严格的 JSON 格式。

分析维度：
1. category（分类）：给出最合适的分类名称（2-6个字），如：AI技术、前端开发、产品设计、商业分析、科技数码、生活随笔、投资理财等
2. tags（标签）：提取或补充 3-8 个关键词标签
3. angle（角度分析）：分析文章的写作角度、立场和切入方式（50字以内）
4. hotPoints（爆点分析）：分析文章的吸引点、传播亮点、引发关注的核心因素（50字以内）
5. recreationScore（二创评分）：1-10 分，评估该文章是否适合二次创作（考虑话题热度、观点独特性、素材丰富度）
6. recreationReason（二创评分理由）：简要说明评分依据（30字以内）

返回 JSON 格式（不要包含其他内容）：
{
  "category": "分类名",
  "tags": ["标签1", "标签2", "标签3"],
  "angle": "角度分析文本",
  "hotPoints": "爆点分析文本",
  "recreationScore": 7,
  "recreationReason": "评分理由"
}`;

    const userMessage = `## 文章信息
- 标题：${article.title}
- 来源：${article.siteName}
- 作者：${article.author || "未知"}
- 原文标签：${article.tags.join(", ") || "无"}
- 原文分类：${article.category || "无"}

## 文章摘要
${article.excerpt || "无摘要"}

## 文章正文（前3000字）
${article.content.slice(0, 3000)}${article.content.length > 3000 ? "\n...(内容截断)" : ""}`;

    const endpoint = normalizeChatEndpoint(settings.aiEndpoint);

    const response = await requestUrl({
        url: endpoint,
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${settings.aiApiKey}`,
        },
        body: JSON.stringify({
            model: settings.aiModel,
            messages: [
                { role: "system", content: systemPrompt },
                { role: "user", content: userMessage },
            ],
            temperature: 0.3,
            max_tokens: 1000,
        }),
    });

    const data = response.json;
    const aiContent = data?.choices?.[0]?.message?.content || "";

    if (!aiContent) {
        throw new Error("AI 返回为空");
    }

    console.log("[AI分析] 原始返回:", aiContent);

    // 解析 JSON
    return parseAnalysisResult(aiContent, article);
}

function parseAnalysisResult(aiContent: string, article: FetchedArticle): AIAnalysisResult {
    let jsonStr = aiContent.trim();

    // 去除可能的 markdown 代码块包裹
    const jsonMatch = jsonStr.match(/```(?:json)?\s*([\s\S]*?)```/);
    if (jsonMatch) {
        jsonStr = jsonMatch[1].trim();
    }

    try {
        const parsed = JSON.parse(jsonStr);
        return {
            category: parsed.category || article.category || "未分类",
            tags: Array.isArray(parsed.tags) ? parsed.tags : article.tags,
            angle: parsed.angle || "暂无分析",
            hotPoints: parsed.hotPoints || "暂无分析",
            recreationScore: typeof parsed.recreationScore === "number"
                ? Math.min(10, Math.max(1, parsed.recreationScore))
                : 5,
            recreationReason: parsed.recreationReason || "暂无说明",
        };
    } catch {
        // JSON 解析失败，尝试从文本中提取关键信息
        console.warn("[AI分析] JSON 解析失败，尝试正则提取:", jsonStr);

        const categoryMatch = jsonStr.match(/"category"\s*:\s*"([^"]+)"/);
        const angleMatch = jsonStr.match(/"angle"\s*:\s*"([^"]+)"/);
        const hotMatch = jsonStr.match(/"hotPoints"\s*:\s*"([^"]+)"/);
        const scoreMatch = jsonStr.match(/"recreationScore"\s*:\s*(\d+)/);
        const reasonMatch = jsonStr.match(/"recreationReason"\s*:\s*"([^"]+)"/);

        return {
            category: categoryMatch?.[1] || article.category || "未分类",
            tags: article.tags,
            angle: angleMatch?.[1] || "解析失败",
            hotPoints: hotMatch?.[1] || "解析失败",
            recreationScore: scoreMatch ? Math.min(10, Math.max(1, parseInt(scoreMatch[1]))) : 5,
            recreationReason: reasonMatch?.[1] || "解析失败",
        };
    }
}
