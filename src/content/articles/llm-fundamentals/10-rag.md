---
title: 大模型基础 10｜RAG 与可核对的引用
summary: 用三份通知回答同一个还书问题，查清错答发生在找资料时还是读资料时。
order: 10
legacySlugs: [llm-fundamentals-10-rag]
---

周六下午两点，读者抱着书走到南馆门口。平日的开放时间还贴在那儿，旁边多了一张纸，写着「13:00 后闭馆维护」。问答系统若只翻到旧表，很可能告诉来人可以进馆。**检索增强生成**（RAG）是在模型作答前先替它查资料，把找到的通知连同问题一起交过去。

## 同一天有三份通知

这三份通知是课程里的例子。读的时候留意馆名和「本周六」。

| 编号 | 标题 | 正文 |
| --- | --- | --- |
| L-01 | 南馆周六临时安排 | 南馆本周六 13:00 后闭馆维护。门外还书箱全天可用。 |
| L-02 | 北馆日常开放 | 北馆周六开放至 17:00。 |
| L-03 | 南馆日常开放 | 常规情况下，南馆周六开放至 17:00。 |

想象有人把 `L-01` 切成两段。第一段只写「13:00 后闭馆」，第二段只写「门外还书箱全天可用」。第二段如果脱离来源，模型甚至无法确认是哪一个馆。按标题和段落切资料时，可以把紧挨着的限定条件和操作说明保留在一起，并为片段附上馆名、日期、版本和来源。给这些小块编上号并建立可搜索的记录，叫**建索引**。图中把南馆的临时通知编为 `L-01`。后续查询可以带着这个编号找到原文。

<figure class="llm-figure llm-figure--diagram">
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 368 244" role="img" aria-labelledby="llm-10-index-title llm-10-index-desc">
<title id="llm-10-index-title">建索引时给段落保留编号</title>
<desc id="llm-10-index-desc">南馆临时通知获得编号 L-01，索引记录编号、正文和原文位置。</desc>
<defs><marker id="llm-10-index-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L8 4L0 8Z" class="arrowhead" /></marker></defs>
<line class="connector" x1="184" y1="64" x2="184" y2="96" marker-end="url(#llm-10-index-arrow)" />
<line class="connector" x1="184" y1="152" x2="184" y2="184" marker-end="url(#llm-10-index-arrow)" />
<rect x="72" y="16" width="224" height="48" rx="5" class="node" />
<text x="184.0" y="46.0" text-anchor="middle">图书馆通知</text>
<rect x="72" y="96" width="224" height="56" rx="5" class="node focus-node" />
<text x="184.0" y="121.0" text-anchor="middle">按标题切块</text>
<text x="184.0" y="142.0" text-anchor="middle" class="small">为南馆通知分配 <tspan class="kami-latin">L-01</tspan></text>
<rect x="72" y="184" width="224" height="48" rx="5" class="node" />
<text x="184.0" y="205.0" text-anchor="middle">写入索引</text>
<text x="184.0" y="226.0" text-anchor="middle" class="small">保存正文、版本和出处</text>
</svg>
<figcaption>建索引时给段落保留编号。南馆临时通知获得编号 L-01，索引记录编号、正文和原文位置。 参考原书第 8 章 §8.2.1。</figcaption>
</figure>

## 模型收到的那一段文字

上一课的搜索只需交回几条结果。做 RAG 时，应用把查到的片段与问题一并提交给生成模型。以南馆为例，可能先搜出 `L-03` 和 `L-01`，应用检查时效和馆名，把当天通知优先放在有限的输入窗口里。这一轮送给模型的内容可以读成下面这样。

> 问题是「周六下午能到南馆还书吗？」证据 L-01 写着「南馆本周六 13:00 后闭馆维护。门外还书箱全天可用。」请按给出的资料回答并附来源编号。资料不足时说明缺少哪一项信息。

一条能核对的答复是「南馆周六 13:00 后闭馆。若下午要还书，可以使用门外全天开放的还书箱。出处 L-01。」应用拿到 `L-01` 后可以把它指到原文。如果系统只给了一条北馆资料，它也可以交回「现有资料只写了北馆，无法确认南馆安排」。每一轮把选中的资料放进输入，用新通知更新时间时可以更新索引里的记录。

