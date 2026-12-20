// Newcomer tour: a few short slides that explain the game, shown once.
//
// How a "first visit" is detected: after the tour is finished or skipped,
// this browser remembers it in localStorage under TOUR_KEY. No cookie, no
// login, nothing sent to a server. Players who already have games saved in
// this browser (from before the tour existed) never see it automatically.
// Anyone can replay it from the "Take the tour" button in How to play.

const TOUR_KEY = 'people-puzzle-tour';
const GAME_KEY = 'people-puzzle-v1'; // game.js STORAGE_KEY

const tile = (cls, text) => `<span class="tour-tile tour-tile--${cls}">${text}</span>`;

const STEPS = [
  {
    title: 'Welcome!',
    body: `<p>Every day there's a mystery person. You have <b>seven tries</b> to guess who it is.</p>
           <p>Start by picking <b>one of today's three categories</b>. Harder ones are worth more points. Once your first pick is done, you can play the other two for more points.</p>
           <p>Then type your guesses in the <b>search bar at the top</b> of the page:</p>
           <div class="tour-mock tour-mock--header" aria-hidden="true">
             <span class="tour-mock__mark">?</span>
             <span class="tour-mock__search tour-spot">🔍 Search for a person…</span>
             <span class="tour-mock__menu">☰</span>
           </div>`,
  },
  {
    title: 'Read the colours',
    body: `<p>Search for any person to make a guess. Each fact about them is compared with the mystery person:</p>
           <div class="tour-tiles">${tile('match', 'United States')}${tile('close', '1879 →')}${tile('miss', 'Painter')}</div>
           <ul class="tour-list">
             <li><b>Green</b>: the same.</li>
             <li><b>Yellow</b>: close. Tap a yellow tile to see how close.</li>
             <li><b>Grey</b>: no match.</li>
           </ul>`,
  },
  {
    title: 'Follow the arrows',
    body: `<div class="tour-tiles">${tile('close', '1879 →')}${tile('miss', '45 ↑')}</div>
           <ul class="tour-list">
             <li>Years: <b>←</b> the answer is earlier, <b>→</b> later.</li>
             <li>Wiki languages (how many Wikipedias have an article) and awards: <b>↑</b> the answer has more, <b>↓</b> fewer.</li>
             <li>Height (sports only): <b>↑</b> the answer is taller, <b>↓</b> shorter.</li>
             <li>A <span class="more-mark">+1</span> badge means there's more: tap and hold the tile.</li>
           </ul>`,
  },
  {
    title: 'Stuck?',
    // Phones show the clue button beside quit, above the guesses; desktop keeps the clue menu in the infobox.
    get body() {
      const phone = window.matchMedia('(max-width: 720px)').matches;
      const hintText = 'After 3 guesses you can pick clues: the first line of their article, or facts like a film, a team or an album. A blurred photo unlocks after 5. Each clue costs a point if you win.';
      return phone
        ? `<p class="tour-where"><b>Clues</b> and <b>Quit</b> are just under the intro, above your guesses. ${hintText} Quit shows you the answer.</p>
           <div class="tour-mock tour-mock--wrap" aria-hidden="true">
             <span class="tour-mock__button tour-spot">💡 Get a clue (−1 pt each)</span>
             <span class="tour-mock__button tour-spot">This is too hard. I quit</span>
           </div>
           <p class="tour-where">A clue you buy shows up in the Mystery person box, below your guesses.</p>
           <p>You can replay this tour any time from <b>How to play</b>.</p>`
        : `<p class="tour-where"><b>Clues</b> are in the Mystery person box, under the photo. ${hintText}</p>
           <div class="tour-mock tour-mock--infobox" aria-hidden="true">
             <span class="tour-mock__title">Mystery person</span>
             <span class="tour-mock__photo"></span>
             <span class="tour-mock__button tour-spot">💡 A film they were in</span>
           </div>
           <p class="tour-where"><b>Quit</b> is just under the intro, above your guesses. It shows you the answer.</p>
           <div class="tour-mock" aria-hidden="true">
             <span class="tour-mock__button tour-spot">This is too hard. I quit</span>
           </div>
           <p>You can replay this tour any time from <b>How to play</b>.</p>`;
    },
  },
];

function seen() {
  try {
    if (localStorage.getItem(TOUR_KEY)) return true;
    const game = JSON.parse(localStorage.getItem(GAME_KEY));
    return Object.keys(game?.days ?? {}).length > 0; // played before the tour existed
  } catch { return false; }
}
function remember(how) {
  try { localStorage.setItem(TOUR_KEY, how); } catch { /* private mode: just show it again next time */ }
}

export function startTour() {
  const dialog = document.getElementById('tour');
  let i = 0;
  const render = () => {
    const step = STEPS[i], last = i === STEPS.length - 1;
    dialog.querySelector('.tour__title').textContent = step.title;
    dialog.querySelector('.tour__body').innerHTML = step.body;
    dialog.querySelector('.tour__dots').innerHTML = STEPS.map((_, j) =>
      `<span class="tour__dot${j === i ? ' is-current' : ''}"></span>`).join('');
    dialog.querySelector('.tour__count').textContent = `${i + 1} of ${STEPS.length}`;
    dialog.querySelector('#tour-back').hidden = i === 0;
    dialog.querySelector('#tour-skip').hidden = last;
    dialog.querySelector('#tour-next').textContent = last ? "Let's play" : 'Next';
    dialog.querySelector('#tour-next').focus();
  };
  dialog.querySelector('#tour-next').onclick = () => {
    if (i < STEPS.length - 1) { i++; render(); } else { remember('done'); dialog.close(); }
  };
  dialog.querySelector('#tour-back').onclick = () => { if (i > 0) { i--; render(); } };
  dialog.querySelector('#tour-skip').onclick = () => { remember('skipped'); dialog.close(); };
  dialog.querySelector('#tour-close').onclick = () => { remember('skipped'); dialog.close(); };
  dialog.oncancel = () => remember('skipped'); // Esc key
  dialog.onkeydown = (e) => {
    if (e.key === 'ArrowRight') dialog.querySelector('#tour-next').click();
    if (e.key === 'ArrowLeft') dialog.querySelector('#tour-back').click();
  };
  if (!dialog.open) dialog.showModal();
  render(); // after showModal, so focus lands on Next rather than ×
}

document.getElementById('tour-replay')?.addEventListener('click', startTour);
if (!seen()) startTour();
