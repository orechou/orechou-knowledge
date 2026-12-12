---
title: Agent 工程和编程基础 03｜执行循环与预算
summary: 把模型响应、工具结果、验收与终止条件放进一个有界的运行循环。
order: 3
legacySlugs: [agent-engineering-04-agent-loop, 04-agent-loop]
---

## Agent 的定义

给助手一份笔记目录，让它整理有关索引更新的记录。若输入已列明该读哪三份笔记，可以按固定顺序读取，再请模型汇总。若第一份笔记只给出一个线索，模型可以根据读到的内容选择下一份。这时宿主要把每次工具结果送回模型，并决定什么时候结束。

本篇用 Anthropic《Building effective agents》里的区分。工作流提前定好步骤和可走的分支，Agent 在宿主允许的范围内动态选择工具。两条路线都可以从少量固定数据开始，比较多轮查阅究竟多找到了哪些证据，以及这些证据值不值得多花一次模型调用。

## 最小可运行 Agent

下面是一个使用固定笔记集的 Agent 循环示例，包含工具注册、调用 ID 配对与预算控制。

```python
"""minimal_agent.py — 一个完整的最小 Agent"""
import json
from dataclasses import dataclass, field
from openai import OpenAI

client = OpenAI()

# ---------- 1. 工具：真实执行层 ----------
NOTES = {"a.txt": "索引有两个阶段。", "b.txt": "交付前核对来源。"}

def read_note(path: str) -> str:
    return NOTES[path]

def write_note(path: str, content: str) -> str:
    if path != "summary.txt":
        raise ValueError("Destination is not allowed")
    NOTES[path] = content
    return f"已写入 {path}（{len(content)} 字符）"

def list_notes(dir_path: str = ".") -> str:
    if dir_path != ".":
        raise ValueError("Unknown collection")
    return "\n".join(sorted(NOTES))

TOOLS_IMPL = {"read_note": read_note, "write_note": write_note, "list_notes": list_notes}

TOOLS_SCHEMA = [
    {"type": "function", "function": {
        "name": "list_notes",
        "description": "列出目录下的所有笔记文件名。",
        "parameters": {"type": "object", "properties": {
            "dir_path": {"type": "string", "description": "目录，默认当前目录"}}}}},
    {"type": "function", "function": {
        "name": "read_note",
        "description": "读取一个笔记文件的完整内容。",
        "parameters": {"type": "object", "properties": {
            "path": {"type": "string", "description": "文件路径"}}, "required": ["path"]}}},
    {"type": "function", "function": {
        "name": "write_note",
        "description": "把内容写入笔记文件（整体覆盖）。",
        "parameters": {"type": "object", "properties": {
            "path": {"type": "string"}, "content": {"type": "string"}},
            "required": ["path", "content"]}}},
]

# ---------- 2. Agent 状态 ----------
@dataclass
class AgentResult:
    output: str
    tool_calls: int = 0
    rounds: int = 0

def run_agent(task: str, max_rounds: int = 15, max_tool_calls: int = 30) -> AgentResult:
    messages = [
        {"role": "system", "content":
            "你是笔记管理助手。完成任务后用一段话总结做了什么。"
            "工具失败时不要放弃，先理解错误再换方法。"},
        {"role": "user", "content": task},
    ]
    tool_calls_total = 0
    for round_no in range(1, max_rounds + 1):
        resp = client.chat.completions.create(
            model="gpt-4o", messages=messages, tools=TOOLS_SCHEMA)
        msg = resp.choices[0].message

        if not msg.tool_calls:                       # 终止条件 A：模型给出最终答案
            return AgentResult(msg.content, tool_calls_total, round_no)

        messages.append(msg)                         # assistant 消息必须先回灌
        for tc in msg.tool_calls:                    # 工具调用逐个执行（生产上可并行）
            if tool_calls_total >= max_tool_calls:   # 终止条件 B：工具调用预算
                result = json.dumps({"error": "预算耗尽，请基于已有信息给出最终回答"},
                                    ensure_ascii=False)
            else:
                tool_calls_total += 1
                try:
                    impl = TOOLS_IMPL[tc.function.name]
                    result = impl(**json.loads(tc.function.arguments))
                except (KeyError, TypeError, ValueError):
                    result = json.dumps({"error": "invalid_tool_request"},
                                        ensure_ascii=False)
            messages.append({"role": "tool", "tool_call_id": tc.id,
                             "content": str(result)})

    return AgentResult("[达到轮数上限被强制终止]", tool_calls_total, max_rounds)  # 终止条件 C

if __name__ == "__main__":
    r = run_agent("把笔记 a.txt 和 b.txt 的内容合并成 summary.txt")
    print(r.output, f"\n[工具调用 {r.tool_calls} 次，{r.rounds} 轮]")
```

