import z from 'zod';
import { idSchema, notFoundSchema } from '../../common.schema.js';

export const userBaseSchema = z
  .object({
    id: idSchema,
    name: z.string(),
    email: z.email(),
  })
  .meta({ 'x-minahasa-model': 'UserBaseSchema' });
export const userParamsSchema = z.object({ id: z.uuid() });
export const userBodySchema = z
  .strictObject({
    name: z.string().trim().min(1).max(100),
    email: z.email(),
  })
  .meta({ 'x-minahasa-model': 'UserBodySchema' });
export const createUserSchema = {
  body: userBodySchema,
  responses: { 201: userBaseSchema },
};
const partialUserBodySchema = userBodySchema
  .partial()
  .meta({ 'x-minahasa-module': 'PartialUserBodySchema' });
export const updateUserSchema = {
  params: userParamsSchema,
  body: partialUserBodySchema,
  responses: { 404: notFoundSchema },
};
export const getAllSchema = { responses: { 200: z.array(userBaseSchema) } };
export const getByIdSchema = {
  params: userParamsSchema,
  responses: { 200: userBaseSchema, 404: notFoundSchema },
};
export const deleteUserSchema = {
  params: userParamsSchema,
  responses: {
    404: notFoundSchema,
  },
};

export type UserBaseSchema = z.infer<typeof userBaseSchema>;
export type PartialUserbodySchema = z.infer<typeof partialUserBodySchema>;
export type UserBodySchema = z.infer<typeof userBodySchema>;
