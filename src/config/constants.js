module.exports = {
  ROLES: ['student', 'mentor', 'superMentor', 'admin'],
  USER_STATUS: ['active', 'inactive'],
  STUDENT_TYPES: ['SOP Student', 'SOB Student'],
  GOAL_STATUS: [
    'draft', 'pending_mentor_approval', 'mentor_approved', 'mentor_rejected',
    'pending_super_mentor_approval', 'pending_admin_approval',
    'approved', 'rejected', 'in_progress', 'completed',
  ],
  GOAL_PRIORITY: ['low', 'medium', 'high'],
  REVIEW_ACTIONS: ['approve', 'reject', 'request_changes', 'verify_completion', 'reject_completion'],
  RATING_TYPES: ['student_self', 'mentor', 'super_mentor'],
  ASSIGNMENT_TYPES: ['student_mentor', 'mentor_supermentor'],
  ASSIGNMENT_STATUS: ['active', 'ended'],
  LEAVE_CATEGORIES: ['home', 'health', 'kitchen', 'casual', 'personal', 'emergency', 'other'],
  LEAVE_STATUS: [
    'pending_mentor_approval', 'mentor_approved', 'mentor_rejected',
    'pending_super_mentor_approval', 'approved', 'rejected', 'cancelled',
  ],
  ATTENDANCE_STATUS: ['present', 'absent', 'approved_leave', 'pending_leave', 'holiday'],
  NOTIFICATION_TYPES: [
    'goal_submitted', 'goal_approved', 'goal_rejected', 'goal_changes_requested', 'goal_completed',
    'leave_submitted', 'leave_approved', 'leave_rejected', 'reflection_submitted',
    'new_assignment', 'assignment_changed',
  ],
};
