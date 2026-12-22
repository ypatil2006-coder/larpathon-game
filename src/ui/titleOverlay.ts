import type { PlayerProfile } from '../core/profile.ts';
import type { VehicleMode } from '../core/storage.ts';

export interface TitleCallbacks {
  onSelectMode(mode: VehicleMode): void;
  onChangeName(name: string): void;
  onToggleFreeplay(freeplay: boolean): void;
  onStart(mode: VehicleMode): void;
}

const ICONS: Record<VehicleMode, string> = {
  biplane: `<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true">
    <path d="M21 7.5l-2.1 2.1-3.3-.9-2.9 2.9 1.6 5.6-1.6 1.6-3.1-4.1-2.5 2.5.4 2.1-1.3 1.3-1.9-2.9-2.9-1.9 1.3-1.3 2.1.4 2.5-2.5-4.1-3.1 1.6-1.6 5.6 1.6 2.9-2.9-.9-3.3L16.5 3l1.7 3.2 2.8 1.3z"/>
  </svg>`,
  carpet: `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
    <rect x="3.5" y="6.5" width="17" height="11" rx="1.6"/>
    <rect x="6.5" y="9" width="11" height="6" rx="0.6"/>
    <path d="M12 10.4l2 1.6-2 1.6-2-1.6 2-1.6z" fill="currentColor" stroke="none"/>
    <path d="M3.5 6.5L1.8 5.2M20.5 6.5l1.7-1.3M3.5 17.5l-1.7 1.3M20.5 17.5l1.7 1.3"/>
  </svg>`,
  boat: `<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true">
    <path d="M11 4h2v5h3.5l1.5 5H6l1.5-5H11V4zM3.5 15.5h17l-2.2 3.8a2 2 0 0 1-1.7 1H7.4a2 2 0 0 1-1.7-1l-2.2-3.8z"/>
  </svg>`,
};

const PENCIL_ICON = `<svg viewBox="0 0 20 20" width="13" height="13" fill="currentColor" aria-hidden="true">
  <path d="M14.7 2.3a1 1 0 0 1 1.4 0l1.6 1.6a1 1 0 0 1 0 1.4l-9.9 9.9-4.1.8.8-4.1 10.2-9.6z"/>
</svg>`;

const CROWN_ICON = `<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true">
  <path d="M3 18l1.6-10 4.6 4 2.8-6 2.8 6 4.6-4L21 18H3zm0 2h18v2H3v-2z"/>
</svg>`;

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function populateStarfield(container: HTMLElement | null, count = 240): void {
  if (!container) return;
  const frag = document.createDocumentFragment();
  for (let i = 0; i < count; i++) {
    const s = document.createElement('span');
    const r = Math.random();
    const isFlare = r > 0.935;
    const isStreak = r > 0.91 && r <= 0.935;
    s.className = isFlare ? 'star-dot star-flare' : isStreak ? 'star-streak' : 'star-dot';
    const x = Math.random() * 100;
    const y = Math.random() * 100;
    const delay = (Math.random() * 5.5).toFixed(2);
    const dur = (2.2 + Math.random() * 4.4).toFixed(2);
    s.style.left = `${x.toFixed(2)}%`;
    s.style.top = `${y.toFixed(2)}%`;
    s.style.animationDelay = `${delay}s`;
    s.style.animationDuration = `${dur}s`;
    if (isFlare) {
      const sz = (5 + Math.random() * 5).toFixed(1);
      s.style.width = `${sz}px`;
      s.style.height = `${sz}px`;
    } else if (isStreak) {
      const len = (24 + Math.random() * 42).toFixed(0);
      s.style.width = `${len}px`;
      s.style.transform = `rotate(${(-28 + Math.random() * 56).toFixed(0)}deg)`;
    } else {
      const size = r > 0.78 ? 2.1 + Math.random() * 1.1 : 0.9 + Math.random() * 1.1;
      s.style.width = `${size.toFixed(1)}px`;
      s.style.height = `${size.toFixed(1)}px`;
      s.style.opacity = (0.3 + Math.random() * 0.7).toFixed(2);
      if (Math.random() < 0.25) {
        s.style.background = '#d8e8ff';
      } else if (Math.random() < 0.14) {
        s.style.background = '#f7d8ff';
      }
    }
    frag.appendChild(s);
  }
  container.appendChild(frag);
}

