# AI Chat Demo

一个简洁的 AI 聊天工具，基于 Next.js + OpenAI 兼容接口，支持流式输出和思考过程展示。

## 功能特点

- **自定义配置**：在页面右上角设置 API Key、模型名称、Base URL，配置保存在浏览器 localStorage
- **流式输出**：逐字显示模型回复，体验流畅
- **思考过程展示**：支持 DeepSeek R1 等推理模型，实时展示思考过程（可折叠）
- **多平台兼容**：支持 OpenRouter、DeepSeek、OpenAI 等任意 OpenAI 兼容接口

## 快速开始

```bash
npm install
npm run dev
```

打开 http://localhost:3000，点击右上角 ⚙ 设置，填入 API Key 即可开始对话。

默认配置为 OpenRouter + DeepSeek R1。

## 流式接口（SSE）工作原理

本项目使用 **Server-Sent Events (SSE)** 实现流式输出，核心流程如下：

```
浏览器 → Next.js API Route → 上游模型接口（OpenRouter/DeepSeek）
  ↑                                    ↓
  ←──── SSE 流式转发（逐 chunk 返回）←───┘
```

### 1. 前端发起请求

前端通过 `fetch` 调用 `/api/chat`，携带用户消息和配置信息。

### 2. API Route 转发到上游

后端用原生 `fetch`（非 OpenAI SDK）请求上游接口，设置 `stream: true`。之所以不用 OpenAI SDK，是因为 SDK 会过滤掉非标准字段（如 DeepSeek 的 `reasoning` 字段）。

### 3. 逐 chunk 解析并转发

后端逐行解析上游返回的 SSE 数据，识别两种内容：

```typescript
// 上游返回的 delta 结构（以 OpenRouter + DeepSeek R1 为例）
// 思考阶段：
{ "content": "", "reasoning": "让我分析一下这个问题..." }

// 回答阶段：
{ "content": "根据分析，结论是..." }
```

后端将其转换为统一格式转发给前端：

```
data: {"type":"thinking","text":"让我分析一下这个问题..."}

data: {"type":"content","text":"根据分析，结论是..."}
```

### 4. 前端实时渲染

前端通过 `ReadableStream` 逐 chunk 读取，区分 `thinking` 和 `content` 分别更新 UI：

- **thinking** → 折叠面板中实时显示思考过程
- **content** → 聊天气泡中逐字显示回答

## DeepSeek R1 使用示例

DeepSeek R1 是一个支持深度推理的模型，回答前会先进行"思考"。

### 通过 OpenRouter 使用（默认配置）

| 配置项 | 值 |
|--------|------|
| API Key | 你的 OpenRouter API Key |
| 模型 | `deepseek/deepseek-r1` |
| Base URL | `https://openrouter.ai/api/v1` |

### 通过 DeepSeek 官方 API 使用

| 配置项 | 值 |
|--------|------|
| API Key | 你的 DeepSeek API Key |
| 模型 | `deepseek-reasoner` |
| Base URL | `https://api.deepseek.com/v1` |

### 思考过程字段差异

不同平台返回思考内容的字段名不同，本项目已做兼容处理：

| 平台 | 思考内容字段 | 正文字段 |
|------|-------------|---------|
| OpenRouter | `delta.reasoning` | `delta.content` |
| DeepSeek 原生 | `delta.reasoning_content` | `delta.content` |

## 技术栈

- **Next.js 15** (App Router)
- **TypeScript**
- **Tailwind CSS**
- **OpenAI 兼容接口**（原生 fetch，非 SDK）

## 项目结构

```
src/app/
├── api/chat/route.ts   # API Route - SSE 流式代理
├── page.tsx            # 聊天界面 + 配置面板
├── layout.tsx          # 根布局
└── globals.css         # 全局样式
```
