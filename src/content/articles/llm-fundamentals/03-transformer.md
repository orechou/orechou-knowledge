---
title: 大模型基础 03｜Transformer 与自注意力
summary: 从词元向量走到词表分数，手算一次带因果掩码的自注意力。
order: 3
legacySlugs: [llm-fundamentals-03-transformer]
---

「馆员把通知贴在门上。它用红字写着……」接下来多半是通知的内容。把「用红字写着」改成「上周刚换过」，话题又可能回到门。模型读到末尾时，需要结合前面提到的物件来猜下文。Transformer 的**自注意力**负责让当前位置从同一段文字的其他位置取到线索。

## 三个词元，三行数字

把「周六 / 下午 / 开馆」写成三行。每行用词元编号从嵌入表里取一排数字。经过一个 Transformer 块，还是三行，只是数字已经变了。模型还得区分词序。只凭三个词的编号，分不出「先登记再取书」和「先取书再登记」。有的模型给各行加上与位置有关的向量，有的在计算注意力时用旋转位置编码（RoPE）加入位置信息。

块里的注意力可以跨行读。后面的**前馈网络**则逐行计算。比如「下午」已经从「周六」那行读到一些信息，前馈网络就在更新后的这一行上继续运算。残差连接把子层的输入加回结果，归一化控制数值规模。更新过的三行接着进入下一块。

<figure class="llm-figure">
<img src="/figures/llm-fundamentals/03-model.jpg" width="1000" height="380" alt="文本经过分词器、堆叠的 Transformer 块和语言建模头。" loading="lazy" decoding="async" />
<figcaption>原书图 3-4。文本经过分词器、堆叠的 Transformer 块和语言建模头。 <a href="/figures/llm-fundamentals/03-model.jpg">查看原图</a></figcaption>
</figure>

图里的大框叠着许多块。图中最后的语言建模头把每个位置的表示转成给词表候选的分数。假设词表只有五个候选，每行就输出五个分数。要接着「周六下午开馆」写下去，程序通常取最后一行。虽然前两行的最终分数不参与本轮选词，它们在前面各层已经为最后一行提供了信息。

## 下午这一行能从哪儿取值

处理「下午」时，模型拿它的查询（Q）与允许读取位置的键（K）逐个比较。比较得到的是分数。分数转成权重以后，再按这些权重取各位置的值（V）并相加。Q、K、V 都由输入向量算出，用的却是三套分别学来的转换。一个位置用于匹配的内容，和它要传给后面位置的信息，可以由此分开处理。

<figure class="llm-figure">
<img src="/figures/llm-fundamentals/03-attention.jpg" width="1000" height="460" alt="当前位置先与允许读取的位置计算相关性，再按权重汇总信息。" loading="lazy" decoding="async" />
<figcaption>原书图 3-16。当前位置先与允许读取的位置计算相关性，再按权重汇总信息。 <a href="/figures/llm-fundamentals/03-attention.jpg">查看原图</a></figcaption>
</figure>

图上半部打分，下半部才取值。为方便手算，表里用一个数字代表每个值向量。分数经过 softmax 后，权重合起来是 1，打分高的位置拿到较大的权重。

| 位置 | 用来举例的值 | 最终权重 | 对输出的贡献 |
| --- | --- | --- | --- |
| 周六 | 8 | 0.75 | 6 |
| 下午 | 4 | 0.25 | 1 |
| 开馆 | 999 | 0 | 0 |

前两行的贡献相加得到 7。若每个值有两个分量，把周六写成 `[8, 2]`，下午写成 `[4, 6]`，沿用这组权重会得到 `[7, 3]`。每个注意力头都对自己的值向量做加权，随后再合并各头的结果。

## 「开馆」为什么明明在纸上却读不到

生成时，模型往往先看到「周六下午」，再决定要不要接「开馆」。训练时，为了提高效率，我们可以把三个位置一并放进模型，同时练习预测它们各自的下一词元。如果处理「下午」时允许读取「开馆」，就相当于提前看到了答案。因此模型在计算权重前，把当前位置之后的评分遮掉，令这些位置权重为零。这种规则叫**因果掩码**。第一个位置只能读自己，第二个能读前两个，第三个能读前三个。

这个规则也解释了第 04 篇的缓存。后面追加一个新词元时，旧位置的因果范围没有变化。旧位置之前算过的键和值可以保存起来，新位置再拿自己的查询去读它们。

## 选做计算

想看公式，可以把当前行的查询记成 `q`、各行的键记成 `k`。两条向量的对应项分别相乘再相加，就是点积。模型用点积计算分数，并除以键维度的平方根，帮助控制数值尺度。遮掉第三项以后，假设前两个分数是 `ln(3)` 和 `0`。分别取指数得到 `3` 和 `1`，再各除以总和 `4`，就得到表里的 `0.75` 和 `0.25`。这几步就是例子中的 softmax。下面代码对应上表，只用了单维的查询、键和值。

```python
from math import exp, inf, log, sqrt


def attend(query, keys, values, position):
    scores = [
        query * key / sqrt(1) if index <= position else -inf
        for index, key in enumerate(keys)
    ]
    maximum = max(scores)
    masses = [exp(score - maximum) for score in scores]
    weights = [mass / sum(masses) for mass in masses]
    output = sum(weight * value for weight, value in zip(weights, values))
    return weights, output

keys = [log(3), 0.0, 100.0]
weights, output = attend(1.0, keys, [8.0, 4.0, 999.0], 1)
assert [round(weight, 2) for weight in weights] == [0.75, 0.25, 0.0]
assert abs(output - 7.0) < 1e-9
print(weights, output)
```

## 把第三行的数改掉

把第三个位置的值从 999 改成 −999，第二行的输出仍是 7。再把前两个位置的键都改成 0，两项分数相同，权重各是 0.5，结果就变成 6。

实际模型的其他注意力头、后续各层还会继续处理这些数字。只看一个头给某个位置 0.75 的权重，最多能说明这一层里的这次取值。要检查一则答复依据哪条通知，还需要打开通知核对。

## 来源与延伸阅读

- 《图解大模型：生成式AI原理与实战》第 3 章 §3.1.1–3.1.4、§3.1.6 和 §3.2.2–3.2.3。
- 原始 Transformer 的缩放点积注意力、掩码、多头注意力和位置编码。[Attention Is All You Need](https://arxiv.org/abs/1706.03762)
- 旋转位置编码如何在计算注意力分数时引入相对位置信息。[RoFormer](https://arxiv.org/abs/2104.09864)
