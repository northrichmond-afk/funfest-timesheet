// After a family's QR code is scanned: the children it covers booked today, to sign in or out (one or all).
// children: [{ key, name, arrived_at, departed_at, absent }]; onAction('arrive' | 'depart', keys) does the signing.
import { esc } from './ui.js';
import { nextStep } from './checkin.js';

const hm = ts => (ts ? new Date(ts).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '');
const status = c => c.departed_at ? `Gone home ${hm(c.departed_at)}` : c.arrived_at ? `Here since ${hm(c.arrived_at)}` : c.absent ? 'Marked absent' : 'Not arrived yet';

export function familyDialog(dlg, { title, children, onAction }) {
  const anyIn = children.some(c => nextStep(c) === 'arrive');
  const ticked = c => (anyIn ? nextStep(c) === 'arrive' : nextStep(c) === 'depart');
  dlg.innerHTML = `<form method="dialog" class="stack" style="min-width:min(420px,100%)">
    <h2>${esc(title)}</h2>
    <div class="stack" style="gap:.4rem">
      ${children.map(c => `<label style="display:flex;flex-direction:row;align-items:center;gap:.8rem;border:1px solid var(--line);border-radius:10px;padding:.6rem .8rem;font-size:1.05rem;margin:0">
        <input type="checkbox" data-key="${esc(c.key)}" ${nextStep(c) ? '' : 'disabled'} ${ticked(c) ? 'checked' : ''} style="width:1.4rem;height:1.4rem;flex:none;margin:0;outline:none">
        <span style="text-align:left"><b style="color:var(--ink,#222)">${esc(c.name)}</b><br><span class="small muted">${esc(status(c))}</span></span></label>`).join('')}
    </div>
    <div class="row" style="flex-wrap:wrap;gap:.5rem">
      <button type="button" class="primary" id="fdIn">✍️ Sign in</button>
      <button type="button" class="primary" id="fdOut">✍️ Sign out</button>
      <button value="cancel">Cancel</button>
    </div></form>`;
  dlg.showModal();
  const boxes = [...dlg.querySelectorAll('input[data-key]')];
  const pick = step => boxes.filter(b => b.checked && nextStep(children.find(c => c.key === b.dataset.key)) === step).map(b => b.dataset.key);
  const bIn = dlg.querySelector('#fdIn'), bOut = dlg.querySelector('#fdOut');
  const refresh = () => {
    const i = pick('arrive').length, o = pick('depart').length;
    bIn.hidden = !i; bOut.hidden = !o;
    bIn.textContent = `✍️ Sign in${i > 1 ? ` (${i})` : ''}`; bOut.textContent = `✍️ Sign out${o > 1 ? ` (${o})` : ''}`;
  };
  boxes.forEach(b => b.onchange = refresh); refresh();
  bIn.onclick = () => { const keys = pick('arrive'); dlg.close(); onAction('arrive', keys); };
  bOut.onclick = () => { const keys = pick('depart'); dlg.close(); onAction('depart', keys); };
}
