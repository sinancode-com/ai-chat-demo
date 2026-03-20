"use client";

import { useState, useRef, useEffect, useCallback } from "react";

// ---------- 类型定义 ----------

interface Message {
  role: "user" | "assistant";
  content: string;
  thinking?: string; // 思考过程（DeepSeek R1 等模型）
}

interface Config {
  apiKey: string;
  model: string;
  baseURL: string;
}

// ---------- 工具函数 ----------

const STORAGE_KEY = "ai-chat-config";

function loadConfig(): Config {
  if (typeof window === "undefined") {
    return { apiKey: "", model: "deepseek/deepseek-r1", baseURL: "https://openrouter.ai/api/v1" };
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    // 忽略解析错误
  }
  return { apiKey: "", model: "deepseek/deepseek-r1", baseURL: "https://openrouter.ai/api/v1" };
}

// ---------- 思考过程折叠组件 ----------

function ThinkingBlock({
  text,
  streaming,
}: {
  text: string;
  streaming?: boolean;
}) {
  // 流式输出时默认展开，结束后可折叠
  const [open, setOpen] = useState(true);

  return (
    <div className="mb-2">
      <button
        onClick={() => setOpen(!open)}
        className="flex items-center gap-1.5 text-xs text-zinc-500 hover:text-zinc-300 transition-colors"
      >
        <span className={`transition-transform ${open ? "rotate-90" : ""}`}>
          ▶
        </span>
        思考过程{streaming ? "..." : ""}
      </button>
      {open && (
        <div className="mt-1.5 pl-3 border-l-2 border-zinc-700 text-xs text-zinc-500 leading-relaxed whitespace-pre-wrap max-h-60 overflow-y-auto">
          {text}
        </div>
      )}
    </div>
  );
}

// ---------- 配置面板组件 ----------

function ConfigPanel({
  config,
  onChange,
  open,
  onToggle,
}: {
  config: Config;
  onChange: (c: Config) => void;
  open: boolean;
  onToggle: () => void;
}) {
  const update = (key: keyof Config, value: string) => {
    const next = { ...config, [key]: value };
    onChange(next);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  };

  return (
    <>
      <button
        onClick={onToggle}
        className="fixed top-3 right-3 z-50 rounded-lg bg-zinc-800 px-3 py-1.5 text-sm text-zinc-300 hover:bg-zinc-700 transition-colors"
      >
        {open ? "关闭设置" : "⚙ 设置"}
      </button>

      {open && (
        <div className="fixed inset-y-0 right-0 z-40 w-80 bg-zinc-900 border-l border-zinc-800 p-6 shadow-xl flex flex-col gap-5 overflow-y-auto">
          <h2 className="text-lg font-semibold text-zinc-100 mt-10">
            模型配置
          </h2>

          <label className="flex flex-col gap-1.5">
            <span className="text-sm text-zinc-400">API Key</span>
            <input
              type="password"
              value={config.apiKey}
              onChange={(e) => update("apiKey", e.target.value)}
              placeholder="sk-..."
              className="rounded-md bg-zinc-800 border border-zinc-700 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:ring-1 focus:ring-blue-500"
            />
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="text-sm text-zinc-400">模型名称</span>
            <input
              value={config.model}
              onChange={(e) => update("model", e.target.value)}
              placeholder="deepseek/deepseek-r1"
              className="rounded-md bg-zinc-800 border border-zinc-700 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:ring-1 focus:ring-blue-500"
            />
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="text-sm text-zinc-400">Base URL（可选）</span>
            <input
              value={config.baseURL}
              onChange={(e) => update("baseURL", e.target.value)}
              placeholder="https://openrouter.ai/api/v1"
              className="rounded-md bg-zinc-800 border border-zinc-700 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:ring-1 focus:ring-blue-500"
            />
          </label>

          <p className="text-xs text-zinc-500 mt-2">
            配置保存在浏览器本地，不会上传到服务器。
          </p>
        </div>
      )}
    </>
  );
}

// ---------- 主页面 ----------

