import { requestUrl } from "obsidian";
import { LinkAutoSaveSettings } from "./settings";
import { normalizeChatEndpoint } from "./aiUtils";

/**
 * 调用 AI 根据标题预测文章分类
 */
export async function predictCategory(
    title: string,
    excerpt: string,
    tags: string[],
    settings: LinkAutoSaveSettings
): Promise<string> {
    if (!settings.aiApiKey) {
        return "";
    }

    const systemPrompt = `你是一个文章分类助手。根据文章标题、摘要和标签，判断文章属于哪个分类。
要求：
- 返回一个简短的分类名称（2-6个字），例如：AI技术、前端开发、产品设计、商业分析、生活随笔、投资理财、科技数码等
- 只返回分类名称，不要返回其他内容
- 使用中文`;

    const userMessage = `标题：${title}
摘要：${excerpt || "无"}
标签：${tags.join(", ") || "无"}

请给出分类名称：`;

    try {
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
                max_tokens: 20,
            }),
        });

        const data = response.json;
        const category = data?.choices?.[0]?.message?.content?.trim() || "";
        // 清理可能的多余内容
        return category.replace(/["""''。.，,、]/g, "").trim();
    } catch (error) {
        console.warn("AI 分类预测失败:", error);
        return "";
    }
}
