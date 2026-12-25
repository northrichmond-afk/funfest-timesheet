// Payslips as a PDF, one page a person (jsPDF, as invoices). Marked PRACTICE until payroll is run from the app for real.
import { loadJsPDF } from './invoice.js';
import { yearLabel } from '../shared/payroll/rates.js';

const gbp = p => `${p < 0 ? '-' : ''}£${(Math.abs(+p || 0) / 100).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const day = d => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

/** What a payslip shows: { pay: [[label, detail, pence]], off: [[label, pence]], year: [[label, pence]] } (tested). */
export function payslipRows(l) {
  return {
    pay: l.items.filter(i => i.type !== 'deduct').map(i => [i.label, i.mins ? `${+(i.mins / 60).toFixed(2)} hours at £${(+i.rate).toFixed(2)}` : i.type === 'expense' ? 'not taxed' : '', i.amount]),
    off: [['Income tax', l.tax], ['National Insurance', l.ee], ['Student loan', l.student], ['Postgraduate loan', l.postgrad], ['Pension', l.penEe], ...l.items.filter(i => i.type === 'deduct').map(i => [i.label, i.amount])].filter(([k, v], i) => v || i < 2),
    year: [['Taxable pay', l.ytd.pay], ['Tax', l.ytd.tax], ['National Insurance', l.ytd.ee], ['Student loan', l.ytd.student + l.ytd.postgrad], ['Pension', l.ytd.penEe]].filter(([, v], i) => v || i < 3),
  };
}

export async function payslipsPdf(lines, { run, business, settings }) {
  const JsPDF = await loadJsPDF(), doc = new JsPDF({ unit: 'mm', format: 'a4' });
  lines.forEach((l, i) => {
    if (i) doc.addPage();
    const r = payslipRows(l), text = (t, x, y, o = {}) => { doc.setFont('helvetica', o.bold ? 'bold' : 'normal'); doc.setFontSize(o.size || 10); doc.setTextColor(...(o.color || [30, 30, 30])); doc.text(String(t), x, y, o.right ? { align: 'right' } : undefined); };
    if (run.practice !== false) { doc.setFillColor(254, 226, 226); doc.rect(0, 0, 210, 12, 'F'); text('PRACTICE: not a real payslip. Do not give to staff.', 15, 8, { bold: true, color: [153, 27, 27] }); }
    text(business, 15, 24, { bold: true, size: 15 }); text('Payslip', 195, 24, { bold: true, size: 15, right: true });
    text(l.name, 15, 36, { bold: true, size: 12 });
    [['Payroll ID', l.payroll_id], ['NI number', l.ni_number], ['Tax code', l.tax_code + (l.month1 ? ' M1' : '')], ['NI letter', l.ni_letter]].forEach(([k, v], j) => { text(k, 15, 43 + j * 5.5, { color: [110, 110, 110] }); text(v || '-', 42, 43 + j * 5.5); });
    [['Pay date', day(l.pay_date || run.pay_date)], ['Hours', `${day(run.hours_from)} to ${day(run.hours_to)}`], ['Tax month', `${run.tax_month} of ${yearLabel(run.tax_year)}`], ['Employer ref', settings?.payeRef]].forEach(([k, v], j) => { text(k, 105, 43 + j * 5.5, { color: [110, 110, 110] }); text(v || '-', 130, 43 + j * 5.5); });
    let y = 74; const head = (t, x, x2, at) => { text(t, x, at, { bold: true, size: 11 }); doc.setDrawColor(180); doc.line(x, at + 2, x2, at + 2); };
    head('Pay', 15, 100, y); head('Deductions', 110, 195, y);
    r.pay.forEach(([k, d, v], j) => { const at = y + 9 + j * 10; text(k, 15, at); text(gbp(v), 100, at, { right: true }); if (d) text(d, 15, at + 4, { size: 8, color: [110, 110, 110] }); });
    r.off.forEach(([k, v], j) => { const at = y + 9 + j * 7; text(k, 110, at); text(gbp(v), 195, at, { right: true }); });
    y += 14 + Math.max(r.pay.length * 10, r.off.length * 7);
    text(l.expenses ? 'Gross pay and expenses' : 'Gross pay', 15, y, { bold: true }); text(gbp(l.gross + l.expenses), 100, y, { bold: true, right: true }); text('Total deductions', 110, y, { bold: true }); text(gbp(l.gross + l.expenses - l.net), 195, y, { bold: true, right: true });
    doc.setFillColor(243, 240, 250); doc.rect(110, y + 6, 85, 13, 'F'); text('Net pay', 114, y + 14.5, { bold: true, size: 12 }); text(gbp(l.net), 191, y + 14.5, { bold: true, size: 14, right: true });
    y += 32; head(`This tax year so far (${yearLabel(run.tax_year)})`, 15, 100, y); r.year.forEach(([k, v], j) => { text(k, 15, y + 9 + j * 6); text(gbp(v), 100, y + 9 + j * 6, { right: true }); });
    head('Paid by the employer', 110, 195, y); [['Employer NI', l.er], ['Employer pension', l.penEr]].filter(([, v], j) => v || !j).forEach(([k, v], j) => { text(k, 110, y + 9 + j * 6); text(gbp(v), 195, y + 9 + j * 6, { right: true }); });
  });
  doc.save(`Practice payslip${lines.length > 1 ? 's' : ` ${lines[0].name}`} ${run.pay_date}.pdf`);
}
