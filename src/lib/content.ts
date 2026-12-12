import { getCollection, type CollectionEntry } from 'astro:content';

type Article = CollectionEntry<'articles'>;
type Category = CollectionEntry<'categories'>;

export type TopicDirectory = {
  topic: CollectionEntry<'topics'>;
  articles: Article[];
  category?: Category;
}[];

export interface CategoryGroup {
  category?: Category;
  title: string;
  topics: TopicDirectory;
  count: number;
}

export function categoryPath(categoryId: string) {
  return `/categories/${categoryId}/`;
}

export function topicPath(topicId: string) {
  return `/topics/${topicId}/`;
}

export function articlePath(article: Article) {
  return `/topics/${article.id}/`;
}

export function articleHeading(article: Article, topicTitle: string) {
  const { title, order } = article.data;
  const number = String(order).padStart(2, '0');
  const series = `${topicTitle} ${number}`;
  const prefix = `${series}｜`;

  return title.startsWith(prefix)
    ? { title: title.slice(prefix.length), series, number }
    : { title };
}

export async function getLibrary() {
  const [categories, topics, articles] = await Promise.all([
    getCollection('categories'),
    getCollection('topics'),
    getCollection('articles', ({ data }) => !data.draft),
  ]);
  const categoriesById = new Map(categories.map((category) => [category.id, category]));
  const articlesByTopic = new Map(topics.map((topic) => [topic.id, [] as Article[]]));

  for (const article of articles) {
    const [topicId] = article.id.split('/');
    const items = articlesByTopic.get(topicId);
    if (!items) throw new Error(`文章 ${article.id} 所在的专题目录缺少 index.md。`);
    items.push(article);
  }

  const directory: TopicDirectory = topics
    .filter(({ data }) => !data.draft)
    .sort((a, b) => a.data.order - b.data.order || a.id.localeCompare(b.id))
    .flatMap((topic) => {
      const categoryId = topic.data.category?.id;
      const category = categoryId ? categoriesById.get(categoryId) : undefined;
      if (categoryId && !category) throw new Error(`专题 ${topic.id} 引用了不存在的分类 ${categoryId}。`);
      if (category?.data.draft) return [];

      const items = (articlesByTopic.get(topic.id) ?? []).sort((a, b) => a.data.order - b.data.order);

      const duplicate = items.find((item, index) => item.data.order === items[index - 1]?.data.order);
      if (duplicate) throw new Error(`专题 ${topic.id} 的文章顺序 ${duplicate.data.order} 重复。`);

      return [{ topic, articles: items, category }];
    });

  const groups = new Map<string | undefined, CategoryGroup>();
  const publishedCategories = categories
    .filter(({ data }) => !data.draft)
    .sort((a, b) => a.data.order - b.data.order || a.data.title.localeCompare(b.data.title, 'zh-CN'));

  for (const category of publishedCategories) {
    groups.set(category.id, { category, title: category.data.title, topics: [], count: 0 });
  }

  for (const item of directory) {
    const categoryId = item.category?.id;
    let group = groups.get(categoryId);
    if (!group) {
      group = { title: '其他专题', topics: [], count: 0 };
      groups.set(categoryId, group);
    }
    group.topics.push(item);
    group.count += item.articles.length;
  }

  return { topics: directory, groups: Array.from(groups.values()) };
}

export type LibraryData = Awaited<ReturnType<typeof getLibrary>>;
