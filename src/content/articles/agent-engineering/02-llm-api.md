---
title: Agent 工程和编程基础 02｜模型接口与工具调用
summary: 拆解请求、工具调用和流式响应，处理用量、超时以及可以安全重试的失败。
order: 2
legacySlugs: [agent-engineering-03-llm-api, 03-llm-api]
---

同一个请求可能返回完整答案、一个工具调用，或一段中途断开的流式响应。宿主需要分辨这几种结果，才能决定是交付答案、执行工具，还是报告请求没有完成。

## Chat Completions 协议

本篇用 OpenAI Chat Completions 说明消息与工具调用。其他供应商可能提供兼容接口，支持的字段、模型能力和流式事件仍应逐项核对。

一次请求的核心是 `messages` 数组，每个元素有 `role` 和 `content`：

```json
{
    "model": "gpt-4o",
    "messages": [
        {"role": "system", "content": "你是一个严谨的工程师。"},
        {"role": "user", "content": "解释什么是幂等性"},
        {"role": "assistant", "content": "幂等性是指……"},
        {"role": "user", "content": "举个例子"}
    ],
    "temperature": 0.7,
    "max_tokens": 1024
}
```

常见 role 的语义：

-   **system**：通常携带宿主设定与行为约束。角色优先级和缓存规则应以所用接口为准。稳定的指令可作为缓存友好的前缀（见 [Token 与前缀缓存](#token-与前缀缓存)）。
-   **user**：终端用户的输入。工具结果应使用所用 API 定义的工具消息或结果块。资源权限仍由宿主和服务端检查。
-   **assistant**：模型的历史输出。对于由客户端维护状态的接口，只传当前任务需要的历史。由服务端维护状态的接口可能允许通过响应 ID 或会话引用恢复上下文。
-   **tool**：工具执行结果的专用角色，必须用 `tool_call_id` 与发起它的 assistant 消息配对（见 [Function Calling](#function-calling模型选择代码执行)）。不要把结果拼进 user 消息。
-   **developer**：部分供应商把 system 拆成 developer 与 system 两层，区分"平台级约束"与"应用级设定"。用之前先确认对方的 role 支持列表，跨供应商迁移时最容易在这里出错。

关键参数的工程语义：

| 参数 | 作用 | Agent 场景建议 |
| --- | --- | --- |
| `temperature` | 采样随机性 | 工具选择/结构化输出用 0-0.2；创作类才调高 |
| `max_tokens` | 单次输出上限 | 用来预留生成开销。整项任务的轮数和费用需要另外限制 |
| `stop` | 停止序列 | 在指定字符串处截断生成 |
| `response_format` | JSON mode | 结构化输出时配合 schema 使用 |
| `tools` / `tool_choice` | 工具声明与强制 | 见 [Function Calling](#function-calling模型选择代码执行) |

## Function Calling：模型选择，代码执行

工具调用是 Agent 的本质机制，必须精确理解它的分工：

1.  你在请求里声明工具清单（名称 + JSON Schema 描述 + 参数定义）；
2.  模型**不执行任何东西**，它只输出一个结构化决定："我要调 `get_weather`，参数是 `{"city": "北京"}`"；
3.  **执行发生在你的代码里**，你把结果作为消息追加进历史，再次请求；
4.  模型看到工具结果，继续生成（可能继续要工具，也可能给最终答案）。

一个完整的可运行示例（只用官方 SDK，不用任何 Agent 框架）：

```python
import json
from openai import OpenAI

client = OpenAI()  # 从环境变量读 OPENAI_API_KEY / BASE_URL

def get_weather(city: str) -> dict:
    # 真实实现里这里是 HTTP 调用；示例直接返回假数据
    return {"city": city, "temp_c": 22, "condition": "多云"}

TOOLS = [{
    "type": "function",
    "function": {
        "name": "get_weather",
        "description": "查询指定城市当前天气。当用户问到天气、气温、出行建议时使用。",
        "parameters": {
            "type": "object",
            "properties": {
                "city": {"type": "string", "description": "城市名，如「北京」"}
            },
            "required": ["city"],
        },
    },
}]

messages = [
    {"role": "system", "content": "你是天气助手，回答前必须查询实时数据。"},
    {"role": "user", "content": "北京今天适合穿什么？"},
]

for _ in range(5):  # 工具循环轮数预算，防止死循环
    resp = client.chat.completions.create(
        model="gpt-4o",
        messages=messages,
        tools=TOOLS,
    )
    msg = resp.choices[0].message

    if not msg.tool_calls:            # 模型不再要工具 → 最终答案
        print(msg.content)
        break

    messages.append(msg)              # assistant 消息（含 tool_calls）必须回灌
    for tc in msg.tool_calls:
        args = json.loads(tc.function.arguments)
        result = get_weather(**args)
        messages.append({
            "role": "tool",
            "tool_call_id": tc.id,    # 用 id 关联，多工具并行时靠它配对
            "content": json.dumps(result, ensure_ascii=False),
        })
```

工具结果没能接回原对话时，可以先查这三处。

1.  **忘记回灌 assistant 消息本身**。含 `tool_calls` 的 assistant 消息必须先进历史，tool 结果跟在后面——模型靠这个配对理解"我刚才要了什么"。
2.  **tool\_call\_id 配错**。并行调用多个工具时，每个结果用它的 `tool_call_id` 关联，顺序错乱会让模型把结果张冠李戴。
3.  **把工具结果当字符串拼接**。必须是独立的结构化消息，而不是"把结果附加在 user 消息里"——后者会让模型分不清用户说了什么和系统返回了什么。

**描述即编程**（description engineering）：工具的 `description` 和参数描述是写给模型看的文档，模型选择哪个工具、怎么填参数完全取决于它。经验法则：description 写"什么时候该用 + 什么时候不该用"，参数描述写具体格式与示例。工具多了之后（几十个以上），描述质量直接决定选工具的准确率。

## 流式输出：SSE 逐块解析

流式（`stream=true`）把一次补全拆成 SSE（Server-Sent Events）事件序列逐块返回。Agent 必须理解流式，原因有二：用户等待首字的体验；以及**工具调用在流式下的形态**——`tool_calls` 的参数 JSON 是分块拼起来的。

下面使用 SDK 已经解码的流事件，演示文本、工具参数与用量如何分别处理。示例只接受一个候选响应。

```python
import json
from openai import OpenAI

def stream_chat(messages, tools, model):
    client = OpenAI(timeout=30.0)
    pending_calls = {}
    finish_reason = None
    with client.chat.completions.create(
        model=model, messages=messages, tools=tools,
        stream=True, stream_options={"include_usage": True},
    ) as response:
        for chunk in response:
            if chunk.usage is not None:
                yield "usage", chunk.usage
            for choice in chunk.choices:
                if choice.finish_reason is not None:
                    finish_reason = choice.finish_reason
                if choice.delta.content:
                    yield "text", choice.delta.content
                for call in choice.delta.tool_calls or []:
                    slot = pending_calls.setdefault(call.index, {
                        "id": None, "name": None, "arguments": [],
                    })
                    if call.id:
                        slot["id"] = call.id
                    if call.function is not None:
                        if call.function.name:
                            slot["name"] = call.function.name
                        if call.function.arguments:
                            slot["arguments"].append(call.function.arguments)

    if finish_reason != "tool_calls":
        if pending_calls or finish_reason != "stop":
            yield "incomplete", finish_reason
        return

    completed = []
    for slot in pending_calls.values():
        arguments = json.loads("".join(slot["arguments"]))
        if not slot["id"] or not slot["name"] or not isinstance(arguments, dict):
            raise ValueError("Incomplete tool request")
        completed.append((slot["id"], slot["name"], arguments))
    yield "tool_calls", completed
```

两个协议细节：

-   **SSE 注释行**：某些供应商/网关会发 `: keep-alive` 注释行防止连接超时，解析时必须跳过，否则 json.loads 直接崩；
-   **usage 在流末尾**：默认流式不返回 token 统计，要开 `stream_options.include_usage`，且它出现在 `choices` 为空的最后一个 chunk——统计代码必须容忍空 choices。

## Token 与前缀缓存

**Tokenizer 原理**：模型不处理字符，处理 token（子词单元）。中文大约 1 字 ≈ 0.6-1 token，英文 1 词 ≈ 1.3 token，代码和特殊符号方差很大。精确计算用模型对应的 tokenizer（如 tiktoken），估算用字符数 × 系数即可。

**计费结构**：输入 token 和输出 token 分开计价，不同模型的输入、输出和缓存单价分别计算。这决定了两个工程方向：压输入（上下文工程，第 4 章）、限输出（max\_tokens + 压缩指令）。

**前缀缓存（prompt caching）**：请求的公共前缀（system prompt、工具定义、few-shot 示例）的 KV 计算结果可以被缓存复用，命中部分大幅降价。工程含义：

-   **把不变的内容放前缀，变化的内容放后缀**。比如 `system(稳定) + 工具定义(稳定) + 历史(递增) + 新输入(变)` 这个顺序天然缓存友好；反之如果每次把当前时间插在 system 前面，整条前缀全部失效；
-   多轮对话的历史是只增不改的，天然是缓存友好的——**不要在中间做无谓改写**（例如"清理"历史里的口头禅），一次改写废掉全部缓存；
-   工具清单是常驻前缀的一部分，200 个工具的 schema 可能比对话本身还长——工具列表越稳定越好。

## 重试、超时与幂等

LLM API 的失败模式：网络抖动（连接重置）、限流（429，带 Retry-After 头）、上游过载（529/503）、内容过滤拦截。工程规范：

```python
import asyncio
import random

async def call_with_retry(call, classify, *, timeout=30, attempts=4):
    async with asyncio.timeout(timeout):
        for attempt in range(attempts):
            try:
                return await call()
            except Exception as error:
                retryable, retry_after = classify(error)
                if not retryable or attempt + 1 >= attempts:
                    raise
                capped_delay = min(8.0, 0.5 * 2 ** attempt)
                delay = max(retry_after or 0, random.uniform(0, capped_delay))
                await asyncio.sleep(delay)
```

示例适用于 Python 3.11+。`classify` 由宿主注入，统一返回可重试状态与秒数格式的 `Retry-After`。若 SDK 已自动重试，应避免两层重试叠乘。

三条纪律：

-   **指数退避 + 抖动**：不加抖动的重试在故障恢复瞬间会形成同步惊群；
-   **错误分类决定行为**：限流和短暂服务故障是否可重试，以供应商策略、截止时间和操作的幂等性为准。认证或参数错误应直接报告；
-   **超时是预算的一部分**：Agent 每轮工具循环都有总时限，单次 LLM 调用的超时必须小于总预算，否则一轮 hang 死整个任务。

## 多模态输入

图片进入 messages 的形式是 content 数组：

```python
messages = [{"role": "user", "content": [
    {"type": "text", "text": "这张截图里的报错是什么？"},
    {"type": "image_url", "image_url": {"url": f"data:image/png;base64,{b64}"}},
]}]
```

工程要点：图片 token 消耗与分辨率成正比（通常按 512×512 块计价），Agent 里传图前先降采样能省一个量级的成本；多模态解析结果应该缓存（同一文件反复解析是常见浪费）。

## 进阶要点

界面已经打出一行回答，流却在工具参数只收到一半的时候断了。文字可以留在界面上，标为未完成。工具参数要等到本轮正常结束才交给执行器。如果连接在最后一条用量消息到达前断开，账本应记「用量未知」，这样统计时还能区分缺数据与确实用了零个 token。

-   **`tool_choice` 的三种取值**：`auto`（模型自己决定）、`none`（禁止调工具）、`required`（必须调工具），还可以指定某个具体工具名。强制指定工具是"让模型只做结构化提取"的常用手段，但不要用它替代 schema 校验——模型仍然可能给出不合法参数。
-   **`max_tokens` 截断 JSON**：结构化输出被截断时，`json.loads` 会直接抛错。工程上要检查 `finish_reason`：为 `length` 时说明输出被截断，应当提高上限或要求模型缩短输出，而不是把半截 JSON 当成解析失败去重试。
-   **工具结果要有大小上限**：单次返回几万 token 会直接吃掉窗口（见「上下文工程」）。工具侧应当分页或截断，并在结果里写明"还有多少条、怎么取更多"。
-   **参数解析要容错**：`tool_calls` 的 `arguments` 是模型生成的字符串，可能不是合法 JSON。解析失败时把错误作为 tool 消息回灌，让模型自己改参数，比直接抛异常更能救回一轮。
-   **trace_id 用 contextvars 贯穿**：一次 Agent 运行会跨多次模型调用与工具执行，日志和追踪需要同一个 `trace_id`。用 `contextvars` 保存当前上下文，异步任务会自动继承，比层层传参数可靠（见「可观测性」）。

<section class="lesson-practice" aria-labelledby="动手练习">

## 动手练习

**实现一个零框架的多轮工具 Agent 客户端**，要求：

1.  支持 system prompt + 至少 3 个工具；
2.  支持流式输出（内容实时打印，工具调用分块累积）；
3.  带 token 计量（输入/输出分开累计）和轮数预算；
4.  带指数退避重试；
5.  全程不 import 任何 agent 框架。

完成后你会亲手踩到本章所有细节：id 配对、分块参数拼接、空 choices 的 usage chunk、前缀顺序对缓存的影响。

### 本地验证

以下 Python 示例使用固定数据，可直接运行并检查断言。

```python
import json

def completed_calls(events):
    pending = {}
    for kind, call_id, data in events:
        if kind == "delta":
            pending.setdefault(call_id, []).append(data)
        elif kind == "complete":
            arguments = json.loads("".join(pending.pop(call_id)))
            if not isinstance(arguments, dict):
                raise ValueError("Tool arguments must be an object")
            yield call_id, arguments

events = [
    ("delta", "call-1", '{"query":'),
    ("delta", "call-2", '{"query":'),
    ("delta", "call-1", '"索引"}'),
    ("complete", "call-1", None),
]
assert list(completed_calls(events)) == [("call-1", {"query": "索引"})]
```

</section>

## 延伸阅读

- [OpenAI · Function calling](https://platform.openai.com/docs/guides/function-calling)（工具声明、参数与结果回传）
- [Anthropic · Tool use](https://platform.claude.com/docs/en/agents-and-tools/tool-use/overview)（对照 Messages API 的 `tool_use` 与 `tool_result` 消息结构）
- [OpenAI · tiktoken](https://github.com/openai/tiktoken)（BPE 分词的源码实现）
