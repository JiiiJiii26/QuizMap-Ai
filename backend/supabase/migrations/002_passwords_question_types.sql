-- 002: password change / forced change after reset, question types, typed answers.
alter table public.users
  add column if not exists must_change_password boolean not null default false,
  add column if not exists token_version integer not null default 0;

alter table public.assessment_items
  add column if not exists type text not null default 'multiple_choice'
  check (type in ('multiple_choice', 'true_false', 'fill_blank'));

alter table public.student_responses
  add column if not exists answer_text text;

-- make PostgREST pick up the new columns immediately
notify pgrst, 'reload schema';
