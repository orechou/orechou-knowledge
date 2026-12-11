import { defineCollection, reference } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

const topics = defineCollection({
  loader: glob({ base: './src/content/topics', pattern: '*.md' }),
  schema: z.object({
    title: z.string().min(1),
    summary: z.string().min(1),
    order: z.number().int().positive(),
    draft: z.boolean().default(false),
  }),
});

const lessons = defineCollection({
  loader: glob({ base: './src/content/lessons', pattern: '*.md' }),
  schema: z.object({
    title: z.string().min(1),
    summary: z.string().min(1),
    topic: reference('topics'),
    order: z.number().int().positive(),
    draft: z.boolean().default(false),
  }),
});

export const collections = { topics, lessons };
