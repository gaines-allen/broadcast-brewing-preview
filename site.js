const TAPROOM_TIME_ZONE = 'America/Chicago';

// Keyed by day of week, Sunday = 0. Monday is closed.
const TAPROOM_HOURS = {
  0: { opens: 13, closes: 20 },
  2: { opens: 17, closes: 21 },
  3: { opens: 17, closes: 21 },
  4: { opens: 17, closes: 21 },
  5: { opens: 13, closes: 21 },
  6: { opens: 13, closes: 21 },
};

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const LIVE_MENU_ENDPOINT = 'https://customer-api.arryved.com/api/v1/digitalmenus/get';
const LIVE_MENU_PUBLIC_ID = '034096';

function taproomToday() {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: TAPROOM_TIME_ZONE,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
  }).formatToParts(new Date());
  const read = (type) => Number(parts.find((part) => part.type === type).value);
  return { year: read('year'), month: read('month') - 1, day: read('day') };
}

function clockLabel(hour) {
  return hour > 12 ? `${hour - 12}pm` : `${hour}pm`;
}

function hoursLabel(hours) {
  return `${hours.opens > 12 ? hours.opens - 12 : hours.opens} to ${clockLabel(hours.closes)}`;
}

function setUpAgeGate() {
  const gate = document.getElementById('age-gate');
  const root = document.documentElement;
  if (!gate || !root.classList.contains('needs-age-check')) return;

  const pageRegions = document.querySelectorAll('.site-header, main, .site-footer');
  pageRegions.forEach((region) => { region.inert = true; });

  const yesButton = document.getElementById('age-yes');
  yesButton.focus();

  yesButton.addEventListener('click', () => {
    try {
      localStorage.setItem('broadcastAgeConfirmed', 'yes');
    } catch (storageBlocked) {
      console.warn('Age confirmation could not be saved, so this visitor will be asked again.', storageBlocked);
    }
    root.classList.remove('needs-age-check');
    pageRegions.forEach((region) => { region.inert = false; });
  });

  document.getElementById('age-no').addEventListener('click', () => {
    gate.querySelector('.age-answers').hidden = true;
    document.getElementById('age-question').hidden = true;
    document.getElementById('age-turned-away').hidden = false;
  });
}

function setUpMenu() {
  const toggle = document.getElementById('menu-toggle');
  const menu = document.getElementById('site-menu');

  const setOpen = (open) => {
    menu.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
  };

  toggle.addEventListener('click', () => setOpen(menu.hidden));
  menu.addEventListener('click', (event) => {
    if (event.target.closest('a')) setOpen(false);
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !menu.hidden) {
      setOpen(false);
      toggle.focus();
    }
  });
  document.addEventListener('click', (event) => {
    if (!menu.hidden && !event.target.closest('.site-header')) setOpen(false);
  });
}

function liveMenuRequestId() {
  if (crypto.randomUUID) return crypto.randomUUID().replaceAll('-', '');
  return `${Date.now()}${Math.random().toString(16).slice(2)}`;
}

function usefulMenuText(value) {
  const text = String(value || '').trim();
  return !text || text.toLowerCase() === 'none' ? '' : text;
}

function menuItemDetails(item) {
  const details = item.displayDetails || {};
  const tidy = (text) => text.replace(/\s+,/g, ',').replace(/\s{2,}/g, ' ').trim();
  let style = tidy(usefulMenuText(details.shortDescription));
  let maker = tidy(usefulMenuText(details.description));
  let makerFromStyle = '';

  // The taproom types the short line as "Style | Maker" or "Style, Maker, ST".
  if (style.includes('|')) {
    const [first, ...rest] = style.split('|');
    style = first.trim();
    makerFromStyle = rest.join('|').trim();
  } else if (/^[^,]+,\s*[A-Z]{2}$/.test(style)) {
    // Only a place, such as "Warwick, NY": there is no style to show.
    makerFromStyle = style;
    style = '';
  } else if (/,.*\b[A-Z]{2}\b/.test(style) || /,.*(?:brewing|beer|cider|mortalis|drekker|mikerphone|xül|fonta flora)/i.test(style)) {
    const [first, ...rest] = style.split(',');
    style = first.trim();
    makerFromStyle = rest.join(',').trim();
  }

  // A long description that repeats the style ("West Coast IPA from Finback
  // Brewery in Queens, NY.") is trimmed down to the maker.
  if (style && maker.toLowerCase().startsWith(style.toLowerCase())) {
    maker = maker.slice(style.length).replace(/^[\s,|-]+/, '').replace(/^from\s+/i, '').replace(/\.$/, '').trim();
  }
  if (maker === style) maker = '';

  return { style, maker: maker || makerFromStyle };
}

