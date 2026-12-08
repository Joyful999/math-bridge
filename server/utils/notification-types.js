'use strict';
// type -> label. `required` types cannot be switched off (security and consent events).
module.exports = {
  'assignment.new': { label: 'New assignments' }, 'assignment.graded': { label: 'Graded work and feedback' },
  'teacher.assigned': { label: 'Teaching assignments' }, 'teacher.joined': { label: 'Teachers joining your institution' },
  'institution.approved': { label: 'Institution approved', required: true }, 'institution.rejected': { label: 'Institution not approved', required: true }, 'institution.suspended': { label: 'Institution suspended', required: true },
  'guardian.linked': { label: 'Guardian linked to your account', required: true }, 'consent.changed': { label: 'Consent changes', required: true },
  'link.request': { label: 'School connection requests', required: true }, 'link.approved': { label: 'School connection approved' }, 'link.rejected': { label: 'School connection declined' }, 'link.ended': { label: 'School connection ended', required: true },
  'transfer.request': { label: 'School transfer requests', required: true }, 'transfer.approved': { label: 'School transfer approved' }, 'transfer.rejected': { label: 'School transfer declined' }, 'permission.changed': { label: 'Sharing permissions changed', required: true },
  'platform.announcement': { label: 'Announcements from MATHBRIDGE' },
  'guardian.child_quiz': { label: 'Your child completes a quiz' }, 'guardian.child_completed': { label: 'Your child completes a lesson' }, 'guardian.child_graded': { label: 'Your child receives a grade' },
};
