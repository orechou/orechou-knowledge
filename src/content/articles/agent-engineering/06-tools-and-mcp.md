---
title: Agent 工程和编程基础 06｜工具契约与 MCP
summary: 设计可发现、可校验的工具接口，并明确 MCP 宿主和服务各自的职责。
order: 6
legacySlugs: [agent-engineering-07-tools-and-mcp, 07-tools-and-mcp]
---

工具列表里有两个都叫「搜索」的入口，一个查团队笔记，一个查发布手册。「校验通过后能发布吗」应该去哪找，光看名字猜不出来。先把两个工具的资料范围写清楚，再考虑怎样用 MCP 接到不同的宿主里。

## 工具设计原则

第 3 章的最小 Agent 已经展示了工具的三件套（名称/描述/JSON Schema）。生产级工具设计有五条纪律：

**1\. 描述即接口文档**。模型只看描述做决策。好的描述包含：做什么、什么时候用、什么时候**不**用、返回什么。

```
差：description: "搜索"
好：description: "在网络中搜索公开信息。当需要最新事件、外部事实、
    或知识截止日期之后的信息时使用。不适合查询内部系统数据（用 query_db）。"
```

**2\. 错误是给模型看的，不是给用户看的**。工具抛异常等于把异常信息丢给模型猜。正确的失败设计：

```python
import json

def read_note(note_id, notes):
    if note_id not in notes:
        return json.dumps({
            "error": "file_not_found",
            "message": "没有找到指定笔记",
            "hint": "先用 list_files 查看目录结构确认文件名",
        }, ensure_ascii=False)
    return notes[note_id]
```

把错误码和下一步一起返回，模型就知道可以先查目录再读笔记。路径、堆栈和底层连接信息留在诊断日志里。若错误是无权访问，给调用者返回约定的拒绝结果，结束这次尝试。

