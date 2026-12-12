---
title: 大模型基础 08｜从单次调用到工具调用
summary: 用一个本地资料查询分清固定调用链、会话历史、模型请求和宿主执行。
order: 8
legacySlugs: [llm-fundamentals-08-tool-use]
---

第一轮你问「南馆周六什么时候闭馆」，助手给出时间。紧接着你问「那还能还书吗？」人会把「那」连到上一轮的南馆和周六。模型能不能理解这两个条件，取决于应用在第二次调用时交给它哪些信息。若它需要查看还书安排，应用也要负责把查询接起来。

## 一次搜索够用的时候

问题一到，程序就查一遍通知，把找到的段落和题目一起交给模型，最后检查引用再显示。这套顺序写在应用里，每次照着走。书里用 LangChain 连接提示模板、模型和输出处理。把它们排开看，搜索交出段落，模板把段落和题目装成消息，模型生成答复，最后应用检查引用。

书里的例子还用到了**量化模型**。权重改用较少的位数保存，本地机器便能装下更大的模型，也需要用自己的问题核对结果是否受影响。第 14 篇会再遇到量化，这次是为了腾出训练需要的空间。

## 「那」指的是哪一天、哪个馆

应用可以把上一轮问答和本轮问题一并提交。图中一边只交当前消息，另一边还交了前面的消息。消息越多，占用的上下文也越大。聊天到第十轮时，如果应用只保留最近三轮，而我们在第一轮说过「只谈南馆」，这个条件就可能丢失。

<figure class="llm-figure">
<img src="/figures/llm-fundamentals/08-memory.jpg" width="1000" height="489" alt="两种对话模式的区别在于本轮请求是否包含前面交流的内容。" loading="lazy" decoding="async" />
<figcaption>原书图 7-9。两种对话模式的区别在于本轮请求是否包含前面交流的内容。 <a href="/figures/llm-fundamentals/08-memory.jpg">查看原图</a></figcaption>
</figure>

对话变长以后，应用可以把早前消息写成短摘要。假如只留下「查周六开馆」，「南馆」就没了。可以单独存馆名和日期。读者说「我改去北馆」时只改馆名，保留周六。如果又问「平时呢」，日期范围也变了，程序可以请读者确认是工作日还是普通周末，再发起查询。

## 第一次查到了另一个站点

有些任务中，程序不知道要查一次还是两次。假设助手想查知识库的预览端口，第一次搜到官网的说明。模型可以根据这次结果提出第二次查找。原书的 ReAct 案例交替提出行动与读取观察。图里的角色是语言模型、执行它的应用，以及可读取本地资料的查询工具。

<figure class="llm-figure llm-figure--diagram">
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 456" role="img" aria-labelledby="llm-08-react-title llm-08-react-desc">
<title id="llm-08-react-title">两轮本地资料查询</title>
<desc id="llm-08-react-desc">模型第一次拿到官网结果后继续请求知识库资料。应用宿主执行查询，并将结果交还给模型。</desc>
<defs><marker id="llm-08-react-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L8 4L0 8Z" class="arrowhead" /></marker></defs>
<line class="lifeline" x1="72" y1="60" x2="72" y2="436" />
<line class="lifeline" x1="200" y1="60" x2="200" y2="436" />
<line class="lifeline" x1="328" y1="60" x2="328" y2="436" />
<line class="connector" x1="72" y1="104" x2="200" y2="104" marker-end="url(#llm-08-react-arrow)" />
<text x="136.0" y="94" text-anchor="middle" class="message">请求查 <tspan class="kami-latin">S-01</tspan></text>
<line class="connector" x1="200" y1="148" x2="328" y2="148" marker-end="url(#llm-08-react-arrow)" />
<text x="264.0" y="138" text-anchor="middle" class="message">读取 <tspan class="kami-latin">S-01</tspan></text>
<line class="connector return" x1="328" y1="192" x2="200" y2="192" marker-end="url(#llm-08-react-arrow)" />
<text x="264.0" y="182" text-anchor="middle" class="message">官网端口</text>
<line class="connector return" x1="200" y1="236" x2="72" y2="236" marker-end="url(#llm-08-react-arrow)" />
<text x="136.0" y="226" text-anchor="middle" class="message">回传官网结果</text>
<line class="connector" x1="72" y1="280" x2="200" y2="280" marker-end="url(#llm-08-react-arrow)" />
<text x="136.0" y="270" text-anchor="middle" class="message">请求查 <tspan class="kami-latin">K-02</tspan></text>
<line class="connector" x1="200" y1="324" x2="328" y2="324" marker-end="url(#llm-08-react-arrow)" />
<text x="264.0" y="314" text-anchor="middle" class="message">读取 <tspan class="kami-latin">K-02</tspan></text>
<line class="connector return" x1="328" y1="368" x2="200" y2="368" marker-end="url(#llm-08-react-arrow)" />
<text x="264.0" y="358" text-anchor="middle" class="message">知识库端口</text>
<line class="connector return" x1="200" y1="412" x2="72" y2="412" marker-end="url(#llm-08-react-arrow)" />
<text x="136.0" y="402" text-anchor="middle" class="message">回传知识库结果</text>
<rect x="12" y="16" width="120" height="44" rx="5" class="node" />
<text x="72.0" y="44.0" text-anchor="middle">语言模型</text>
<rect x="140" y="16" width="120" height="44" rx="5" class="node" />
<text x="200.0" y="44.0" text-anchor="middle">应用宿主</text>
<rect x="268" y="16" width="120" height="44" rx="5" class="node" />
<text x="328.0" y="44.0" text-anchor="middle">资料查询</text>
</svg>
<figcaption>两轮本地资料查询。模型第一次拿到官网结果后继续请求知识库资料。应用宿主执行查询，并将结果交还给模型。 参考原书图 7-16。</figcaption>
</figure>

从上向下读这张时序图。模型先发出 `S-01` 的查询请求。应用检查工具和参数，执行读取，再把官网的结果送回。模型看见官网站点与问题不符，提出第二次请求。这次工具返回 `K-02`，应用把结果交给模型，模型才有依据回报 `4325`。工具只交回结果，应用可以记录调用编号，保证每个返回值对上它自己的请求。

这里第二次查询要等第一次返回。在其他问题里，模型也可能同时请应用查两个站点。哪份先回来都有可能，应用用各自的调用编号把结果接回去。已有站点到段落的对照表时，遇到这个问题也可以直接查 `K-02`。

## 试着让第二次查询失败

将第二次的 `K-02` 换成资料库里没有的 `X-99`，然后判断能从当前结果确定哪一项信息。第一条只证明官网用的端口，第二条没有命中，所以知识库端口仍待确认。下面的程序保留两次调用和结果，可以改一个 ID 看返回怎样变化。这里的请求由我们预先写好，真实应用再接实际模型来产生请求。

```python
notes = {"K-02": "知识库预览端口 4325", "S-01": "官网预览端口 4321"}
requests = [("call-1", "S-01"), ("call-2", "K-02")]
observations = []
for call_id, doc_id in requests[:2]:
    content = notes.get(doc_id)
    observations.append({"call_id": call_id, "doc_id": doc_id, "text": content})
assert observations[-1]["text"] == "知识库预览端口 4325"
```

## 来源与延伸阅读

- 《图解大模型：生成式AI原理与实战》第 7 章 §7.1–7.4。
- 结合推理、行动和观察的研究框架。[ReAct](https://arxiv.org/abs/2210.03629)
