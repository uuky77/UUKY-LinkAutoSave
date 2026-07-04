import { App, PluginSettingTab, Setting, Notice, requestUrl } from "obsidian";
import LinkAutoSavePlugin from "./main";
import { normalizeChatEndpoint, inferModelsEndpoint } from "./aiUtils";

export interface LinkAutoSaveSettings {
    /** 知识库中保存文章的根文件夹（相对vault路径） */
    baseSaveFolder: string;
    /** 默认分类（无法自动识别时使用） */
    defaultCategory: string;
    /** 是否将图片保存到本地 */
    saveImagesLocally: boolean;
    /** 图片保存子文件夹名称（相对于文章所在目录） */
    imageFolder: string;
    /** AI API 地址（兼容 OpenAI 格式） */
    aiEndpoint: string;
    /** AI API Key */
    aiApiKey: string;
    /** AI 模型名称 */
    aiModel: string;
    /** AI 系统提示词 */
    aiSystemPrompt: string;
    /** 是否在抓取后自动弹出确认窗口 */
    autoPopOnPaste: boolean;
}

export const DEFAULT_SETTINGS: LinkAutoSaveSettings = {
    baseSaveFolder: "PCwebchatArticle",
    defaultCategory: "未分类",
    saveImagesLocally: true,
    imageFolder: "images",
    aiEndpoint: "https://api.openai.com/v1/chat/completions",
    aiApiKey: "",
    aiModel: "gpt-4o",
    aiSystemPrompt: `你是一个专业的知识整理助手。请根据用户提供的网页文章内容和用户观点，整理成一篇结构清晰、信息完整的Markdown笔记。

要求：
1. 保留文章的核心信息和关键观点
2. 保留所有图片链接（使用 ![](url) 格式），图片URL将自动替换为本地路径
3. 保留原文的标签和分类信息
4. 在文章末尾添加“我的观点”章节，整合用户的个人观点
5. 输出格式为 Obsidian 兼容的 Markdown
6. 第一行为一级标题（# 标题）
7. 在 frontmatter 中包含：title, source, tags, category, date_saved
8. 返回 JSON 格式：{"category": "分类名称", "filename": "文章标题", "content": "完整markdown内容"}`,
    autoPopOnPaste: true,
};

export class LinkAutoSaveSettingTab extends PluginSettingTab {
    plugin: LinkAutoSavePlugin;

    constructor(app: App, plugin: LinkAutoSavePlugin) {
        super(app, plugin);
        this.plugin = plugin;
    }

