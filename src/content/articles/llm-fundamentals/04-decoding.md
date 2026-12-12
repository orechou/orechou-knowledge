---
title: 大模型基础 04｜自回归解码、采样与 KV 缓存
summary: 用同一组分数比较解码策略，分清生成阶段的计算、缓存和停止条件。
order: 4
legacySlugs: [llm-fundamentals-04-decoding]
---

输入「周六下午请到」以后，假设模型给「前台」「一楼」「门口」三个候选打分。接下来该取哪一个？如果选了「前台」，新的输入就变成「周六下午请到前台」，下一步可能出现「登记」。如果改选「一楼」，下一步的候选会跟着变。把这种从分数选出文字的过程叫**解码**。

## 从三个候选里选一个

把原始分数换算成概率，得到这张三项的表。为便于计算，假定词表只有这三个候选。

| 候选 | 概率 |
| --- | --- |
| 前台 | 0.60 |
| 一楼 | 0.25 |
| 门口 | 0.15 |

每次直接挑最高分，会选「前台」，这叫**贪心解码**。也可以抽签，把 100 张纸条分成 60、25、15 张，抽到谁就把谁接回句子。**采样**指的就是按分布抽取。同一段输入多跑几次，可能因为抽到了不同词元而走出不同的后续回答。

**温度**在抽签前改动概率的集中程度。模型先把未归一化分数除以温度，再转换成概率。温度较低时，领先候选往往得到更多纸条。温度较高时，纸条分配得更均匀。读图时看同一候选在不同温度下的相对高度，找出最高候选分走了多少概率。

<figure class="llm-figure">
<img src="/figures/llm-fundamentals/04-temperature.jpg" width="1000" height="349" alt="低温使概率集中在高分候选上，提高温度后概率分布趋于平缓。" loading="lazy" decoding="async" />
<figcaption>原书图 6-4。低温使概率集中在高分候选上，提高温度后概率分布趋于平缓。 <a href="/figures/llm-fundamentals/04-temperature.jpg">查看原图</a></figcaption>
</figure>

**`top_p`** 还有一个步骤。按概率高低取候选，直到累加达到门槛。若门槛是 0.80，取「前台」还只有 0.60，加上「一楼」达到 0.85，所以只保留这两个。重新分配时分别用 `0.60 ÷ 0.85` 和 `0.25 ÷ 0.85`，抽到「前台」的机会便从 60% 升到了约 71%。若门槛改成 0.90，第三个候选也会留下。**`top_k`** 直接保留固定个数。温度改变了概率，因此也可能改变达到 `top_p` 门槛所需的候选个数。

温度的效果也可以拿具体分数来算。下面是同一组原始分数 `[2, 1, 0]` 换算出的概率，四舍五入到小数点后两位。`top_p` 保留的项数按未四舍五入的概率计算。

| 温度 | 三个候选的概率 | `top_p = 0.80` 留下几项 |
| --- | --- | --- |
| 0.5 | 0.87、0.12、0.02 | 1 |
| 1.0 | 0.67、0.24、0.09 | 2 |
| 2.0 | 0.51、0.31、0.19 | 2 |

## 一段话在哪里停下

模型可能生成约定的结束词元，应用也可以设置停止序列或最大输出长度。输出预算若在写表格的中途用光了，最后一行可能连字段都没写全。应用可以根据返回的结束原因，把这次答复标为截断。在通知问答里，即使每次都挑最高分，也有可能一直挑错馆的时间。还得看它拿到了哪条通知。

两次请求都花了 8 秒，一次等了 6 秒才出字，另一次 1 秒就出字。前者可以查排队、处理输入和网络缓冲，后者可以先数输出了多少词元，再算每秒生成多少。只记总耗时的话，这两次会落到同一个数里。

## 为什么历史计算可以存下来

第 03 篇里，每一行先准备好键和值，供后面位置来读取。把「周六下午请到」交给模型时，模型先处理整段提示。这叫**预填充**。取到第一个新词元「前台」以后，它要知道这个新位置能从哪几行读到什么。历史位置依照因果规则无需重新适应「前台」。因此，系统把历史位置的键和值留在内存里，新词元来到时只需为新位置做相应的计算，再用新查询读取历史内容。这个保存历史 K、V 的区域叫 **KV 缓存**。

