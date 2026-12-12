---
title: Agent 工程和编程基础 11｜可观测性与服务目标
summary: 关联日志、指标与追踪，定位任务失败、首字延迟和单任务成本。
order: 11
legacySlugs: [agent-engineering-12-observability, 12-observability]
---

用户说助手少查了一份手册。先在追踪里找这次任务，看看查询有没有发出，再到日志里核对返回的文档版本。若最近许多任务都少查一份，指标可以帮你判断事情从哪个版本开始。日志、指标和追踪各留一部分线索，采集不到的信息仍需要明确记为未知。

## 日志：结构化与脱敏

Loguru/logging 的常规实践之外，Agent 系统的特殊纪律：

把工具名、耗时和结果拆成字段。排查时可以直接筛出超时调用，并用 `trace_id` 找回它属于哪次任务。

```python
logger.bind(
    trace_id=trace_id, chat_id=chat_id, agent_id=agent_id,
    tool="query_db", latency_ms=183, ok=True,
).info("tool executed")
```

**敏感信息分级**。日志会进聚合系统、会被很多人查到：

-   绝不入日志：API Key、用户 token、密码、完整身份证/手机号；
-   脱敏后入日志：用户消息（保留排查能力，遮蔽 PII）；
-   LLM 请求/响应用**独立的日志通道**（它们既敏感又是排查核心，单独存储与权限）。

**trace-id 贯穿**。一次用户请求经手：路由 → Agent 循环 → 模型调用 → 工具执行 → 子系统。每条日志带同一 trace\_id，排查时一把捞全。中间件设置、contextvars 传播（跨异步任务）是标准实现。

## 追踪：Agent 的 trace 是一棵树

一次任务的追踪可以包含模型调用、工具执行和子任务。每个 span 记录名称、耗时和结果。下面是一份简化的示意，完整输入输出需要单独评估是否采集。

```
trace: 会话 chat_abc (48.2s, $0.31)
├── span: llm call #1 (gpt-4o, 1.2s, in 2.1k tok / out 350 tok)   → tool_call×2
├── span: tool: read_file (0.05s, ok, 4.2KB)
├── span: tool: web_search (2.1s, ok, 12 hits)
├── span: llm call #2 (2.8s, …)                                   → tool_call×1
│   └── span: subagent: deep-research (31s, $0.22)
│       ├── span: llm call …×12
│       └── span: tool: web_search …×6
└── span: llm call #3 (3.1s) → final answer
```

从这棵树能直接读出的排查结论：花费大头在子智能体；第 2 次模型调用后的工具选择了 web\_search 而不是内部工具（工具选择问题的线索）；token 曲线逐轮上涨（上下文管理问题的线索）。

**trace 上下文的传播**是工程难点：Agent 是异步的（asyncio create\_task 会复制 contextvars），子任务的 span 要挂回父 span。实现模式：Langfuse/OTel SDK + contextvar 保存当前 span，异步任务创建时自动继承——所以 trace\_id 要放在 contextvars 里，而不是靠函数参数层层传递（见「LLM API 基础」的补充）。

## 首字延迟、任务成功率和费用

Prometheus 的 Counter 用于累计计数，Gauge 记录当前值，Histogram 记录分布，Summary 可以计算客户端分位数。延迟、流量、错误、饱和度依然值得看。对读者来说，还可以单独记录开始收到文字的时间、任务最终是否完成，以及完成一次的费用。

```python
from prometheus_client import Counter, Histogram

llm_calls_total = Counter(
    "agent_llm_calls_total", "LLM 调用总次数", ["model", "status"])
llm_latency_ms = Histogram(
    "agent_llm_latency_ms", "LLM 调用耗时(ms)", ["model"],
    buckets=(100, 250, 500, 1000, 2500, 5000, 10000, 30000, 60000))
llm_tokens_total = Counter(
    "agent_llm_tokens_total", "LLM token 消耗", ["model", "direction"])  # in/out
task_success_total = Counter(
    "agent_task_total", "Agent 任务数", ["agent", "status"])             # success/fail
first_token_latency = Histogram(
    "agent_first_token_ms", "首 token 延迟", ["model"],
    buckets=(200, 500, 1000, 2000, 4000, 8000))
task_cost = Histogram(
    "agent_task_cost", "单任务估算成本", ["agent"],
    buckets=(0.01, 0.05, 0.1, 0.5, 1, 5, 20))
```

排查时可以把这三项放在一起看。

- 首词元到达时间反映开始看到输出的等待。汇总结果的任务还应记录完整耗时。
- HTTP 200 表示接口响应成功。任务是否成功，由交付结果、引用校验等约定决定。
- 费用均值有助于估算总账，直方图和 P95 能找出少量高开销任务。

**埋点点位的选择**决定可维护性：在 LLM 调用层注册 hook（post-hook 拿到 usage/延迟），模型调用与工具执行自动记账——业务代码零侵入。**标签纪律**：标签基数必须有限（model/agent/status），**绝不放 user\_id/chat\_id**——基数爆炸拖垮时序库，且用户级指标撞隐私红线（用户级分析去 trace/日志里做）。

## OpenTelemetry GenAI 语义约定