function renderLiveMenuItem(item, { isBroadcastBeer = false } = {}) {
  const row = document.createElement('li');
  const name = document.createElement('span');
  const { style, maker } = menuItemDetails(item);
  const abvValue = (item.attributes || []).find((attribute) => attribute.type === 'ABV')?.value;

  name.className = 'tap-name';
  name.textContent = usefulMenuText(item.displayDetails?.name) || usefulMenuText(item.displayDetails?.shortName);

  if (isBroadcastBeer) {
    row.classList.add('is-broadcast-beer');
    const nameLine = document.createElement('span');
    const mark = document.createElement('img');
    nameLine.className = 'tap-name-line';
    mark.className = 'tap-broadcast-mark';
    mark.src = 'assets/mark-blue.png';
    mark.width = 28;
    mark.height = 27;
    mark.alt = 'Broadcast Brewing beer';
    nameLine.append(mark, name);
    row.append(nameLine);
  } else {
    row.append(name);
  }

  if (style) {
    const description = document.createElement('span');
    description.className = 'tap-style';
    description.textContent = style;
    row.append(description);
  }

  if (abvValue) {
    const abv = document.createElement('span');
    abv.className = 'tap-abv';
    abv.textContent = `${String(abvValue).replace('%', '').replace(/\.0+$/, '')}% ABV`;
    row.append(abv);
  }

  if (maker) {
    const producer = document.createElement('span');
    producer.className = 'tap-maker';
    producer.textContent = maker;
    row.append(producer);
  }

  return row;
}

function renderLiveTapMenu(data) {
  const items = data.items || {};
  const feedSections = (data.digitalMenu?.pages || []).flatMap((page) => page.sections || []);
  // Sections the taproom feed knows about, including ones with nothing in stock.
  const feedSectionNames = new Set(feedSections.map(({ section }) => usefulMenuText(section?.name).toLowerCase()));
  const activeSections = feedSections
    .map(({ section, menuItems }) => ({
      name: usefulMenuText(section?.name),
      items: (menuItems || [])
        .sort((left, right) => left.orderIndex - right.orderIndex)
        .map((menuItem) => items[menuItem.locationInventoryItemId])
        .filter((item) => item && item.state === 'ACTIVE'),
    }))
    .filter((section) => section.name && section.items.length);

  if (!activeSections.length) throw new Error('The live menu did not contain any active items.');

  const draftElement = document.querySelector('[data-live-draft]');
  if (draftElement) {
    const broadcastDrafts = activeSections.find((section) => section.name.toLowerCase() === 'our beers');
    const guestDrafts = activeSections.find((section) => section.name.toLowerCase() === 'guest taps');
    const draftItems = [
      ...(broadcastDrafts?.items || []).map((item) => renderLiveMenuItem(item, { isBroadcastBeer: true })),
      ...(guestDrafts?.items || []).map((item) => renderLiveMenuItem(item)),
    ];
    draftElement.hidden = !draftItems.length;
    if (draftItems.length) draftElement.querySelector('ul').replaceChildren(...draftItems);
  }

  document.querySelectorAll('[data-live-section]').forEach((sectionElement) => {
    const liveSection = activeSections.find((section) => section.name.toLowerCase() === sectionElement.dataset.liveSection.toLowerCase());
    // The feed carries no food or non-beer section, so a section it has never
    // heard of keeps the list written into the page. A section it does carry
    // is hidden when everything in it is out.
    const feedCarriesSection = feedSectionNames.has(sectionElement.dataset.liveSection.toLowerCase());
    sectionElement.hidden = feedCarriesSection && !liveSection;
    if (!liveSection) return;

    sectionElement.querySelector('h3').textContent = liveSection.name;
    const list = sectionElement.querySelector('ul');
    list.replaceChildren(...liveSection.items.map(renderLiveMenuItem));
  });
}

