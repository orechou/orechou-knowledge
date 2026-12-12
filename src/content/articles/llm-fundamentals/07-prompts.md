---
title: 大模型基础 07｜提示设计与输出验证
summary: 用两份导览通知试写提示，再核对模型填的时间和出处。
order: 7
legacySlugs: [llm-fundamentals-07-prompts]
---

「活动什么时候开始？」通知上写了九点开放报名、两点集合、两点半出发。三个时间都在回答这句话。若你是要赶去集合，问题里最好用上通知里的「集合」两个字。模型收到的这一组指令、资料和示例，叫**提示**。

## 把馆名和出处写进去

南馆和北馆同一天都有导览。只问「几点集合」，容易拿到任意一份通知里的时间。把馆名写进问题，再要求模型附上原文编号，答完就有地方核对。下面这段可以直接试。

> 南馆周六的导览几点集合？请从所附通知中查找，写出集合时间和通知编号。缺少南馆的通知时，请说明无法确认。
>
> L-04　南馆导览周六 14:00 集合。
>
> L-05　北馆导览周六 15:00 集合。

<figure class="llm-figure">
<img src="/figures/llm-fundamentals/07-instructions.jpg" width="940" height="581" alt="例子把希望模型执行的指令与供它处理的数据分开。" loading="lazy" decoding="async" />
<figcaption>原书图 6-7。例子把希望模型执行的指令与供它处理的数据分开。 <a href="/figures/llm-fundamentals/07-instructions.jpg">查看原图</a></figcaption>
</figure>

上面只给了规则和资料。若还要示范输出，可以补一对输入与答案。比如只有北馆通知时，南馆的时间和来源都填空。这种在提示里附上少量示范的办法叫**少样本提示**。把示范去掉后，下一次请求就少了这个参照。

## 两个馆的时间都要查

如果读者同时问两个馆的集合时间和地点，可以先让模型从通知提取各馆的原句，再根据原句生成答复。第一步要保留馆名和来源，第二步才能检查是否串馆。原书还介绍过用同题多次采样、取多数答案的**自洽性**方法。譬如五次中有三次把北馆的 15:00 填给南馆，投票依然会选出 15:00。保留两条原文，就能逐项核对。

## 从格式查到事实

设南馆导览通知编号为 `L-04`。比较三个模拟输出，看看哪一步发现问题。

| 模型输出 | 怎样检查 |
| --- | --- |
| 「下午两点左右吧」 | 如果系统要求结构化表单，先检查能否读取约定的时间和来源字段。 |
| `时间 27:00，来源 L-04` | 字段齐全。按时间规则核验，27 点超出范围。 |
| `时间 15:00，来源 L-04` | 格式和范围都成立。打开 L-04 才能发现南馆写的是 14:00。 |

接程序时可以用 JSON 约定字段和类型，再由程序检查时间范围。如果通知有固定字段，还可以直接对照馆名、日期和时间。合法的 `15:00` 搭配合法的 `L-04` 仍可能答错。验收时可以留一条故意串馆的结果，检查程序会不会真的读回那份通知。

## 把南馆通知抽走

拿掉 `L-04`，原问题照问。看看模型会不会把仅有的 `15:00` 填上去。再放回 `L-04` 重试。如果两次都回答「无法确认」，这条规则收得太紧。有证据和缺证据的题要一起测。

代码末尾模拟了两份答复，都引用 `K-02`，但各自填了不同的端口。`4321` 也在合法范围内，到了核对原文这一步才会被拒绝。

```python
import json

sources = {"K-02": {"site": "知识库", "port": 4325}}


def valid(payload):
    if type(payload) is not dict or set(payload) != {"port", "source"}:
        return False
    port, source = payload["port"], payload["source"]
    if port is None:
        return source is None
    if type(port) is not int or not 1 <= port <= 65535 or type(source) is not str:
        return False
    return sources.get(source) == {"site": "知识库", "port": port}


assert valid(json.loads('{"port": 4325, "source": "K-02"}'))
assert not valid(json.loads('{"port": 4321, "source": "K-02"}'))
```

## 来源与延伸阅读

- 《图解大模型：生成式AI原理与实战》第 6 章 §6.2–6.5。采样详见本系列第 04 篇。
- JSON 字段类型与对象约束。[JSON Schema · Reference](https://json-schema.org/understanding-json-schema/)