    display(): void {
        const { containerEl } = this;
        containerEl.empty();

        containerEl.createEl("h2", { text: "UUKY-LinkAutoSave 设置" });

        // 保存路径
        containerEl.createEl("h3", { text: "保存设置" });

        new Setting(containerEl)
            .setName("保存根文件夹")
            .setDesc("知识库中保存文章的根文件夹路径（相对于vault根目录）")
            .addText((text) =>
                text
                    .setPlaceholder("PCwebchatArticle")
                    .setValue(this.plugin.settings.baseSaveFolder)
                    .onChange(async (value) => {
                        this.plugin.settings.baseSaveFolder = value.trim();
                        await this.plugin.saveSettings();
                    })
            );

        new Setting(containerEl)
            .setName("默认分类")
            .setDesc("无法自动识别文章分类时使用的默认分类名称")
            .addText((text) =>
                text
                    .setPlaceholder("未分类")
                    .setValue(this.plugin.settings.defaultCategory)
                    .onChange(async (value) => {
                        this.plugin.settings.defaultCategory = value.trim();
                        await this.plugin.saveSettings();
                    })
            );

        new Setting(containerEl)
            .setName("粘贴时自动弹出确认窗口")
            .setDesc("检测到粘贴链接时自动弹出文章确认窗口")
            .addToggle((toggle) =>
                toggle
                    .setValue(this.plugin.settings.autoPopOnPaste)
                    .onChange(async (value) => {
                        this.plugin.settings.autoPopOnPaste = value;
                        await this.plugin.saveSettings();
                    })
            );

        // 图片设置
        containerEl.createEl("h3", { text: "图片设置" });

        new Setting(containerEl)
            .setName("图片保存到本地")
            .setDesc("将文章中的图片下载并保存到本地（避免外部链接失效）")
            .addToggle((toggle) =>
                toggle
                    .setValue(this.plugin.settings.saveImagesLocally)
                    .onChange(async (value) => {
                        this.plugin.settings.saveImagesLocally = value;
                        await this.plugin.saveSettings();
                    })
            );

        new Setting(containerEl)
            .setName("图片子文件夹")
            .setDesc("图片保存的子文件夹名称（相对于文章所在分类目录）")
            .addText((text) =>
                text
                    .setPlaceholder("images")
                    .setValue(this.plugin.settings.imageFolder)
                    .onChange(async (value) => {
                        this.plugin.settings.imageFolder = value.trim() || "images";
                        await this.plugin.saveSettings();
                    })
            );

        // AI 设置
        containerEl.createEl("h3", { text: "AI 设置（兼容 OpenAI API 格式）" });

        new Setting(containerEl)
            .setName("API 地址")
            .setDesc("AI API 端点地址。只需填 base URL，插件自动补全路径。例：https://api.deepseek.com → 自动补全为 /v1/chat/completions")
            .addText((text) =>
                text
                    .setPlaceholder("https://api.openai.com/v1/chat/completions")
                    .setValue(this.plugin.settings.aiEndpoint)
                    .onChange(async (value) => {
                        this.plugin.settings.aiEndpoint = value.trim();
                        await this.plugin.saveSettings();
                    })
            );

        new Setting(containerEl)
            .setName("API Key")
            .setDesc("AI API 密钥")
            .addText((text) =>
                text
                    .setPlaceholder("sk-...")
                    .setValue(this.plugin.settings.aiApiKey)
                    .onChange(async (value) => {
                        this.plugin.settings.aiApiKey = value.trim();
                        await this.plugin.saveSettings();
                    })
            );

        new Setting(containerEl)
            .setName("模型名称")
            .setDesc("AI 模型名称")
            .addText((text) =>
                text
                    .setPlaceholder("gpt-4o")
                    .setValue(this.plugin.settings.aiModel)
                    .onChange(async (value) => {
                        this.plugin.settings.aiModel = value.trim();
                        await this.plugin.saveSettings();
                    })
            );

        new Setting(containerEl)
            .setName("AI 系统提示词")
            .setDesc("用于整理文章的 AI 系统提示词")
            .addTextArea((text) =>
                text
                    .setPlaceholder("你是一个专业的知识整理助手...")
                    .setValue(this.plugin.settings.aiSystemPrompt)
                    .onChange(async (value) => {
                        this.plugin.settings.aiSystemPrompt = value;
                        await this.plugin.saveSettings();
                    })
            );

        // AI 连接测试
        containerEl.createEl("h3", { text: "🧪 AI 连接测试" });

        const testRow = new Setting(containerEl)
            .setName("测试 AI 连接")
            .setDesc("发送简单消息验证 API 是否正常工作，并显示返回的模型名");

        testRow.addButton((btn) =>
            btn
                .setButtonText("测试连接")
                .setCta()
                .onClick(async () => {
                    await this.testAIConnection(btn, containerEl);
                })
        );

        testRow.addButton((btn) =>
            btn
                .setButtonText("获取模型列表")
                .onClick(async () => {
                    await this.fetchModelList(btn, containerEl);
                })
        );

        // 测试结果展示区域
        const resultEl = containerEl.createDiv({ cls: "las-ai-test-result" });
        resultEl.style.marginTop = "10px";
        resultEl.style.padding = "12px";
        resultEl.style.borderRadius = "6px";
        resultEl.style.display = "none";
    }

