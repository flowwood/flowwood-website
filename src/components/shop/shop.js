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
      this.showView();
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
      this.links.forEach((a, i) => (a.ariaCurrent = i === current ? 'location' : null));
      this.followCurrent(this.links[current]);
    }

    restoreView() {
      try {
        const saved = this.$$('.shop__input').find((input) => input.value === localStorage.getItem(VIEW_STORAGE_KEY));
        if (saved) saved.checked = true;
      } catch {}
    }

    showView() {
      const rows = this.$('.shop__input--rows').checked;
      for (const group of this.$$('.collection')) group.classList.toggle('collection--rows', rows);
      for (const card of this.$$('.product-card')) card.classList.toggle('product-card--row', rows);
    }

    switchView(view) {
      try {
        localStorage.setItem(VIEW_STORAGE_KEY, view);
      } catch {}
      this.showView();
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
