// The hourly rate on Employees › Admin. Typing a different rate asks when it starts, so earlier shifts keep the old one;
// the rates it would leave are listed as you go, and a later rate can be taken off (✕). Rules: shared/payrate.js.
import { esc } from '../shared/ui.js';
import { rateOn, rateList, addRate, fixRate, dropRate, nextStart, rateDay } from '../shared/payrate.js';

const gbp = r => '£' + (+r).toFixed(2);

/** form: has the hourly_rate box and an empty #rateBox. Returns () => { hourly_rate, rate_changes } to save. */
export function rateBox(form, s, { today, by, readOnly = false }) {
  const input = form.elements.hourly_rate, box = form.querySelector('#rateBox');
  let person = { hourly_rate: s.hourly_rate ?? null, rate_changes: s.rate_changes || [] }, how = 'from', from = nextStart(today);
  const now = () => rateOn(person, today), typed = () => (input.value.trim() === '' ? null : +input.value);
  const asks = () => typed() != null && now() != null && typed() !== now();
  const result = () => (typed() === now() ? person : asks() && how === 'from' ? addRate(person, typed(), from, { by, at: new Date().toISOString() }) : fixRate(person, typed(), today));
  const list = () => {
    const rates = rateList(result()), saved = new Set(person.rate_changes.map(c => c.from));
    return rates.length < 2 ? '' : `<ul class="rates">${rates.map(r => `<li${r.by ? ` title="Added by ${esc(r.by)}${r.at ? ` on ${esc(rateDay(r.at.slice(0, 10)))}` : ''}"` : ''}>${gbp(r.rate)} ${r.from ? `from ${rateDay(r.from)}` : ''}${r.to ? ` until ${rateDay(r.to)}` : ''}${
      r.from && saved.has(r.from) && !readOnly ? ` <button type="button" class="small" data-drop="${r.from}" title="Take this rate off" aria-label="Take off ${gbp(r.rate)} from ${rateDay(r.from)}">✕</button>` : ''}</li>`).join('')}</ul>`;
  };
  const showList = () => {
    box.querySelector('#rateList').innerHTML = list();
    box.querySelectorAll('[data-drop]').forEach(b => { b.onclick = () => {
      const same = typed() === now(); person = dropRate(person, b.dataset.drop);
      if (same) input.value = now() ?? '';
      draw();
    }; });
  };
  function draw() {
    if (asks()) {
      const since = rateList(person).filter(r => !r.from || r.from <= today).at(-1).from;
      box.innerHTML = `<fieldset class="venues"><legend>When does ${gbp(typed())} start?</legend>
        <div class="rate-from"><label class="check"><input type="radio" name="rateHow" value="from" ${how === 'from' ? 'checked' : ''}> <span>On</span></label>
          <input type="date" id="rateFrom" value="${from}" aria-label="Start date" required ${how === 'from' ? '' : 'disabled'}><span class="small muted">Shifts before then stay at ${gbp(now())}</span></div>
        <label class="check rate-fix"><input type="radio" name="rateHow" value="fix" ${how === 'fix' ? 'checked' : ''}> <span>${gbp(now())} was a mistake: change it for every shift${since ? ` since ${rateDay(since)}` : ''}</span></label>
        <div id="rateList" class="small"></div></fieldset>`;
      box.querySelectorAll('[name=rateHow]').forEach(r => { r.onchange = () => { how = r.value; draw(); }; });
      box.querySelector('#rateFrom').onchange = e => { if (e.target.value) { from = e.target.value; showList(); } };
    } else box.innerHTML = typed() == null && now() != null ? '<div class="msg warn small">Their hourly rate will be taken off every shift.</div><div id="rateList"></div>'
      : person.rate_changes.length ? '<fieldset class="venues"><legend>Hourly rates</legend><div id="rateList" class="small"></div></fieldset>' : '<div id="rateList"></div>';
    showList();
  }
  input.value = now() ?? ''; input.oninput = draw; draw();
  return result;
}
