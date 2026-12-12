import type { APIRoute } from 'astro';
import { articlePath, categoryPath, getLibrary, topicPath } from '../lib/content';

export const GET: APIRoute = async ({ site }) => {
  const { topics, groups } = await getLibrary();
  const paths = [
    '/', '/topics/', '/search/',
    ...groups.flatMap(({ category }) => category ? [categoryPath(category.id)] : []),
    ...topics.flatMap(({ topic, articles }) => [topicPath(topic.id), ...articles.map(articlePath)]),
  ];
  const urls = paths.map((path) => `  <url><loc>${new URL(path, site).href}</loc></url>`);

  return new Response([
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...urls,
    '</urlset>',
  ].join('\n'), { headers: { 'Content-Type': 'application/xml; charset=utf-8' } });
};
