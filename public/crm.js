const form = document.querySelector('[data-order]');
const summary = document.querySelector('[data-summary]');
const install = form.querySelector('[data-install]');
const plan = form.elements.plan;
const labels = { plan: 'Paket', name: 'Nama', company: 'Perusahaan', email: 'Email', phone: 'WhatsApp', domain: 'Domain', server: 'Server', start: 'Mulai', note: 'Catatan' };

function syncInstall() {
  const softwareOnly = plan.value === 'software';
  install.hidden = softwareOnly;
  install.disabled = softwareOnly;
}

plan.addEventListener('change', syncInstall);
document.querySelectorAll('[data-pick]').forEach(link => link.addEventListener('click', () => {
  plan.value = link.dataset.pick;
  syncInstall();
}));

form.addEventListener('submit', event => {
  event.preventDefault();
  const rows = [...new FormData(form)].filter(([key, value]) => labels[key] && value);
  summary.querySelector('[data-lines]').replaceChildren(...rows.flatMap(([key, value]) => {
    const term = document.createElement('dt');
    const detail = document.createElement('dd');
    term.textContent = labels[key];
    detail.textContent = key === 'plan' ? plan.selectedOptions[0].text.split(' — ')[0] : value;
    return [term, detail];
  }));
  const price = Number(plan.selectedOptions[0].dataset.price);
  const ppn = Math.round(price * 11 / 100);
  const rupiah = value => `Rp${value.toLocaleString('id-ID')}`;
  summary.querySelector('[data-total]').textContent = `Total ${rupiah(price + ppn)}`;
  summary.querySelector('[data-ppn]').textContent = `Harga ${rupiah(price)} + PPN 11% ${rupiah(ppn)}`;
  form.hidden = true;
  summary.hidden = false;
});

summary.querySelector('[data-pay]').addEventListener('click', event => {
  event.target.disabled = true;
  form.submit();
});

summary.querySelector('[data-back]').addEventListener('click', () => {
  summary.hidden = true;
  form.hidden = false;
});

syncInstall();

const story = document.querySelector('.story');
const steps = [...story.querySelectorAll('[data-at]')];
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
let shown = -1;

function progress() {
  const box = story.getBoundingClientRect();
  return Math.min(1, Math.max(0, -box.top / (box.height - innerHeight || 1)));
}

function paint() {
  const p = still ? 0.72 : progress();
  const on = steps.filter(step => p >= Number(step.dataset.at));
  story.classList.toggle('is-won', p >= 0.84);
  if (on.length === shown) return;
  shown = on.length;
  steps.forEach(step => step.classList.toggle('is-on', on.includes(step)));
  const score = on.reduce((sum, step) => sum + Number(step.dataset.points || 0), 0);
  story.querySelector('[data-score]').textContent = score;
  story.querySelector('[data-meter]').style.transform = `scaleX(${score / 100})`;
  story.querySelector('[data-stage]').textContent = p >= 0.7 ? 'Siap dihubungi' : score >= 60 ? 'Prospek panas' : 'Baru';
}

addEventListener('scroll', paint, { passive: true });
addEventListener('resize', paint);
paint();
ScrollCraft.mount(document.body);
