import type { APIRoute } from 'astro';
import { getTopics, lessonPath, topicPath } from '../lib/content';

export const GET: APIRoute = async ({ site }) => {
  const topics = await getTopics();
  const paths = ['/', '/topics/', '/search/', ...topics.flatMap(({ topic, lessons }) => [topicPath(topic.id), ...lessons.map(lessonPath)])];
  const urls = paths.map((path) => `  <url><loc>${new URL(path, site).href}</loc></url>`);

  return new Response([
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...urls,
    '</urlset>',
  ].join('\n'), { headers: { 'Content-Type': 'application/xml; charset=utf-8' } });
};
