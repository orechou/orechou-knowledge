---
title: 大模型基础 14｜生成模型微调与偏好训练
summary: 把一份通知写成示范答复与偏好对，再手算 LoRA 要训练多少参数。
order: 14
legacySlugs: [llm-fundamentals-14-generative-finetuning]
---

助手找到了南馆闭馆通知，时间也说对了，末尾偏偏漏了出处。若同类问题在几次改提示后仍然反复出现，可以拿一批标好了出处的答复做微调。至于下周又改了什么时间，还需要在作答时查那一周的通知。

## 用一份通知出三种题

**预训练**给模型很多文章，并让它预测文本接下来会出现什么。训练后的基座模型可能见过各式公告，也知道通知常见的句式。**监督微调**（SFT）再给它看具体任务和期望答复。例如输入「这是南馆临时通知，请说明何时闭馆并附来源」，同时提供一条符合要求的答复。训练反复练习从这样的输入接出这种答复。

**偏好训练**可以把同一问题的两个答复摆在一起比较。甲给出正确时间并有出处。乙的句子通顺却把北馆时间写给了南馆。标注者选择甲，这组选项用来告诉模型具体偏好哪一种行为。图中三个阶段使用不同的训练材料，有些模型的流程也会来回使用其中几种方法。

<figure class="llm-figure">
<img src="/figures/llm-fundamentals/14-stages.jpg" width="1000" height="164" alt="预训练、监督微调和偏好调优使用不同训练数据与信号。" loading="lazy" decoding="async" />
<figcaption>原书图 12-3。预训练、监督微调和偏好调优使用不同训练数据与信号。 <a href="/figures/llm-fundamentals/14-stages.jpg">查看原图</a></figcaption>
</figure>

有一条路线先把人的比较结果交给奖励模型，让它学习如何给答复打分，再用分数来训练生成模型。另一种方法是**直接偏好优化**（DPO）。它保存一份固定的参考模型，再对照正在训练的模型，看两者对入选答复和落选答复分别给了多大概率。训练让入选答案相对更受偏好。比如参考模型给甲、乙的对数概率分别是 −4、−5，两者相差 1。训练中的模型若给出 −3、−6，差距就到了 3。DPO 比较的是两套模型之间这段相对差距。

## 四千多行的权重表怎么改

全量微调可以更新基座模型的全部权重。为了节省训练开销，**LoRA** 让原权重保持原值，在旁边增加可训练的低秩更新。可以把权重理解成一张大数字表。想给每个格子都加上改动，需要许多新数字。LoRA 用两张较窄的表相乘，算出一张同样大的改动表。训练去调小表中的数字，模型计算时再把这份改动加到原权重上。

<figure class="llm-figure llm-figure--diagram">
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 396 240" role="img" aria-labelledby="llm-14-lora-title llm-14-lora-desc">
<title id="llm-14-lora-title">LoRA 的冻结权重与低秩更新</title>
<desc id="llm-14-lora-desc">基座矩阵 W 保持冻结。训练更新 A 和 B，将 B 与 A 的乘积缩放后加到 W。</desc>
<defs><marker id="llm-14-lora-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L8 4L0 8Z" class="arrowhead" /></marker></defs>
<line class="connector" x1="108" y1="96" x2="108" y2="124" marker-end="url(#llm-14-lora-arrow)" />
<line class="connector" x1="288" y1="96" x2="288" y2="124" marker-end="url(#llm-14-lora-arrow)" />
<path class="connector" d="M108 164 V172 Q108 180 116 180 H154 Q162 180 162 188 V196" marker-end="url(#llm-14-lora-arrow)" />
<path class="connector" d="M288 164 V172 Q288 180 280 180 H242 Q234 180 234 188 V196" marker-end="url(#llm-14-lora-arrow)" />
<rect x="24" y="32" width="168" height="64" rx="5" class="node" />
<text x="108.0" y="61.0" text-anchor="middle">原权重 <tspan class="kami-latin">W</tspan></text>
<text x="108.0" y="82.0" text-anchor="middle" class="small">冻结</text>
<rect x="204" y="32" width="168" height="64" rx="5" class="node focus-node" />
<text x="288.0" y="61.0" text-anchor="middle">低秩因子 <tspan class="kami-latin">A</tspan>、<tspan class="kami-latin">B</tspan></text>
<text x="288.0" y="82.0" text-anchor="middle" class="small">参与训练</text>
<text x="108" y="153" text-anchor="middle">保留 <tspan class="kami-latin">W</tspan></text>
<text x="288" y="153" text-anchor="middle">计算 α/<tspan class="kami-latin">r</tspan> × <tspan class="kami-latin">BA</tspan></text>
<rect x="118" y="196" width="160" height="36" rx="5" class="node" />
<text x="198.0" y="220.0" text-anchor="middle">有效权重 <tspan class="kami-latin">W</tspan>′</text>
</svg>
<figcaption>LoRA 的冻结权重与低秩更新。基座矩阵 W 保持冻结。训练更新 A 和 B，将 B 与 A 的乘积缩放后加到 W。 参考原书图 12-11、12-14。</figcaption>
</figure>

