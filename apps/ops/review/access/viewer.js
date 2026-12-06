const base = '/review/access';
const match = location.pathname.match(/\/(desktop|phone)\/(sign-in|splash)\.html$/);
const device = match?.[1] || (matchMedia('(max-width: 650px)').matches ? 'phone' : 'desktop');
const screen = match?.[2] === 'splash' ? 'splash' : 'sign-in';
function address(size, page) {
  const directory = size === 'phone' ? '/phone/' : '/desktop/';
  const filename = page === 'splash' ? 'splash.html' : 'sign-in.html';
  return base + directory + filename;
}
const deviceSelect = document.querySelector('#device');
const appearanceSelect = document.querySelector('#appearance');
const frame = document.querySelector('#frame');
const view = document.createElement('iframe');
const live = base + '/live/' + screen + '.html';
const themeKey = 'trotxi-ops-appearance';
const title = screen === 'splash' ? 'Splash' : 'Sign-in';
document.title = 'Routekeeper HQ · ' + title + ' · ' + device;
for (const link of document.querySelectorAll('[data-screen]')) {
  link.href = address(device, link.dataset.screen);
  if (link.dataset.screen === screen) link.setAttribute('aria-current', 'page');
}
document.querySelector('#full').href = live;
deviceSelect.value = device;
deviceSelect.onchange = () => location.assign(address(deviceSelect.value, screen));
function syncAppearance() {
  try {
    appearanceSelect.value = localStorage.getItem(themeKey) === 'dark' ? 'dark' : 'light';
  } catch {}
}
syncAppearance();
window.addEventListener('storage', syncAppearance);
appearanceSelect.onchange = () => {
  try {
    localStorage.setItem(themeKey, appearanceSelect.value);
  } catch {}
  view.src = live;
};
function fit() {
  const width =
    document.querySelector('main').clientWidth -
    2 * parseFloat(getComputedStyle(document.querySelector('main')).paddingLeft);
  const height = Math.max(380, window.innerHeight - frame.getBoundingClientRect().top - 8);
  const nativeWidth = device === 'phone' ? Math.min(394, width) : Math.max(1100, width);
  const scale = Math.min(1, width / nativeWidth);
  const nativeHeight =
    device === 'phone' ? Math.min(896, height) : Math.max(700, Math.round(height / scale));
  view.style.width = nativeWidth + 'px';
  view.style.height = nativeHeight + 'px';
  view.style.transform = 'scale(' + scale + ')';
  frame.style.width = nativeWidth * scale + 'px';
  frame.style.height = nativeHeight * scale + 'px';
}
view.title = 'Routekeeper HQ ' + title + ' · ' + device;
fit();
view.src = live;
frame.append(view);
window.addEventListener('resize', fit);
new ResizeObserver(fit).observe(document.querySelector('header'));
