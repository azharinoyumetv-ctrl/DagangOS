const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const root = document.documentElement;
const watch = (nodes, fn, threshold = 0.2) => {
  const seen = new IntersectionObserver(entries => entries.forEach(fn), { threshold });
  nodes.forEach(node => seen.observe(node));
};

if (!calm) root.classList.add('motion');
watch(document.querySelectorAll('[data-r]'), entry => entry.isIntersecting && entry.target.classList.add('in'));

const hero = document.querySelector('.hero');
const frame = document.querySelector('.film__frame');
function move() {
  hero.style.setProperty('--y', Math.min(scrollY, innerHeight));
  const top = frame.getBoundingClientRect().top;
  const grown = Math.min(1, Math.max(0, (innerHeight - top) / (innerHeight * 0.8)));
  frame.style.setProperty('--grow', grown);
}
if (!calm) {
  addEventListener('scroll', () => requestAnimationFrame(move), { passive: true });
  hero.addEventListener('pointermove', event => {
    hero.style.setProperty('--x', (event.clientX / innerWidth - 0.5).toFixed(3));
  });
  move();
}

const video = document.querySelector('.film video');
if (!calm) watch([video], entry => {
  if (entry.isIntersecting) video.play().catch(() => {});
  else video.pause();
}, 0.5);

const track = document.querySelector('[data-track]');
const slides = [...track.children];
let current = 0;
let held = false;
let visible = false;

function mark() {
  const middle = track.scrollLeft + track.clientWidth / 2;
  const distance = slide => Math.abs(slide.offsetLeft + slide.offsetWidth / 2 - middle);
  current = slides.reduce((best, slide, i) => (distance(slide) < distance(slides[best]) ? i : best), 0);
  slides.forEach((slide, i) => slide.classList.toggle('is-current', i === current));
}

function show(index) {
  const slide = slides[(index + slides.length) % slides.length];
  track.scrollTo({ left: slide.offsetLeft - (track.clientWidth - slide.offsetWidth) / 2, behavior: calm ? 'auto' : 'smooth' });
}

document.querySelector('[data-prev]').addEventListener('click', () => show(current - 1));
document.querySelector('[data-next]').addEventListener('click', () => show(current + 1));
track.addEventListener('scroll', mark, { passive: true });
const tour = track.closest('.tour');
['pointerenter', 'focusin'].forEach(name => tour.addEventListener(name, () => { held = true; }));
['pointerleave', 'focusout'].forEach(name => tour.addEventListener(name, () => { held = false; }));
watch([tour], entry => { visible = entry.isIntersecting; });
if (!calm) setInterval(() => visible && !held && show(current + 1), 4500);
mark();