async function updateLiveTapMenu() {
  const status = document.getElementById('tap-sync-status');
  if (!status) return;

  try {
    const response = await fetch(LIVE_MENU_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        requestInfo: {
          requestId: liveMenuRequestId(),
          clientApiVersion: '1.3.0',
          clientName: 'Broadcast Brewing website',
          clientVersion: '1.0',
        },
        publicId: LIVE_MENU_PUBLIC_ID,
      }),
    });

    if (!response.ok) throw new Error(`Menu request failed with status ${response.status}.`);
    renderLiveTapMenu(await response.json());
    status.textContent = 'Updated automatically from the taproom.';
  } catch (error) {
    status.textContent = 'Taproom menu shown. Automatic update is temporarily unavailable.';
    console.warn('The live tap menu could not be updated.', error);
  }
}

function setUpLiveTapMenu() {
  updateLiveTapMenu();
  window.setInterval(updateLiveTapMenu, 5 * 60 * 1000);
}

function showTodayInHero(today) {
  const line = document.getElementById('hero-hours');
  if (!line) return;
  const weekday = new Date(today.year, today.month, today.day).getDay();
  const hours = TAPROOM_HOURS[weekday];
  line.textContent = hours
    ? `Open today, ${DAY_NAMES[weekday]}, ${hoursLabel(hours)}.`
    : 'Closed Mondays. Back Tuesday at 5pm.';
}

function drawCalendar(today) {
  const grid = document.getElementById('calendar-days');
  if (!grid) return;

  const firstWeekday = new Date(today.year, today.month, 1).getDay();
  const daysInMonth = new Date(today.year, today.month + 1, 0).getDate();
  document.getElementById('calendar-month').textContent = new Date(today.year, today.month, 1)
    .toLocaleDateString('en-US', { month: 'long', year: 'numeric' });

  for (let blank = 0; blank < firstWeekday; blank += 1) {
    const cell = document.createElement('li');
    cell.className = 'is-blank';
    cell.setAttribute('aria-hidden', 'true');
    grid.append(cell);
  }

  for (let day = 1; day <= daysInMonth; day += 1) {
    const weekday = (firstWeekday + day - 1) % 7;
    const hours = TAPROOM_HOURS[weekday];
    const cell = document.createElement('li');
    if (!hours) cell.classList.add('is-closed');
    if (day === today.day) {
      cell.classList.add('is-today');
      cell.setAttribute('aria-current', 'date');
    }

    const date = document.createElement('span');
    date.className = 'calendar-date';
    date.textContent = day;
    const label = document.createElement('span');
    label.textContent = hours ? hoursLabel(hours) : 'Closed';
    const spokenDay = document.createElement('span');
    spokenDay.className = 'visually-hidden';
    spokenDay.textContent = `${DAY_NAMES[weekday]}: `;

    cell.append(date, spokenDay, label);
    grid.append(cell);
  }
}

function setUpSignup() {
  const form = document.querySelector('[data-signup-form]');
  if (!form) return;
  const status = document.getElementById('signup-status');
  const email = document.getElementById('signup-email');

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!email.checkValidity()) {
      status.textContent = 'That email address looks incomplete. Check it and try again.';
      email.focus();
      return;
    }
    status.textContent = 'This form is not connected to an email service yet, so nothing was saved.';
  });
}

const today = taproomToday();
setUpAgeGate();
setUpMenu();
setUpLiveTapMenu();
showTodayInHero(today);
drawCalendar(today);
setUpSignup();