<figure class="llm-figure llm-figure--diagram">
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 368 324" role="img" aria-labelledby="llm-10-query-title llm-10-query-desc">
<title id="llm-10-query-title">回答查询时沿用段落编号</title>
<desc id="llm-10-query-desc">检索和重排找到 L-01。模型说明可用门外还书箱，并附编号。应用用编号定位原文。</desc>
<defs><marker id="llm-10-query-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L8 4L0 8Z" class="arrowhead" /></marker></defs>
<line class="connector" x1="184" y1="60" x2="184" y2="92" marker-end="url(#llm-10-query-arrow)" />
<line class="connector" x1="184" y1="148" x2="184" y2="180" marker-end="url(#llm-10-query-arrow)" />
<line class="connector" x1="184" y1="236" x2="184" y2="268" marker-end="url(#llm-10-query-arrow)" />
<rect x="64" y="16" width="240" height="44" rx="5" class="node" />
<text x="184.0" y="44.0" text-anchor="middle">问南馆周六怎样还书</text>
<rect x="64" y="92" width="240" height="56" rx="5" class="node" />
<text x="184.0" y="117.0" text-anchor="middle">召回并重排</text>
<text x="184.0" y="138.0" text-anchor="middle" class="small">候选中保留 <tspan class="kami-latin">L-01</tspan></text>
<rect x="64" y="180" width="240" height="56" rx="5" class="node focus-node" />
<text x="184.0" y="205.0" text-anchor="middle">依据段落作答</text>
<text x="184.0" y="226.0" text-anchor="middle" class="small">使用还书箱，引用 <tspan class="kami-latin">L-01</tspan></text>
<rect x="64" y="268" width="240" height="44" rx="5" class="node" />
<text x="184.0" y="296.0" text-anchor="middle">校验并链接到原文</text>
</svg>
<figcaption>回答查询时沿用段落编号。检索和重排找到 L-01。模型说明可用门外还书箱，并附编号。应用用编号定位原文。 参考原书图 8-24、8-25。</figcaption>
</figure>

按图从上到下走一遍。搜索找到 `L-01`，模型返回还书方式和段落编号。应用按编号找到原文，再把原文链接交给读者。如果答案说「可以进馆还书」，即使真的列了 `L-01`，读者打开通知后也会发现这句并未得到支持。核对时要把每条事实与对应原句放在一起读。

## 它为什么还是答了五点

系统又回答「五点前可以进」时，翻出那一次实际送给模型的材料。比如搜索原先找到 `L-01`、`L-03`、`L-02`，重排后把 `L-03` 放在第一，应用又只保留第一条。模型看到的就只有常规开放时间。若 `L-01` 在索引里，搜索时连候选都没进，则该去查召回。若索引里连这段文字都没有，从资料更新查起。

复查时保留同一个问题，先只递给模型 `L-01`。答对就回头查候选和截断规则。仍答五点，就保存这次输入和回答，后面修改提示时可以重跑。再把 `L-01` 和 `L-03` 一起交进去，检查模型能否从生效日期判断哪个优先。索引如果只保存「周六」而缺少具体日期，两张通知会像是在说同一天，得先补全元数据。

## 只剩旧表的时候

先遮住 `L-01`，试着只用 `L-02` 和 `L-03` 回答「南馆这次闭馆维护期间还能怎么还书」。常规开放通知未提到这次维护和还书箱，所以不能确定。揭开 `L-01` 后，重新写出回答，并在答案每一项后标注能核对的原句。两轮用的都是同一道题。变化在于查到哪张纸。

## 用两行运行结果查一次漏召回

这个 Python 例子沿用技术资料里的预览端口。搜索按命中的关键词个数排序，答复则由固定规则提取。两次都只向后传一条资料。查询带上「知识库」时，`K-02` 会多得一分。省略站点后，两条预览说明同分，排序保留它们在资料里的先后顺序，于是官网的 `S-01` 排在前面。输出同时列出候选编号和答复，便于对照。

```python
from dataclasses import dataclass
import re


@dataclass(frozen=True)
class Chunk:
    id: str
    title: str
    text: str


corpus = [
    Chunk("S-01", "官网 / 本地预览", "执行 pnpm preview，端口 4321。"),
    Chunk("K-02", "知识库 / 本地预览", "执行 pnpm preview，端口 4325。"),
    Chunk("X-01", "旧服务 / 日志", "日志服务监听端口 9000。"),
]


def retrieve(terms, limit=2):
    scored = []
    for chunk in corpus:
        searchable = f"{chunk.title} {chunk.text}"
        score = sum(term in searchable for term in terms)
        if score:
            scored.append((score, chunk))
    ranked = sorted(scored, key=lambda item: -item[0])
    return [chunk for _, chunk in ranked[:limit]]


def answer_from_evidence(chunks):
    for chunk in chunks:
        if chunk.title == "知识库 / 本地预览":
            match = re.search(r"端口 (\d+)", chunk.text)
            if match:
                return {"port": int(match[1]), "citations": [chunk.id]}
    return {"port": None, "citations": []}


evidence = retrieve(["知识库", "预览", "端口"], limit=1)
result = answer_from_evidence(evidence)
assert set(result["citations"]) <= {chunk.id for chunk in evidence}
assert result == {"port": 4325, "citations": ["K-02"]}
print([chunk.id for chunk in evidence], result)

evidence = retrieve(["预览", "端口"], limit=1)
result = answer_from_evidence(evidence)
assert [chunk.id for chunk in evidence] == ["S-01"]
assert result == {"port": None, "citations": []}
print([chunk.id for chunk in evidence], result)
```

## 来源与延伸阅读

- 《图解大模型：生成式AI原理与实战》第 8 章 §8.2.1、§8.3.1–8.3.5，参考图 8-24、8-25。
- RAG 的基础形式和检索增强生成的原始实验。[Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks](https://arxiv.org/abs/2005.11401)