export default function Home() {
  const [config, setConfig] = useState<Config>({
    apiKey: "",
    model: "gpt-4o-mini",
    baseURL: "",
  });
  const [configOpen, setConfigOpen] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setConfig(loadConfig());
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const send = useCallback(async () => {
    const text = input.trim();
    if (!text || loading) return;

    if (!config.apiKey) {
      setConfigOpen(true);
      return;
    }

    const userMsg: Message = { role: "user", content: text };
    const nextMessages = [...messages, userMsg];
    setMessages(nextMessages);
    setInput("");
    setLoading(true);

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: nextMessages.map((m) => ({ role: m.role, content: m.content })),
          apiKey: config.apiKey,
          model: config.model,
          baseURL: config.baseURL,
        }),
      });

      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || "请求失败");
      }

      // 解析 SSE 流
      const reader = res.body!.getReader();
      const decoder = new TextDecoder();
      let thinking = "";
      let content = "";
      let buffer = "";

      setMessages((prev) => [...prev, { role: "assistant", content: "" }]);

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });

        // 按行解析 SSE 数据
        const lines = buffer.split("\n");
        // 保留最后一行（可能不完整）
        buffer = lines.pop() || "";

        for (const line of lines) {
          if (!line.startsWith("data: ")) continue;
          const data = line.slice(6);
          if (data === "[DONE]") break;

          try {
            const parsed = JSON.parse(data);
            console.log("[前端收到]", parsed);
            if (parsed.type === "thinking") {
              thinking += parsed.text;
            } else if (parsed.type === "content") {
              content += parsed.text;
            }
          } catch {
            // 忽略解析失败的行
          }
        }

        // 更新最后一条消息
        const thinkingSnapshot = thinking;
        const contentSnapshot = content;
        setMessages((prev) => {
          const copy = [...prev];
          copy[copy.length - 1] = {
            role: "assistant",
            content: contentSnapshot,
            thinking: thinkingSnapshot || undefined,
          };
          return copy;
        });
      }
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : "未知错误";
      setMessages((prev) => [
        ...prev,
        { role: "assistant", content: `❌ 错误: ${errMsg}` },
      ]);
    } finally {
      setLoading(false);
    }
  }, [input, loading, config, messages]);

  return (
    <div className="flex flex-col h-screen bg-zinc-950">
      <ConfigPanel
        config={config}
        onChange={setConfig}
        open={configOpen}
        onToggle={() => setConfigOpen(!configOpen)}
      />

      {/* 聊天区域 */}
      <main className="flex-1 overflow-y-auto px-4 py-6">
        <div className="mx-auto max-w-2xl flex flex-col gap-4">
          {messages.length === 0 && (
            <div className="text-center text-zinc-600 mt-32">
              <p className="text-2xl mb-2">AI Chat</p>
              <p className="text-sm">
                点击右上角 ⚙ 设置 配置你的 API Key 和模型，然后开始对话。
              </p>
              <p className="text-xs mt-1 text-zinc-700">
                支持 DeepSeek R1 等思考模型，会自动显示思考过程。
              </p>
            </div>
          )}

          {messages.map((msg, i) => (
            <div
              key={i}
              className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}
            >
              <div
                className={`max-w-[80%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${
                  msg.role === "user"
                    ? "bg-blue-600 text-white whitespace-pre-wrap"
                    : "bg-zinc-800 text-zinc-200"
                }`}
              >
                {/* 思考过程 */}
                {msg.thinking && (
                  <ThinkingBlock
                    text={msg.thinking}
                    streaming={loading && i === messages.length - 1 && !msg.content}
                  />
                )}

                {/* 正文内容 */}
                <div className="whitespace-pre-wrap">
                  {msg.content ||
                    (loading && i === messages.length - 1
                      ? msg.thinking
                        ? "思考中..."
                        : "●"
                      : "")}
                </div>
              </div>
            </div>
          ))}

          <div ref={bottomRef} />
        </div>
      </main>

      {/* 输入区域 */}
      <footer className="border-t border-zinc-800 bg-zinc-950 px-4 py-3">
        <div className="mx-auto max-w-2xl flex gap-2">
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                send();
              }
            }}
            placeholder="输入消息..."
            disabled={loading}
            className="flex-1 rounded-xl bg-zinc-800 border border-zinc-700 px-4 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:ring-1 focus:ring-blue-500 disabled:opacity-50"
          />
          <button
            onClick={send}
            disabled={loading || !input.trim()}
            className="rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-blue-500 disabled:opacity-40 transition-colors"
          >
            发送
          </button>
        </div>
      </footer>
    </div>
  );
}
