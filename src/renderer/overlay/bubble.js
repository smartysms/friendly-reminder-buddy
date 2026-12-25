// The speech bubble: ask view (Yes / Not now / Snooze / close), reply view, and the calm break countdown.
import { icon } from '../common/icons.js';
import { waterText } from '../../shared/water.js';
import { BUTTONS, askKicker, streakText, scheduleText } from '../../shared/copy.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const CIRC = 2 * Math.PI * 34;

/** Today's glasses as a small bar with its words. */
function waterHtml(w) {
  const k = w.goalMl ? Math.min(1, w.ml / w.goalMl) : 0;
  return `${w.goalMl ? `<span class="water-bar"><i style="width:${Math.round(k * 100)}%"></i></span>` : ''}<span>${esc(waterText(w))}</span>`;
}

export class Bubble {
  constructor(parent, { onHover } = {}) {
    this.onHover = onHover || (() => {});
    this.el = document.createElement('div');
    this.el.className = 'bubble';
    this.el.dataset.view = 'ask';
    this.el.innerHTML = `
      <div class="bubble-card">
        <button class="bubble-close" data-action="dismiss" title="Dismiss" aria-label="Dismiss">${icon('x', 16, 2)}</button>
        <div class="bubble-view view-ask">
          <div class="bubble-head">
            <div class="bubble-icon" data-slot="icon"></div>
            <div>
              <div class="bubble-kicker" data-slot="kicker"></div>
              <h1 class="bubble-title" data-slot="title"></h1>
            </div>
          </div>
          <p class="bubble-text" data-slot="text"></p>
          <div class="water-row" data-slot="water"></div>
          <div class="bubble-actions">
            <button class="btn btn-primary" data-action="yes">${icon('check', 18, 2.2)}<span>${esc(BUTTONS.yes)}</span><kbd data-key="yes"></kbd></button>
            <button class="btn btn-quiet" data-action="no"><span>${esc(BUTTONS.no)}</span><kbd data-key="no"></kbd></button>
            <button class="btn btn-quiet btn-snooze" data-action="snooze-menu" aria-haspopup="true">${icon('clock', 16, 1.9)}<span data-slot="snooze"></span><span class="caret">${icon('chevronDown', 13, 2.2)}</span><kbd data-key="snooze"></kbd></button>
            <div class="snooze-menu" data-slot="menu">
              <button data-action="snooze" data-min="5">5 min</button>
              <button data-action="snooze" data-min="10">10 min</button>
              <button data-action="snooze" data-min="15">15 min</button>
            </div>
          </div>
        </div>
        <div class="bubble-view view-reply">
          <div class="bubble-head">
            <div class="bubble-icon" data-slot="reply-icon"></div>
            <div>
              <p class="reply-line" data-slot="reply-line"></p>
              <p class="reply-follow" data-slot="reply-follow"></p>
            </div>
          </div>
          <div class="chips" data-slot="chips"></div>
        </div>
        <div class="bubble-view view-break">
          <div class="break-row">
            <div class="ring">
              <svg viewBox="0 0 78 78"><circle class="track" cx="39" cy="39" r="34" fill="none" stroke-width="6"/><circle class="bar" data-slot="bar" cx="39" cy="39" r="34" fill="none" stroke-width="6" stroke-linecap="round" stroke-dasharray="${CIRC.toFixed(2)}" stroke-dashoffset="0"/></svg>
              <div class="ring-num" data-slot="num"></div>
            </div>
            <div>
              <p class="break-title" data-slot="break-title"></p>
              <p class="break-text" data-slot="break-text"></p>
              <button class="btn btn-ghost break-skip" data-action="skip-break">Skip</button>
            </div>
          </div>
        </div>
        <div class="bubble-view view-card">
          <div class="bubble-head">
            <div class="bubble-icon good" data-slot="card-icon"></div>
            <h2 class="bubble-title" data-slot="card-title"></h2>
          </div>
          <ul class="card-lines" data-slot="card-lines"></ul>
          <div class="bubble-actions">
            <button class="btn btn-primary" data-action="done">${icon('check', 18, 2.2)}<span>Got it</span></button>
            <button class="btn btn-quiet card-follow" data-action="follow-up"><span data-slot="card-follow"></span></button>
          </div>
        </div>
        <div class="bubble-view view-prayer">
          <div class="bubble-head">
            <div class="bubble-icon calm" data-slot="prayer-icon"></div>
            <div>
              <h1 class="bubble-title" data-slot="prayer-title"></h1>
              <p class="prayer-sub" data-slot="prayer-sub"></p>
            </div>
          </div>
          <figure class="hadith" data-slot="hadith" tabindex="0">
            <blockquote>
              <p class="hadith-ar" dir="rtl" lang="ar" data-slot="hadith-ar"></p>
              <p class="hadith-label">English translation</p>
              <p class="hadith-en" lang="en" data-slot="hadith-en"></p>
            </blockquote>
          </figure>
          <p class="hadith-ref" data-slot="hadith-ref"></p>
          <div class="bubble-actions prayer-actions">
            <button class="btn btn-quiet" data-action="yes"><span>Going to pray</span><kbd data-pkey="yes"></kbd></button>
            <button class="btn btn-quiet" data-action="already"><span>Already prayed</span></button>
            <button class="btn btn-quiet" data-action="snooze" data-min="15"><span>Remind me later</span><kbd data-pkey="snooze"></kbd></button>
            <button class="btn btn-quiet" data-action="no"><span>Not now</span><kbd data-pkey="no"></kbd></button>
          </div>
        </div>
      </div>
      <div class="bubble-tail"></div>`;
    parent.appendChild(this.el);
    this.slots = {};
    for (const n of this.el.querySelectorAll('[data-slot]')) this.slots[n.dataset.slot] = n;
    this.resolver = null;
    this.breakSkip = null;
    this.open = false;
    this.snoozeMin = 10;

    this.el.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-action]');
      if (!btn) { this.slots.menu.classList.remove('is-open'); return; }
      const action = btn.dataset.action;
      if (action === 'snooze-menu') { this.slots.menu.classList.toggle('is-open'); return; }
      if (action === 'skip-break') { if (this.breakSkip) this.breakSkip(); return; }
      this.slots.menu.classList.remove('is-open');
      this.choose(action, action === 'snooze' ? { snoozeMin: Number(btn.dataset.min) } : {});
    });
    this.el.addEventListener('mouseenter', () => this.onHover(true));
    this.el.addEventListener('mouseleave', () => this.onHover(false));
  }

  setTheme(theme) { this.el.dataset.theme = theme; }

  /** Places the bubble beside the head. `side` is where the character stands. */
  place({ headX, headY, headHalfW, side, stageW, stageH }) {
    const w = this.el.offsetWidth || 368;
    const h = this.el.offsetHeight || 200;
    this.el.dataset.side = side === 'left' ? 'left' : 'right';
    let x = side === 'left' ? headX + headHalfW + 26 : headX - headHalfW - 26 - w;
    x = Math.max(12, Math.min(stageW - w - 12, x));
    let y = headY + 30 - h;
    y = Math.max(12, Math.min(stageH - h - 12, y));
    this.el.style.left = `${Math.round(x)}px`;
    this.el.style.top = `${Math.round(y)}px`;
    this.el.style.setProperty('--origin-x', side === 'left' ? '0%' : '100%');
  }

  ask({ reminder, level, snoozeMin, stay = false, hotkeys = null, kicker = '', water = null }) {
    this.snoozeMin = snoozeMin;
    this.stay = !!stay;
    this.el.dataset.view = 'ask';
    this.el.classList.toggle('is-stay', this.stay);
    for (const k of ['yes', 'no', 'snooze']) {
      const hint = this.el.querySelector(`[data-key="${k}"]`);
      if (hint) hint.textContent = hotkeys && hotkeys[k] ? hotkeys[k] : '';
    }
    this.slots.icon.innerHTML = icon(reminder.icon, 25, 1.8);
    this.slots.kicker.textContent = kicker || askKicker(level) || scheduleText(reminder);
    this.slots.title.textContent = reminder.title;
    this.slots.text.textContent = reminder.message || '';
    this.slots.water.innerHTML = water ? waterHtml(water) : '';
    this.slots.snooze.textContent = BUTTONS.snooze;
    this.slots.menu.classList.remove('is-open');
    this.el.classList.remove('is-closing', 'is-shaking', 'is-shaking-hard');
    this.show();
    return new Promise((resolve) => { this.resolver = resolve; });
  }

  choose(action, extra = {}) {
    if (!this.resolver) return;
    // at the top anger level only Yes and No exist; anything else comes from the app itself
    if (this.stay && this.el.dataset.view === 'ask' && (action === 'snooze' || action === 'dismiss') && !extra.force) return;
    const r = this.resolver;
    this.resolver = null;
    r({ kind: action, ...extra });
  }

  /** A few lines to read after a Yes. Resolves with { kind: 'done' | 'follow-up' }. */
  card({ title, lines, icon: name, followUp = '' }) {
    this.stay = false;
    this.el.classList.remove('is-stay');
    this.el.dataset.view = 'card';
    this.slots['card-icon'].innerHTML = icon(name, 24, 1.9);
    this.slots['card-title'].textContent = title;
    this.slots['card-lines'].innerHTML = lines.map((l) => `<li>${esc(l)}</li>`).join('');
    this.slots['card-follow'].textContent = followUp;
    this.slots['card-follow'].parentNode.hidden = !followUp;
    if (!this.open) this.show();
    return new Promise((resolve) => { this.resolver = resolve; });
  }

  /** The prayer card. The hadith is a quotation: always the whole text, with its reference, exactly as stored. */
  prayer({ title, sub, hadith, hotkeys = null }) {
    this.stay = false;
    this.el.classList.remove('is-stay', 'is-closing', 'is-shaking', 'is-shaking-hard');
    this.el.dataset.view = 'prayer';
    this.slots['prayer-icon'].innerHTML = icon('clock', 24, 1.8);
    this.slots['prayer-title'].textContent = title;
    this.slots['prayer-sub'].textContent = sub || '';
    this.slots.hadith.hidden = this.slots['hadith-ref'].hidden = !hadith;
    this.slots['hadith-ar'].textContent = hadith ? hadith.arabic : '';
    this.slots['hadith-en'].textContent = hadith ? hadith.english : '';
    this.slots['hadith-ref'].textContent = hadith ? `${hadith.reference}. ${hadith.credit}` : '';
    this.slots.hadith.scrollTop = 0;
    for (const el of this.el.querySelectorAll('[data-pkey]')) el.textContent = (hotkeys && hotkeys[el.dataset.pkey]) || '';
    this.show();
    return new Promise((resolve) => { this.resolver = resolve; });
  }

  /** Changes the words of a running countdown; false when they are already there. */
  breakStep({ name, text }) {
    if (this.slots['break-title'].textContent === name && this.slots['break-text'].textContent === text) return false;
    this.slots['break-title'].textContent = name;
    this.slots['break-text'].textContent = text;
    return true;
  }

  /** Resolves a pending question from outside (no answer in time, visit cancelled). */
  settle(kind) { this.choose(kind, { force: true }); }

  /** Paints one of the views practically invisibly, so that its real appearance costs no frame. warm(null) ends it. */
  warm(view) {
    if (this.open) return;
    this.el.classList.toggle('is-warm', !!view);
    this.el.dataset.view = view || 'ask';
  }

  show() {
    this.open = true;
    void this.el.offsetWidth;
    this.el.classList.remove('is-closing');
    this.el.classList.add('is-open');
  }

  hide() {
    if (!this.open) return;
    this.open = false;
    this.slots.menu.classList.remove('is-open');
    this.el.classList.add('is-closing');
    this.el.classList.remove('is-open');
    this.onHover(false);
  }

  shake(hard = false) {
    const cls = hard ? 'is-shaking-hard' : 'is-shaking';
    this.el.classList.remove('is-shaking', 'is-shaking-hard');
    void this.el.offsetWidth;
    this.el.classList.add(cls);
  }

  reply({ tone = 'good', line, follow = '', points = 0, pointsFrom = 0, streak = 0, streakGrew = false, onTick, level = 0, badge = '', water = null }) {
    this.el.dataset.view = 'reply';
    const ic = { good: 'check', grump: 'bolt', calm: 'clock', neutral: 'smile', sad: 'moon' }[tone] || 'smile';
    this.slots['reply-icon'].className = `bubble-icon ${tone === 'good' ? 'good' : tone === 'grump' ? 'grump' : 'calm'}`;
    this.slots['reply-icon'].innerHTML = icon(ic, 24, 2);
    this.slots['reply-line'].textContent = line;
    this.slots['reply-follow'].textContent = follow;
    const chips = [];
    if (points > 0) chips.push(`<span class="chip points">${icon('sparkle', 15, 1.9)}<span data-roll>+0</span></span>`);
    if (streak > 0) chips.push(`<span class="chip streak">${icon('flame', 15, 1.9)}<span>${esc(streakText(streak))}${streakGrew && streak > 1 ? '' : ''}</span></span>`);
    if (water) chips.push(`<span class="chip water">${icon('water', 15, 1.9)}<span>${esc(waterText(water))}</span></span>`);
    if (badge) chips.push(`<span class="chip badge">${icon('sparkle', 15, 1.9)}<span>${esc(badge)}</span></span>`);
    if (level > 0) {
      const dots = [1, 2, 3, 4, 5, 6].map((n) => `<i class="${n <= level ? 'on' : ''}"></i>`).join('');
      chips.push(`<span class="chip meter" data-level="${level}" title="Anger level ${level} of 6"><span class="dots">${dots}</span><span>Level ${level}</span></span>`);
    }
    this.slots.chips.innerHTML = chips.join('');
    const roll = this.slots.chips.querySelector('[data-roll]');
    if (roll) {
      const start = performance.now(); const dur = 700;
      let last = -1;
      const step = (now) => {
        const k = Math.min(1, (now - start) / dur);
        const v = Math.round(points * (1 - (1 - k) ** 3));
        if (v !== last) { last = v; roll.textContent = `+${v}`; if (onTick && v > 0) onTick(); }
        if (k < 1 && this.el.dataset.view === 'reply') requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    }
    if (!this.open) this.show();
  }

  /** Calm countdown. Resolves with true when it ran to the end, false when skipped. */
  breakCountdown({ seconds, title, text, onSecond, clock }) {
    this.el.dataset.view = 'break';
    this.slots['break-title'].textContent = title;
    this.slots['break-text'].textContent = text;
    this.slots.num.textContent = String(seconds);
    this.slots.bar.style.strokeDashoffset = '0';
    if (!this.open) this.show();
    return new Promise((resolve) => {
      let left = seconds; let acc = 0; let done = false;
      const finish = (completed) => { if (done) return; done = true; this.breakSkip = null; stop(); resolve(completed); };
      this.breakSkip = () => finish(false);
      const stop = clock((dt) => {
        acc += dt;
        const frac = Math.min(1, (seconds - left + Math.min(acc, 1)) / seconds);
        this.slots.bar.style.strokeDashoffset = String((CIRC * frac).toFixed(2));
        if (acc >= 1) {
          acc -= 1; left -= 1;
          this.slots.num.textContent = String(Math.max(0, left));
          if (onSecond) onSecond(left);
          if (left <= 0) finish(true);
        }
      });
      this.cancelBreak = () => finish(false);
    });
  }

  rect() { return this.open ? this.el.getBoundingClientRect() : null; }
}
