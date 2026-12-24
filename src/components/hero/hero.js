import { FwElement, page } from '../../js/element.js';
import { config } from '../../js/store.js';
import { bem } from '../../js/bem.js';

const b = bem('hero');
const reflected = (on) => (on ? 'true' : null);

customElements.define(
  'fw-hero',
  class extends FwElement {
    setup() {
      this.ids = this.dataset.products.split(' ');
      this.slides = this.$$('.hero__slide');
      this.panels = this.$$('.hero__panel');
      this.thumbs = this.$$('.hero__thumb');
      this.counter = this.$('.hero__counter');

      this.on('click', '[data-step]', (e, el) => this.go(this.active + Number(el.dataset.step)));
      this.on('click', '.hero__thumb', (e, el) => this.go(Number(el.dataset.index)));
      this.on('animationend', '.hero__progress', (e) => e.animationName === 'hero-progress' && this.go(this.active + 1));

      this.arrowKeys(this, (step) => this.go(this.active + step));

      const deepLink = () => this.deepLink();
      addEventListener('hashchange', deepLink, { signal: this.signal });
      addEventListener('route:change', deepLink, { signal: this.signal });
      this.deepLink();

      addEventListener('config:change', (e) => this.reflect(e.detail.id, e.detail.value), { signal: this.signal });
      for (const id of this.ids) if (config.get(id)) this.reflect(id, config.get(id));
    }

    get active() {
      return Number(this.dataset.active) || 0;
    }

    go(n) {
      const len = this.slides.length;
      const i = ((n % len) + len) % len;
      if (i === this.active) return;
      this.dataset.active = String(i);
      this.dataset.tone = this.slides[i].classList.contains('hero__slide--dark') ? 'dark' : 'light';
      this.slides.forEach((el, k) => (el.ariaHidden = reflected(k !== i)));
      this.panels.forEach((el, k) => {
        el.ariaHidden = reflected(k !== i);
        el.inert = k !== i;
      });
      this.thumbs.forEach((el, k) => (el.ariaCurrent = reflected(k === i)));
      this.counter.textContent = `${String(i + 1).padStart(2, '0')} / ${String(this.slides.length).padStart(2, '0')}`;
    }

    deepLink() {
      const i = this.ids.findIndex((id) => location.hash === `#${b.id('slide', id)}`);
      if (i < 0) return;
      this.dataset.paused = '';
      this.go(i);
    }

    async reflect(id, value) {
      const i = this.ids.indexOf(id);
      if (i < 0) return;
      const { catalog } = await page();
      this.panels[i].querySelector('fw-cart-control').dataset.key = catalog.lineKey(value);
    }
  },
);
