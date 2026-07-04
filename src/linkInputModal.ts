import { App, Modal, Notice } from "obsidian";

/**
 * 链接输入弹窗：点击左侧 Ribbon 图标后弹出
 * 提供输入框粘贴链接，支持批量多个链接
 */
export class LinkInputModal extends Modal {
    private onSubmit: (urls: string[]) => void;

    constructor(app: App, onSubmit: (urls: string[]) => void) {
        super(app);
        this.onSubmit = onSubmit;
    }

    onOpen(): void {
        const { contentEl } = this;
        contentEl.empty();

        // 样式注入
        this.injectStyles();

        contentEl.addClass("las-input-modal");

        // 标题
        const header = contentEl.createDiv({ cls: "las-input-header" });
        const iconSpan = header.createSpan({ cls: "las-input-icon" });
        iconSpan.textContent = "🔗";
        header.createEl("h3", { text: "抓取文章" });
        header.createEl("p", {
            cls: "las-input-desc",
            text: "粘贴文章链接，每行一个（支持批量抓取）",
        });

        // 输入框
        const textarea = contentEl.createEl("textarea", {
            cls: "las-url-textarea",
            attr: {
                placeholder: "https://example.com/article-1\nhttps://example.com/article-2\n...",
                rows: "5",
                spellcheck: "false",
            },
        });

        // 自动聚焦并尝试粘贴剪贴板内容
        setTimeout(async () => {
            textarea.focus();
            try {
                const clipText = await navigator.clipboard.readText();
                if (clipText && /https?:\/\//i.test(clipText)) {
                    textarea.value = clipText.trim();
                    textarea.select();
                }
            } catch {
                // 剪贴板读取失败不阻断
            }
        }, 100);

        // 提示区域
        const hintEl = contentEl.createDiv({ cls: "las-input-hint" });
        hintEl.textContent = "💡 快捷键：Ctrl+Enter 提交 | Esc 取消";

        // 按钮区
        const btnRow = contentEl.createDiv({ cls: "las-input-btns" });

        const cancelBtn = btnRow.createEl("button", { text: "取消" });
        cancelBtn.addEventListener("click", () => this.close());

        const pasteBtn = btnRow.createEl("button", { text: "📋 从剪贴板粘贴" });
        pasteBtn.addEventListener("click", async () => {
            try {
                const clipText = await navigator.clipboard.readText();
                textarea.value = clipText.trim();
                textarea.focus();
            } catch {
                new Notice("⚠️ 无法读取剪贴板");
            }
        });

        const submitBtn = btnRow.createEl("button", {
            text: "🚀 开始抓取",
            cls: "mod-cta",
        });
        submitBtn.addEventListener("click", () => this.handleSubmit(textarea.value));

        // 键盘快捷键
        textarea.addEventListener("keydown", (e: KeyboardEvent) => {
            if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                e.preventDefault();
                this.handleSubmit(textarea.value);
            }
        });
    }

    onClose(): void {
        this.contentEl.empty();
    }

    private handleSubmit(input: string): void {
        const urlRegex = /https?:\/\/[^\s<>"{}|\\^`\[\]]+/gi;
        const urls = input.match(urlRegex) || [];

        if (urls.length === 0) {
            new Notice("⚠️ 请输入至少一个有效的 URL 链接");
            return;
        }

        this.close();
        this.onSubmit(urls);
    }

    private injectStyles(): void {
        const styleId = "las-input-modal-styles";
        if (document.getElementById(styleId)) return;

        const style = document.createElement("style");
        style.id = styleId;
        style.textContent = `
            .las-input-modal {
                max-width: 520px;
                padding: 20px !important;
            }
            .las-input-header {
                text-align: center;
                margin-bottom: 16px;
            }
            .las-input-header h3 {
                display: inline-block;
                margin: 4px 0 6px 0;
                font-size: 18px;
            }
            .las-input-icon {
                font-size: 28px;
                display: block;
                margin-bottom: 2px;
            }
            .las-input-desc {
                color: var(--text-muted);
                font-size: 13px;
                margin: 0;
            }
            .las-url-textarea {
                width: 100%;
                min-height: 120px;
                padding: 12px;
                border: 1px solid var(--background-modifier-border);
                border-radius: 8px;
                font-family: var(--font-monospace);
                font-size: 13px;
                line-height: 1.6;
                resize: vertical;
                background: var(--background-secondary);
                color: var(--text-normal);
                box-sizing: border-box;
                outline: none;
                transition: border-color 0.2s;
            }
            .las-url-textarea:focus {
                border-color: var(--interactive-accent);
                box-shadow: 0 0 0 2px rgba(var(--interactive-accent-rgb), 0.15);
            }
            .las-input-hint {
                text-align: center;
                color: var(--text-faint);
                font-size: 12px;
                margin: 10px 0 14px 0;
            }
            .las-input-btns {
                display: flex;
                justify-content: flex-end;
                gap: 8px;
                padding-top: 12px;
                border-top: 1px solid var(--background-modifier-border);
            }
            .las-input-btns button.mod-cta {
                font-weight: 600;
            }
        `;
        document.head.appendChild(style);
    }
}
