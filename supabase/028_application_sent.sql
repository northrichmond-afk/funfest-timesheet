-- Fun Fest Timesheet — migration 028: remember when the application form was sent to a Pending person
-- Run once in Supabase (after 027): SQL Editor → New query → paste → Run. Safe to run again.
alter table staff add column if not exists application_sent_at timestamptz;
alter table staff add column if not exists application_sent_via text;   -- 'email' (sent by the app), 'email app', 'WhatsApp'
