const CALENDAR_TIME_ZONE = 'America/Chicago';
const CALENDAR_DAY_CODES = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
const calendarConfig = window.BROADCAST_CALENDAR || {};

function calendarParts(date, timeZone = CALENDAR_TIME_ZONE) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
    hourCycle: 'h23',
  }).formatToParts(date);
  const read = (type) => Number(parts.find((part) => part.type === type)?.value || 0);
  return {
    year: read('year'),
    month: read('month') - 1,
    day: read('day'),
    hour: read('hour'),
    minute: read('minute'),
    second: read('second'),
  };
}

function zonedDate(parts, timeZone = CALENDAR_TIME_ZONE) {
  const target = Date.UTC(parts.year, parts.month, parts.day, parts.hour || 0, parts.minute || 0, parts.second || 0);
  let guess = target;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const shown = calendarParts(new Date(guess), timeZone);
    const shownAsUtc = Date.UTC(shown.year, shown.month, shown.day, shown.hour, shown.minute, shown.second);
    guess += target - shownAsUtc;
  }
  return new Date(guess);
}

function dateKey(date) {
  const parts = calendarParts(date);
  return `${parts.year}-${String(parts.month + 1).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}`;
}

function startOfCalendarDay(parts) {
  return zonedDate({ year: parts.year, month: parts.month, day: parts.day });
}

function addCalendarDays(parts, amount) {
  const shifted = new Date(Date.UTC(parts.year, parts.month, parts.day + amount));
  return { year: shifted.getUTCFullYear(), month: shifted.getUTCMonth(), day: shifted.getUTCDate() };
}

function unescapeIcs(value = '') {
  return value
    .replace(/\\n/gi, '\n')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\')
    .trim();
}

function parseIcsDate(property) {
  if (!property?.value) return null;
  const value = property.value.trim();
  const allDay = property.params.VALUE === 'DATE' || /^\d{8}$/.test(value);
  const match = value.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?)?(Z)?$/);
  if (!match) return null;
  const parts = {
    year: Number(match[1]),
    month: Number(match[2]) - 1,
    day: Number(match[3]),
    hour: Number(match[4] || 0),
    minute: Number(match[5] || 0),
    second: Number(match[6] || 0),
  };
  const date = match[7]
    ? new Date(Date.UTC(parts.year, parts.month, parts.day, parts.hour, parts.minute, parts.second))
    : zonedDate(parts, property.params.TZID || CALENDAR_TIME_ZONE);
  return { date, allDay };
}

function parseIcs(text) {
  const unfolded = text.replace(/\r?\n[ \t]/g, '');
  const blocks = unfolded.match(/BEGIN:VEVENT[\s\S]*?END:VEVENT/g) || [];
  return blocks.map((block) => {
    const properties = {};
    block.split(/\r?\n/).forEach((line) => {
      const separator = line.indexOf(':');
      if (separator < 0) return;
      const descriptor = line.slice(0, separator).split(';');
      const name = descriptor.shift().toUpperCase();
      const params = Object.fromEntries(descriptor.map((part) => {
        const [key, ...rest] = part.split('=');
        return [key.toUpperCase(), rest.join('=')];
      }));
      const property = { value: line.slice(separator + 1), params };
      if (properties[name]) {
        properties[name] = Array.isArray(properties[name]) ? [...properties[name], property] : [properties[name], property];
      } else {
        properties[name] = property;
      }
    });
    const startValue = parseIcsDate(properties.DTSTART);
    if (!startValue) return null;
    const endValue = parseIcsDate(properties.DTEND);
    const defaultDuration = startValue.allDay ? 24 * 60 * 60 * 1000 : 60 * 60 * 1000;
    const exdates = (Array.isArray(properties.EXDATE) ? properties.EXDATE : [properties.EXDATE])
      .filter(Boolean)
      .flatMap((property) => property.value.split(',').map((value) => parseIcsDate({ ...property, value })?.date))
      .filter(Boolean)
      .map((date) => date.getTime());
    return {
      title: unescapeIcs(properties.SUMMARY?.value) || 'Event',
      description: unescapeIcs(properties.DESCRIPTION?.value),
      location: unescapeIcs(properties.LOCATION?.value),
      start: startValue.date,
      end: endValue?.date || new Date(startValue.date.getTime() + defaultDuration),
      allDay: startValue.allDay,
      rrule: properties.RRULE?.value || '',
      exdates,
    };
  }).filter(Boolean);
}

