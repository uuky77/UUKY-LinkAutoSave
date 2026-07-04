import { requestUrl } from "obsidian";
import { parseHTML } from "linkedom";

export interface FetchedArticle {
    title: string;
    url: string;
    content: string;
    excerpt: string;
    author: string;
    siteName: string;
    images: string[];
    tags: string[];
    category: string;
}

/**
 * 从 URL 抓取文章全文、元数据、标签、分类、图片
 * 使用自定义提取策略（不依赖 Readability，避免 linkedom 兼容性问题）
 */
export async function fetchArticle(url: string): Promise<FetchedArticle> {
    // 1. 请求 HTML
    const response = await requestUrl({
        url,
        method: "GET",
        headers: {
            "User-Agent":
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
            Accept:
                "text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8",
            "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
        },
    });

    const html = response.text;
    if (!html) throw new Error("无法获取页面内容");

    // 2. 解析 DOM
    const { document: doc } = parseHTML(html);

    // 3. 提取 JSON-LD 结构化数据
    const jsonLd = extractJsonLd(doc);

    // 4. 提取 meta 信息
    const meta = extractMetaTags(doc);

    // 5. 提取作者（多策略）
    const author = extractAuthor(doc, meta, jsonLd);

    // 6. 提取正文内容（多策略）
    const contentResult = extractContent(doc, url);

    // 7. 提取标题（多策略）
    const title =
        jsonLd.headline ||
        meta.title ||
        extractTitleFromDom(doc) ||
        "未知标题";

    // 8. 提取分类
    const category = detectCategory(doc, meta, jsonLd);

    return {
        title: cleanText(title),
        url,
        content: contentResult.markdown,
        excerpt: jsonLd.description || meta.description || contentResult.excerpt || "",
        author: cleanText(author),
        siteName: meta.siteName || jsonLd.siteName || getHostname(url),
        images: contentResult.images,
        tags: [...new Set([...meta.tags, ...(jsonLd.tags || [])])],
        category: category || "未分类",
    };
}

// ========== JSON-LD 解析 ==========

function extractJsonLd(doc: any): {
    headline: string;
    description: string;
    author: string;
    siteName: string;
    tags: string[];
    articleSection: string;
    images: string[];
} {
    const result = {
        headline: "",
        description: "",
        author: "",
        siteName: "",
        tags: [] as string[],
        articleSection: "",
        images: [] as string[],
    };

    try {
        const scripts = doc.querySelectorAll('script[type="application/ld+json"]');
        for (const script of Array.from(scripts) as any[]) {
            const text = script.textContent || "";
            let data: any;
            try {
                data = JSON.parse(text);
            } catch {
                continue;
            }
            // 处理数组形式
            if (Array.isArray(data)) data = data[0];
            // 处理 @graph 形式
            if (data["@graph"]) {
                const article = data["@graph"].find(
                    (item: any) =>
                        item["@type"] === "Article" ||
                        item["@type"] === "NewsArticle" ||
                        item["@type"] === "BlogPosting" ||
                        item["@type"] === "WebPage"
                );
                if (article) data = article;
            }

            if (data.headline) result.headline = data.headline;
            if (data.description) result.description = data.description;
            if (data.articleSection) result.articleSection = data.articleSection;

            // 作者
            if (data.author) {
                if (typeof data.author === "string") {
                    result.author = data.author;
                } else if (data.author.name) {
                    result.author = data.author.name;
                } else if (Array.isArray(data.author)) {
                    result.author = data.author.map((a: any) => a.name || a).join(", ");
                }
            }

            // 发布方/站点名
            if (data.publisher?.name) result.siteName = data.publisher.name;
            if (data.sourceOrganization?.name) result.siteName = data.sourceOrganization.name;

            // 关键词/标签
            if (data.keywords) {
                if (typeof data.keywords === "string") {
                    result.tags = data.keywords.split(/[,，、]/).map((t: string) => t.trim()).filter(Boolean);
                } else if (Array.isArray(data.keywords)) {
                    result.tags = data.keywords;
                }
            }

            // 图片
            if (data.image) {
                const imgs = Array.isArray(data.image) ? data.image : [data.image];
                result.images = imgs.map((img: any) => (typeof img === "string" ? img : img.url || "")).filter(Boolean);
            }
            if (data.thumbnailUrl) result.images.push(data.thumbnailUrl);
        }
    } catch (e) {
        console.warn("JSON-LD 解析失败:", e);
    }

    return result;
}

