import { Plugin, Notice, MarkdownView, Editor } from "obsidian";
import {
    LinkAutoSaveSettings,
    DEFAULT_SETTINGS,
    LinkAutoSaveSettingTab,
} from "./settings";
import { fetchArticle, FetchedArticle } from "./fetcher";
import { ArticleConfirmModal, ArticleConfirmResult } from "./articleModal";
import { ArticleSaver } from "./saver";
import { LinkInputModal } from "./linkInputModal";

/** URL 正则：匹配 http/https 链接 */
const URL_REGEX = /https?:\/\/[^\s<>"{}|\\^`\[\]]+/gi;

export default class LinkAutoSavePlugin extends Plugin {
    settings: LinkAutoSaveSettings = DEFAULT_SETTINGS;

    async onload() {
        await this.loadSettings();

        // 注册设置面板
        this.addSettingTab(new LinkAutoSaveSettingTab(this.app, this));

        // 添加左侧 Ribbon 图标
        this.addRibbonIcon("link", "抓取文章 - UUKY-LinkAutoSave", () => {
            this.openLinkInputDialog();
        });

        // 注册命令：手动触发
        this.addCommand({
            id: "fetch-and-save-link",
            name: "抓取并保存链接文章",
            editorCallback: async (editor: Editor, view: MarkdownView) => {
                const url = this.extractUrlFromSelection(editor);
                if (!url) { new Notice("⚠️ 请先选中或粘贴一个有效的 URL 链接"); return; }
                await this.handleUrl(url);
            },
        });

        // 注册命令：从剪贴板获取链接
        this.addCommand({
            id: "fetch-and-save-clipboard",
            name: "从剪贴板抓取并保存文章",
            callback: async () => {
                try {
                    const text = await navigator.clipboard.readText();
                    const urlMatch = text.match(URL_REGEX);
                    if (!urlMatch || urlMatch.length === 0) {
                        new Notice("⚠️ 剪贴板中没有有效的 URL 链接"); return;
                    }
                    await this.handleUrl(urlMatch[0]);
                } catch (e) {
                    new Notice("⚠️ 无法读取剪贴板内容");
                }
            },
        });

        // 监听粘贴事件
        this.registerEvent(
            this.app.workspace.on("editor-paste", (evt: ClipboardEvent, editor: Editor) => {
                if (!this.settings.autoPopOnPaste) return;
                const pastedText = evt.clipboardData?.getData("text/plain") || "";
                const urlMatch = pastedText.match(URL_REGEX);
                if (urlMatch && urlMatch.length > 0) {
                    const url = urlMatch[0];
                    const isLikelyLinkPaste =
                        pastedText.trim() === url || pastedText.trim().length < url.length + 20;
                    if (isLikelyLinkPaste) {
                        setTimeout(async () => {
                            new Notice(`🔗 检测到链接，正在抓取文章...`);
                            await this.handleUrl(url);
                        }, 300);
                    }
                }
            })
        );

        console.log("UUKY-LinkAutoSave 插件已加载");
    }

    onunload() {
        console.log("UUKY-LinkAutoSave 插件已卸载");
    }

    private openLinkInputDialog(): void {
        const modal = new LinkInputModal(this.app, async (urls: string[]) => {
            if (urls.length === 1) {
                await this.handleUrl(urls[0]);
            } else {
                new Notice(`📦 批量抓取 ${urls.length} 篇文章...`);
                for (let i = 0; i < urls.length; i++) {
                    new Notice(`⏳ [${i + 1}/${urls.length}] 正在抓取...`);
                    await this.handleUrl(urls[i]);
                }
                new Notice(`✅ 批量抓取完成，共 ${urls.length} 篇`);
            }
        });
        modal.open();
    }

    async loadSettings() {
        this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
    }

    async saveSettings() {
        await this.saveData(this.settings);
    }

    private extractUrlFromSelection(editor: Editor): string | null {
        const selection = editor.getSelection().trim();
        if (selection) {
            const match = selection.match(URL_REGEX);
            if (match) return match[0];
        }
        const line = editor.getCursor();
        const lineText = editor.getLine(line.line);
        const lineMatch = lineText.match(URL_REGEX);
        if (lineMatch) return lineMatch[0];
        return null;
    }

    /**
     * 处理一个 URL：抓取 → 确认弹窗（含AI分析）→ 保存
     */
    private async handleUrl(url: string): Promise<void> {
        let article: FetchedArticle;

        // 1. 抓取文章
        try {
            new Notice("⏳ 正在抓取文章内容，请稍候...");
            article = await fetchArticle(url);
        } catch (error) {
            console.error("文章抓取失败:", error);
            new Notice(`❌ 文章抓取失败：${error.message}`);
            return;
        }

        new Notice(`✅ 文章抓取成功：${article.title}`);

        // 2. 弹出确认窗口（内含 AI 五维分析按钮）
        const modal = new ArticleConfirmModal(this.app, article, this.settings);
        const result: ArticleConfirmResult = await modal.open();

        if (!result.confirmed) {
            new Notice("❌ 已取消保存");
            return;
        }

        // 3. 保存文章
        const saver = new ArticleSaver(this.app.vault, this.settings);

        try {
            const savedPath = await saver.saveArticle(
                article,
                result.title,
                result.category,
                result.tags,
                result.userNotes,
                result.analysis
            );

            new Notice(`✅ 文章已保存至：${savedPath}`);

            // 尝试打开保存的文件
            const file = this.app.vault.getAbstractFileByPath(savedPath);
            if (file) {
                await this.app.workspace.getLeaf(false).openFile(file as any);
            }
        } catch (error) {
            console.error("文章保存失败:", error);
            new Notice(`❌ 保存失败：${error.message}`);
        }
    }
}