<figure class="llm-figure llm-figure--diagram">
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 416 236" role="img" aria-labelledby="llm-04-cache-title llm-04-cache-desc">
<title id="llm-04-cache-title">KV 缓存从预填充到逐步解码</title>
<desc id="llm-04-cache-desc">预填充存下输入各位置的键和值。下一轮复用历史键和值，并为新位置计算查询、键和值。</desc>
<defs><marker id="llm-04-cache-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L8 4L0 8Z" class="arrowhead" /></marker></defs>
<text x="108" y="32" text-anchor="middle">首次处理输入</text>
<text x="308" y="32" text-anchor="middle">处理新词元</text>
<line class="connector" x1="108" y1="96" x2="108" y2="136" marker-end="url(#llm-04-cache-arrow)" />
<line class="connector" x1="308" y1="96" x2="308" y2="136" marker-end="url(#llm-04-cache-arrow)" />
<line class="connector" x1="188" y1="168" x2="228" y2="168" marker-end="url(#llm-04-cache-arrow)" />
<rect x="28" y="48" width="160" height="48" rx="5" class="node" />
<text x="108.0" y="78.0" text-anchor="middle">输入位置 <tspan class="kami-latin">1</tspan>…<tspan class="kami-latin">n</tspan></text>
<rect x="228" y="48" width="160" height="48" rx="5" class="node" />
<text x="308.0" y="78.0" text-anchor="middle">新位置 <tspan class="kami-latin">n+1</tspan></text>
<rect x="28" y="136" width="160" height="64" rx="5" class="node focus-node" />
<text x="108.0" y="165.0" text-anchor="middle">建立缓存</text>
<text x="108.0" y="186.0" text-anchor="middle" class="small">保存历史 <tspan class="kami-latin">K</tspan>、<tspan class="kami-latin">V</tspan></text>
<rect x="228" y="136" width="160" height="64" rx="5" class="node focus-node" />
<text x="308.0" y="165.0" text-anchor="middle">计算新 <tspan class="kami-latin">Q</tspan>、<tspan class="kami-latin">K</tspan>、<tspan class="kami-latin">V</tspan></text>
<text x="308.0" y="186.0" text-anchor="middle" class="small">读取并扩充缓存</text>
<text x="208" y="224" text-anchor="middle" class="small">以上过程在各层分别发生</text>
</svg>
<figcaption>KV 缓存从预填充到逐步解码。预填充存下输入各位置的键和值。下一轮复用历史键和值，并为新位置计算查询、键和值。 参考原书图 3-10。</figcaption>
</figure>

左半幅图存下提示各位置的结果。右半幅仍要用新查询和历史键做比较，并按权重读历史值。缓存省去了反复生成旧键和值的工作。输入越长、生成越多，保存的数据也会增多。按后面的估算，两份各保留 4,096 个位置的请求，缓存合计约 1 GiB。两份请求可以共用模型权重，缓存通常按各自的历史保存。

## 手算一笔缓存开销

给每个位置存一套键和一套值。如果有 32 层，每层保存 8 个 KV 头，每个头有 128 个数字，每个数字用 2 字节，那么 4,096 个位置约需 `2 × 32 × 4096 × 8 × 128 × 2` 字节，也就是 512 MiB。在其余条件一致、没有额外压缩的估算下，位置数翻倍，占用也翻倍。分组查询注意力会让多个查询头共享键和值，所以估算时要数 KV 头。

服务界面上也能看到这两段计算。长提示发出去后，第一段字出来之前，往往要等模型读完提示。随后屏幕上逐步出现文字，对应一次次解码。比较不同设置时，可以分别记下等到首词元的时间，以及之后每秒生成多少词元。

## 用代码算三个候选

以下代码给三项未归一化分数，先按温度变换概率，再取累计概率达到门槛的最短候选列表。固定温度为 2.0，把 `top_p` 从 0.80 调到 0.85，会从两个候选变成三个。可以在最后一行之前打印两个结果，直接检查留下来的候选编号。

```python
from math import exp


def nucleus(logits, temperature, threshold):
    scaled = [logit / temperature for logit in logits]
    weights = [exp(value - max(scaled)) for value in scaled]
    probabilities = [weight / sum(weights) for weight in weights]
    ordered = sorted(enumerate(probabilities), key=lambda pair: -pair[1])
    subset = []
    total = 0.0
    for token, probability in ordered:
        subset.append((token, probability))
        total += probability
        if total >= threshold:
            break
    return [(token, probability / total) for token, probability in subset]


assert nucleus([2, 1, 0], 0.5, 0.8) == [(0, 1.0)]
assert [token for token, _ in nucleus([2, 1, 0], 1.0, 0.8)] == [0, 1]
assert [token for token, _ in nucleus([2, 1, 0], 2.0, 0.85)] == [0, 1, 2]
```

## 来源与延伸阅读

- 《图解大模型：生成式AI原理与实战》第 3 章 §3.1.1、§3.1.3–3.1.5、§3.2.1，第 6 章 §6.1.3。
- 核采样的动机与文本生成对照。[The Curious Case of Neural Text Degeneration](https://arxiv.org/abs/1904.09751)
- KV 缓存的实现、窗口和内存取舍。[Hugging Face Transformers · KV cache](https://huggingface.co/docs/transformers/main/en/kv_cache)
