import { requestUrl, Notice, Vault, normalizePath } from "obsidian";
import { LinkAutoSaveSettings } from "./settings";
import { FetchedArticle } from "./fetcher";
import { AIAnalysisResult } from "./aiAnalyzer";
import { normalizeChatEndpoint } from "./aiUtils";

/**
 * 文章保存器：负责保存文章 + 下载图片到本地
 */
export class ArticleSaver {
    private settings: LinkAutoSaveSettings;
    private vault: Vault;

    constructor(vault: Vault, settings: LinkAutoSaveSettings) {
        this.vault = vault;
        this.settings = settings;
    }

    /**
     * 保存文章（包含 AI 分析结果）
     */
    async saveArticle(
        article: FetchedArticle,
        confirmedTitle: string,
        confirmedCategory: string,
        confirmedTags: string[],
        userNotes: string,
        analysis: AIAnalysisResult | null
    ): Promise<string> {
        const category = confirmedCategory || this.settings.defaultCategory;
        const filename = sanitizeFilename(confirmedTitle);
        const folderPath = normalizePath(`${this.settings.baseSaveFolder}/${category}`);
        const filePath = normalizePath(`${folderPath}/${filename}.md`);

        await this.ensureFolderExists(folderPath);
        const finalPath = await this.getUniquePath(filePath);

        // 构建 Markdown 内容
        const now = new Date();
        const dateStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;

        // Frontmatter
        const frontmatterLines = [
            "---",
            `title: "${confirmedTitle}"`,
            `source: "${article.url}"`,
            `author: "${article.author || ""}"`,
            `site: "${article.siteName}"`,
            `tags: [${confirmedTags.map((t) => `"${t}"`).join(", ")}]`,
            `category: "${category}"`,
            `date_saved: "${dateStr}"`,
        ];

        // AI 分析结果写入 frontmatter
        if (analysis) {
            frontmatterLines.push(`ai_angle: "${analysis.angle}"`);
            frontmatterLines.push(`ai_hot_points: "${analysis.hotPoints}"`);
            frontmatterLines.push(`ai_recreation_score: ${analysis.recreationScore}`);
            frontmatterLines.push(`ai_recreation_reason: "${analysis.recreationReason}"`);
        }
        frontmatterLines.push("---");

        const frontmatter = frontmatterLines.join("\n");

        // 正文
        let content = `${frontmatter}\n\n# ${confirmedTitle}\n\n${article.content}`;

        // AI 分析章节
        if (analysis) {
            content += `\n\n---\n\n## 🤖 AI 五维分析\n\n`;
            content += `| 维度 | 分析结果 |\n|---|---|\n`;
            content += `| 📂 分类 | ${analysis.category} |\n`;
            content += `| 🏷️ 标签 | ${analysis.tags.join(", ")} |\n`;
            content += `| 🎯 角度分析 | ${analysis.angle} |\n`;
            content += `| 🔥 爆点分析 | ${analysis.hotPoints} |\n`;
            content += `| ⭐ 二创评分 | ${analysis.recreationScore}/10 - ${analysis.recreationReason} |\n`;
        }

        // 我的观点
        if (userNotes) {
            content += `\n\n## 💬 我的观点\n\n${userNotes}\n`;
        }

        // 下载图片到本地
        if (this.settings.saveImagesLocally && article.images.length > 0) {
            const imageFolderPath = normalizePath(`${folderPath}/${this.settings.imageFolder}`);
            await this.ensureFolderExists(imageFolderPath);
            new Notice(`🖼️ 正在下载 ${article.images.length} 张图片...`);
            content = await this.downloadAndReplaceImages(
                content, article.images, imageFolderPath
            );
        }

        await this.vault.create(finalPath, content);
        return finalPath;
    }

