-- Fun Fest Hub — migration 093: the Holiday pay tick decides by itself
-- Run ONCE in Supabase (after 092, just before the app update that goes with it): SQL Editor → New query → paste → Run.
-- Not again later: it would take off ticks made since.
-- Until now holiday pay needed both On payroll and Holiday pay ticked; from now on Holiday pay alone decides, on payroll or
-- not. People off payroll had none, so their tick comes off here: nobody's figures change until an Admin ticks it.

update staff set holiday_pay = false where not on_payroll and holiday_pay;
