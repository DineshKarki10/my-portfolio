/**
 * Generates the downloadable resume PDF.
 *
 * The site and the downloadable PDF use different layouts on purpose: the
 * site keeps its dark, card-based resume, while the PDF is a classic,
 * single-column A4 document (centered header, ruled uppercase section
 * headings, two-column skills) built from the same `src/data/resume.json`.
 * The summary comes straight from that file so the site and PDF always match;
 * the PDF's education entries show only degree, institution, location and GPA.
 *
 * Run this whenever `src/data/resume.json` changes, or before deploying:
 *
 *   npm run resume:pdf
 *
 * Requires a local Chrome/Chromium/Edge install. No npm dependencies are
 * added; the browser is driven through its command line interface.
 */
import { spawn, spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = resolve(process.cwd());
const OUT = join(ROOT, 'public', 'dinesh-karki-resume.pdf');
const RESUME_JSON = join(ROOT, 'src', 'data', 'resume.json');

/* -------------------------------------------------------------------------- */
/* Formatting helpers                                                          */
/* -------------------------------------------------------------------------- */

const NAMED_ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escapeHtml = (value = '') => String(value).replace(/[&<>"']/g, (ch) => NAMED_ENTITIES[ch]);

/** Match the sample's sentence punctuation on bullet lines. */
const asSentence = (value) => {
  const text = String(value).trim();
  if (!text) return '';
  return /[.!?]$/.test(text) ? text : `${text}.`;
};

/** "2026-December" prints as "December 2026"; plain years stay as-is. */
const formatDate = (value) => {
  const text = String(value).trim();
  const match = text.match(/^(\d{4})-([A-Za-z]+)$/);
  return match ? `${match[2]} ${match[1]}` : text;
};

const formatPeriod = (start, end) => `${formatDate(start)} \u2013 ${formatDate(end)}`;

const telHref = (phone) => `tel:${String(phone).replace(/[^\d+]/g, '')}`;

/* -------------------------------------------------------------------------- */
/* PDF template                                                                */
/* -------------------------------------------------------------------------- */

const STYLES = `
  @page {
    size: A4;
    margin: 0;
  }

  * {
    box-sizing: border-box;
  }

  html,
  body {
    margin: 0;
    padding: 0;
    background: #ffffff;
  }

  body {
    font-family: Arial, Helvetica, sans-serif;
    font-size: 9.5pt;
    line-height: 13pt;
    color: #222222;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }

  a {
    color: inherit;
    text-decoration: none;
  }

  .page {
    width: 210mm;
    padding: 45.9pt 51.35pt 24pt;
  }

  /* Header ---------------------------------------------------------------- */

  .header {
    text-align: center;
  }

  .name {
    margin: 0;
    font-size: 24pt;
    line-height: 26pt;
    font-weight: 700;
    color: #1f3a5f;
    text-transform: uppercase;
  }

  .headline {
    margin: 1.7pt 0 0;
    font-size: 10.5pt;
    line-height: 13pt;
    font-weight: 700;
    color: #222222;
    text-transform: uppercase;
  }

  .contact {
    margin: 3.5pt 0 0;
    font-size: 9pt;
    line-height: 12pt;
    color: #555555;
  }

  /* Sections -------------------------------------------------------------- */

  .section {
    margin-top: 8pt;
  }

  .header + .section {
    margin-top: 8.7pt;
  }

  .section-title {
    margin: 0 0 3.6pt;
    padding-bottom: 1.9pt;
    border-bottom: 0.8pt solid #1f3a5f;
    font-size: 10.5pt;
    line-height: 12pt;
    font-weight: 700;
    color: #1f3a5f;
    text-transform: uppercase;
  }

  .summary {
    margin: 0;
  }

  /* Skills ---------------------------------------------------------------- */

  .skills {
    margin: 0;
  }

  .skill-row {
    display: grid;
    grid-template-columns: 102pt 1fr;
  }

  .skill-row dt,
  .skill-row dd {
    margin: 0;
    line-height: 15pt;
  }

  .skill-row dt {
    font-weight: 700;
  }

  /* Entries (projects, experience, education) ----------------------------- */

  .entry + .entry {
    margin-top: 5pt;
  }

  .section-projects {
    padding-bottom: 4.5pt;
  }

  .section-education .entry + .entry {
    margin-top: 4pt;
  }

  .entry-head {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 12pt;
  }

  .entry-title {
    margin: 0;
    font-size: 10pt;
    line-height: 13pt;
    font-weight: 700;
  }

  .entry-meta {
    flex-shrink: 0;
    font-size: 9pt;
    line-height: 13pt;
    color: #555555;
    white-space: nowrap;
  }

  .entry-sub {
    margin: 0;
    font-size: 9pt;
    font-style: italic;
    line-height: 13pt;
    color: #555555;
  }

  .bullets {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .bullets li {
    display: grid;
    grid-template-columns: 12pt 1fr;
    margin: 0;
    line-height: 13.4pt;
  }

  .bullets li + li {
    margin-top: 1pt;
  }

  .bullet {
    padding-left: 2pt;
  }

  /* References ------------------------------------------------------------ */

  .reference + .reference {
    margin-top: 5pt;
  }

  .reference-name {
    margin: 0;
    font-size: 10pt;
    line-height: 13pt;
    font-weight: 700;
  }

  .reference-line {
    margin: 0;
    line-height: 13pt;
  }
`;

/** Bullets are real grid children (not ::before) so copied text keeps them inline. */
const bulletItem = (text) => `<li><span class="bullet">\u2022</span><span>${escapeHtml(text)}</span></li>`;

function buildResumeHtml(resume) {
  const { basics, education, experience, projects, references, skills } = resume;

  const contactItems = [
    basics.location ? `<span>${escapeHtml(basics.location)}</span>` : '',
    basics.phone
      ? `<a href="${escapeHtml(telHref(basics.phone))}">${escapeHtml(basics.phone)}</a>`
      : '',
    basics.email
      ? `<a href="mailto:${escapeHtml(basics.email)}">${escapeHtml(basics.email)}</a>`
      : '',
    basics.github ? `<a href="${escapeHtml(basics.github)}">GitHub</a>` : '',
    basics.linkedin ? `<a href="${escapeHtml(basics.linkedin)}">LinkedIn</a>` : '',
    basics.website ? `<a href="${escapeHtml(basics.website)}">Portfolio</a>` : '',
  ].filter(Boolean);

  const skillsHtml = (skills ?? [])
    .map(
      (group) => `
        <div class="skill-row">
          <dt>${escapeHtml(group.category)}</dt>
          <dd>${escapeHtml((group.items ?? []).join(', '))}</dd>
        </div>`
    )
    .join('');

  const projectsHtml = (projects ?? [])
    .map(
      (project) => `
        <article class="entry">
          <div class="entry-head">
            <h3 class="entry-title">${escapeHtml(String(project.title).trim())}</h3>
            ${
              project.github
                ? `<a class="entry-meta" href="${escapeHtml(project.github)}">GitHub Repository</a>`
                : ''
            }
          </div>
          ${project.tech ? `<p class="entry-sub">${escapeHtml(project.tech)}</p>` : ''}
          <ul class="bullets">${bulletItem(asSentence(project.description))}</ul>
        </article>`
    )
    .join('');

  const experienceHtml = (experience ?? [])
    .map((entry) => {
      const organization = [entry.company ?? entry.institution, entry.location]
        .filter(Boolean)
        .join(', ');
      const bullets = (entry.details ?? []).map((detail) => bulletItem(asSentence(detail))).join('');

      return `
        <article class="entry">
          <div class="entry-head">
            <h3 class="entry-title">${escapeHtml(entry.role ?? entry.degree)}</h3>
            <span class="entry-meta">${escapeHtml(formatPeriod(entry.start, entry.end))}</span>
          </div>
          ${organization ? `<p class="entry-sub">${escapeHtml(organization)}</p>` : ''}
          ${bullets ? `<ul class="bullets">${bullets}</ul>` : ''}
        </article>`;
    })
    .join('');

  const educationHtml = (education ?? [])
    .map((entry) => {
      const organization = [entry.institution, entry.location].filter(Boolean).join(', ');
      const meta = entry.gpa ? ` \u00b7 GPA: ${entry.gpa}` : '';

      return `
        <article class="entry">
          <div class="entry-head">
            <h3 class="entry-title">${escapeHtml(entry.degree)}</h3>
            <span class="entry-meta">${escapeHtml(formatPeriod(entry.start, entry.end))}</span>
          </div>
          <p class="entry-sub">${escapeHtml(organization)}${escapeHtml(meta)}</p>
        </article>`;
    })
    .join('');

  const referencesHtml = (references?.people ?? [])
    .map((person) => {
      const role = [person.designation, person.organization].filter(Boolean).join(' \u00b7 ');
      const contact = [
        person.phone
          ? `<a href="${escapeHtml(telHref(person.phone))}">${escapeHtml(person.phone)}</a>`
          : '',
        person.email
          ? `<a href="mailto:${escapeHtml(person.email)}">${escapeHtml(person.email)}</a>`
          : '',
      ]
        .filter(Boolean)
        .join(' \u00b7 ');

      return `
        <div class="reference">
          <p class="reference-name">${escapeHtml(person.name)}</p>
          ${role ? `<p class="reference-line">${escapeHtml(role)}</p>` : ''}
          ${contact ? `<p class="reference-line">${contact}</p>` : ''}
        </div>`;
    })
    .join('');

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>${escapeHtml(basics.name)} - Resume</title>
    <meta name="author" content="${escapeHtml(basics.name)}" />
    <style>${STYLES}</style>
  </head>
  <body>
    <main class="page">
      <header class="header">
        <h1 class="name">${escapeHtml(basics.name)}</h1>
        <p class="headline">${escapeHtml(basics.title)}</p>
        <p class="contact">${contactItems.join(' | ')}</p>
      </header>

      <section class="section">
        <h2 class="section-title">Professional Summary</h2>
        <p class="summary">${escapeHtml(basics.summary)}</p>
      </section>

      <section class="section">
        <h2 class="section-title">Technical Skills</h2>
        <dl class="skills">${skillsHtml}</dl>
      </section>

      <section class="section section-projects">
        <h2 class="section-title">Projects</h2>
        <div class="entries">${projectsHtml}</div>
      </section>

      <section class="section">
        <h2 class="section-title">Experience</h2>
        <div class="entries">${experienceHtml}</div>
      </section>

      <section class="section">
        <h2 class="section-title">Education</h2>
        <div class="entries">${educationHtml}</div>
      </section>

      <section class="section">
        <h2 class="section-title">References</h2>
        <div class="references">${referencesHtml}</div>
      </section>
    </main>
  </body>
</html>`;
}

/* -------------------------------------------------------------------------- */
/* Browser + build plumbing                                                    */
/* -------------------------------------------------------------------------- */

function findBrowser() {
  if (process.env.CHROME_PATH && existsSync(process.env.CHROME_PATH)) {
    return process.env.CHROME_PATH;
  }

  const candidates =
    process.platform === 'win32'
      ? [
          'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
          'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
          'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
          'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
        ]
      : process.platform === 'darwin'
        ? [
            '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
            '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
            '/Applications/Chromium.app/Contents/MacOS/Chromium',
          ]
        : ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge'];

  return candidates.find((p) => existsSync(p)) ?? null;
}

function run(command) {
  const result = spawnSync(command, { stdio: 'inherit', shell: true });
  if (result.status !== 0) {
    throw new Error(`${command} exited with code ${result.status}`);
  }
}

async function main() {
  const browser = findBrowser();
  if (!browser) {
    console.error('No Chrome, Chromium or Edge found. Set CHROME_PATH to your browser executable.');
    process.exit(1);
  }

  const resume = JSON.parse(await readFile(RESUME_JSON, 'utf8'));
  const html = buildResumeHtml(resume);

  console.log('1/2  Rendering resume PDF from src/data/resume.json…');
  const workDir = await mkdtemp(join(tmpdir(), 'resume-pdf-'));
  try {
    const htmlPath = join(workDir, 'resume.html');
    await writeFile(htmlPath, html, 'utf8');
    await mkdir(join(ROOT, 'public'), { recursive: true });

    await new Promise((resolvePrint, rejectPrint) => {
      const child = spawn(
        browser,
        [
          '--headless=new',
          '--disable-gpu',
          '--no-sandbox',
          '--no-first-run',
          '--disable-extensions',
          '--no-pdf-header-footer',
          `--user-data-dir=${join(workDir, 'profile')}`,
          `--print-to-pdf=${OUT}`,
          pathToFileURL(htmlPath).href,
        ],
        { stdio: 'ignore' }
      );
      child.on('error', rejectPrint);
      child.on('exit', (code) => (code === 0 ? resolvePrint() : rejectPrint(new Error(`browser exited with ${code}`))));
    });
  } finally {
    await rm(workDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
  }

  if (!existsSync(OUT)) {
    throw new Error('The browser reported success but no PDF was written.');
  }
  const { size } = await stat(OUT);
  console.log(`     public/dinesh-karki-resume.pdf (${(size / 1024).toFixed(0)} KB)`);

  console.log('2/2  Building the site so the PDF is copied into dist/…');
  run('npm run build');

  console.log('\nDone: public/dinesh-karki-resume.pdf');
}

main().catch((error) => {
  console.error(`\nFailed: ${error.message}`);
  process.exit(1);
});