function parseRule(value) {
  return Object.fromEntries(String(value || '').split(';').filter(Boolean).map((part) => {
    const [key, ...rest] = part.split('=');
    return [key.toUpperCase(), rest.join('=')];
  }));
}

function occurrenceMatches(rule, originParts, candidateParts, daysSinceOrigin) {
  const interval = Math.max(1, Number(rule.INTERVAL || 1));
  if (rule.FREQ === 'DAILY') return daysSinceOrigin % interval === 0;
  if (rule.FREQ === 'WEEKLY') {
    const week = Math.floor(daysSinceOrigin / 7);
    const weekday = new Date(Date.UTC(candidateParts.year, candidateParts.month, candidateParts.day)).getUTCDay();
    const allowedDays = (rule.BYDAY || CALENDAR_DAY_CODES[new Date(Date.UTC(originParts.year, originParts.month, originParts.day)).getUTCDay()]).split(',');
    return week % interval === 0 && allowedDays.includes(CALENDAR_DAY_CODES[weekday]);
  }
  if (rule.FREQ === 'MONTHLY') {
    const months = ((candidateParts.year - originParts.year) * 12) + candidateParts.month - originParts.month;
    return months % interval === 0 && candidateParts.day === originParts.day;
  }
  return false;
}

function expandEvent(event, rangeStart, rangeEnd) {
  if (!event.rrule) return event.end > rangeStart && event.start < rangeEnd ? [event] : [];
  const rule = parseRule(event.rrule);
  const origin = calendarParts(event.start);
  const duration = event.end.getTime() - event.start.getTime();
  const until = rule.UNTIL ? parseIcsDate({ value: rule.UNTIL, params: {} })?.date : null;
  const countLimit = Number(rule.COUNT || Infinity);
  const occurrences = [];
  let count = 0;

  for (let offset = 0; offset < 3660 && count < countLimit; offset += 1) {
    const candidateDay = addCalendarDays(origin, offset);
    const candidateStart = zonedDate({ ...candidateDay, hour: origin.hour, minute: origin.minute, second: origin.second });
    if (until && candidateStart > until) break;
    if (candidateStart >= rangeEnd) break;
    if (!occurrenceMatches(rule, origin, candidateDay, offset)) continue;
    count += 1;
    if (event.exdates.includes(candidateStart.getTime())) continue;
    const occurrence = { ...event, start: candidateStart, end: new Date(candidateStart.getTime() + duration), rrule: '' };
    if (occurrence.end > rangeStart) occurrences.push(occurrence);
  }
  return occurrences;
}

function eventsInRange(events, rangeStart, rangeEnd) {
  return events
    .flatMap((event) => expandEvent(event, rangeStart, rangeEnd))
    .sort((left, right) => left.start - right.start);
}

function formatEventTime(event) {
  if (event.allDay) return 'All day';
  return new Intl.DateTimeFormat('en-US', {
    timeZone: CALENDAR_TIME_ZONE,
    hour: 'numeric',
    minute: '2-digit',
  }).format(event.start);
}

function eventMarkup(event) {
  const item = document.createElement('li');
  const title = document.createElement('p');
  const meta = document.createElement('p');
  title.className = 'calendar-event-title';
  title.textContent = event.title;
  meta.className = 'calendar-event-meta';
  meta.textContent = [formatEventTime(event), event.location].filter(Boolean).join(' · ');
  item.append(title, meta);
  return item;
}

function renderWeek(events) {
  const list = document.getElementById('week-events');
  if (!list) return;
  const nowParts = calendarParts(new Date());
  const weekday = new Date(Date.UTC(nowParts.year, nowParts.month, nowParts.day)).getUTCDay();
  const weekStartParts = addCalendarDays(nowParts, -weekday);
  const weekEndParts = addCalendarDays(weekStartParts, 7);
  const weekStart = startOfCalendarDay(weekStartParts);
  const weekEnd = startOfCalendarDay(weekEndParts);
  const currentEvents = eventsInRange(events, weekStart, weekEnd);
  const range = document.getElementById('week-range');
  const rangeFormatter = new Intl.DateTimeFormat('en-US', { timeZone: CALENDAR_TIME_ZONE, month: 'short', day: 'numeric' });
  range.textContent = `${rangeFormatter.format(weekStart)}–${rangeFormatter.format(new Date(weekEnd.getTime() - 1))}`;
  list.replaceChildren();

  const grouped = Map.groupBy
    ? Map.groupBy(currentEvents, (event) => dateKey(event.start))
    : currentEvents.reduce((map, event) => map.set(dateKey(event.start), [...(map.get(dateKey(event.start)) || []), event]), new Map());

  grouped.forEach((dayEvents) => {
    const row = document.createElement('li');
    const date = document.createElement('p');
    const eventList = document.createElement('ol');
    row.className = 'week-day';
    date.className = 'week-day-date';
    eventList.className = 'week-day-events';
    const eventDate = dayEvents[0].start;
    date.textContent = new Intl.DateTimeFormat('en-US', { timeZone: CALENDAR_TIME_ZONE, weekday: 'long' }).format(eventDate);
    const smallDate = document.createElement('span');
    smallDate.textContent = new Intl.DateTimeFormat('en-US', { timeZone: CALENDAR_TIME_ZONE, month: 'long', day: 'numeric' }).format(eventDate);
    date.append(smallDate);
    eventList.append(...dayEvents.map(eventMarkup));
    row.append(date, eventList);
    list.append(row);
  });

  document.getElementById('week-empty').hidden = currentEvents.length > 0;
}

