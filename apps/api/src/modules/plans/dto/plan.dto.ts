import { planCreateSchema, planReorderSchema, planUpdateSchema } from '@license-system/shared';
import { createZodDto } from 'nestjs-zod';

export { planCreateSchema, planReorderSchema, planUpdateSchema };

/** Body của `POST /plans`. */
export class PlanCreateDto extends createZodDto(planCreateSchema) {}

/** Body của `PATCH /plans/:id`. */
export class PlanUpdateDto extends createZodDto(planUpdateSchema) {}

/** Body của `POST /plans/reorder`. */
export class PlanReorderDto extends createZodDto(planReorderSchema) {}