export function createTitleOverlay(root: HTMLElement, profile: PlayerProfile, callbacks: TitleCallbacks) {
  let current = { ...profile, levels: { ...profile.levels }, recentEntries: [...profile.recentEntries] };

  const renderSlots = () => {
    const modes: Array<{ id: VehicleMode; label: string }> = [
      { id: 'biplane', label: 'Biplane' },
      { id: 'carpet', label: 'Carpet' },
      { id: 'boat', label: 'Boat' },
    ];
    return modes
      .map((m) => {
        const active = current.selectedMode === m.id;
        return `
          <button
            type="button"
            class="vehicle-slot ${active ? 'is-active' : ''}"
            data-mode="${m.id}"
            aria-pressed="${active}"
          >
            <span class="slot-icon">${ICONS[m.id]}</span>
            <span class="slot-name">${m.label}</span>
            <span class="slot-lvl">Level ${current.levels[m.id]}</span>
          </button>
        `;
      })
      .join('');
  };

  const renderLog = () =>
    current.recentEntries
      .slice(0, 5)
      .map((line, idx) => `<div class="log-row log-fade-${idx}">${escapeHtml(line)}</div>`)
      .join('');

  root.innerHTML = `
    <div class="title-shell">
      <div class="title-center">
        <div class="title-kicker">A Cosy Exploration Game</div>
        <h1 class="title-logo">Clear Sky</h1>

        <div class="title-greeting">
          <span>Hello,</span>
          <button type="button" class="name-trigger" id="btn-edit-name" title="Click to edit your name">
            <span id="player-name-label">${escapeHtml(current.name)}</span>
          </button>
          <input
            type="text"
            class="name-input is-hidden"
            id="player-name-input"
            maxlength="24"
            value="${escapeHtml(current.name)}"
            aria-label="Player name"
          />
          <button type="button" class="pencil-btn" id="btn-pencil" aria-label="Edit name">${PENCIL_ICON}</button>
        </div>

        <div class="selector-dock" role="group" aria-label="Choose starting vehicle">
          <div class="selector-slots" id="selector-slots">
            ${renderSlots()}
          </div>
          <button type="button" class="go-btn" id="btn-go">GO!</button>
        </div>

        <label class="freeplay-row">
          <input type="checkbox" id="chk-freeplay" ${current.freeplay ? 'checked' : ''} />
          <span class="freeplay-box" aria-hidden="true"></span>
          <span>Freeplay mode — Calm drift with no timer on this run.</span>
        </label>

        <div class="log-divider" aria-hidden="true">
          <span class="divider-line"></span>
          <span class="divider-crown">${CROWN_ICON}</span>
          <span class="divider-line"></span>
        </div>

        <div class="log-list" id="title-log-list">
          ${renderLog()}
        </div>
      </div>

      <footer class="title-footer">
        Built for Larpathon &nbsp;·&nbsp; Local Progress Saved in Browser &nbsp;·&nbsp; Blender + Three.js
      </footer>
    </div>
  `;

  const slotsEl = root.querySelector<HTMLElement>('#selector-slots')!;
  const goBtn = root.querySelector<HTMLButtonElement>('#btn-go')!;
  const freeplayChk = root.querySelector<HTMLInputElement>('#chk-freeplay')!;
  const nameLabel = root.querySelector<HTMLElement>('#player-name-label')!;
  const editTrigger = root.querySelector<HTMLButtonElement>('#btn-edit-name')!;
  const pencilBtn = root.querySelector<HTMLButtonElement>('#btn-pencil')!;
  const nameInput = root.querySelector<HTMLInputElement>('#player-name-input')!;

  const bindSlotClicks = () => {
    for (const btn of slotsEl.querySelectorAll<HTMLButtonElement>('.vehicle-slot')) {
      btn.addEventListener('click', () => {
        const mode = btn.dataset.mode as VehicleMode;
        current.selectedMode = mode;
        slotsEl.innerHTML = renderSlots();
        bindSlotClicks();
        callbacks.onSelectMode(mode);
      });
    }
  };
  bindSlotClicks();

  const startEditing = () => {
    editTrigger.classList.add('is-hidden');
    pencilBtn.classList.add('is-hidden');
    nameInput.classList.remove('is-hidden');
    nameInput.value = current.name;
    nameInput.focus();
    nameInput.select();
  };

  const commitName = () => {
    const cleaned = nameInput.value.trim().slice(0, 24);
    if (cleaned.length > 0 && cleaned !== current.name) {
      current.name = cleaned;
      nameLabel.textContent = cleaned;
      callbacks.onChangeName(cleaned);
    }
    nameInput.classList.add('is-hidden');
    editTrigger.classList.remove('is-hidden');
    pencilBtn.classList.remove('is-hidden');
  };

  editTrigger.addEventListener('click', startEditing);
  pencilBtn.addEventListener('click', startEditing);
  nameInput.addEventListener('blur', commitName);
  nameInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      commitName();
    } else if (e.key === 'Escape') {
      nameInput.value = current.name;
      commitName();
    }
  });

  freeplayChk.addEventListener('change', () => {
    current.freeplay = freeplayChk.checked;
    callbacks.onToggleFreeplay(current.freeplay);
  });

  goBtn.addEventListener('click', () => {
    callbacks.onStart(current.selectedMode);
  });

  const logListEl = root.querySelector<HTMLElement>('#title-log-list')!;

  return {
    setVisible(visible: boolean) {
      root.classList.toggle('is-hidden', !visible);
    },
    isVisible() {
      return !root.classList.contains('is-hidden');
    },
    syncProfile(next: PlayerProfile) {
      current = { ...next, levels: { ...next.levels }, recentEntries: [...next.recentEntries] };
      slotsEl.innerHTML = renderSlots();
      bindSlotClicks();
      logListEl.innerHTML = renderLog();
      nameLabel.textContent = current.name;
      freeplayChk.checked = current.freeplay;
    },
  };
}
