'use strict';
// Loads the starter lessons through the same service the admin API uses. Re-running skips titles that already exist.
const { pool } = require('../config/database');
const svc = require('../services/content.service');
const content = require('./starter-content');
const v = require('../utils/content.validators');

(async () => {
  for (const { lesson, quiz } of content) {
    const [ex] = await pool.query('SELECT id FROM lessons WHERE title = ?', [lesson.title]);
    if (ex.length) { console.log(`skip (exists): ${lesson.title}`); continue; }
    const l = await svc.createLesson(null, v.lesson.parse(lesson));
    await svc.setLessonStatus(null, l.id, 'published');
    const q = await svc.createQuiz(null, v.quiz.parse({ ...quiz, lesson_id: l.id }));
    await svc.setQuizStatus(null, q.id, 'published');
    console.log(`published: ${lesson.title} (+ quiz ${q.id})`);
  }
})().catch((e) => { console.error(e.message); process.exitCode = 1; }).finally(() => pool.end());