顺着图的左边看，原来的 `W` 直接保留下来。右边的 `A` 和 `B` 承担改动。若原表有 4,096 行和 4,096 列，直接修改它有约 1,678 万个位置。用两张带 8 维中间通道的窄表，只需要 `4096 × 8 + 8 × 4096 = 65,536` 个可训练数字。两张表相接的这一维叫秩。把秩从 8 加到 16，这处的可训练数字就变成 131,072。若模型中有多处加了适配器，每处都要单独计入。

**QLoRA** 在这条路上再降低基座权重的存储开销。想象一把刻度较疏的尺，将附近几个精细刻度归到同一个粗刻度，存储时就可以使用更少的数字。训练中用量化格式保存冻结的基座，旁边的低秩适配器仍会更新。显存还需要留给训练中的中间结果、梯度和优化器，因此实际能运行多大的模型要按机器和配置测量。

换一组对照材料看看模型学到了什么。训练时那份通知可能写 14:00，验收时换成措辞相同、时间为 16:00 的新版。如果模型仍回答 14:00，先查它收到的证据，再比较微调前后是否都能跟上更新。也可以给一份完全缺时间的通知，看模型会留空还是照着训练样例填。

## 把一条通知写成训练和测试材料

在有证据的训练例子里，期望答复同时包含地点、时间和来源。在缺证例子里，期望模型说清楚没有哪一份通知。准备偏好对时，可以故意挑一份语言流畅但用错地方的答复。下面是用技术资料做的例子。两种答复都引用了 `K-02`，打开原文才能发现落选答复的错误。

```json
{
  "prompt": "问题：知识库的预览端口？证据 K-02：知识库本地预览使用端口 4325。",
  "chosen": "知识库使用端口 4325。出处 K-02。",
  "rejected": "知识库使用端口 4321。出处 K-02。"
}
```

把例子转换成模型接受的对话格式时，查看用户指令、原文、助手答复及结束标记落在什么位置。只训练助手答复时，要标记哪些位置应计入训练损失。限制输入长度以后，再检查证据有没有被截断。

## 把新通知留到测试时

保留一批没进训练、来自不同地点或版本的问题。给原模型和微调模型同样的问题、证据和生成设置。一题一题查包含的事实、出处以及缺证时的表现。比如训练材料总出现南馆 14:00，测试可提交一个新日期、明确写 15:00 的通知。若模型只熟悉了常见时间，它可能仍答 14:00。测试目标应是面对当前通知能作出正确答复。

测试可以再加一道缺资料的问题，只给北馆通知，请它答南馆。如果一遇到南馆就写 14:00，这一题和改时刻那题会一起暴露问题。

## 来源与延伸阅读

- 《图解大模型：生成式AI原理与实战》第 12 章 §12.1–12.7。
- 低秩更新与量化基座上的适配训练。[LoRA](https://arxiv.org/abs/2106.09685) · [QLoRA](https://arxiv.org/abs/2305.14314)
- 基于偏好对的直接策略优化。[DPO](https://arxiv.org/abs/2305.18290)
