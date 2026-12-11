import { getCollection, type CollectionEntry } from 'astro:content';

type Lesson = CollectionEntry<'lessons'>;

export function topicPath(topicId: string) {
  return `/topics/${topicId}/`;
}

export function lessonPath(lesson: Lesson) {
  return `${topicPath(lesson.data.topic.id)}${lesson.id}/`;
}

export async function getTopics() {
  const [topics, lessons] = await Promise.all([
    getCollection('topics', ({ data }) => !data.draft),
    getCollection('lessons', ({ data }) => !data.draft),
  ]);

  return topics
    .sort((a, b) => a.data.order - b.data.order || a.id.localeCompare(b.id))
    .map((topic) => {
      const items = lessons
        .filter(({ data }) => data.topic.id === topic.id)
        .sort((a, b) => a.data.order - b.data.order);

      const duplicate = items.find((item, index) => item.data.order === items[index - 1]?.data.order);
      if (duplicate) throw new Error(`专题 ${topic.id} 的第 ${duplicate.data.order} 课有重复的 order。`);

      return { topic, lessons: items };
    });
}
