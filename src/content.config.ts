import { defineCollection, reference } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

const articleDirectory = './src/content/articles';

const categories = defineCollection({
  loader: glob({ base: './src/content/categories', pattern: '*.md' }),
  schema: z.object({
    title: z.string().min(1),
    order: z.number().int().positive(),
    draft: z.boolean().default(false),
  }),
});

const topics = defineCollection({
  loader: glob({ base: articleDirectory, pattern: '*/index.md' }),
  schema: z.object({
    title: z.string().min(1),
    summary: z.string().min(1),
    category: reference('categories').optional(),
    order: z.number().int().positive(),
    draft: z.boolean().default(false),
  }),
});

const articles = defineCollection({
  loader: glob({ base: articleDirectory, pattern: ['*/*.md', '!*/index.md'] }),
  schema: z.object({
    title: z.string().min(1),
    summary: z.string().min(1),
    order: z.number().int().positive(),
    legacySlugs: z.array(z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)).default([]),
    draft: z.boolean().default(false),
  }),
});

export const collections = { categories, topics, articles };
