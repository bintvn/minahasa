import z from 'zod';

export const idSchema = z.string().min(1);
export const notFoundResponse = { $ref: '#/components/responses/NotFound' };
export const notFoundSchema = z.object({
  message: z.string(),
});
