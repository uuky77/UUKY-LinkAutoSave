# UUKY-LinkAutoSave

Obsidian 插件 —— 从粘贴的链接自动抓取文章全文，经 AI 五维分析后按分类保存到知识库。

## 功能

- **文章抓取**：从粘贴的链接提取标题、正文、图片、标签、作者等信息
- **AI 五维分析**：分类分析、标签补充、写作角度、爆点分析、二创评分（1-10）
- **图片本地化**：自动将文章图片下载到本地 images 子目录
- **按分类保存**：保存路径格式 {基础文件夹}/{分类}/{文章标题}.md
- **多种触发方式**：左侧 Ribbon 图标 / 命令面板 / 粘贴自动识别链接

## 安装

### 手动安装

1. 下载本仓库中的 main.js 和 manifest.json
2. 在你的 Obsidian 仓库中创建目录：.obsidian/plugins/uuky-link-auto-save/
3. 将 main.js 和 manifest.json 放入该目录
4. 在 Obsidian 设置 → 第三方插件 中启用 **UUKY-LinkAutoSave**

## 设置

进入 **设置 → UUKY-LinkAutoSave**：

| 设置项 | 说明 |
|---|---|
| 基础保存文件夹 | 文章保存的根目录（默认 Articles） |
| 默认分类 | 未识别分类时的兜底文件夹 |
| 图片本地保存 | 是否将图片下载到本地 |
| 图片子文件夹 | 图片保存的子目录名（默认 images） |
| AI API 地址 | 只需填 base URL，插件自动补全路径（如 https://api.deepseek.com） |
| AI API Key | 你的 API 密钥 |
| AI 模型名 | 模型 ID（如 deepseek-v4-pro） |

支持「测试连接」和「获取模型列表」功能，方便调试 AI 配置。

## AI 五维分析

在文章确认弹窗中点击「开始分析」，AI 返回：

- **分类**：自动推断文章所属分类
- **标签**：补充/替换文章标签
- **角度分析**：写作角度与立场
- **爆点分析**：传播亮点与吸引力
- **二创评分**：1-10 分及评分理由

分析结果自动回填到弹窗，确认后保存。

## 保存文件格式

`markdown
---
title: 文章标题
source: https://原始链接
author: 作者
category: AI技术
tags: [标签1, 标签2]
date: 2025-01-01
angle: 写作角度分析
hot_points: 爆点分析
recreation_score: 8
recreation_reason: 评分理由
my_notes: 我的观点
---

# 文章标题

（文章正文 Markdown 内容）
`

## 许可

MIT License