let visibleMonth = calendarParts(new Date());

function renderMonth(events) {
  const grid = document.getElementById('full-calendar-days');
  if (!grid) return;
  const year = visibleMonth.year;
  const month = visibleMonth.month;
  const firstWeekday = new Date(Date.UTC(year, month, 1)).getUTCDay();
  const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const monthStart = startOfCalendarDay({ year, month, day: 1 });
  const monthEnd = startOfCalendarDay({ year: month === 11 ? year + 1 : year, month: (month + 1) % 12, day: 1 });
  const monthEvents = eventsInRange(events, monthStart, monthEnd);
  const todayKey = dateKey(new Date());
  document.getElementById('full-calendar-month').textContent = new Date(Date.UTC(year, month, 1))
    .toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long', year: 'numeric' });
  grid.replaceChildren();

  for (let blank = 0; blank < firstWeekday; blank += 1) {
    const cell = document.createElement('li');
    cell.className = 'is-blank';
    cell.setAttribute('aria-hidden', 'true');
    grid.append(cell);
  }

  for (let day = 1; day <= daysInMonth; day += 1) {
    const cell = document.createElement('li');
    const date = document.createElement('span');
    const cellKey = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const dayEvents = monthEvents.filter((event) => dateKey(event.start) === cellKey);
    date.className = 'calendar-date';
    date.textContent = day;
    cell.append(date);
    if (cellKey === todayKey) {
      cell.classList.add('is-today');
      cell.setAttribute('aria-current', 'date');
    }
    if (dayEvents.length) {
      const eventList = document.createElement('ul');
      eventList.className = 'calendar-day-events';
      dayEvents.forEach((event) => {
        const eventItem = document.createElement('li');
        eventItem.className = 'calendar-day-event';
        eventItem.textContent = `${formatEventTime(event)} ${event.title}`;
        eventList.append(eventItem);
      });
      cell.append(eventList);
    }
    grid.append(cell);
  }
  document.getElementById('full-calendar-empty').hidden = monthEvents.length > 0;
}

async function loadCalendarEvents() {
  const statusElements = document.querySelectorAll('.calendar-sync-status');
  try {
    const response = await fetch(calendarConfig.feedUrl || 'calendar.ics', { cache: 'no-store' });
    if (!response.ok) throw new Error(`Calendar request failed with status ${response.status}.`);
    const events = parseIcs(await response.text());
    renderWeek(events);
    renderMonth(events);
    statusElements.forEach((status) => { status.textContent = 'Updated from the public calendar.'; });
    window.broadcastCalendarEvents = events;
  } catch (error) {
    renderWeek([]);
    renderMonth([]);
    statusElements.forEach((status) => { status.textContent = 'Calendar updates are temporarily unavailable.'; });
    console.warn('The public calendar could not be updated.', error);
  }
}

document.getElementById('calendar-previous')?.addEventListener('click', () => {
  visibleMonth = visibleMonth.month === 0
    ? { ...visibleMonth, year: visibleMonth.year - 1, month: 11 }
    : { ...visibleMonth, month: visibleMonth.month - 1 };
  renderMonth(window.broadcastCalendarEvents || []);
});

document.getElementById('calendar-next')?.addEventListener('click', () => {
  visibleMonth = visibleMonth.month === 11
    ? { ...visibleMonth, year: visibleMonth.year + 1, month: 0 }
    : { ...visibleMonth, month: visibleMonth.month + 1 };
  renderMonth(window.broadcastCalendarEvents || []);
});

loadCalendarEvents();
window.setInterval(loadCalendarEvents, Math.max(1, Number(calendarConfig.refreshMinutes || 5)) * 60 * 1000);
