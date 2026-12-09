import z from 'zod';
import { idSchema } from '../../common.schema.js';

export const postSchema = z.object({
  id: idSchema,
  title: z.string(),
  slug: z.string(),
  content: z.string().nullable(),
  userId: idSchema,
});
