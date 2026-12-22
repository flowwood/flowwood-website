import { projects as overview, project as detail } from '../components/projects/projects.template.js';

const projectOf = ({ site, item }) => site.projects.find((p) => p.id === item);

export const projects = {
  route: 'projects',
  lcp: ({ site }) => site.projects[0].images[0],
  render: (ctx) => overview(ctx),
};

export const project = {
  route: 'projects',
  items: ({ site }) => site.projects,
  lcp: (ctx) => projectOf(ctx).images[0],
  meta(ctx) {
    const { site, i18n } = ctx;
    const p = projectOf(ctx);
    return { title: `${i18n.loc(p.title)} · ${i18n.t('menuBar.projects')} · ${site.name}`, description: i18n.loc(p.summary) };
  },
  render: (ctx) => detail(ctx, projectOf(ctx)),
};
