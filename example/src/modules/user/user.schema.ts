import z from 'zod';
import { idSchema } from '../../common.schema.js';

export const userSchema = z.object({
  id: idSchema,
  name: z.string(),
});
export const userResponse = z.object({ success: z.literal(true), data: userSchema });
