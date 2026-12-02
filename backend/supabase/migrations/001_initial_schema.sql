-- QuizMap AI PostgreSQL Schema (aligned with SDD Section 3 & Comprehensive ERD)

create extension if not exists pgcrypto;

-- 1. Users (Module 1)
create table if not exists public.users (
  id uuid primary key default gen_random_uuid(),
  full_name text not null,
  username text not null unique,
  email text not null unique,
  password_hash text not null,
  role text not null check (role in ('student', 'teacher', 'admin')),
  is_active boolean not null default true,
  failed_attempts integer not null default 0,
  locked_until timestamptz,
  created_at timestamptz not null default now()
);

-- 2. Classes (Module 1)
create table if not exists public.classes (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  grade_level integer not null default 8,
  school_year text not null,
  teacher_id uuid references public.users(id) on delete set null
);
create index if not exists classes_teacher_id_idx on public.classes (teacher_id);

-- 3. Class Enrollments (Module 1)
create table if not exists public.class_enrollments (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.classes(id) on delete cascade,
  student_id uuid not null references public.users(id) on delete cascade,
  unique (class_id, student_id)
);
create index if not exists class_enrollments_class_id_idx on public.class_enrollments (class_id);
create index if not exists class_enrollments_student_id_idx on public.class_enrollments (student_id);

-- 4. Competencies (Module 3)
create table if not exists public.competencies (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  title text not null,
  short text not null,
  method text not null check (method in ('graphing', 'substitution', 'elimination', 'word_problem')),
  mastery_threshold numeric(4,2) not null default 0.75
);

-- 5. Misconception Taxonomy (Module 3)
create table if not exists public.taxonomy (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  label text not null,
  description text not null,
  hint text not null,
  ai_mock text not null
);

-- 6. Assessments (Module 2 & 3)
create table if not exists public.assessments (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.classes(id) on delete cascade,
  title text not null,
  type text not null check (type in ('pretest', 'posttest', 'practice')),
  description text not null default '',
  instructions text not null default '',
  is_open boolean not null default true,
  is_published boolean not null default true,
  created_at timestamptz not null default now()
);
create index if not exists assessments_class_id_idx on public.assessments (class_id);

-- 7. Assessment Items (Module 3)
create table if not exists public.assessment_items (
  id uuid primary key default gen_random_uuid(),
  assessment_id uuid not null references public.assessments(id) on delete cascade,
  position integer not null,
  competency_id uuid not null references public.competencies(id) on delete restrict,
  stem text not null,
  system jsonb not null default '[]'::jsonb,
  points integer not null default 1 check (points between 1 and 5),
  options jsonb not null
);
create index if not exists assessment_items_assessment_id_idx on public.assessment_items (assessment_id);
create index if not exists assessment_items_competency_id_idx on public.assessment_items (competency_id);

-- 8. Student Attempts (Module 2)
create table if not exists public.student_attempts (
  id uuid primary key default gen_random_uuid(),
  assessment_id uuid not null references public.assessments(id) on delete cascade,
  student_id uuid not null references public.users(id) on delete cascade,
  raw_score numeric(5,2) not null default 0,
  total_possible integer not null default 0,
  percentage numeric(5,2) not null default 0,
  status text not null check (status in ('in_progress', 'submitted', 'evaluated')),
  started_at timestamptz not null default now(),
  submitted_at timestamptz,
  unique (assessment_id, student_id)
);
create index if not exists student_attempts_assessment_id_idx on public.student_attempts (assessment_id);
create index if not exists student_attempts_student_id_idx on public.student_attempts (student_id);

-- 9. Student Responses (Module 2)
create table if not exists public.student_responses (
  id uuid primary key default gen_random_uuid(),
  attempt_id uuid not null references public.student_attempts(id) on delete cascade,
  item_id uuid not null references public.assessment_items(id) on delete cascade,
  selected_option_id text,
  is_correct boolean not null,
  points_awarded numeric(5,2) not null default 0
);
create index if not exists student_responses_attempt_id_idx on public.student_responses (attempt_id);
create index if not exists student_responses_item_id_idx on public.student_responses (item_id);

-- 10. Misconception Flags (Module 2)
create table if not exists public.misconception_flags (
  id uuid primary key default gen_random_uuid(),
  attempt_id uuid not null references public.student_attempts(id) on delete cascade,
  item_id uuid not null references public.assessment_items(id) on delete cascade,
  category text not null,
  evidence_count integer not null default 1,
  confidence text not null check (confidence in ('single', 'pattern')),
  ai_explanation text not null,
  ai_status text not null check (ai_status in ('pending', 'ai', 'fallback')),
  status text not null check (status in ('advisory', 'confirmed', 'overridden')),
  teacher_notes text
);
create index if not exists misconception_flags_attempt_id_idx on public.misconception_flags (attempt_id);
create index if not exists misconception_flags_item_id_idx on public.misconception_flags (item_id);

-- 11. Teacher Reviews (Immutable Oversight Audit Trail, Module 2)
create table if not exists public.teacher_reviews (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references public.users(id) on delete cascade,
  target_type text not null check (target_type in ('flag', 'recommendation')),
  target_id uuid not null,
  action text not null,
  previous_status text not null,
  new_status text not null,
  previous_category text,
  new_category text,
  notes text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists teacher_reviews_teacher_id_idx on public.teacher_reviews (teacher_id);
create index if not exists teacher_reviews_target_id_idx on public.teacher_reviews (target_id);

-- 12. Recommendations (Module 2)
create table if not exists public.recommendations (
  id uuid primary key default gen_random_uuid(),
  attempt_id uuid not null references public.student_attempts(id) on delete cascade,
  student_id uuid not null references public.users(id) on delete cascade,
  competency_id uuid not null references public.competencies(id) on delete restrict,
  text text not null,
  edited_text text,
  status text not null check (status in ('draft', 'approved', 'edited'))
);
create index if not exists recommendations_attempt_id_idx on public.recommendations (attempt_id);
create index if not exists recommendations_student_id_idx on public.recommendations (student_id);
create index if not exists recommendations_competency_id_idx on public.recommendations (competency_id);

-- 13. Audit Logs (Module 1 & 2)
create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  action text not null,
  user_id uuid references public.users(id) on delete set null,
  target_id uuid,
  details jsonb not null default '{}'::jsonb,
  ip text,
  created_at timestamptz not null default now()
);
create index if not exists audit_logs_user_id_idx on public.audit_logs (user_id);
create index if not exists audit_logs_created_at_idx on public.audit_logs (created_at desc);

-- 14. App Settings (AI mode config)
create table if not exists public.app_settings (
  key text primary key,
  value text not null
);

insert into public.app_settings (key, value)
values ('aiMode', 'mock')
on conflict (key) do nothing;

-- Enable Row Level Security on all public tables.
-- Access is mediated exclusively by the QuizMap Node.js backend using the Supabase service_role key;
-- public anon/authenticated PostgREST roles have no direct table access.
alter table public.users enable row level security;
alter table public.classes enable row level security;
alter table public.class_enrollments enable row level security;
alter table public.competencies enable row level security;
alter table public.taxonomy enable row level security;
alter table public.assessments enable row level security;
alter table public.assessment_items enable row level security;
alter table public.student_attempts enable row level security;
alter table public.student_responses enable row level security;
alter table public.misconception_flags enable row level security;
alter table public.teacher_reviews enable row level security;
alter table public.recommendations enable row level security;
alter table public.audit_logs enable row level security;
alter table public.app_settings enable row level security;