**3\. 返回值尊重上下文预算**（见第 4 篇的 [窗口经济学](/topics/agent-engineering/04-context-engineering/#窗口经济学)）。工具结果直接进上下文，单次返回数万 token 是事故。纪律：列表类返回分页（返回前 20 条 + "共 N 条，用 offset 翻页"）；大文件先给摘要/行号目录；二进制内容返回路径而不是内容。

**4\. 幂等与副作用分级**。读操作天然幂等可并行；写操作要考虑重复调用（模型重试是常态）——`write_note` 整体覆盖是幂等的，"追加一行"不是。有副作用的工具要在描述里声明副作用，供权限层（第 12 章）分级管控。

**5\. 粗粒度优于细粒度，但别做成万能工具**。`create_ticket(title, desc, priority)` 比 `http_request(method, url, body)` 好（后者把 API 细节全部推给模型，错一个字段就是失败）；但 50 个单字段的 CRUD 工具也会淹没模型——按"任务动词"设计（创建/查询/更新/派单），不按 REST 路由设计。

## 工具注册与发现

Agent 运行时可以通过**工具注册表**统一记录能力。以下是结构示意，`Tool` 与授权、校验、审计接口由宿主实现。

```python
class ToolRegistry:
    def __init__(self):
        self._tools: dict[str, Tool] = {}

    def register(self, implementation, schema: dict, *, danger: bool = False):
        name = schema["function"]["name"]
        if name in self._tools:
            raise ValueError("Duplicate tool name")
        self._tools[name] = Tool(name=name, impl=implementation, schema=schema, danger=danger)

    def schemas_for(self, agent: "AgentContext") -> list[dict]:
        """按上下文过滤：白名单、禁用状态、角色权限，决定模型能看见哪些工具"""
        return [t.schema for t in self._tools.values()
                if t.name not in agent.disabled_tools
                and (agent.allow_dangerous or not t.danger)]

    def execute(self, name: str, args: dict, ctx: "AgentContext") -> str:
        tool = self._tools[name]
        self._authorize(ctx, tool, args)
        self._validate(tool.schema, args)
        self._audit(ctx, name)
        return tool.impl(**args)
```

可见性与执行能力是两件事：裁剪工具列表会减少 schema 占用。模型仍可能提交不在目录中的名称，所以执行层必须独立检查名称、参数、调用权限和资源范围（第 12 章）。

## MCP 协议

MCP（Model Context Protocol）解决的问题是：**工具生态的 M×N 问题**。没有标准时，M 个 Agent 应用要适配 N 个工具源 = M×N 份胶水代码；有了 MCP，工具源和宿主可以复用共同的传输与消息格式，同时各自处理能力支持与授权。MCP 由 Anthropic 于 2024 年 11 月开源。

### 架构与消息

MCP 是 JSON-RPC 2.0 over 本地传输（stdio）或远程传输（Streamable HTTP）。角色：

```
MCP Host（Agent 应用）
  └── MCP Client（Host 内每个 server 一个连接）
        └── MCP Server（工具提供方，可以是进程/容器/远程服务）
              └── 本地文件、数据库、SaaS API……
```

三类能力（primitives）：

-   **tools**：模型可调用的动作（与 function calling 同构，server 声明 schema，宿主转发调用）；
-   **resources**：可读取的数据（文件、配置），URI 寻址，`resources/read` 读取；
-   **prompts**：预置的提示词模板（服务端提供的"玩法"）。

### 2026-07-28 版本的关键变化

原资料以 2026-07-28 版本讨论以下兼容性议题。实施时请以宿主和服务实际支持的协议版本为准，无状态传输也需要按工具幂等性决定能否重试。

| 变化 | 内容 | 工程影响 |
| --- | --- | --- |
| **无状态化** | 移除 initialize 握手与 `Mcp-Session-Id`；协议版本与客户端能力随每次请求的 `_meta` 携带 | 客户端不再维护连接会话；HTTP 层可任意负载均衡与重试；服务器可以水平扩展 |
| **`server/discover`** | 服务器必须实现的能力通告 RPC | 启动时探测版本与能力，取代旧握手 |
| **MRTR 多轮往返** | 服务器执行中途需要补充输入时返回 `resultType: "input_required"`，客户端补参重发原请求 | 协议级的 Human-in-the-Loop 标准形态 |
| **tasks 扩展** | 长任务移出核心协议，成为扩展（`tasks/get` 轮询） | 异步工具调用有标准模式 |
| **Roots/Sampling/Logging 弃用** | 12 个月弃用窗口，官方给出迁移建议 | 依赖这些特性的集成需要排期替换 |
| **授权加固** | RFC 9207 iss 校验、凭据按 issuer 绑定、动态客户端注册弃用 | 企业接入的合规重点 |
| **清单缓存** | `tools/list` 等结果必须带 `ttlMs`/`cacheScope` | 客户端缓存工具清单，减少轮询 |

理解无状态化的动机：旧协议里会话状态挂在 HTTP 连接上，Agent 平台的多副本部署、重试、负载均衡都要做"粘性会话"；无状态之后，**每个请求自包含**，基础设施回到标准的无状态 HTTP 世界。

### 实现一个 MCP Server

用官方 Python SDK 写一个最小但完整的 server（stdio 传输）：

```python
"""server.py — 一个笔记管理 MCP server"""
from mcp.server.fastmcp import FastMCP

mcp = FastMCP("notes-server")
NOTES = {"a.txt": "索引有两个阶段。", "b.txt": "交付前核对来源。"}

@mcp.tool()
def list_notes(dir_path: str = ".") -> str:
    """列出目录下的所有笔记文件名。"""
    if dir_path != ".":
        raise ValueError("Unknown collection")
    return "\n".join(sorted(NOTES))

@mcp.tool()
def read_note(path: str) -> str:
    """读取一个笔记文件的完整内容。路径必须是已存在的文件。"""
    return NOTES[path]

@mcp.tool()
def write_note(path: str, content: str) -> str:
    """把内容整体覆盖写入笔记文件。返回确认信息。"""
    if path != "summary.txt":
        raise ValueError("Destination is not allowed")
    NOTES[path] = content
    return f"已写入 {path}（{len(content)} 字符）"

if __name__ == "__main__":
    mcp.run(transport="stdio")
```

宿主侧的配置就是声明"如何拉起这个 server"：

```json
{"mcpServers": {
  "notes": {"command": "python", "args": ["server.py"]}
}}
```

同一组工具语义可以在宿主进程内使用，也可以用 MCP 服务提供。实际接入需要验证能力、传输与授权的兼容性。

### Client 侧的职责

一个生产级 MCP client 要处理：

1.  **连接管理**：为每个 server 维护一个 client 连接；启动时 `discover` 探测版本与能力；
2.  **工具聚合**：把所有 server 的 `tools/list` 结果聚合进注册表（见 [工具注册与发现](#工具注册与发现)），按 `ttlMs` 缓存清单；
3.  **调用转发**：模型的工具调用按名称路由到对应 server 的 `tools/call`，超时与错误要转换成[工具设计原则](#工具设计原则) 中的结构化错误格式；
4.  **隔离与信任分级**：不同 server 是不同的信任域——第三方 server 的工具描述是**不可信输入**（description 可以被用来做注入，第 12 章展开），至少要在 UI 上区分内置工具与外部 server 工具，高危动作走审批。

## 进阶要点

用户从项目 A 切到项目 B，聊天历史里还留着 A 的工具名和文档 ID。即使目录缓存没到期，项目上下文变了也要重新计算可见范围。执行时用当前授权核对工具和资源。遇到无权访问的文档，返回约定好的错误码，避免把服务端详情交给模型。

-   **工具描述是不可信输入**：第三方 MCP server 的 `description` 与参数说明会被原样送进上下文，里面可以藏指令（见「安全」）。接入时至少要标注来源，高危工具走审批。
-   **传输方式要按场景选**：本地进程用 stdio，跨网络用 Streamable HTTP。stdio 没有鉴权面，适合本机自管工具；远程服务应按其授权配置与协议版本验证访问令牌及适用范围。
-   **工具清单要设预算**：几十个工具的 schema 就能吃掉上万 token（见「上下文工程」）。注册表应当支持按任务裁剪可见工具，而不是全量暴露给模型。
-   **清单缓存要有失效策略**：`ttlMs` 到期、server 重启或工具变更时都要失效，否则模型会一直调用已经不存在的工具。
-   **名称要加命名空间**：聚合多个 server 时工具名会冲突，统一加前缀（如 `notes.read_note`），冲突在注册阶段就拒绝，而不是等到调用失败。

<section class="lesson-practice" aria-labelledby="动手练习">

## 动手练习

1.  把第 3 章的三个笔记工具改造成 MCP server（上面给了骨架），并用任意 MCP 宿主（Claude Desktop / 自写 client）接入成功；
2.  给你的最小 Agent 实现 `MCPClient`：聚合两个 server（自己的 notes + 一个第三方）的工具进 registry，模型无感地混合调用；
3.  故意写一个返回 50k 文本的工具，观察上下文爆炸，然后按 [工具设计原则](#工具设计原则) 的返回值约定分页或截断。

</section>

## 延伸阅读

- [Model Context Protocol · Specification](https://modelcontextprotocol.io/specification)（按实际使用的协议版本查阅通信、能力与授权规范）
- [Model Context Protocol · Python SDK](https://github.com/modelcontextprotocol/python-sdk)（Python 客户端与服务端实现）
- [Model Context Protocol · TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk)（TypeScript 客户端与服务端实现）
- [OpenAI · Function calling](https://platform.openai.com/docs/guides/function-calling)（工具声明与调用结果回传）
- [Anthropic · Tool use](https://platform.claude.com/docs/en/agents-and-tools/tool-use/overview)（工具消息与 OpenAI 接口的对照）