// ========== Meta 标签提取 ==========

function extractMetaTags(doc: any): {
    title: string;
    description: string;
    author: string;
    siteName: string;
    tags: string[];
    category: string;
} {
    const getMeta = (...names: string[]): string => {
        for (const name of names) {
            const el =
                doc.querySelector(`meta[property="${name}"]`) ||
                doc.querySelector(`meta[name="${name}"]`) ||
                doc.querySelector(`meta[itemprop="${name}"]`);
            const content = el?.getAttribute("content");
            if (content) return content.trim();
        }
        return "";
    };

    const keywords = getMeta("keywords", "article:tag", "news_keywords");
    const tagList = keywords
        .split(/[,，、;；]+/)
        .map((t: string) => t.trim())
        .filter((t: string) => t.length > 0 && t.length < 40);

    // 额外收集 article:tag（可能有多个 meta 标签）
    const ogTags: string[] = [];
    doc.querySelectorAll('meta[property="article:tag"], meta[name="article:tag"]').forEach((el: any) => {
        const c = el.getAttribute("content");
        if (c) ogTags.push(c.trim());
    });

    return {
        title: getMeta("og:title", "twitter:title", "title") ||
               doc.querySelector("title")?.textContent?.trim() || "",
        description: getMeta("og:description", "twitter:description", "description") || "",
        author: getMeta(
            "og:article:author", "article:author", "author",
            "dc.creator", "DC.creator", "sailthru.author",
            "twitter:creator", "byl", "byline"
        ),
        siteName: getMeta("og:site_name", "application-name", "apple-mobile-web-app-title") || "",
        tags: [...new Set([...tagList, ...ogTags])],
        category: getMeta("article:section", "category", "og:article:section", "topic") || "",
    };
}

// ========== 作者提取（多策略） ==========

function extractAuthor(doc: any, meta: any, jsonLd: any): string {
    // 1. JSON-LD
    if (jsonLd.author) return jsonLd.author;

    // 2. Meta 标签
    if (meta.author) return meta.author;

    // 3. DOM 元素选择器
    const selectors = [
        '[rel="author"]',
        '[class*="author" i]',
        '[class*="byline" i]',
        '[class*="writer" i]',
        '[itemprop="author"]',
        '[data-author]',
        '.post-author',
        '.article-author',
        '.entry-author',
        'a.author',
        'span.author',
        '.by-author a',
        '#author',
    ];

    for (const sel of selectors) {
        try {
            const el = doc.querySelector(sel);
            if (el) {
                const text = (el.getAttribute("data-author") || el.textContent || "").trim();
                // 过滤掉太长的（可能是整个作者区域包含了别的内容）
                if (text && text.length > 0 && text.length < 50) {
                    return text;
                }
            }
        } catch {}
    }

    // 4. 正则从页面文本提取
    const bodyText = doc.body?.textContent || "";
    const authorMatch = bodyText.match(/(?:作者|Author|by|By|撰文|文\/|文：|作者：)\s*[:：]?\s*([^\n,，。]{2,20})/i);
    if (authorMatch) return authorMatch[1].trim();

    return "";
}

// ========== 正文内容提取（多策略） ==========

