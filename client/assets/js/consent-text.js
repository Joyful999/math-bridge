// DRAFT wording. It must be reviewed by a qualified Nigerian data-protection lawyer (Nigeria Data Protection Act 2023) before launch.
export const DRAFT_NOTICE = 'Draft wording: to be reviewed by a qualified data-protection lawyer before MATHBRIDGE launches publicly.';
export const CONSENTS = [
  { type: 'account', required: true, title: 'My child may use MATHBRIDGE', text: 'Lessons, quizzes and progress tracking in my child\'s account. Required to link.' },
  { type: 'school_link', title: 'My child may connect to a school', text: 'Allows my child to link to a school or institution with a one-time code that I or my child approve.' },
  { type: 'data_sharing', title: 'Connected schools may see learning progress', text: 'A school with an active link may see the progress and results it is permitted to see for that period.' },
  { type: 'transfer', title: 'Records may move when my child changes school', text: 'Allows permitted records to be shared with a new school after a transfer that I approve.' },
];