OpenTelemetry 的 GenAI 语义约定为模型、Agent 和工具提供了可复用的 span 与属性。接入时先确定 SDK 和采集端支持的规范版本，升级前对照字段与仪表盘查询。下表用于说明常见字段的用途。

核心约定（节选）：

| span / 属性 | 含义 |
| --- | --- |
| span 名 `chat {model}` | 一次 LLM 调用 |
| `gen_ai.system` | 供应商（openai / anthropic / …） |
| `gen_ai.request.model` / `response.model` | 请求/实际服务模型（路由降级后会不同） |
| `gen_ai.usage.input_tokens` / `output_tokens` | token 用量 |
| `gen_ai.agent.name` / `gen_ai.agent.id` | Agent 身份 |
| `gen_ai.tool.name` / `gen_ai.tool.call.id` | 工具执行 span |
| `gen_ai.prompt.{n}.content`（敏感，按需关闭） | 消息内容 |

采用标准的价值：换 APM 供应商零迁移；与社区仪表盘/告警模板兼容；跨团队指标口径统一。自创的价值为零——除非你的场景确实超出约定覆盖。

## SLO：把指标变成承诺

指标堆满看板不等于可观测，**SLO（服务等级目标）**把指标变成可执行的承诺：

```
SLO-1 可用性：   Agent 任务成功率        ≥ 98%（30 天滚动）
SLO-2 响应性：   P95 首 token 延迟       ≤ 2s
SLO-3 成本：     单任务 P95 成本         ≤ $0.5，月总成本 ≤ 预算
```

工程闭环：每条 SLO 对应**错误预算**（1 - SLO 的量）——错误预算烧穿（如成功率 97.5%）就冻结功能发布、全力修复。这让"要不要为发新功能冒险"从一个政治问题变成一个数字问题。

告警规则示例（PromQL 意识形态）：

```yaml
- alert: TaskSuccessRateLow
  expr: sum(rate(agent_task_total{status="success"}[30m]))
      / sum(rate(agent_task_total[30m])) < 0.95
  for: 10m        # 持续 10 分钟才告警——过滤抖动
- alert: FirstTokenP95High
  expr: histogram_quantile(0.95,
        sum(rate(agent_first_token_ms_bucket[15m])) by (le)) > 3000
```

## Agent 特有的排障剧本

常规排查（看日志/指标）之外，Agent 的四类特有故障与排查顺序：

1.  **"答非所问"**：找 trace → 看该轮的输入上下文（是不是召回污染/历史串味）→ 看工具结果（是不是工具返回了错数据）→ 再看模型输出。**顺序很重要**：八成问题在上游数据不在模型；
2.  **死循环**：指标上 llm\_calls\_total 涨但任务完成数不动 → 抓一个 trace 看重复模式 → 是工具报错固执重试还是目标漂移 → 分别对应注入重复检测提示 / 修预算收尾；
3.  **成本突增**：token 曲线按天对比 → 定位是某类会话变长（上下文泄漏）还是某工具返回暴涨（数据面变化）——CostPage/成本账本按维度下钻；
4.  **间歇性失败**：pass^k 暴露 → trace 里对比成败两次的同位差异 → 常见根因是工具偶发超时被模型吞掉或检索命中不稳定。

## 进阶要点

假设首字从 2 秒降到 1 秒，完整任务仍要 20 秒。先查这 19 秒花在生成、检索还是排队上，再判断读者的等待有没有缩短。成功率也容易算岔。若有 100 个请求，其中 10 个用户主动取消、80 个完整交付，要说明统计的是 `80/100` 还是 `80/90`。输入原文若确实需要留存，应和普通诊断事件分开设置取样、访问权限和保留期。

-   **trace 要采样**：全量保存完整输入输出会让存储和隐私成本失控。默认采样，异常会话（失败、超时、成本超阈值）强制保留。
-   **span 属性里不要放 PII**：`gen_ai.prompt.*` 这类内容默认关闭，需要时走独立通道并设保留期。
-   **保留期要分级**：指标保留数月，trace 保留数周，原始提示词与工具输出保留数天。三者共用一个保留期要么太贵，要么不够用。
-   **指标标签基数要设上限**：除了不放 `user_id`，还要防止"模型版本""工具名"这类标签无界增长，新标签上线前先估算基数。

<section class="lesson-practice" aria-labelledby="动手练习">

## 动手练习

1. 给前面实现的 Agent 加结构化日志、Prometheus 指标和追踪树。用 `trace_id` 串起日志与追踪。 [六项指标示例](#首字延迟任务成功率和费用)
2.  跑一个含子智能体的任务，从 trace 树读出：最贵的 span、工具调用次数、token 随轮数的曲线；
3.  写两条 SLO 告警规则（成功率、P95 首 token），人为制造故障（把模型端点改错），验证告警在预期时间内触发；
4.  为离线 `pass^k` 和线上任务成功率分别建立指标，明确两者的分母、采样条件和版本标签。

</section>

## 延伸阅读

- [OpenTelemetry · Generative AI semantic conventions](https://opentelemetry.io/docs/specs/semconv/gen-ai/)（生成式 AI 调用的追踪与指标字段）
- [Langfuse · Observability](https://langfuse.com/docs/observability/overview)（追踪树、用量与成本记录）
- [Google SRE · Service Level Objectives](https://sre.google/sre-book/service-level-objectives/)（服务目标与错误预算）
