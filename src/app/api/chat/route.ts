import { NextRequest } from "next/server";

export async function POST(req: NextRequest) {
  const { messages, apiKey, model, baseURL } = await req.json();

  if (!apiKey) {
    return Response.json({ error: "请先配置 API Key" }, { status: 400 });
  }

  const targetURL =
    (baseURL || "https://openrouter.ai/api/v1") + "/chat/completions";

  try {
    const upstream = await fetch(targetURL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: model || "deepseek/deepseek-r1",
        messages,
        stream: true,
      }),
    });

    if (!upstream.ok) {
      const err = await upstream.text();
      return Response.json(
        { error: `上游接口错误 (${upstream.status}): ${err}` },
        { status: upstream.status }
      );
    }

    const reader = upstream.body!.getReader();
    const decoder = new TextDecoder();
    const encoder = new TextEncoder();
    let buffer = "";
    const readable = new ReadableStream({
      async pull(controller) {
        while (true) {
          const { done, value } = await reader.read();
          if (done) {
            if (buffer.trim()) {
              processLines(buffer.split("\n"), controller, encoder);
            }
            controller.enqueue(encoder.encode("data: [DONE]\n\n"));
            controller.close();
            return;
          }

          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() || "";
          processLines(lines, controller, encoder);
        }
      },
    });

    // 处理 SSE 行，识别思考内容和正文内容
    function processLines(
      lines: string[],
      controller: ReadableStreamDefaultController,
      enc: TextEncoder
    ) {
      for (const line of lines) {
        if (!line.startsWith("data: ")) continue;
        const data = line.slice(6).trim();
        if (data === "[DONE]") continue;

        try {
          const parsed = JSON.parse(data);
          const delta = parsed.choices?.[0]?.delta;
          if (!delta) continue;

          console.log("[上游 delta]", JSON.stringify(delta));

          // 思考内容：reasoning（OpenRouter）或 reasoning_content（DeepSeek 原生）
          const thinking = delta.reasoning || delta.reasoning_content;
          if (thinking) {
            emit(controller, enc, "thinking", thinking);
          }

          // 正文内容（思考阶段 content 为空字符串，跳过）
          if (delta.content) {
            emit(controller, enc, "content", delta.content);
          }
        } catch {
          // 忽略解析失败
        }
      }
    }

    function emit(
      controller: ReadableStreamDefaultController,
      enc: TextEncoder,
      type: "thinking" | "content",
      text: string
    ) {
      controller.enqueue(
        enc.encode(`data: ${JSON.stringify({ type, text })}\n\n`)
      );
    }

    return new Response(readable, {
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
      },
    });
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : "调用模型接口失败";
    return Response.json({ error: message }, { status: 500 });
  }
}
