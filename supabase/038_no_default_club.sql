-- Fun Fest Hub — migration 038: no built-in club in the database
-- Run once in Supabase (after 037): SQL Editor → New query → paste → Run. Safe to run again.
-- accident_reports.club defaulted to 'northrichmond'; the app always sends the club, so the default goes.
alter table accident_reports alter column club drop default;