    /**
     * 测试 AI API 连接
     */
    private async testAIConnection(btn: any, containerEl: HTMLElement): Promise<void> {
        const settings = this.plugin.settings;
        const resultEl = containerEl.querySelector(".las-ai-test-result") as HTMLElement;

        if (!settings.aiEndpoint) { new Notice("⚠️ 请先填写 API 地址"); return; }
        if (!settings.aiApiKey) { new Notice("⚠️ 请先填写 API Key"); return; }

        btn.setDisabled(true);
        btn.setButtonText("测试中...");
        resultEl.style.display = "block";
        resultEl.style.backgroundColor = "var(--background-secondary)";
        resultEl.style.border = "1px solid var(--background-modifier-border)";
        resultEl.innerHTML = "<div style='color:var(--text-muted)'>⏳ 正在测试连接...</div>";

        const startTime = Date.now();

        try {
            const requestBody = {
                model: settings.aiModel,
                messages: [
                    { role: "system", content: "你是一个测试助手。" },
                    { role: "user", content: "请回复：连接成功" },
                ],
                temperature: 0,
                max_tokens: 20,
            };

            const actualEndpoint = normalizeChatEndpoint(settings.aiEndpoint);
            console.log("[AI测试] 原始URL:", settings.aiEndpoint);
            console.log("[AI测试] 补全URL:", actualEndpoint);
            console.log("[AI测试] 模型:", settings.aiModel);
            console.log("[AI测试] 请求体:", JSON.stringify(requestBody, null, 2));

            const response = await requestUrl({
                url: actualEndpoint,
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${settings.aiApiKey}`,
                },
                body: JSON.stringify(requestBody),
            });

            const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
            console.log("[AI测试] 状态码:", response.status);
            console.log("[AI测试] 完整响应:", JSON.stringify(response.json, null, 2));

            if (response.status === 200) {
                const data = response.json;
                const reply = data?.choices?.[0]?.message?.content || "(无回复)";
                const actualModel = data?.model || "(未知)";
                const requestedModel = settings.aiModel;
                const usage = data?.usage;

                resultEl.style.backgroundColor = "rgba(0, 200, 83, 0.1)";
                resultEl.style.border = "1px solid rgba(0, 200, 83, 0.4)";
                resultEl.innerHTML = "";

                const titleEl = resultEl.createEl("div");
                titleEl.style.fontWeight = "bold";
                titleEl.style.marginBottom = "6px";
                titleEl.textContent = `✅ 连接成功！(${elapsed}s)`;

                // 模型信息（突出显示）
                const modelBox = resultEl.createDiv();
                modelBox.style.background = "var(--background-primary)";
                modelBox.style.padding = "8px 12px";
                modelBox.style.borderRadius = "4px";
                modelBox.style.marginBottom = "6px";

                modelBox.createEl("div", { text: `API 返回模型: ${actualModel}` }).style.cssText = "font-weight:600;font-size:14px;color:var(--text-accent)";
                if (actualModel !== requestedModel) {
                    modelBox.createEl("div", { text: `你配置的模型: ${requestedModel}` }).style.cssText = "font-size:12px;color:var(--text-muted)";
                    modelBox.createEl("div", { text: `⚠️ API 返回的模型名与你配置的不同，建议点击下方按钮更新` }).style.cssText = "font-size:11px;color:var(--text-warning);margin-top:4px";

                    // 提供“使用返回模型”按钮
                    const useBtn = resultEl.createEl("button", { text: `使用模型: ${actualModel}` });
                    useBtn.style.cssText = "margin-top:6px;font-size:12px;cursor:pointer";
                    useBtn.addEventListener("click", async () => {
                        this.plugin.settings.aiModel = actualModel;
                        await this.plugin.saveSettings();
                        new Notice(`✅ 模型已更新为: ${actualModel}`);
                        useBtn.textContent = `✅ 已更新为: ${actualModel}`;
                        useBtn.disabled = true;
                        // 刷新设置面板
                        this.display();
                    });
                }

                resultEl.createEl("div", { text: `AI 回复: ${reply}` }).style.marginTop = "4px";

                if (usage) {
                    const usageEl = resultEl.createEl("div", {
                        text: `Token: ${usage.prompt_tokens || "?"} + ${usage.completion_tokens || "?"} = ${usage.total_tokens || "?"}`,
                    });
                    usageEl.style.cssText = "font-size:11px;color:var(--text-muted);margin-top:4px";
                }

                new Notice(`✅ AI 连接成功！模型: ${actualModel} (${elapsed}s)`);
            } else {
                throw new Error(`HTTP ${response.status}: ${response.text?.slice(0, 300) || "未知错误"}`);
            }
        } catch (error) {
            const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
            const errorMsg = error.message || String(error);
            console.error("[AI测试] 失败:", error);

            resultEl.style.backgroundColor = "rgba(255, 0, 0, 0.08)";
            resultEl.style.border = "1px solid rgba(255, 0, 0, 0.3)";
            resultEl.innerHTML = "";

            const titleEl = resultEl.createEl("div");
            titleEl.style.fontWeight = "bold";
            titleEl.textContent = `❌ 连接失败 (${elapsed}s)`;

            resultEl.createEl("div", { text: errorMsg }).style.cssText = "font-size:12px;margin-top:4px;word-break:break-all";

            const hintEl = resultEl.createEl("div", {
                text: "💡 常见: API地址错误 | Key无效 | 模型名错误(尝试点'获取模型列表') | 网络问题",
            });
            hintEl.style.cssText = "font-size:11px;color:var(--text-muted);margin-top:6px";

            new Notice(`❌ AI 连接失败: ${errorMsg}`);
        } finally {
            btn.setDisabled(false);
            btn.setButtonText("测试连接");
        }
    }

    /**
     * 获取 API 可用模型列表
     */
    private async fetchModelList(btn: any, containerEl: HTMLElement): Promise<void> {
        const settings = this.plugin.settings;
        const resultEl = containerEl.querySelector(".las-ai-test-result") as HTMLElement;

        if (!settings.aiEndpoint) { new Notice("⚠️ 请先填写 API 地址"); return; }
        if (!settings.aiApiKey) { new Notice("⚠️ 请先填写 API Key"); return; }

        btn.setDisabled(true);
        btn.setButtonText("获取中...");
        resultEl.style.display = "block";
        resultEl.style.backgroundColor = "var(--background-secondary)";
        resultEl.style.border = "1px solid var(--background-modifier-border)";
        resultEl.innerHTML = "<div style='color:var(--text-muted)'>⏳ 正在获取模型列表...</div>";

        try {
            // 从 chat/completions 端点推断 models 端点
            const modelsUrl = inferModelsEndpoint(settings.aiEndpoint);
            console.log("[模型列表] 请求 URL:", modelsUrl);

            const response = await requestUrl({
                url: modelsUrl,
                method: "GET",
                headers: {
                    Authorization: `Bearer ${settings.aiApiKey}`,
                },
            });

            const data = response.json;
            console.log("[模型列表] 响应:", JSON.stringify(data, null, 2));

            const models: string[] = [];
            if (data?.data && Array.isArray(data.data)) {
                for (const m of data.data) {
                    if (m.id) models.push(m.id);
                }
            } else if (data?.models && Array.isArray(data.models)) {
                for (const m of data.models) {
                    if (typeof m === "string") models.push(m);
                    else if (m.id) models.push(m.id);
                }
            }

            resultEl.style.backgroundColor = "rgba(0, 122, 255, 0.08)";
            resultEl.style.border = "1px solid rgba(0, 122, 255, 0.3)";
            resultEl.innerHTML = "";

            if (models.length === 0) {
                resultEl.createEl("div", { text: "⚠️ 未找到可用模型，API 可能不支持模型列表接口" }).style.fontWeight = "bold";
                // 显示原始响应供参考
                resultEl.createEl("div", { text: `原始响应: ${JSON.stringify(data).slice(0, 500)}` }).style.cssText = "font-size:11px;color:var(--text-muted);margin-top:6px;word-break:break-all";
            } else {
                const titleEl = resultEl.createEl("div");
                titleEl.style.fontWeight = "bold";
                titleEl.style.marginBottom = "8px";
                titleEl.textContent = `📦 可用模型 (${models.length} 个)：`;

                const currentModel = settings.aiModel;

                const listEl = resultEl.createDiv();
                listEl.style.maxHeight = "300px";
                listEl.style.overflow = "auto";

                models.sort();
                for (const modelId of models) {
                    const itemEl = listEl.createDiv();
                    itemEl.style.cssText = "display:flex;align-items:center;justify-content:space-between;padding:4px 8px;border-bottom:1px solid var(--background-modifier-border)";

                    const isCurrent = modelId === currentModel;
                    const nameEl = itemEl.createEl("span", { text: modelId });
                    nameEl.style.cssText = isCurrent
                        ? "font-weight:600;color:var(--text-accent);font-size:13px"
                        : "font-size:13px";

                    if (isCurrent) {
                        itemEl.createEl("span", { text: "✅ 当前" }).style.cssText = "font-size:11px;color:var(--text-accent)";
                    } else {
                        const useBtn = itemEl.createEl("button", { text: "选用" });
                        useBtn.style.cssText = "font-size:11px;padding:2px 8px;cursor:pointer";
                        useBtn.addEventListener("click", async () => {
                            this.plugin.settings.aiModel = modelId;
                            await this.plugin.saveSettings();
                            new Notice(`✅ 模型已切换为: ${modelId}`);
                            // 刷新显示
                            this.display();
                        });
                    }
                }
            }

            new Notice(`📦 获取到 ${models.length} 个可用模型`);
        } catch (error) {
            const errorMsg = error.message || String(error);
            console.error("[模型列表] 失败:", error);

            resultEl.style.backgroundColor = "rgba(255, 0, 0, 0.08)";
            resultEl.style.border = "1px solid rgba(255, 0, 0, 0.3)";
            resultEl.innerHTML = "";
            resultEl.createEl("div", { text: `❌ 获取模型列表失败` }).style.fontWeight = "bold";
            resultEl.createEl("div", { text: errorMsg }).style.cssText = "font-size:12px;margin-top:4px;word-break:break-all";
            resultEl.createEl("div", { text: "💡 部分 API 不支持模型列表接口，可手动填写模型名" }).style.cssText = "font-size:11px;color:var(--text-muted);margin-top:6px";

            new Notice(`❌ 获取模型列表失败: ${errorMsg}`);
        } finally {
            btn.setDisabled(false);
            btn.setButtonText("获取模型列表");
        }
    }
}
