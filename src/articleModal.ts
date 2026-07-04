import { App, Modal, Notice } from "obsidian";
import { FetchedArticle } from "./fetcher";
import { LinkAutoSaveSettings } from "./settings";
import { analyzeArticle, AIAnalysisResult } from "./aiAnalyzer";

export interface ArticleConfirmResult {
    confirmed: boolean;
    title: string;
    category: string;
    tags: string[];
    userNotes: string;
    analysis: AIAnalysisResult | null;
}

/**
 * 文章确认弹窗：展示抓取结果 + AI 五维分析 + 我的观点
 */
export class ArticleConfirmModal extends Modal {
    private article: FetchedArticle;
    private settings: LinkAutoSaveSettings;
    private result: ArticleConfirmResult;
    private resolvePromise: (result: ArticleConfirmResult) => void;

    constructor(app: App, article: FetchedArticle, settings: LinkAutoSaveSettings) {
        super(app);
        this.article = article;
        this.settings = settings;
        this.result = {
            confirmed: false,
            title: article.title,
            category: article.category,
            tags: article.tags,
            userNotes: "",
            analysis: null,
        };
        this.resolvePromise = () => {};
    }

    async open(): Promise<ArticleConfirmResult> {
        return new Promise<ArticleConfirmResult>((resolve) => {
            this.resolvePromise = resolve;
            super.open();
        });
    }

    onOpen(): void {
        const { contentEl } = this;
        contentEl.empty();
        contentEl.addClass("uuky-link-auto-save-modal");
        this.addStyles();

        // ===== 标题区 =====
        const headerEl = contentEl.createDiv({ cls: "las-header" });
        headerEl.createEl("h2", { text: "📄 文章抓取确认" });

        // 来源信息
        const metaEl = contentEl.createDiv({ cls: "las-meta" });
        metaEl.createEl("p", {
            text: `🔗 ${this.article.siteName} | ✍️ ${this.article.author || "未知作者"} | 🖼️ ${this.article.images.length} 张图片`,
        });
        metaEl.createEl("p", { cls: "las-url", text: this.article.url });

        // ===== 文章标题（可编辑） =====
        const titleSection = contentEl.createDiv({ cls: "las-section" });
        titleSection.createEl("h3", { text: "📝 文章标题" });
        const titleInput = titleSection.createEl("input", {
            type: "text",
            value: this.article.title,
        });
        Object.assign(titleInput.style, {
            width: "100%", padding: "8px", fontSize: "15px",
            border: "1px solid var(--background-modifier-border)", borderRadius: "4px",
            boxSizing: "border-box",
        });
        titleInput.addEventListener("input", () => { this.result.title = titleInput.value; });

        // ===== 分类（可编辑，AI 分析后自动更新） =====
        const catSection = contentEl.createDiv({ cls: "las-section" });
        catSection.createEl("h3", { text: "📂 分类" });
        const catInput = catSection.createEl("input", {
            type: "text",
            value: this.article.category,
        });
        Object.assign(catInput.style, {
            width: "100%", padding: "8px",
            border: "1px solid var(--background-modifier-border)", borderRadius: "4px",
            boxSizing: "border-box",
        });
        catInput.addEventListener("input", () => { this.result.category = catInput.value; });

        // ===== 标签 =====
        const tagSection = contentEl.createDiv({ cls: "las-section" });
        tagSection.createEl("h3", { text: "🏷️ 标签" });
        const tagContainer = tagSection.createDiv({ cls: "las-tags" });
        const renderTags = (tags: string[]) => {
            tagContainer.innerHTML = "";
            tags.forEach((tag) => {
                const tagEl = tagContainer.createSpan();
                tagEl.textContent = `#${tag}`;
                Object.assign(tagEl.style, {
                    display: "inline-block", padding: "2px 8px", margin: "2px 4px",
                    backgroundColor: "var(--interactive-accent)", color: "var(--text-on-accent)",
                    borderRadius: "12px", fontSize: "12px",
                });
            });
        };
        renderTags(this.article.tags);

        // ===== 内容预览 =====
        const previewSection = contentEl.createDiv({ cls: "las-section" });
        previewSection.createEl("h3", { text: "📖 内容预览" });
        const previewEl = previewSection.createDiv();
        Object.assign(previewEl.style, {
            maxHeight: "200px", overflow: "auto",
            border: "1px solid var(--background-modifier-border)", borderRadius: "4px",
            padding: "10px", backgroundColor: "var(--background-secondary)",
        });
        const previewPre = previewEl.createEl("pre");
        Object.assign(previewPre.style, {
            whiteSpace: "pre-wrap", wordBreak: "break-word", fontSize: "12px",
            lineHeight: "1.5", margin: "0",
        });
        const previewText = this.article.content.slice(0, 1500);
        previewPre.textContent = previewText + (this.article.content.length > 1500 ? "\n\n...(截断)" : "");

        // ===== AI 五维分析区 =====
        const aiSection = contentEl.createDiv({ cls: "las-section" });
        const aiHeader = aiSection.createDiv();
        aiHeader.style.cssText = "display:flex;align-items:center;gap:10px;margin-bottom:8px";
        aiHeader.createEl("h3", { text: "🤖 AI 五维分析" }).style.margin = "0";

        const aiBtn = aiHeader.createEl("button", { text: "开始分析", cls: "mod-cta" });
        aiBtn.style.cssText = "font-size:12px;padding:4px 12px;cursor:pointer";

        const aiResultEl = aiSection.createDiv({ cls: "las-ai-analysis" });
        aiResultEl.style.cssText = "display:none;border:1px solid var(--background-modifier-border);border-radius:6px;padding:12px;background:var(--background-secondary)";

        // AI 分析按钮点击
        aiBtn.addEventListener("click", async () => {
            aiBtn.disabled = true;
            aiBtn.textContent = "分析中...";
            aiResultEl.style.display = "block";
            aiResultEl.innerHTML = "<div style='color:var(--text-muted)'>⏳ AI 正在分析文章...</div>";

            try {
                const analysis = await analyzeArticle(this.article, this.settings);
                this.result.analysis = analysis;

                // 自动更新分类
                if (analysis.category) {
                    catInput.value = analysis.category;
                    this.result.category = analysis.category;
                }
                // 自动更新标签
                if (analysis.tags.length > 0) {
                    this.result.tags = analysis.tags;
                    renderTags(analysis.tags);
                }

                // 渲染分析结果
                aiResultEl.innerHTML = "";
                this.renderAnalysisResult(aiResultEl, analysis);

                aiBtn.textContent = "✅ 分析完成";
            } catch (error) {
                const msg = error.message || String(error);
                aiResultEl.innerHTML = "";
                aiResultEl.createEl("div", { text: `❌ 分析失败: ${msg}` }).style.color = "var(--text-error)";
                aiBtn.textContent = "重试分析";
                aiBtn.disabled = false;
            }
        });

        // ===== 我的观点 =====
        const notesSection = contentEl.createDiv({ cls: "las-section" });
        notesSection.createEl("h3", { text: "💬 我的观点（可选）" });
        const notesArea = notesSection.createEl("textarea", {
            attr: { placeholder: "输入你对这篇文章的观点、笔记...", rows: "4" },
        });
        Object.assign(notesArea.style, {
            width: "100%", padding: "10px",
            border: "1px solid var(--background-modifier-border)", borderRadius: "4px",
            resize: "vertical", fontSize: "14px", lineHeight: "1.6", boxSizing: "border-box",
        });
        notesArea.addEventListener("input", () => { this.result.userNotes = notesArea.value; });

        // ===== 按钮区 =====
        const btnSection = contentEl.createDiv();
        btnSection.style.cssText = "display:flex;justify-content:flex-end;gap:10px;margin-top:16px;padding-top:16px;border-top:1px solid var(--background-modifier-border)";

        const cancelBtn = btnSection.createEl("button", { text: "取消", cls: "mod-warning" });
        cancelBtn.addEventListener("click", () => {
            this.result.confirmed = false;
            this.close();
        });

        const confirmBtn = btnSection.createEl("button", { text: "✅ 确认保存", cls: "mod-cta" });
        confirmBtn.addEventListener("click", () => {
            if (!this.result.title.trim()) { new Notice("请填写文章标题！"); return; }
            if (!this.result.category.trim()) { new Notice("请填写文章分类！"); return; }
            this.result.confirmed = true;
            this.close();
        });
    }

