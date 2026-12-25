// HMRC rates by tax year (the year it starts in: 2026 = 6 April 2026 to 5 April 2027). Pounds a year unless said.
// Sources: gov.uk "Rates and thresholds for employers 2026 to 2027"; "Specification for PAYE tax table routines" v24.0;
// "Collection of student loans from 6 April 2026"; "Review of the automatic enrolment earnings trigger" 2026/27.
// A new year: add it here, add HMRC's new test cases to tests/payrollcalc.test.js, and run them before anyone uses it.
export const RATES = {
  2026: {
    tax: {   // bands: [annual limit of the band (cumulative), rate %]; the last has no limit
      uk: { bands: [[37700, 20], [125140, 40], [Infinity, 45]], BR: 20, D: [40, 45] },
      scotland: { bands: [[3967, 19], [16956, 20], [31092, 21], [62430, 42], [125140, 45], [Infinity, 48]], BR: 20, D: [21, 42, 45, 48] },
    },
    ni: { month: { LEL: 559, ST: 417, PT: 1048, UEL: 4189 }, year: { LEL: 6708, ST: 5000, PT: 12570, UEL: 50270 }, lelWeek: 129, upper: 200, employer: 1500 },   // rates in hundredths of a %
    loans: { 1: 26900, 2: 29385, 4: 33795, 5: 25000, pg: 21000 },
    allowance: 10500,                                                                   // Employment Allowance
    pension: { trigger: 10000, lower: 6240, upper: 50270 },
    minWage: [[21, 12.71], [18, 10.85], [0, 8.00]],                                     // [age from, £ an hour]
  },
};
/** NI letters: employee rate between PT and UEL and above it (hundredths of a %), and whether the employer pays nothing up to the UEL. */
export const NI_RATES = {
  A: [800, 200], B: [185, 200], C: [0, 0], H: [800, 200, true], J: [200, 200], M: [800, 200, true], V: [800, 200, true], Z: [200, 200, true], X: null,
};

/** '2027-01-31' → 2026 (the tax year it falls in). */
export const taxYearOf = day => +day.slice(0, 4) - (day.slice(5) < '04-06' ? 1 : 0);
/** Tax month 1 to 12: 6 April to 5 May is 1. */
export const taxMonthOf = day => { const m = +day.slice(5, 7), d = +day.slice(8, 10); return ((m - 4 - (d < 6 ? 1 : 0)) % 12 + 12) % 12 + 1; };
/** 2026 → '2026/27' */
export const yearLabel = y => `${y}/${String(y + 1).slice(2)}`;
const iso = (y, m, d) => new Date(Date.UTC(y, m, d)).toISOString().slice(0, 10);
/** First and last day of a tax month, and when HMRC wants the EPS (19th) and the money (22nd, paid electronically). */
export function taxMonthDates(year, month) {
  return { from: iso(year, 2 + month, 6), to: iso(year, 3 + month, 5), eps: iso(year, 3 + month, 19), pay: iso(year, 3 + month, 22) };
}