这段代码包含了 Agent 的全部骨架，后面所有章节都是在给它的某一部分"加工程"：

| 代码位置 | 对应主题 | 章 |
| --- | --- | --- |
| `messages` 无限增长 | 上下文压缩 | 04 |
| `TOOLS_SCHEMA` 描述工程 | 工具与 MCP | 06 |
| 结构化错误结果 | 工具错误设计 | 06 |
| `max_rounds` / `max_tool_calls` | 预算与止损 | [终止条件与预算](#终止条件与预算agent-的刹车系统) |
| 笔记 ID 与固定数据集 | 工作区与执行边界 | 07 |

用模拟响应做三次验证。首先省略工具调用消息，观察历史中的请求与结果无法配对。然后让工具返回一个受控错误，观察上层如何继续。最后令模型反复提出相同请求，确认宿主在预算用尽时返回已收集的数据和未完成原因。

## 设计模式谱系

在最小循环之上，行业沉淀了几种模式。它们不是框架特性，而是 prompt 结构 + 循环结构的组合。

### ReAct（Reason + Act）

模型的思考过程显式进入上下文。实现上只需改 system prompt：

```
按以下格式交替进行：
Thought: 我需要先弄清楚 X
Act: 工具名(参数)
（系统返回 Observation）
Thought: 根据 Observation 我知道了 Y，接下来……
……直到你能给出 Final Answer
```

优点：思考外显，可调试性好（错误推理能被看见），工具选择质量高。缺点：思考本身耗 token，且"思考文本"容易被用户看到（产品上可能不想要）。适合**探索型任务**——路径不确定、需要边看边决策。

### Plan-and-Execute

先让模型产出结构化计划，再逐步执行：

```
第一阶段（规划器）：
  输出 JSON：{"steps": [{"id": 1, "action": "...", "done_when": "..."}, ...]}

第二阶段（执行器）：按步骤执行，每步是一个小 Agent 循环

第三阶段（可选，重规划）：某步失败时，把"已完成 + 失败原因"喂回规划器重新出计划
```

优点：长任务不迷失（计划是持久的目标锚点）；计划可以被人审（天然 HITL 挂点）；步骤间可以并行。缺点：计划可能与现实脱节（执行中发现步骤 3 根本不可行）——所以必须配重规划。适合**结构相对稳定的长任务**。

### Reflection

执行完成后追加一轮自我批判：

```
任务输出: {draft}
请审查：1) 是否完成任务的全部要求 2) 有哪些具体错误 3) 给出修正后的版本
```

复查可以先从容易核对的项目做起，比如摘要有没有漏掉来源，代码有没有通过已有测试。若让同一个模型只读草稿再评一遍，它可能沿用第一次的错误判断。记录复查实际修掉的问题和多出来的耗时，再决定是否给每个任务都加这一轮。

### Router（路由）

可以先把「查某篇的标题」和「找出互相冲突的发布条件」分开。前一类直接查目录就够了，后一类再进多步查阅。记录有多少请求走错分支，以及多一次分类用了多久，才能知道这层路由有没有省时间和钱。

### 选型速查

| 任务形态 | 推荐 |
| --- | --- |
| 步骤固定 | Workflow，别用 Agent |
| 步骤不定但单 agent 能扛 | ReAct 循环 |
| 长任务、易迷失 | Plan-and-Execute + 重规划 |
| 输出质量 > 延迟成本 | \+ Reflection |
| 请求异质且量大 | Router 分流 |
| 子问题独立且可并行 | Multi-Agent（第 8 章详细讨论，用相同任务实测成本和延迟） |

## 终止条件与预算：Agent 的"刹车系统"

没有刹车的 Agent 是生产事故。四层防护，全部要有：

1.  **自然终止**：模型不再发起工具调用（正常路径）；
2.  **轮数预算**：`max_rounds` 限制循环次数。经验值：简单任务 8-15 轮，复杂任务 30-50 轮。达到上限后**不要直接抛异常**，而是把"预算耗尽，请基于已有信息给出最终回答"作为一条消息回灌给模型，让它做体面收尾——半路掐死会丢失它已经收集到的全部信息。[最小可运行 Agent](#最小可运行-agent) 中的代码用 tool 消息回灌，实际项目里用 user 消息更稳妥，因为此时没有待配对的 `tool_call_id`；
3.  **工具调用预算**：独立的工具次数上限，防止"每轮只调一次工具"绕过轮数预算；
4.  **token/费用预算**：累计 usage 超阈值即触发收尾。跨任务的配额与成本治理见第 13 章。

死循环的典型形态与对策：

-   **重复调用同一工具同一参数**：在循环里记录 `(tool, args_hash)` 历史，检测到重复时注入提示"你已经调用过相同的工具和参数，结果不会变化，请换思路或给出答案"；
-   **工具报错后固执重试**：同上，把连续失败计数注入上下文；
-   **永不终止的礼貌**：模型每轮都输出一点内容但永远说"接下来我再……"——轮数预算兜底 + system prompt 明确"完成任务就输出最终答案，不要预告未来动作"。

## 流式与并行工具调用

生产级循环还有两个工程细节。

**流式 + 工具调用的混合处理**（见第 2 篇的 [流式输出](/topics/agent-engineering/02-llm-api/#流式输出sse-逐块解析)）：一轮流式响应里，内容块实时推送前端，工具调用块静默累积，响应结束后统一执行。渲染层需要区分"思考中"与"回答中"，否则用户会看到半截的工具中间产物。

**并行工具调用**：模型一次输出多个 `tool_calls` 时，相互独立的可以并发执行（如同时读三个文件），有依赖的串行。并行时用 `tool_call_id` 严格配对回灌。注意：**有副作用的工具（写文件、发请求）默认不要并行**——除非你能证明互不冲突，否则并行写是竞态温床。

## 循环宿主：工程架构的分水岭

最小 Agent 的循环跑在一个函数里，生产系统的循环宿主要有额外能力：**中断**（用户叫停）、**恢复**（进程重启后继续）、**持久化**（每一轮的状态落盘）、**可观测**（每轮的决策可回溯）。这决定了循环宿主的形态：

```
进程内协程（简单，进程死则任务死）
  → 状态机 + 事件溯源（每轮先落盘再执行，崩溃后可重放）
    → 外置执行器（引擎与执行分离，worker 从队列领取步骤，水平扩展）
```

## 进阶要点

假设模型一次要求读 `a.txt`、`b.txt`、`c.txt`，工具预算只剩一次。宿主可以读完第一份就交回部分结果，也可以返回两个明确的未执行结果，再用预留的一轮生成摘要。如果任务要在之后恢复，先保存三个调用的 ID 和各自状态。读 `a.txt` 已成功和工具响应途中丢失，恢复时要按两种情况处理。

-   **空 `content` 是正常状态**：模型发起工具调用时，assistant 消息的 `content` 往往是 `None`。渲染层要按"有没有 tool_calls"分支，不要假设每轮都有文本。
-   **工具结果要截断**：回灌前把超长结果截断并注明"已截断，共 N 字符"。完整内容留在磁盘或对象存储，让模型按需再取（见「上下文工程」）。
-   **重复检测要带参数指纹**：只按工具名判重会误伤"读三个不同文件"的正常行为，应当用 `(tool, args_hash)` 组合。
-   **预算耗尽后的收尾也要记账**：收尾那一轮仍然会消耗 token，成本账本和轮数统计要把这一轮算进去（见「生产工程」）。

<section class="lesson-practice" aria-labelledby="动手练习">

## 动手练习

把 [最小可运行 Agent](#最小可运行-agent) 改造为**可恢复**的——每一轮结束后把 `messages` 与预算计数序列化到本地 JSON；进程被杀后重跑时从断点继续（幂等：已执行的工具调用不重复执行）。完成这个作业，你就理解了所有"长任务 Agent 平台"的核心难点。

</section>

## 延伸阅读

- [Anthropic · Building effective agents](https://www.anthropic.com/research/building-effective-agents)（2024 年的工作流与 Agent 模式介绍）
- [ReAct · Synergizing Reasoning and Acting in Language Models](https://arxiv.org/abs/2210.03629)（Yao 等，交替使用推理、动作和观察）
- [Reflexion · Language Agents with Verbal Reinforcement Learning](https://arxiv.org/abs/2303.11366)（用语言反馈改进后续尝试）
- [Anthropic · Effective context engineering for AI agents](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents)（2025 年的上下文管理实践，与第 4 篇衔接）
