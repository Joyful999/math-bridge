'use strict';
const { z } = require('zod');
const content = require('./content.validators');
const str = (n) => z.string().trim().min(1).max(n);
module.exports = {
  assignment: z.object({ class_subject_id: z.number().int().positive(), title: str(190), instructions: z.string().max(10000).optional(),
    due_at: z.string().datetime(), max_score: z.number().int().min(1).max(1000).default(100), quiz_id: z.number().int().positive().optional(), publish: z.boolean().default(false) }),
  grade: z.object({ score: z.number().min(0).max(1000), feedback: z.string().trim().max(2000).optional() }),
  submit: z.object({ client_uuid: z.string().uuid(), body: str(20000) }),
  enrolmentClass: z.object({ class_id: z.number().int().positive().nullable() }),
  teacherQuiz: content.quiz.omit({ lesson_id: true }),
};