    /**
     * 渲染 AI 五维分析结果
     */
    private renderAnalysisResult(container: HTMLElement, a: AIAnalysisResult): void {
        // 评分大字
        const scoreRow = container.createDiv();
        scoreRow.style.cssText = "display:flex;align-items:center;gap:12px;margin-bottom:10px";

        const scoreBox = scoreRow.createDiv();
        scoreBox.style.cssText = "width:56px;height:56px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:22px;font-weight:bold;color:#fff";
        const scoreColor = a.recreationScore >= 8 ? "#00c853" : a.recreationScore >= 6 ? "#ff9800" : "#f44336";
        scoreBox.style.backgroundColor = scoreColor;
        scoreBox.textContent = `${a.recreationScore}`;

        const scoreInfo = scoreRow.createDiv();
        scoreInfo.createEl("div", { text: `二创评分: ${a.recreationScore}/10` }).style.cssText = "font-weight:600;font-size:15px";
        scoreInfo.createEl("div", { text: a.recreationReason }).style.cssText = "font-size:12px;color:var(--text-muted)";

        // 分析详情
        const details = [
            { icon: "📂", label: "分类", value: a.category },
            { icon: "🏷️", label: "标签", value: a.tags.join(", ") },
            { icon: "🎯", label: "角度分析", value: a.angle },
            { icon: "🔥", label: "爆点分析", value: a.hotPoints },
        ];

        for (const item of details) {
            const row = container.createDiv();
            row.style.cssText = "display:flex;gap:8px;padding:6px 0;border-bottom:1px solid var(--background-modifier-border)";
            row.createEl("span", { text: item.icon }).style.cssText = "flex-shrink:0;width:24px";
            const textWrap = row.createDiv();
            textWrap.createEl("span", { text: item.label }).style.cssText = "font-weight:600;font-size:12px;color:var(--text-muted);margin-right:6px";
            textWrap.createEl("span", { text: item.value }).style.cssText = "font-size:13px";
        }
    }

    onClose(): void {
        this.contentEl.empty();
        this.resolvePromise(this.result);
    }

    private addStyles(): void {
        const styleId = "uuky-link-auto-save-modal-styles";
        if (document.getElementById(styleId)) return;
        const style = document.createElement("style");
        style.id = styleId;
        style.textContent = `
            .uuky-link-auto-save-modal { max-width: 700px; }
            .las-header h2 { margin-bottom: 8px; }
            .las-meta { color: var(--text-muted); font-size: 13px; margin-bottom: 10px; }
            .las-url { word-break: break-all; font-size: 12px; color: var(--text-faint); }
            .las-section { margin-bottom: 12px; }
            .las-section h3 { margin-bottom: 6px; font-size: 14px; color: var(--text-normal); }
        `;
        document.head.appendChild(style);
    }
}
