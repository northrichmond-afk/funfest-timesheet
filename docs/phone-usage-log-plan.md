# Plan: Logging phone use during shifts

Status: a first part is built (Dec 2026, migration 068): staff are asked to hand their phone in at reception when they start a shift (Yes / No recorded), and can record taking it out and handing it back in while on shift. The rest below is still a plan.

**Request:** when a member of staff has started a shift and then uses their phone while on shift, record the time of use in a log.

## 1. What's technically possible

| Approach | What it can see | iPhone | Android | Effort |
|---|---|---|---|---|
| **Current web app (PWA)** | Only when the **Fun Fest app itself** is opened or brought to the front. Can't see the lock screen, unlocks or other apps | ✅ | ✅ | Small (1–2 days) |
| **Native Android app** (Capacitor) | Screen on/off and unlock times device-wide, and which apps were used, via Android's "Usage access" permission (staff must switch it on manually) | — | ✅ | Large (2–3 weeks + Play Store) |
| **Native iPhone app** | Apple doesn't let an app read other apps' usage or unlock times. Screen Time/DeviceActivity only raises on-device threshold events, needs Apple's Family Controls approval, and keeps the detail on the phone | ⚠️ very limited | — | Large, may be refused |
| **Company phones with device management (MDM)** | Full usage reporting, under Fun Fest's control | ✅ | ✅ | Cost per device plus MDM subscription |

**Bottom line:** with staff using their **own phones**, a reliable "phone was used at 10:42" log across iPhone and Android isn't achievable.

## 2. Legal position (UK GDPR / ICO)
- The ICO's *Monitoring workers* guidance (Oct 2023) applies: monitoring must be necessary, proportionate and transparent, and a **DPIA is required** for high-risk monitoring.
- Where workers use **personal devices**, employers should make sure they **don't capture private use**. Logging when someone uses their own phone is recording private use.
- "Legitimate interests" can't be relied on for monitoring workers wouldn't reasonably expect; consent is weak in employment.
- Staff can request their monitoring data (subject access requests).

**Risk:** device-wide logging on personal phones is likely disproportionate. Get legal or HR advice before going beyond the Fun Fest app itself.

## 3. The underlying need: safeguarding
- The EYFS framework (paragraph 3.6) requires the safeguarding policy to state **how mobile phones, cameras and other imaging devices are used in the setting**. Ofsted inspects this.
- Standard practice: **personal phones stored away** during contact time, used only on breaks or in designated areas, never to photograph children.

## 4. Options
- **A. "Phone break" button (recommended):** staff tap Start/End phone break while on shift; timestamped, optionally location-checked. Admin Phone log with exceptions (long or frequent breaks). Optionally unpaid. 2–3 days.
- **B. Log when the Fun Fest app is opened during a shift:** shows checks of this app only. 1 day; can be combined with A.
- **C. Device-wide usage log (Android native only):** needs DPIA, legal/HR sign-off, Play Store listing; iPhones excluded. Not recommended for personal phones.
- **D. Company phones with MDM:** only if Fun Fest issues work phones.

## 5. Recommended plan
1. **Policy first:** mobile phone & camera policy (phones away during contact time, breaks in a designated area, no photos of children on personal devices).
2. **Build A (+ B):** `phone_breaks` table (staff_id, time_entry_id, started_at, ended_at, site_id, start lat/lng); optional `app_opens`. Staff button only while on shift; admin Phone log tab, Reports/CSV columns, settings for limits and paid/unpaid. Inserts via database functions only.
3. **Privacy:** update staff privacy notice, short DPIA note, retention (e.g. 6 months).
4. **Pilot** for one holiday week; revisit C/D only with legal advice.

## 6. Decisions needed
1. Goal: safeguarding, productivity, or both?
2. Option A, A + B, or explore C/D?
3. Phone breaks paid or unpaid? Maximum length and number per shift?
4. Will Fun Fest provide work phones?
