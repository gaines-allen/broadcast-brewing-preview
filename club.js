const clubReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

for (const pass of document.querySelectorAll('.club-pass')) {
  const poster = pass.querySelector('.club-pass-front');
  const details = pass.querySelector('.club-pass-back');
  const title = details.querySelector('h2');
  const flipBack = document.createElement('button');
  flipBack.type = 'button';
  flipBack.className = 'club-flip-back';
  flipBack.textContent = title.textContent;
  flipBack.setAttribute('aria-label', `Flip ${title.textContent} back to the poster`);
  title.replaceChildren(flipBack);
  details.classList.add('is-flippable');
  let turning = false;
  let incoming;

  details.hidden = true;
  poster.hidden = false;
  poster.setAttribute('aria-expanded', 'false');

  async function flip(showDetails) {
    if (turning) return;
    turning = true;
    incoming?.cancel();

    const animate = !clubReducedMotion.matches && typeof pass.animate === 'function';
    const faceOn = 'perspective(1000px) rotateY(0deg)';
    const direction = showDetails ? 90 : -90;
    const edgeOn = (angle) => `perspective(1000px) rotateY(${angle}deg)`;
    const focusTarget = showDetails ? flipBack : poster;
    let outgoing;

    try {
      if (animate) {
        outgoing = pass.animate(
          [{ transform: faceOn }, { transform: edgeOn(-direction) }],
          { duration: 145, easing: 'ease-in', fill: 'forwards' },
        );
        await outgoing.finished.catch(() => {});
      }

      poster.setAttribute('aria-expanded', String(showDetails));
      poster.hidden = showDetails;
      details.hidden = !showDetails;
      focusTarget.focus({ preventScroll: true });
      focusTarget.scrollIntoView({ block: 'nearest' });

      if (animate) {
        incoming = pass.animate(
          [{ transform: edgeOn(direction) }, { transform: faceOn }],
          { duration: 160, easing: 'ease-out' },
        );
      }
    } finally {
      outgoing?.cancel();
      turning = false;
    }
  }

  poster.addEventListener('click', () => flip(true));
  details.addEventListener('click', (event) => {
    if (event.target.closest('a')) return;
    if (event.target !== flipBack && window.getSelection()?.toString()) return;
    flip(false);
  });
  details.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !event.defaultPrevented) {
      event.preventDefault();
      flip(false);
    }
  });
}