    /**
     * 下载图片并替换内容中的 URL
     */
    private async downloadAndReplaceImages(
        content: string,
        imageUrls: string[],
        imageFolderPath: string
    ): Promise<string> {
        let result = content;
        let successCount = 0;
        let failCount = 0;
        const urlToLocalPath = new Map<string, string>();

        for (let i = 0; i < imageUrls.length; i++) {
            const url = imageUrls[i];
            if (!url || url.startsWith("data:")) continue;

            try {
                const localFilename = await this.downloadSingleImage(url, imageFolderPath, i);
                if (localFilename) {
                    const relativePath = `${this.settings.imageFolder}/${localFilename}`;
                    urlToLocalPath.set(url, relativePath);
                    successCount++;
                } else {
                    failCount++;
                }
            } catch (error) {
                console.warn(`图片下载失败 [${i}]: ${url}`, error);
                failCount++;
            }
        }

        if (successCount > 0) {
            new Notice(`🖼️ 图片: ✅${successCount} 成功${failCount > 0 ? ` ❌${failCount} 失败` : ""}`);
        }

        // 替换 ![alt](url) 格式
        result = result.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (match, alt, url) => {
            const localPath = urlToLocalPath.get(url);
            return localPath ? `![${alt}](${localPath})` : match;
        });

        // 替换其他出现的原始 URL
        for (const [url, localPath] of urlToLocalPath.entries()) {
            if (result.includes(url)) {
                result = result.replace(new RegExp(escapeRegex(url), "g"), localPath);
            }
        }

        return result;
    }

    /**
     * 下载单张图片
     */
    private async downloadSingleImage(
        url: string, folderPath: string, index: number
    ): Promise<string | null> {
        try {
            const response = await requestUrl({
                url,
                method: "GET",
                headers: {
                    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
                    Referer: new URL(url).origin,
                },
            });

            if (response.status !== 200) return null;

            const ext = this.getImageExtension(url, response.headers);
            const baseName = this.getImageBaseName(url) || `image_${index + 1}`;
            let filename = `${baseName}${ext}`;

            let filePath = normalizePath(`${folderPath}/${filename}`);
            let counter = 1;
            while (this.vault.getAbstractFileByPath(filePath)) {
                filename = `${baseName}_${counter}${ext}`;
                filePath = normalizePath(`${folderPath}/${filename}`);
                counter++;
            }

            await this.vault.createBinary(filePath, response.arrayBuffer);
            return filename;
        } catch (error) {
            console.warn(`图片下载异常: ${url}`, error);
            return null;
        }
    }

    private getImageExtension(url: string, headers: Record<string, string>): string {
        try {
            const pathname = new URL(url).pathname;
            const extMatch = pathname.match(/\.(png|jpe?g|gif|webp|svg|bmp|ico|avif|tiff?)(\?|$)/i);
            if (extMatch) return "." + extMatch[1].toLowerCase().replace("jpeg", "jpg").replace("tiff", "tif");
        } catch {}
        const contentType = headers?.["content-type"] || headers?.["Content-Type"] || "";
        const typeMap: Record<string, string> = {
            "image/png": ".png", "image/jpeg": ".jpg", "image/jpg": ".jpg",
            "image/gif": ".gif", "image/webp": ".webp", "image/svg+xml": ".svg",
            "image/bmp": ".bmp", "image/avif": ".avif", "image/tiff": ".tif",
        };
        for (const [type, ext] of Object.entries(typeMap)) {
            if (contentType.includes(type)) return ext;
        }
        return ".png";
    }

    private getImageBaseName(url: string): string {
        try {
            const pathname = new URL(url).pathname;
            const filename = pathname.split("/").pop() || "";
            const baseName = filename.replace(/\.[^.]+$/, "").replace(/[?#].*$/, "");
            return baseName.replace(/[\\/:*?"<>|]/g, "_").replace(/\s+/g, "_").slice(0, 80) || "image";
        } catch { return "image"; }
    }

    private async ensureFolderExists(folderPath: string): Promise<void> {
        if (!this.vault.getAbstractFileByPath(folderPath)) {
            await this.vault.createFolder(folderPath);
        }
    }

    private async getUniquePath(filePath: string): Promise<string> {
        let finalPath = filePath;
        let counter = 1;
        if (this.vault.getAbstractFileByPath(finalPath)) {
            const ext = ".md";
            const base = filePath.slice(0, -ext.length);
            while (this.vault.getAbstractFileByPath(finalPath)) {
                finalPath = `${base} (${counter})${ext}`;
                counter++;
            }
        }
        return finalPath;
    }
}

function sanitizeFilename(name: string): string {
    return name.replace(/[\\/:*?"<>|]/g, "").replace(/\s+/g, " ").trim().slice(0, 150);
}

function escapeRegex(str: string): string {
    return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
