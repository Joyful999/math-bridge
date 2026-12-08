-- MATHBRIDGE schema (MySQL 8 / MariaDB 10.4+ via XAMPP). Stage 1.
-- Run: npm run db:init  (from /server)   or import in phpMyAdmin.
CREATE DATABASE IF NOT EXISTS mathbridge CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE mathbridge;
SET FOREIGN_KEY_CHECKS = 0;

-- ============ 1. REFERENCE DATA ============
CREATE TABLE IF NOT EXISTS education_levels (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  code VARCHAR(20) NOT NULL UNIQUE,
  name VARCHAR(80) NOT NULL,
  sort_order SMALLINT NOT NULL DEFAULT 0
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS educational_classes (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  education_level_id BIGINT UNSIGNED NOT NULL,
  code VARCHAR(20) NOT NULL UNIQUE,
  name VARCHAR(80) NOT NULL,
  sort_order SMALLINT NOT NULL DEFAULT 0,
  FOREIGN KEY (education_level_id) REFERENCES education_levels(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS learning_categories (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  slug VARCHAR(80) NOT NULL UNIQUE,
  name VARCHAR(120) NOT NULL,
  kind ENUM('academic','technical') NOT NULL DEFAULT 'academic',
  availability ENUM('planned','available') NOT NULL DEFAULT 'planned',
  is_accredited TINYINT(1) NOT NULL DEFAULT 0,  -- never true unless an admin verifies accreditation
  sort_order SMALLINT NOT NULL DEFAULT 0
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS subjects (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  slug VARCHAR(80) NOT NULL UNIQUE,
  name VARCHAR(120) NOT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1
) ENGINE=InnoDB;

-- ============ 2. IDENTITY & AUTH ============
CREATE TABLE IF NOT EXISTS users (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  public_id CHAR(36) NOT NULL UNIQUE,
  email VARCHAR(190) NOT NULL UNIQUE,
  password_hash VARCHAR(100) NOT NULL,
  status ENUM('pending','active','suspended','deleted') NOT NULL DEFAULT 'pending',
  email_verified_at DATETIME NULL,
  last_login_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_users_status (status)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS user_profiles (
  user_id BIGINT UNSIGNED PRIMARY KEY,
  first_name VARCHAR(80) NOT NULL,
  last_name VARCHAR(80) NOT NULL,
  phone VARCHAR(30) NULL,
  avatar_path VARCHAR(255) NULL,
  date_of_birth DATE NULL,
  country VARCHAR(80) NULL,
  state VARCHAR(80) NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS roles (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(40) NOT NULL UNIQUE,
  description VARCHAR(255) NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS permissions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  code VARCHAR(80) NOT NULL UNIQUE,
  description VARCHAR(255) NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS role_permissions (
  role_id BIGINT UNSIGNED NOT NULL,
  permission_id BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (role_id, permission_id),
  FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE CASCADE,
  FOREIGN KEY (permission_id) REFERENCES permissions(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS user_roles (
  user_id BIGINT UNSIGNED NOT NULL,
  role_id BIGINT UNSIGNED NOT NULL,
  granted_by BIGINT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, role_id),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (role_id) REFERENCES roles(id),
  FOREIGN KEY (granted_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS sessions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  refresh_token_hash CHAR(64) NOT NULL UNIQUE,
  user_agent VARCHAR(255) NULL,
  ip_address VARCHAR(45) NULL,
  expires_at DATETIME NOT NULL,
  revoked_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_sessions_user (user_id, revoked_at),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS password_reset_tokens (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  token_hash CHAR(64) NOT NULL UNIQUE,
  expires_at DATETIME NOT NULL,
  used_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS email_verification_tokens (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  token_hash CHAR(64) NOT NULL UNIQUE,
  expires_at DATETIME NOT NULL,
  used_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- ============ 3. LEARNERS & GUARDIANS ============
CREATE TABLE IF NOT EXISTS learners (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL UNIQUE,
  platform_id VARCHAR(20) NOT NULL UNIQUE,   -- permanent MATHBRIDGE learner ID, e.g. MB-7K3Q9XPA
  education_level_id BIGINT UNSIGNED NULL,
  educational_class_id BIGINT UNSIGNED NULL,
  is_minor TINYINT(1) NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (education_level_id) REFERENCES education_levels(id),
  FOREIGN KEY (educational_class_id) REFERENCES educational_classes(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS learner_profiles (
  learner_id BIGINT UNSIGNED PRIMARY KEY,
  bio VARCHAR(500) NULL,
  interests JSON NULL,
  FOREIGN KEY (learner_id) REFERENCES learners(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS learner_preferences (
  learner_id BIGINT UNSIGNED PRIMARY KEY,
  daily_goal_minutes SMALLINT NOT NULL DEFAULT 15,
  language VARCHAR(10) NOT NULL DEFAULT 'en',
  FOREIGN KEY (learner_id) REFERENCES learners(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS guardians (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL UNIQUE,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS learner_guardians (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  learner_id BIGINT UNSIGNED NOT NULL,
  guardian_id BIGINT UNSIGNED NOT NULL,
  relationship VARCHAR(40) NOT NULL,
  status ENUM('pending','verified','revoked') NOT NULL DEFAULT 'pending',
  verified_at DATETIME NULL,
  revoked_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_learner_guardian (learner_id, guardian_id),
  FOREIGN KEY (learner_id) REFERENCES learners(id) ON DELETE CASCADE,
  FOREIGN KEY (guardian_id) REFERENCES guardians(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS guardian_consents (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  learner_id BIGINT UNSIGNED NOT NULL,
  guardian_id BIGINT UNSIGNED NOT NULL,
  consent_type ENUM('account','school_link','data_sharing','transfer') NOT NULL,
  status ENUM('granted','revoked') NOT NULL,
  policy_version VARCHAR(20) NOT NULL,
  ip_address VARCHAR(45) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,   -- append-only: a change is a new row
  INDEX idx_consent_lookup (learner_id, consent_type, created_at),
  FOREIGN KEY (learner_id) REFERENCES learners(id) ON DELETE CASCADE,
  FOREIGN KEY (guardian_id) REFERENCES guardians(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- ============ 4. INSTITUTIONS ============
CREATE TABLE IF NOT EXISTS institutions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  public_id CHAR(36) NOT NULL UNIQUE,
  name VARCHAR(190) NOT NULL,
  type ENUM('primary_school','secondary_school','university','polytechnic','college_of_education','other_higher') NOT NULL,
  email VARCHAR(190) NOT NULL,
  phone VARCHAR(30) NULL,
  country VARCHAR(80) NOT NULL DEFAULT 'Nigeria',
  state VARCHAR(80) NOT NULL,
  lga VARCHAR(100) NULL,
  address VARCHAR(255) NULL,
  website VARCHAR(255) NULL,
  status ENUM('pending','approved','rejected','suspended') NOT NULL DEFAULT 'pending',
  verified_by BIGINT UNSIGNED NULL,
  verified_at DATETIME NULL,
  rejection_reason VARCHAR(500) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_inst_status (status),
  FOREIGN KEY (verified_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS institution_documents (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  institution_id BIGINT UNSIGNED NOT NULL,
  doc_type VARCHAR(60) NOT NULL,
  file_path VARCHAR(255) NOT NULL,
  mime_type VARCHAR(80) NOT NULL,
  size_bytes INT UNSIGNED NOT NULL,
  uploaded_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (institution_id) REFERENCES institutions(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS institution_memberships (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  institution_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  member_role ENUM('admin','teacher') NOT NULL,
  status ENUM('invited','active','removed') NOT NULL DEFAULT 'invited',
  invited_by BIGINT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_membership (institution_id, user_id),
  FOREIGN KEY (institution_id) REFERENCES institutions(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (invited_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS academic_sessions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  institution_id BIGINT UNSIGNED NOT NULL,
  name VARCHAR(60) NOT NULL,
  starts_on DATE NOT NULL,
  ends_on DATE NOT NULL,
  is_current TINYINT(1) NOT NULL DEFAULT 0,
  UNIQUE KEY uq_session (institution_id, name),
  FOREIGN KEY (institution_id) REFERENCES institutions(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS departments (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  institution_id BIGINT UNSIGNED NOT NULL,
  name VARCHAR(120) NOT NULL,
  UNIQUE KEY uq_dept (institution_id, name),
  FOREIGN KEY (institution_id) REFERENCES institutions(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS programmes (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  institution_id BIGINT UNSIGNED NOT NULL,
  department_id BIGINT UNSIGNED NULL,
  name VARCHAR(150) NOT NULL,
  UNIQUE KEY uq_prog (institution_id, name),
  FOREIGN KEY (institution_id) REFERENCES institutions(id) ON DELETE CASCADE,
  FOREIGN KEY (department_id) REFERENCES departments(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS classes (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  institution_id BIGINT UNSIGNED NOT NULL,
  academic_session_id BIGINT UNSIGNED NOT NULL,
  educational_class_id BIGINT UNSIGNED NULL,
  department_id BIGINT UNSIGNED NULL,
  programme_id BIGINT UNSIGNED NULL,
  name VARCHAR(80) NOT NULL,
  UNIQUE KEY uq_class (institution_id, academic_session_id, name),
  FOREIGN KEY (institution_id) REFERENCES institutions(id) ON DELETE CASCADE,
  FOREIGN KEY (academic_session_id) REFERENCES academic_sessions(id) ON DELETE CASCADE,
  FOREIGN KEY (educational_class_id) REFERENCES educational_classes(id),
  FOREIGN KEY (department_id) REFERENCES departments(id) ON DELETE SET NULL,
  FOREIGN KEY (programme_id) REFERENCES programmes(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS class_subjects (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  class_id BIGINT UNSIGNED NOT NULL,
  subject_id BIGINT UNSIGNED NOT NULL,
  UNIQUE KEY uq_class_subject (class_id, subject_id),
  FOREIGN KEY (class_id) REFERENCES classes(id) ON DELETE CASCADE,
  FOREIGN KEY (subject_id) REFERENCES subjects(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS teacher_assignments (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  membership_id BIGINT UNSIGNED NOT NULL,
  class_subject_id BIGINT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_teacher_assign (membership_id, class_subject_id),
  FOREIGN KEY (membership_id) REFERENCES institution_memberships(id) ON DELETE CASCADE,
  FOREIGN KEY (class_subject_id) REFERENCES class_subjects(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- ============ 5. PORTABLE LEARNER IDENTITY & TRANSFERS ============
CREATE TABLE IF NOT EXISTS learner_school_relationships (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  learner_id BIGINT UNSIGNED NOT NULL,
  institution_id BIGINT UNSIGNED NOT NULL,
  status ENUM('active','ended') NOT NULL DEFAULT 'active',
  started_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ended_at DATETIME NULL,
  ended_by BIGINT UNSIGNED NULL,
  end_reason ENUM('departure','transfer','revoked','school_removed') NULL,
  class_id BIGINT UNSIGNED NULL,
  active_flag TINYINT(1) GENERATED ALWAYS AS (IF(status = 'active', 1, NULL)) STORED,
  UNIQUE KEY uq_one_active (learner_id, institution_id, active_flag),  -- one active link per learner+school
  INDEX idx_rel_inst (institution_id, status),
  FOREIGN KEY (learner_id) REFERENCES learners(id) ON DELETE CASCADE,
  FOREIGN KEY (institution_id) REFERENCES institutions(id),
  FOREIGN KEY (ended_by) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (class_id) REFERENCES classes(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS linking_codes (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  learner_id BIGINT UNSIGNED NOT NULL,
  purpose ENUM('link','transfer') NOT NULL DEFAULT 'link',
  code_hash CHAR(64) NOT NULL UNIQUE,        -- SHA-256 of the code; plaintext is never stored
  expires_at DATETIME NOT NULL,
  used_at DATETIME NULL,
  revoked_at DATETIME NULL,
  created_ip VARCHAR(45) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_code_learner (learner_id, expires_at),
  FOREIGN KEY (learner_id) REFERENCES learners(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS linking_requests (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  learner_id BIGINT UNSIGNED NOT NULL,
  institution_id BIGINT UNSIGNED NOT NULL,
  linking_code_id BIGINT UNSIGNED NOT NULL,
  submitted_by BIGINT UNSIGNED NOT NULL,
  status ENUM('pending','approved','rejected','expired','cancelled') NOT NULL DEFAULT 'pending',
  decided_by BIGINT UNSIGNED NULL,
  decided_at DATETIME NULL,
  expires_at DATETIME NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_lr_learner (learner_id, status),
  INDEX idx_lr_inst (institution_id, status),
  FOREIGN KEY (learner_id) REFERENCES learners(id) ON DELETE CASCADE,
  FOREIGN KEY (institution_id) REFERENCES institutions(id) ON DELETE CASCADE,
  FOREIGN KEY (linking_code_id) REFERENCES linking_codes(id),
  FOREIGN KEY (submitted_by) REFERENCES users(id),
  FOREIGN KEY (decided_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS transfer_requests (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  learner_id BIGINT UNSIGNED NOT NULL,
  from_relationship_id BIGINT UNSIGNED NOT NULL,
  to_institution_id BIGINT UNSIGNED NULL,
  linking_code_id BIGINT UNSIGNED NULL,
  scopes JSON NULL,
  status ENUM('awaiting_school','pending_approval','approved','rejected','expired','cancelled') NOT NULL DEFAULT 'awaiting_school',
  decided_by BIGINT UNSIGNED NULL,
  decided_at DATETIME NULL,
  expires_at DATETIME NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_tr_learner (learner_id, status),
  FOREIGN KEY (learner_id) REFERENCES learners(id) ON DELETE CASCADE,
  FOREIGN KEY (from_relationship_id) REFERENCES learner_school_relationships(id),
  FOREIGN KEY (to_institution_id) REFERENCES institutions(id) ON DELETE CASCADE,
  FOREIGN KEY (linking_code_id) REFERENCES linking_codes(id),
  FOREIGN KEY (decided_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS academic_record_transfers (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  transfer_request_id BIGINT UNSIGNED NOT NULL,
  source_relationship_id BIGINT UNSIGNED NOT NULL,
  target_relationship_id BIGINT UNSIGNED NOT NULL,
  scope JSON NOT NULL,                       -- exactly which record categories were shared
  transferred_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (transfer_request_id) REFERENCES transfer_requests(id),
  FOREIGN KEY (source_relationship_id) REFERENCES learner_school_relationships(id),
  FOREIGN KEY (target_relationship_id) REFERENCES learner_school_relationships(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS access_permissions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  relationship_id BIGINT UNSIGNED NOT NULL,
  scope ENUM('profile_basic','progress','assessment_results','lesson_history','transfer_summary') NOT NULL,
  valid_from DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  valid_until DATETIME NULL,                 -- set when the relationship ends: bounds historical access
  revoked_at DATETIME NULL,
  UNIQUE KEY uq_perm (relationship_id, scope, valid_from),
  FOREIGN KEY (relationship_id) REFERENCES learner_school_relationships(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS access_audit_logs (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  actor_user_id BIGINT UNSIGNED NULL,
  learner_id BIGINT UNSIGNED NULL,
  institution_id BIGINT UNSIGNED NULL,
  action VARCHAR(60) NOT NULL,
  resource VARCHAR(80) NULL,
  metadata JSON NULL,
  ip_address VARCHAR(45) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_aal_learner (learner_id, created_at),
  INDEX idx_aal_inst (institution_id, created_at)
) ENGINE=InnoDB;

-- ============ 6. LEARNING CONTENT ============
CREATE TABLE IF NOT EXISTS courses (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  category_id BIGINT UNSIGNED NOT NULL,
  education_level_id BIGINT UNSIGNED NULL,
  title VARCHAR(190) NOT NULL,
  description TEXT NULL,
  status ENUM('draft','published','unpublished') NOT NULL DEFAULT 'draft',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (category_id) REFERENCES learning_categories(id),
  FOREIGN KEY (education_level_id) REFERENCES education_levels(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS lessons (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  course_id BIGINT UNSIGNED NULL,
  subject_id BIGINT UNSIGNED NOT NULL,
  education_level_id BIGINT UNSIGNED NOT NULL,
  educational_class_id BIGINT UNSIGNED NULL,
  topic VARCHAR(120) NOT NULL,
  title VARCHAR(190) NOT NULL,
  slug VARCHAR(190) NOT NULL UNIQUE,
  description VARCHAR(500) NULL,
  objectives JSON NULL,
  introduction TEXT NULL,
  summary TEXT NULL,
  duration_minutes SMALLINT NOT NULL DEFAULT 10,
  status ENUM('draft','published','unpublished') NOT NULL DEFAULT 'draft',
  version INT UNSIGNED NOT NULL DEFAULT 1,
  created_by BIGINT UNSIGNED NULL,
  audience ENUM('platform','class') NOT NULL DEFAULT 'platform',
  class_subject_id BIGINT UNSIGNED NULL,
  published_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_lessons_browse (status, education_level_id, subject_id),
  INDEX idx_lessons_class_subject (class_subject_id, audience, status),
  FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE SET NULL,
  FOREIGN KEY (subject_id) REFERENCES subjects(id),
  FOREIGN KEY (education_level_id) REFERENCES education_levels(id),
  FOREIGN KEY (educational_class_id) REFERENCES educational_classes(id),
  CONSTRAINT fk_lessons_class_subject FOREIGN KEY (class_subject_id) REFERENCES class_subjects(id) ON DELETE SET NULL,
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS lesson_sections (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  lesson_id BIGINT UNSIGNED NOT NULL,
  position SMALLINT NOT NULL,
  section_type ENUM('content','example','explanation','practice','diagram') NOT NULL DEFAULT 'content',
  title VARCHAR(190) NULL,
  body MEDIUMTEXT NULL,
  media_path VARCHAR(255) NULL,
  UNIQUE KEY uq_section_pos (lesson_id, position),
  FOREIGN KEY (lesson_id) REFERENCES lessons(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS learning_resources (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  lesson_id BIGINT UNSIGNED NOT NULL,
  title VARCHAR(190) NOT NULL,
  file_path VARCHAR(255) NOT NULL,
  mime_type VARCHAR(80) NOT NULL,
  size_bytes INT UNSIGNED NOT NULL,
  FOREIGN KEY (lesson_id) REFERENCES lessons(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS lesson_bookmarks (
  learner_id BIGINT UNSIGNED NOT NULL,
  lesson_id BIGINT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (learner_id, lesson_id),
  FOREIGN KEY (learner_id) REFERENCES learners(id) ON DELETE CASCADE,
  FOREIGN KEY (lesson_id) REFERENCES lessons(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS lesson_progress (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  learner_id BIGINT UNSIGNED NOT NULL,
  lesson_id BIGINT UNSIGNED NOT NULL,
  status ENUM('in_progress','completed') NOT NULL DEFAULT 'in_progress',
  last_section_position SMALLINT NOT NULL DEFAULT 0,
  time_spent_seconds INT UNSIGNED NOT NULL DEFAULT 0,
  started_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  completed_at DATETIME NULL,
  client_updated_at DATETIME NULL,           -- for offline conflict resolution
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_progress (learner_id, lesson_id),
  FOREIGN KEY (learner_id) REFERENCES learners(id) ON DELETE CASCADE,
  FOREIGN KEY (lesson_id) REFERENCES lessons(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- ============ 7. ASSESSMENTS ============
CREATE TABLE IF NOT EXISTS quizzes (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  lesson_id BIGINT UNSIGNED NULL,
  institution_id BIGINT UNSIGNED NULL,
  created_by BIGINT UNSIGNED NULL,
  title VARCHAR(190) NOT NULL,
  quiz_type ENUM('practice','graded') NOT NULL DEFAULT 'practice',
  time_limit_seconds INT UNSIGNED NULL,
  pass_mark TINYINT UNSIGNED NOT NULL DEFAULT 50,
  max_attempts TINYINT UNSIGNED NULL,
  status ENUM('draft','published','archived') NOT NULL DEFAULT 'draft',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (lesson_id) REFERENCES lessons(id) ON DELETE SET NULL,
  FOREIGN KEY (institution_id) REFERENCES institutions(id) ON DELETE CASCADE,
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS questions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  quiz_id BIGINT UNSIGNED NOT NULL,
  question_type ENUM('multiple_choice','true_false','short_answer') NOT NULL,
  prompt TEXT NOT NULL,
  explanation TEXT NULL,
  accepted_answers JSON NULL,                -- short_answer only; never sent to clients for graded quizzes
  marks SMALLINT UNSIGNED NOT NULL DEFAULT 1,
  position SMALLINT NOT NULL DEFAULT 0,
  FOREIGN KEY (quiz_id) REFERENCES quizzes(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS question_options (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  question_id BIGINT UNSIGNED NOT NULL,
  option_text VARCHAR(500) NOT NULL,
  is_correct TINYINT(1) NOT NULL DEFAULT 0,
  position SMALLINT NOT NULL DEFAULT 0,
  FOREIGN KEY (question_id) REFERENCES questions(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS quiz_attempts (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  learner_id BIGINT UNSIGNED NOT NULL,
  quiz_id BIGINT UNSIGNED NOT NULL,
  client_uuid CHAR(36) NOT NULL UNIQUE,      -- idempotency key for offline sync
  status ENUM('in_progress','submitted') NOT NULL DEFAULT 'in_progress',
  started_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  submitted_at DATETIME NULL,
  score DECIMAL(7,2) NULL,
  max_score DECIMAL(7,2) NULL,
  percentage DECIMAL(5,2) NULL,
  passed TINYINT(1) NULL,
  INDEX idx_attempt_learner (learner_id, quiz_id),
  FOREIGN KEY (learner_id) REFERENCES learners(id) ON DELETE CASCADE,
  FOREIGN KEY (quiz_id) REFERENCES quizzes(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS quiz_answers (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  attempt_id BIGINT UNSIGNED NOT NULL,
  question_id BIGINT UNSIGNED NOT NULL,
  option_id BIGINT UNSIGNED NULL,
  answer_text VARCHAR(500) NULL,
  is_correct TINYINT(1) NULL,                -- written by the server only
  marks_awarded DECIMAL(5,2) NOT NULL DEFAULT 0,
  UNIQUE KEY uq_answer (attempt_id, question_id),
  FOREIGN KEY (attempt_id) REFERENCES quiz_attempts(id) ON DELETE CASCADE,
  FOREIGN KEY (question_id) REFERENCES questions(id),
  FOREIGN KEY (option_id) REFERENCES question_options(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS assignments (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  class_subject_id BIGINT UNSIGNED NOT NULL,
  created_by BIGINT UNSIGNED NOT NULL,
  quiz_id BIGINT UNSIGNED NULL,
  title VARCHAR(190) NOT NULL,
  instructions TEXT NULL,
  due_at DATETIME NOT NULL,
  max_score SMALLINT UNSIGNED NOT NULL DEFAULT 100,
  status ENUM('draft','published','closed') NOT NULL DEFAULT 'draft',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_assign_due (class_subject_id, due_at),
  FOREIGN KEY (class_subject_id) REFERENCES class_subjects(id) ON DELETE CASCADE,
  FOREIGN KEY (created_by) REFERENCES users(id),
  FOREIGN KEY (quiz_id) REFERENCES quizzes(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS assignment_submissions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  assignment_id BIGINT UNSIGNED NOT NULL,
  learner_id BIGINT UNSIGNED NOT NULL,
  relationship_id BIGINT UNSIGNED NOT NULL,  -- ties the work to the school period it belongs to
  client_uuid CHAR(36) NOT NULL UNIQUE,
  body TEXT NULL,
  file_path VARCHAR(255) NULL,
  status ENUM('submitted','graded','returned') NOT NULL DEFAULT 'submitted',
  submitted_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_submission (assignment_id, learner_id),
  FOREIGN KEY (assignment_id) REFERENCES assignments(id) ON DELETE CASCADE,
  FOREIGN KEY (learner_id) REFERENCES learners(id) ON DELETE CASCADE,
  FOREIGN KEY (relationship_id) REFERENCES learner_school_relationships(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS grades (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  submission_id BIGINT UNSIGNED NOT NULL UNIQUE,
  graded_by BIGINT UNSIGNED NOT NULL,
  score DECIMAL(6,2) NOT NULL,
  graded_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (submission_id) REFERENCES assignment_submissions(id) ON DELETE CASCADE,
  FOREIGN KEY (graded_by) REFERENCES users(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS teacher_feedback (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  submission_id BIGINT UNSIGNED NOT NULL,
  teacher_user_id BIGINT UNSIGNED NOT NULL,
  comment TEXT NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (submission_id) REFERENCES assignment_submissions(id) ON DELETE CASCADE,
  FOREIGN KEY (teacher_user_id) REFERENCES users(id)
) ENGINE=InnoDB;

-- ============ 8. PLATFORM ACTIVITY ============
CREATE TABLE IF NOT EXISTS notifications (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  type VARCHAR(50) NOT NULL,
  title VARCHAR(190) NOT NULL,
  body VARCHAR(500) NULL,
  data JSON NULL,
  read_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_notif_user (user_id, read_at, created_at),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS notification_preferences (
  user_id BIGINT UNSIGNED NOT NULL,
  type VARCHAR(50) NOT NULL,
  in_app TINYINT(1) NOT NULL DEFAULT 1,
  PRIMARY KEY (user_id, type),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS audit_logs (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  actor_user_id BIGINT UNSIGNED NULL,
  action VARCHAR(80) NOT NULL,
  entity_type VARCHAR(60) NULL,
  entity_id BIGINT UNSIGNED NULL,
  metadata JSON NULL,
  ip_address VARCHAR(45) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_audit_actor (actor_user_id, created_at),
  INDEX idx_audit_entity (entity_type, entity_id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS offline_sync_records (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  client_uuid CHAR(36) NOT NULL,
  kind ENUM('lesson_progress','quiz_attempt','assignment_submission') NOT NULL,
  payload JSON NOT NULL,
  status ENUM('received','applied','duplicate','rejected') NOT NULL DEFAULT 'received',
  error_message VARCHAR(255) NULL,
  received_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_sync (user_id, client_uuid),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS platform_settings (
  setting_key VARCHAR(80) PRIMARY KEY,
  setting_value JSON NOT NULL,
  updated_by BIGINT UNSIGNED NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

SET FOREIGN_KEY_CHECKS = 1;

-- ============ SEED: reference data only (no demo users, no demo lessons) ============
INSERT IGNORE INTO roles (name, description) VALUES
 ('learner','Student using the platform'),('teacher','Teacher or lecturer'),
 ('school_admin','Institution administrator'),('guardian','Parent or guardian'),
 ('super_admin','Platform administrator');

INSERT IGNORE INTO education_levels (code, name, sort_order) VALUES
 ('primary','Primary',1),('secondary','Secondary',2),('tertiary','Tertiary',3);

INSERT IGNORE INTO educational_classes (education_level_id, code, name, sort_order)
SELECT l.id, c.code, c.name, c.so FROM education_levels l JOIN (
 SELECT 'primary' lv,'P1' code,'Primary 1' name,1 so UNION ALL SELECT 'primary','P2','Primary 2',2
 UNION ALL SELECT 'primary','P3','Primary 3',3 UNION ALL SELECT 'primary','P4','Primary 4',4
 UNION ALL SELECT 'primary','P5','Primary 5',5 UNION ALL SELECT 'primary','P6','Primary 6',6
 UNION ALL SELECT 'secondary','JSS1','JSS 1',7 UNION ALL SELECT 'secondary','JSS2','JSS 2',8
 UNION ALL SELECT 'secondary','JSS3','JSS 3',9 UNION ALL SELECT 'secondary','SSS1','SSS 1',10
 UNION ALL SELECT 'secondary','SSS2','SSS 2',11 UNION ALL SELECT 'secondary','SSS3','SSS 3',12
 UNION ALL SELECT 'tertiary','L100','100 Level / Year 1',13 UNION ALL SELECT 'tertiary','L200','200 Level / Year 2',14
 UNION ALL SELECT 'tertiary','L300','300 Level / Year 3',15 UNION ALL SELECT 'tertiary','L400','400 Level / Year 4',16
) c ON c.lv = l.code;

-- Technical pathways: planned, NOT accredited (matches the disclaimer in the UI reference)
INSERT IGNORE INTO learning_categories (slug, name, kind, availability, is_accredited, sort_order) VALUES
 ('autocad','AutoCAD 2D & 3D','technical','planned',0,1),
 ('engineering-drawing','Engineering Drawing','technical','planned',0,2),
 ('civil-structural','Civil & Structural Engineering','technical','planned',0,3),
 ('mechanical','Mechanical Engineering','technical','planned',0,4),
 ('electrical-electronics','Electrical & Electronics Engineering','technical','planned',0,5),
 ('mechatronics-robotics','Mechatronics & Robotics','technical','planned',0,6),
 ('bim','Building Information Modelling','technical','planned',0,7),
 ('revit-3d','Revit & 3D Design','technical','planned',0,8),
 ('renewable-energy','Renewable Energy Systems','technical','planned',0,9),
 ('surveying-geomatics','Surveying & Geomatics','technical','planned',0,10),
 ('programming-engineers','Programming for Engineers','technical','planned',0,11),
 ('engineering-maths-stats','Engineering Mathematics & Statistics','technical','planned',0,12);

INSERT IGNORE INTO subjects (slug, name) VALUES
 ('mathematics','Mathematics'),('english-language','English Language'),('basic-science','Basic Science'),
 ('basic-technology','Basic Technology'),('social-studies','Social Studies'),('civic-education','Civic Education'),
 ('computer-studies','Computer Studies'),('literacy-numeracy','Literacy and Numeracy'),('physics','Physics'),
 ('chemistry','Chemistry'),('biology','Biology'),('further-mathematics','Further Mathematics'),
 ('economics','Economics'),('geography','Geography'),('government','Government'),
 ('statistics','Statistics'),('programming','Programming'),('research-methods','Research Methods');

INSERT IGNORE INTO platform_settings (setting_key, setting_value) VALUES
 ('linking_code_ttl_minutes','15'),('guardian_consent_policy_version','"0.1-draft"'),('minor_age_threshold','18');

-- ============ STAGE 3 ADDITION ============
-- Guardian invitation for under-18 learners; completed in Stage 6 (guardian linking and consent).
CREATE TABLE IF NOT EXISTS guardian_invitations (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  learner_id BIGINT UNSIGNED NOT NULL,
  guardian_email VARCHAR(190) NOT NULL,
  token_hash CHAR(64) NOT NULL UNIQUE,
  status ENUM('pending','accepted','expired','cancelled') NOT NULL DEFAULT 'pending',
  expires_at DATETIME NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_gi_email (guardian_email),
  FOREIGN KEY (learner_id) REFERENCES learners(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- ============ STAGE 5a ADDITION ============
CREATE TABLE IF NOT EXISTS teacher_invitations (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  institution_id BIGINT UNSIGNED NOT NULL,
  email VARCHAR(190) NOT NULL,
  first_name VARCHAR(80) NOT NULL,
  last_name VARCHAR(80) NOT NULL,
  token_hash CHAR(64) NOT NULL UNIQUE,
  status ENUM('pending','accepted','revoked','expired') NOT NULL DEFAULT 'pending',
  invited_by BIGINT UNSIGNED NULL,
  expires_at DATETIME NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_ti_inst (institution_id, status),
  INDEX idx_ti_email (email),
  FOREIGN KEY (institution_id) REFERENCES institutions(id) ON DELETE CASCADE,
  FOREIGN KEY (invited_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

-- ============ STAGE 9 ADDITION: reference catalogue of permissions (documentation of what each role may do) + settings ============
INSERT IGNORE INTO permissions (code, description) VALUES
 ('learning.read','Browse lessons and take quizzes'),('learning.track','Save progress, bookmarks and quiz attempts'),
 ('guardian.manage','Link to children, manage consents, view their progress'),
 ('school.manage','Manage institution profile, sessions, classes and teachers'),('school.link','Submit linking and transfer codes'),
 ('teaching.assign','Create assignments and quizzes for assigned classes'),('teaching.grade','Grade submissions for assigned classes'),
 ('admin.users','Search, suspend and reactivate users'),('admin.institutions','Verify, approve, reject or suspend institutions'),
 ('admin.content','Create, edit, publish and unpublish lessons and quizzes'),('admin.reference','Manage subjects, categories, levels and classes'),
 ('admin.settings','Change platform settings and send announcements'),('admin.audit','Read audit logs'),('admin.roles','Grant or revoke super administrator access');
INSERT IGNORE INTO role_permissions (role_id, permission_id) SELECT r.id, p.id FROM roles r JOIN permissions p ON
 (r.name = 'learner' AND p.code IN ('learning.read','learning.track')) OR (r.name = 'guardian' AND p.code IN ('guardian.manage','learning.read')) OR
 (r.name = 'school_admin' AND p.code IN ('school.manage','school.link','learning.read')) OR (r.name = 'teacher' AND p.code IN ('teaching.assign','teaching.grade','learning.read')) OR
 (r.name = 'super_admin' AND p.code LIKE 'admin.%');
INSERT IGNORE INTO platform_settings (setting_key, setting_value) VALUES ('registration_open','true');
