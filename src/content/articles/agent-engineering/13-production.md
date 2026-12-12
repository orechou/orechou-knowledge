---
title: Agent 工程和编程基础 13｜容量、成本与灰度发布
summary: 把执行从请求中拆出，为队列重投、供应商故障、预算和版本回滚定义策略。
order: 13
legacySlugs: [agent-engineering-14-production, 14-production]
---

本地试跑时，打开页面等一份摘要写完就行。上线后，有些人关了页面，有些任务正在等审批，有些还在等上游限流恢复。部署新版本时，系统得知道旧任务跑到哪一步、结果还能不能回来，以及还有多少预算可以继续用。

## Agent 服务的并发形态

连接、任务和状态的生命周期要分别估算。WebSocket 和 SSE 可能开很久，占用文件描述符、内存和网关连接。检查代理的超时与缓冲配置，确认 SSE 能及时刷新事件。

任务也可能跨过一次滚动发布。若执行和状态都留在旧进程里，进程终止后就需要另行恢复。多副本服务可以把任务状态存到 Redis 或数据库，由独立工作者领取，页面按任务 ID 订阅结果。粘性路由可减少跨副本切换，也要考虑副本退出时怎么接手。 [队列化](#队列化把执行从-api-进程里拿出来)

下面用一次平均约 21 秒的任务估一笔在途量。

```
并发会话数 N，每会话平均 8 轮，每轮 1 次 LLM 调用（2s）+ 2 次工具（0.3s）
→ 每会话生命周期 ≈ 8 × 2.6s ≈ 21s，稳态并发 = QPS × 21s（Little's Law）
瓶颈排查顺序：
  1. 上游供应商每分钟的词元数和请求数限额（TPM/RPM）
  2. 事件广播 fan-out（一条消息广播给所有连接，O(连接数)）
  3. 数据库连接池（长事务 + 高并发 = 池耗尽）
  4. CPU（加密/JSON 序列化）反而通常最后
```

## 队列化：把执行从 API 进程里拿出来

默认形态里 Agent 执行跑在 API 进程的协程里——进程即宇宙。队列化改造：

```
API 进程：接收请求 → 校验 → 任务写入队列 → 返回 task_id
Worker 池：从队列领取 → 执行 Agent 循环 → 状态/事件写回
前端：用 task_id 订阅事件流（不再关心哪个 worker 在跑）
```

收益：worker 池独立扩缩容（LLM 调用是 IO 密集，worker 可以远多于 CPU 核）；部署 API 不杀任务；故障域隔离（一个 worker OOM 只死一个任务）。

**Redis Stream 消费者组**是这个形态的标准实现（比 List 队列多出的正是可靠性）：

```python
# 生产者
redis.xadd("task_stream", {"payload": json.dumps(task)})

# 消费者组（多 worker 共用组名，同一条消息只投给组内一个 worker）
redis.xgroup_create("task_stream", "workers", id="0", mkstream=True)

# 消费循环
while True:
    msgs = redis.xreadgroup("workers", consumer_name,
                            {"task_stream": ">"}, count=1, block=5000)
    for stream, entries in msgs:
        for msg_id, fields in entries:
            try:
                execute(fields["payload"])
                redis.xack("task_stream", "workers", msg_id)   # 处理完才 ACK
            except Exception:
                pass   # 不 ACK → 消息留在 PEL（pending 列表）

# 崩溃恢复：别的 worker 认领超时未 ACK 的消息（幂等前提下安全重投）
stale = redis.xautoclaim("task_stream", "workers", other_consumer,
                         min_idle_time=600_000, start_id="0")
```

可靠性链条：`XADD → XREADGROUP → 处理 → XACK`，未 ACK 的消息在 PEL 里可被 `XAUTOCLAIM` 认领重投。**前提是任务幂等**（见第 9 篇的 [状态持久化与恢复](/topics/agent-engineering/09-workflow-and-hitl/#状态持久化与恢复)）——所以幂等性不是洁癖，是队列化改造的准入条件。

## 模型路由与降级

单一模型是单点：贵、慢、会挂。路由把"选哪个模型"变成策略问题：

```
请求 → [路由器] → 主力模型（质量优先）
              ↘ 轻量模型（简单请求：分类/改写，成本 1/10）
              ↘ 备用模型（主力故障/限流时）
```

路由依据（按工程成熟度排序）：

1.  **请求特征**：token 长度、任务类型（第 3 章 Router 模式的静态版）；
2.  **实时健康**：按时间窗口计算失败率，样本数达到下限后才判断是否熔断。下面用固定时间和有限样本演示判定。

```python
def should_open(events, now, window=60, min_calls=3, threshold=0.5):
    recent = [ok for recorded_at, ok in events if now - window < recorded_at <= now]
    if len(recent) < min_calls:
        return False
    failures = sum(not ok for ok in recent)
    return failures / len(recent) >= threshold


events = [(10, False), (90, False), (95, True), (100, False)]
assert should_open(events, now=100)
assert not should_open(events, now=100, min_calls=4)
```

生产熔断器还需要持久保存状态。打开时阻止新请求进入故障路径，冷却后进入半开状态并限制探测并发。探测通过再逐步恢复流量，探测失败则重新开始冷却。

语义缓存可以减少重复请求。缓存键和有效范围应考虑资料版本、配置与授权范围。公共 FAQ 和个性化答案应采用适合各自访问范围的缓存策略。

**降级的层次**（与本篇的配额策略联动）：主模型超时 → 同供应商换模型 → 跨供应商备用模型 → 静态兜底话术。每一层都要在 trace 里标注实际生效的模型（`gen_ai.response.model` ≠ `request.model` 时就是一次降级），成本与质量账才能分开算。

## 成本治理五层

一笔费用从模型返回用量开始，到按账户汇总、核对预算和对账，经过以下几处。

| 层 | 做什么 | 关键设计 |
| --- | --- | --- |
| 1 埋点 | 每次调用记 token/费用/延迟 | 在 LLM 调用层 hook（业务零侵入），usage 缺失时估算回退；归因用 contextvars + trace 双通道 |
| 2 账本 | 按用户/Agent/会话聚合 | 时序表 + 每日汇总；单价是配置（`model_prices`），缺价只记 token 不估费（宁可少算不错算） |
| 3 配额 | 用户/Agent 级日/月预算 | 超限动作分级：`reject`（入口 429，硬限）/ `degrade`（切备用模型，软限）；硬配额数据不可用时限流或暂停，软配额按明确的保守策略降级 |
| 4 优化 | 主动降本 | [前缀缓存](/topics/agent-engineering/02-llm-api/#token-与前缀缓存)（按实际命中率计量）、上下文瘦身（第 4 章）、[小模型路由](#模型路由与降级)、工具结果分页（第 6 章） |
| 5 看板 | 让花钱可见 | 按维度下钻（哪类 Agent/哪天/哪个模型），P95 单任务成本（均值被长尾污染） |

遥测缺失可标记结果不完整并告警。对硬性配额和对外计费，需要独立的故障策略。额度来源不可用时先执行明确的限流或暂停策略，账本恢复后再对账。

## 灰度发布

Agent 的"发布"不只是代码——**提示词、工具描述、模型、技能全部是配置**，全部需要灰度。配置级灰度的基础设施就是第 10 章的 A/B 实验：分桶逻辑复用、生效百分比可调、指标自动产出、一键回滚。

一套完整的变更流程：

```
改提示词 → 候选门禁评测（离线评测）→ 通过 → A/B 灰度 10%（在线观测）
→ 观察 3-7 天（点踩率/成本/通过率，显著性检验）→ 全量 或 回滚
→ 变更历史入审计（谁/何时/改了什么/依据什么数据全量）
```

工程要点：配置要有**版本号**（回滚 = 切回版本，不是手工改回去）；灰度键与实验分桶一致（同一用户不被两边打架）；"全量"不是删除实验配置而是状态流转（可审计、可再回滚）。

## 进阶要点

服务重启后，同一个任务收到两次。第一位工作者已写入结果，第二位仍可能因为队列尚未收到确认而被分到这条消息。写入端可以用业务操作 ID 和唯一约束返回已经保存的结果，再确认消息。压测可以在这里故意中断一次，同时记录排队长度、最旧任务的等待时间和重复交付数。灰度回滚时也要核对，已启动的任务究竟继续用原配置，还是在某个检查点切换。

-   **优雅停机要写在设计里**：worker 收到停止信号后先停止认领新任务，把在途任务跑完或显式交回队列。直接杀进程会把任务留在 PEL 里等待超时回收。
-   **供应商限额要单独监控**：TPM/RPM 是外部约束，撞上限时表现成随机 429。把它做成独立告警，否则会被误诊成自己的容量问题。
-   **降级路径要能被关掉**：备用模型、静态话术这类兜底策略需要开关。兜底本身出问题时，要能一键退回到"明确失败"，而不是让用户拿到一段无意义的回复。
-   **成本账本要能对账**：自己算的账和供应商账单会有出入。每月对一次账，差额过大说明埋点或单价表有遗漏。

<section class="lesson-practice" aria-labelledby="动手练习">

## 动手练习

1.  把第 3-12 章的 Agent 从"进程内执行"改成 Redis Stream 队列版：API 返回 task\_id，独立 worker 进程消费，前端轮询/订阅进度——人为 kill worker 验证 XAUTOCLAIM 重投（任务做成幂等）；
2.  实现熔断器 + 双模型：主模型端点故意配错，验证 open → 走备用 → 恢复探测回切的全过程，trace 里能读到降级路径；
3. 实现成本账本和日预算，验证拒绝请求和降级两条路径。用模拟故障让额度读不到，确认硬限额按预设策略限流或暂停，同时记录告警。
4. 用 Locust 分别测 REST、WebSocket 和 SSE。逐步加大流量，记录 P50、P95、P99、错误率和积压最老的任务。对照上游返回的限流状态、应用连接数和数据库等待时间，找出先达到上限的那一层。

</section>

## 延伸阅读

- [Redis · Streams](https://redis.io/docs/latest/develop/data-types/streams/)（消费者组、待确认消息与 `XAUTOCLAIM`）
- [Google SRE · Handling Overload](https://sre.google/sre-book/handling-overload/)（容量规划、过载与降级）
- [Google SRE Workbook · Canarying Releases](https://sre.google/workbook/canarying-releases/)（灰度发布与回滚）
- [NVIDIA Dynamo · 官方文档](https://docs.dynamo.nvidia.com/)（缓存感知路由的部署与运行）
- [llm-d · 官方文档](https://llm-d.ai/docs/)（分布式推理与调度）
- [OpenAI · Rate limits](https://platform.openai.com/docs/guides/rate-limits)（请求与 token 额度）
- [OpenAI · Batch API](https://platform.openai.com/docs/guides/batch)（异步批处理的限额和工作方式）
- [Anthropic · Rate limits](https://platform.claude.com/docs/en/api/rate-limits)（供应商限额与使用统计）
- [Anthropic · Batch processing](https://platform.claude.com/docs/en/build-with-claude/batch-processing)（异步批处理接口）
