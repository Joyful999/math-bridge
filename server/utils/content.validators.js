'use strict';
const { z } = require('zod');
const str = (n) => z.string().trim().min(1).max(n);

const section = z.object({ section_type: z.enum(['content', 'example', 'explanation', 'practice', 'diagram']).default('content'), title: z.string().trim().max(190).optional(), body: str(20000) });
const lesson = z.object({
  title: str(190), subject_slug: str(80), level: z.enum(['primary', 'secondary', 'tertiary']), class_code: z.string().max(20).optional(),
  topic: str(120), description: z.string().trim().max(500).optional(), objectives: z.array(str(300)).max(10).default([]),
  introduction: z.string().max(10000).optional(), summary: z.string().max(10000).optional(),
  duration_minutes: z.number().int().min(1).max(240).default(10), sections: z.array(section).min(1).max(30),
});
const teacherLesson = lesson.omit({ subject_slug: true, level: true, class_code: true });
const question = z.object({
  question_type: z.enum(['multiple_choice', 'true_false', 'short_answer']), prompt: str(2000), explanation: z.string().max(2000).optional(),
  marks: z.number().int().min(1).max(100).default(1),
  options: z.array(z.object({ option_text: str(500), is_correct: z.boolean() })).max(8).optional(),
  true_false_answer: z.boolean().optional(), accepted_answers: z.array(str(200)).max(10).optional(),
}).superRefine((q, ctx) => {
  const bad = (m) => ctx.addIssue({ code: 'custom', message: m });
  if (q.question_type === 'multiple_choice') { if ((q.options || []).length < 2) bad('Multiple choice needs at least 2 options.'); else if (q.options.filter((o) => o.is_correct).length !== 1) bad('Exactly one option must be correct.'); }
  if (q.question_type === 'true_false' && typeof q.true_false_answer !== 'boolean') bad('true_false_answer is required.');
  if (q.question_type === 'short_answer' && !(q.accepted_answers || []).length) bad('Provide at least one accepted answer.');
});
const quiz = z.object({
  lesson_id: z.number().int().positive().optional(), title: str(190), quiz_type: z.enum(['practice', 'graded']).default('practice'),
  time_limit_seconds: z.number().int().min(30).max(14400).nullable().optional(), pass_mark: z.number().int().min(1).max(100).default(50),
  max_attempts: z.number().int().min(1).max(20).nullable().optional(), questions: z.array(question).min(1).max(100),
});
const attempt = z.object({
  client_uuid: z.string().uuid(),
  answers: z.array(z.object({ question_id: z.number().int().positive(), option_id: z.number().int().positive().optional(), answer_text: z.string().max(500).optional() })).max(200),
});
const progress = z.object({
  client_uuid: z.string().uuid().optional(), last_section_position: z.number().int().min(0).max(1000),
  time_spent_delta: z.number().int().min(0).max(3600).default(0), completed: z.boolean().optional(), client_updated_at: z.string().datetime().optional(),
});
const profile = z.object({
  first_name: str(80).optional(), last_name: str(80).optional(), phone: z.string().trim().max(30).nullable().optional(),
  state: z.string().trim().max(80).nullable().optional(), country: z.string().trim().max(80).optional(), class_code: z.string().max(20).nullable().optional(),
  bio: z.string().trim().max(500).nullable().optional(), interests: z.array(str(60)).max(10).optional(), daily_goal_minutes: z.number().int().min(5).max(240).optional(),
}).refine((o) => Object.keys(o).length > 0, 'Nothing to update.');
module.exports = { lesson, teacherLesson, quiz, attempt, progress, profile };
