import { projects as overview, project as detail, crumbs, coverSizes, PHOTO_SIZES } from '../components/projects/projects.template.js';
import { breadcrumbList } from '../layout.js';

const projectOf = ({ site, item }) => site.projects.find((p) => p.id === item);

export const projects = {
  route: 'projects',
  lcp: ({ site }) => ({ ...site.projects[0].images[0], sizes: coverSizes(0) }),
  render: (ctx) => overview(ctx),
};

export const project = {
  route: 'projects',
  items: ({ site }) => site.projects,
  lcp: (ctx) => ({ ...projectOf(ctx).images[0], sizes: PHOTO_SIZES.hero }),
  meta(ctx) {
    const { site, i18n } = ctx;
    const p = projectOf(ctx);
    return {
      title: i18n.t('projects.metaTitle', { title: i18n.loc(p.title) }),
      description: i18n.t('projects.metaDescription', { summary: i18n.loc(p.summary) }),
      jsonLd: breadcrumbList(site, crumbs(i18n, p)),
    };
  },
  render: (ctx) => detail(ctx, projectOf(ctx)),
};
