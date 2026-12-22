import { FwElement } from '../../js/element.js';

const READING_LINE = 0.4;
const VIEW_STORAGE_KEY = 'fw:shop-view';

customElements.define(
  'fw-shop',
  class extends FwElement {
    setup() {
      this.links = this.$$('.shop__link');
      this.groups = this.links.map((a) => this.$(a.hash));
      this.restoreView();
      this.on('change', '.shop__input', (e, input) => this.switchView(input.value));
      this.on('scroll', null, () => this.schedule(), window);
      this.on('resize', null, () => this.schedule(), window);
      this.track();
    }

    schedule() {
      if (this.frame) return;
      this.frame = requestAnimationFrame(() => {
        this.frame = 0;
        this.track();
      });
    }

    track() {
      const line = innerHeight * READING_LINE;
      const current = Math.max(0, this.groups.findLastIndex((g) => g.getBoundingClientRect().top < line));
      this.links.forEach((a, i) => {
        if (i === current) a.setAttribute('aria-current', 'location');
        else a.removeAttribute('aria-current');
      });
      this.followCurrent(this.links[current]);
    }

    restoreView() {
      try {
        const saved = this.$$('.shop__input').find((input) => input.value === localStorage.getItem(VIEW_STORAGE_KEY));
        if (saved) saved.checked = true;
      } catch {}
    }

    switchView(view) {
      try {
        localStorage.setItem(VIEW_STORAGE_KEY, view);
      } catch {}
      scrollTo(0, 0);
      this.schedule();
    }

    followCurrent(link) {
      if (link === this.revealed) return;
      this.revealed = link;
      const list = link.closest('.shop__list');
      if (list.scrollWidth > list.clientWidth) list.scrollTo({ left: link.parentElement.offsetLeft - list.offsetLeft, behavior: 'smooth' });
    }
  },
);
