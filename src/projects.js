/**
 * Edit this file to add or update portfolio projects.
 *
 * categories: any of "ai", "systems", "products", "education"
 * links: "demo" | "devpost" | "github"
 */
export const projects = [
  {
    slug: 'summis',
    summary: 'college admissions platform',
    lang: 'typescript',
    categories: ['ai', 'products', 'education'],
    title: 'Summis',
    description:
      'AI college admissions platform with customized strategy reports, roadmap tasks, and Firecrawl-scraped opportunity recommendations grounded in pgvector retrieval.',
    tags: ['Next.js', 'TypeScript', 'Aurora PostgreSQL', 'pgvector', 'Firecrawl'],
    links: [{ type: 'demo', href: 'https://trysummis.com', label: 'Demo' }],
  },
  {
    slug: 'studysaver',
    summary: 'student budgeting copilot',
    lang: 'typescript',
    categories: ['ai', 'products', 'education'],
    title: 'StudySaver',
    description:
      'AI budgeting copilot for college and high school students. Claude gives campus-aware financial advice, Browserbase scrapes university-specific data, and tools cover aid negotiation, syllabus cost scanning, meal-plan burn-down, voice expense logging, and impulse-buy checks.',
    tags: ['Next.js', 'TypeScript', 'Claude', 'Browserbase', 'Deepgram', 'Tailwind CSS'],
    links: [
      { type: 'demo', href: 'https://study-saver.vercel.app/', label: 'Demo' },
      { type: 'devpost', href: 'https://devpost.com/software/studysaver', label: 'Devpost' },
      { type: 'github', href: 'https://github.com/cadelew/StudySaver', label: 'GitHub' },
    ],
  },
  {
    slug: 'tendly',
    summary: 'voice caregiver agent',
    lang: 'typescript',
    categories: ['ai', 'products'],
    title: 'Tendly',
    description:
      'AI caregiver assistant with voice agents, Claude triage, Redis-backed long-term memory, and caregiver alerts. 1st place, Simular track at the 2026 UC Berkeley AI Hackathon.',
    tags: ['Next.js', 'FastAPI', 'Claude', 'Redis', 'Deepgram', 'Simulang'],
    links: [{ type: 'devpost', href: 'https://devpost.com/software/tendly-smolpq', label: 'Devpost' }],
  },
  {
    slug: 'market-making',
    summary: 'avellaneda-stoikov quoting engine',
    lang: 'c++',
    categories: ['systems'],
    title: 'Crypto Market Making Engine',
    description:
      'C++20 Avellaneda–Stoikov quoting engine with EWMA volatility, micro-price fair value, and lock-free DB writes on live Binance WebSocket data.',
    tags: ['C++20', 'libwebsockets', 'FastAPI', 'Python'],
    links: [
      {
        type: 'github',
        href: 'https://github.com/cadelew/Crypto-Market-Making-Engine',
        label: 'GitHub',
      },
    ],
  },
  {
    slug: 'cs-sjdls',
    summary: 'computer science learning platform',
    lang: 'javascript',
    categories: ['ai', 'products', 'education'],
    title: 'CS @ SJDLS',
    description:
      'Computer-science learning platform with adaptive quizzes, rubric checklists, progress persistence, and generated practice questions for 100 active users.',
    tags: ['React', 'Express', 'MongoDB', 'Firebase', 'Node.js'],
    links: [{ type: 'github', href: 'https://github.com/cadelew/cs-at-sjdls', label: 'GitHub' }],
  },
];

function renderLinks(links, title) {
  if (!links.length) return '';

  const items = links
    .map((link) => {
      const external = link.href.startsWith('http');
      const attrs = external ? ' target="_blank" rel="noreferrer"' : '';
      return `<a href="${link.href}"${attrs} aria-label="${title} ${link.label}">${link.label.toLowerCase()}</a>`;
    })
    .join('<span aria-hidden="true"> · </span>');

  return `<p class="row-links">${items}</p>`;
}

export function renderProjects(container) {
  if (!(container instanceof HTMLElement)) return;

  container.innerHTML = projects
    .map((project) => {
      const tags = project.tags.map((tag) => `<li>${tag}</li>`).join('');
      const links = renderLinks(project.links ?? [], project.title);

      const whenLabel = project.when ?? project.lang;
      const when = whenLabel ? `<span class="row-when">${whenLabel}</span>` : '';
      const bullets =
        Array.isArray(project.bullets) && project.bullets.length
          ? `<ul>${project.bullets.map((line) => `<li>${line}</li>`).join('')}</ul>`
          : `<p>${project.description}</p>`;

      return `<details class="row">
        <summary>
          ${when}
          <span class="row-name">${project.slug}</span>
          <span class="row-summary">${project.summary}</span>
          <span class="row-meta">[+]</span>
        </summary>
        <div class="row-body">
          ${bullets}
          <ul class="tags">${tags}</ul>
          ${links}
        </div>
      </details>`;
    })
    .join('');
}

/** Sync [+] / [-] markers on expandable rows (runs after dynamic rows are mounted). */
export function bindRowMarkers(root = document) {
  const scope = root instanceof HTMLElement ? root : document;

  scope.querySelectorAll('details.row').forEach((row) => {
    if (!(row instanceof HTMLDetailsElement) || row.dataset.markerBound === '1') return;

    const marker = row.querySelector('.row-meta');
    if (!(marker instanceof HTMLElement)) return;

    const kind = marker.textContent.trim();
    if (kind === '[post]') return;

    row.dataset.markerBound = '1';
    if (kind !== '[+]' && kind !== '[-]') marker.textContent = '[+]';

    const sync = () => {
      marker.textContent = row.open ? '[-]' : '[+]';
    };
    row.addEventListener('toggle', sync);
    sync();
  });
}

export function initProjects() {
  const container = document.querySelector('[data-project-grid]');
  if (!(container instanceof HTMLElement)) return;
  renderProjects(container);
  bindRowMarkers(container);
}
