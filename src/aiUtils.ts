/**
 * AI API 工具函数
 */

/**
 * 规范化 AI API 端点地址
 * 用户可能只填 base URL（如 https://api.deepseek.com），
 * 自动补全为完整的 chat/completions 路径
 */
export function normalizeChatEndpoint(endpoint: string): string {
    const trimmed = endpoint.trim().replace(/\/+$/, "");
    if (!trimmed) return trimmed;

    // 已经包含完整路径
    if (/\/chat\/completions\/?$/i.test(trimmed)) {
        return trimmed;
    }
    // 包含 /v1/completions（部分兼容 API）
    if (/\/v\d+\/completions\/?$/i.test(trimmed)) {
        return trimmed;
    }

    // 包含 /v1 但没后续路径
    if (/\/v\d+\/?$/i.test(trimmed)) {
        return trimmed.replace(/\/?$/, "") + "/chat/completions";
    }

    // 只有 base URL（如 https://api.deepseek.com）
    // 自动拼接 /v1/chat/completions
    return trimmed + "/v1/chat/completions";
}

/**
 * 从 chat/completions 端点推断 models 端点
 */
export function inferModelsEndpoint(chatEndpoint: string): string {
    const normalized = normalizeChatEndpoint(chatEndpoint);
    // 替换 completions 路径为 models
    return normalized
        .replace(/\/chat\/completions\/?$/i, "/models")
        .replace(/\/completions\/?$/i, "/models");
}