function extractContent(
    doc: any,
    baseUrl: string
): { markdown: string; images: string[]; excerpt: string } {
    // 策略：按优先级尝试多个内容容器
    const contentSelectors = [
        "article .article-content",
        "article .post-content",
        "article .entry-content",
        "article .article__body",
        "article .post__body",
        "article .content",
        "article .rich_media_content",
        'article [class*="content"]',
        'article [class*="body"]',
        "article",
        '#article',
        '#content',
        '#main-content',
        '.post-content',
        '.entry-content',
        '.article-content',
        '.article-body',
        '.post-body',
        '.rich_media_content',      // 微信公众号
        '#js_content',              // 微信公众号
        '#img-content',             // 微信公众号
        '.markdown-body',           // GitHub
        '.blog-post',
        '.blog-content',
        '.single-post',
        '[role="main"]',
        'main',
        '.main',
        '#main',
    ];

    let contentEl: any = null;
    let bestScore = 0;

    for (const sel of contentSelectors) {
        try {
            const el = doc.querySelector(sel);
            if (!el) continue;

            const text = el.textContent || "";
            const textLen = text.trim().length;
            const imgCount = (el.querySelectorAll("img") || []).length;

            // 评分：文本长度 + 图片数量加分
            const score = textLen + imgCount * 100;

            // 排除导航、侧边栏等非内容区域
            const tag = el.tagName?.toLowerCase() || "";
            const cls = (el.getAttribute("class") || "").toLowerCase();
            const id = (el.getAttribute("id") || "").toLowerCase();

            let penalty = 0;
            if (/sidebar|nav|menu|footer|header|comment|widget|ad|banner|related/i.test(cls + " " + id)) {
                penalty = 10000;
            }

            const finalScore = score - penalty;

            if (finalScore > bestScore && textLen > 100) {
                bestScore = finalScore;
                contentEl = el;
            }
        } catch {}
    }

    // 如果都没找到，用 body
    if (!contentEl) {
        contentEl = doc.body || doc.documentElement;
    }

    // 清理内容区域中的非正文元素
    if (contentEl) {
        const removeSelectors = [
            "script", "style", "noscript", "iframe:not([src*='player'])",
            "nav", ".nav", ".navigation",
            ".sidebar", "#sidebar", ".widget",
            ".comments", "#comments", ".comment-section",
            ".social-share", ".share-buttons",
            ".related-posts", ".recommendations",
            ".ad", ".advertisement", "[class*='ad-wrap']",
            ".pagination", ".pager",
            "footer", ".footer",
            ".breadcrumb", ".breadcrumbs",
            ".cookie-banner", ".popup",
            ".author-bio", ".author-info",
        ];
        for (const sel of removeSelectors) {
            try {
                contentEl.querySelectorAll(sel).forEach((el: any) => {
                    el.parentNode?.removeChild(el);
                });
            } catch {}
        }
    }

    // 提取图片列表
    const images: string[] = [];
    try {
        contentEl.querySelectorAll("img, picture source[srcset]").forEach((el: any) => {
            const src =
                el.getAttribute("src") ||
                el.getAttribute("data-src") ||
                el.getAttribute("data-lazy-src") ||
                el.getAttribute("data-original") ||
                el.getAttribute("data-actualsrc") ||
                el.getAttribute("data-original-src") ||
                "";
            if (src && !src.startsWith("data:") && !/avatar|icon|logo|pixel|spacer|blank/i.test(src)) {
                try {
                    images.push(new URL(src, baseUrl).href);
                } catch {
                    images.push(src);
                }
            }
        });
    } catch {}

    // HTML 转 Markdown
    const markdown = htmlToMarkdown(contentEl, baseUrl);

    // 摘要
    const excerpt = markdown
        .replace(/!\[.*?\]\(.*?\)/g, "")
        .replace(/[#*`~>\-|]/g, "")
        .replace(/\n+/g, " ")
        .trim()
        .slice(0, 200);

    return { markdown, images, excerpt };
}

// ========== 分类检测 ==========

function detectCategory(doc: any, meta: any, jsonLd: any): string {
    if (jsonLd.articleSection) return jsonLd.articleSection;
    if (meta.category) return meta.category;

    // 面包屑
    const breadcrumbs = doc.querySelectorAll(
        '[class*="breadcrumb"] a, [class*="crumb"] a, nav.breadcrumb a, [itemprop="breadcrumb"] a, [class*="Breadcrumb"] a'
    );
    if (breadcrumbs.length > 1) {
        const first = (breadcrumbs[1] as any)?.textContent?.trim();
        if (first && first.length < 20 && !/首页|home|index/i.test(first)) return first;
    }

    // 从分类相关的 DOM 元素提取
    const catSelectors = [
        '[class*="category"] a',
        '[class*="tag"] a',
        '[rel="category"]',
        '.post-category a',
        '.article-category a',
    ];
    for (const sel of catSelectors) {
        try {
            const el = doc.querySelector(sel);
            const text = el?.textContent?.trim();
            if (text && text.length > 0 && text.length < 20) return text;
        } catch {}
    }

    return "";
}

// ========== HTML → Markdown 转换器 ==========

function htmlToMarkdown(rootEl: any, baseUrl: string): string {
    function processNode(node: any): string {
        if (node.nodeType === 3) {
            // 文本节点：将多个连续空白压缩为一个空格
            const text = node.textContent || "";
            return text.replace(/[ \t]*\n[ \t]*/g, "\n").replace(/[ \t]+/g, " ");
        }
        if (node.nodeType !== 1) return "";

        const tag = (node.tagName || "").toLowerCase();
        if (!tag) return node.textContent || "";

        // 跳过隐藏元素
        const style = node.getAttribute("style") || "";
        if (/display\s*:\s*none/i.test(style)) return "";

        const children = (): string =>
            Array.from(node.childNodes || [])
                .map((c: any) => processNode(c))
                .join("");

        switch (tag) {
            case "h1": return `\n\n# ${children().trim()}\n\n`;
            case "h2": return `\n\n## ${children().trim()}\n\n`;
            case "h3": return `\n\n### ${children().trim()}\n\n`;
            case "h4": return `\n\n#### ${children().trim()}\n\n`;
            case "h5": return `\n\n##### ${children().trim()}\n\n`;
            case "h6": return `\n\n###### ${children().trim()}\n\n`;
            case "p": {
                const text = children().trim();
                return text ? `${text}\n\n` : "";
            }
            case "br": return "  \n";
            case "strong": case "b": return `**${children()}**`;
            case "em": case "i": return `*${children()}*`;
            case "del": case "s": case "strike": return `~~${children()}~~`;
            case "code": {
                if (node.parentElement?.tagName?.toLowerCase() === "pre") return children();
                return `\`${children()}\``;
            }
            case "pre": {
                const codeEl = node.querySelector("code");
                const lang = (codeEl?.getAttribute("class") || "").match(/(?:language-|lang-)(\w+)/)?.[1] || "";
                const code = (codeEl?.textContent || node.textContent || "").trim();
                return `\n\n\`\`\`${lang}\n${code}\n\`\`\`\n\n`;
            }
            case "blockquote": {
                const text = children().trim();
                return "\n\n" + text.split("\n").map((l: string) => `> ${l}`).join("\n") + "\n\n";
            }
            case "a": {
                const href = node.getAttribute("href") || "";
                const text = children().trim();
                if (!text && !href) return "";
                const fullHref = resolveUrl(href, baseUrl);
                return `[${text}](${fullHref})`;
            }
            case "img": {
                const src =
                    node.getAttribute("src") ||
                    node.getAttribute("data-src") ||
                    node.getAttribute("data-lazy-src") ||
                    node.getAttribute("data-original") ||
                    node.getAttribute("data-actualsrc") ||
                    "";
                if (!src || src.startsWith("data:")) return "";
                const alt = node.getAttribute("alt") || "";
                return `![${alt}](${resolveUrl(src, baseUrl)})`;
            }
            case "picture": {
                // 尝试取 source 的 srcset 或回退到 img
                const source = node.querySelector("source[srcset]");
                if (source) {
                    const srcset = source.getAttribute("srcset") || "";
                    const firstSrc = srcset.split(",")[0]?.trim().split(/\s+/)[0] || "";
                    if (firstSrc) {
                        const img = node.querySelector("img");
                        const alt = img?.getAttribute("alt") || "";
                        return `![${alt}](${resolveUrl(firstSrc, baseUrl)})`;
                    }
                }
                return children();
            }
            case "figure": return `\n${children()}\n`;
            case "figcaption": {
                const text = children().trim();
                return text ? `*${text}*\n\n` : "";
            }
            case "ul": {
                const items = queryDirectChildren(node, "li");
                return "\n\n" + items.map((li: any) => `- ${processNode(li).trim()}`).join("\n") + "\n\n";
            }
            case "ol": {
                const items = queryDirectChildren(node, "li");
                let idx = 1;
                return "\n\n" + items.map((li: any) => `${idx++}. ${processNode(li).trim()}`).join("\n") + "\n\n";
            }
            case "li": return children();
            case "table": return convertTable(node) + "\n\n";
            case "hr": return "\n\n---\n\n";
            case "div": case "section": case "article": case "header": case "footer":
            case "span": case "sup": case "sub": case "mark": case "small": case "abbr":
            case "details": case "summary": case "time": case "cite":
                return children();
            case "script": case "style": case "noscript": case "svg": case "template":
                return "";
            default:
                return children();
        }
    }

    let md = processNode(rootEl);
    // 深度清理空白
    md = cleanMarkdownWhitespace(md);
    return md;
}

/**
 * 深度清理 Markdown 中的多余空白
 * - 移除纯空白行（只有空格/Tab的行）
 * - 每行去除首尾空格
 * - 多个空行压缩为一个
 * - 保护代码块和表格内容不被清理
 */
function cleanMarkdownWhitespace(md: string): string {
    // 拆分代码块和普通文本
    const parts = md.split(/(```[\s\S]*?```)/g);

    const cleanedParts = parts.map((part, index) => {
        // 偶数索引 = 普通文本，奇数索引 = 代码块
        if (index % 2 === 1) return part; // 代码块不动

        // 第一步：每行去尾部空格，纯空格行变为空行
        let text = part
            .split("\n")
            .map((line) => line.trimEnd())
            .join("\n");
        // 第二步：将纯空白行（只有空格/Tab）转为空行
        text = text.replace(/^[ \t]+$/gm, "");
        // 第三步：3个及以上连续换行压缩为2个
        text = text.replace(/\n{3,}/g, "\n\n");
        return text;
    });

    return cleanedParts.join("").trim();
}

function queryDirectChildren(parent: any, tag: string): any[] {
    const result: any[] = [];
    const children = parent.childNodes || parent.children || [];
    for (const child of Array.from(children) as any[]) {
        if (child.tagName?.toLowerCase() === tag) {
            result.push(child);
        }
    }
    // 如果直接子节点没找到，用 querySelectorAll
    if (result.length === 0) {
        return Array.from(parent.querySelectorAll(tag) || []) as any[];
    }
    return result;
}

function convertTable(tableNode: any): string {
    const rows = Array.from(tableNode.querySelectorAll("tr") || []) as any[];
    if (rows.length === 0) return "";

    const getCells = (row: any): string[] =>
        Array.from(row.querySelectorAll("th, td") || []).map(
            (c: any) => (c.textContent || "").trim().replace(/\|/g, "\\|").replace(/\n/g, " ")
        );

    const headerCells = getCells(rows[0]);
    if (headerCells.length === 0) return "";

    let table = `| ${headerCells.join(" | ")} |\n`;
    table += `| ${headerCells.map(() => "---").join(" | ")} |\n`;

    for (let i = 1; i < rows.length; i++) {
        const cells = getCells(rows[i]);
        // 补齐列数
        while (cells.length < headerCells.length) cells.push("");
        table += `| ${cells.slice(0, headerCells.length).join(" | ")} |\n`;
    }
    return table;
}

function resolveUrl(src: string, baseUrl: string): string {
    if (!src) return "";
    try {
        return new URL(src, baseUrl).href;
    } catch {
        return src;
    }
}

// ========== DOM 标题提取 ==========

function extractTitleFromDom(doc: any): string {
    const selectors = [
        "h1.post-title", "h1.article-title", "h1.entry-title",
        'h1[class*="title"]', "h1",
        ".post-title", ".article-title", ".entry-title",
    ];
    for (const sel of selectors) {
        try {
            const el = doc.querySelector(sel);
            const text = el?.textContent?.trim();
            if (text && text.length > 0 && text.length < 200) return text;
        } catch {}
    }
    return doc.querySelector("title")?.textContent?.trim() || "";
}

function getHostname(url: string): string {
    try {
        return new URL(url).hostname;
    } catch {
        return "";
    }
}

function cleanText(text: string): string {
    return text.replace(/\s+/g, " ").trim();
}
