const video = document.querySelector('#hero-video');
const toggle = document.querySelector('#hero-toggle');
if (video && toggle) {
  function label() {
    toggle.textContent = video.paused ? '배경 영상 재생' : '배경 영상 일시정지';
    toggle.setAttribute('aria-pressed', String(!video.paused));
  }
  toggle.hidden = false;
  toggle.addEventListener('click', () => {
    if (video.paused) video.play().catch(label);
    else video.pause();
  });
  video.addEventListener('pause', label);
  video.addEventListener('play', label);
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) video.play().catch(label);
  label();
}
