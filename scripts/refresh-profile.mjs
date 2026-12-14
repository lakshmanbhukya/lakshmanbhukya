import { execFileSync } from "node:child_process";
import { readFileSync, rmSync, writeFileSync } from "node:fs";

function githubJson(args) {
  return JSON.parse(
    execFileSync("gh", ["api", "--hostname", "github.com", ...args], {
      encoding: "utf8",
      timeout: 30_000,
      maxBuffer: 8 * 1024 * 1024,
      stdio: ["ignore", "pipe", "inherit"],
    }),
  );
}

function recentProjects(login, fallback) {
  // Match the renderer's public repository list so every selected card can render.
  const query = `
    query($login: String!) {
      user(login: $login) {
        repositories(ownerAffiliations: OWNER, privacy: PUBLIC, first: 100,
                     orderBy: {field: STARGAZERS, direction: DESC}) {
          nodes { name isArchived }
        }
      }
    }
  `;
  const { data } = githubJson([
    "graphql",
    "-f",
    `query=${query}`,
    "-f",
    `login=${login}`,
  ]);
  const eligible = new Map(
    data.user.repositories.nodes
      .filter((repo) => !repo.isArchived && repo.name.toLowerCase() !== login)
      .map((repo) => [repo.name.toLowerCase(), repo.name]),
  );
  const selected = new Set();
  const pageSize = 100;

  // GitHub Search returns at most 1,000 hits per query.
  for (let page = 1; page <= 10; page++) {
    const result = githubJson([
      "--method",
      "GET",
      "search/commits",
      "-f",
      `q=author:${login} user:${login} is:public`,
      "-f",
      "sort=author-date",
      "-f",
      "order=desc",
      "-F",
      `per_page=${pageSize}`,
      "-F",
      `page=${page}`,
    ]);
    if (result.incomplete_results) {
      throw new Error(
        "GitHub returned incomplete commit results. The published profile was preserved.",
      );
    }

    for (const { author, repository } of result.items) {
      const name = eligible.get(repository.name.toLowerCase());
      if (
        name &&
        !repository.private &&
        repository.owner.login.toLowerCase() === login &&
        author?.login.toLowerCase() === login
      ) {
        selected.add(name);
        if (selected.size === 2) return [...selected];
      }
    }
    if (page * pageSize >= result.total_count) break;
  }

  for (const name of fallback) {
    const canonical = eligible.get(name.toLowerCase());
    if (canonical) selected.add(canonical);
    if (selected.size === 2) break;
  }
  return [...selected];
}

function linkAboutCard(about) {
  const item = about.items.at(-1);
  if (!item?.url) return;

  const url = new URL(item.url);
  if (url.protocol !== "https:")
    throw new Error("The About link must use HTTPS.");
  const escape = (text) =>
    text
      .replaceAll("&", "&amp;")
      .replaceAll('"', "&quot;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;");

  const readmePath = "README.md";
  const readme = readFileSync(readmePath, "utf8");
  const aboutPicture =
    /^<picture>[^\r\n]*src="assets\/about-light\.svg"[^\r\n]*<\/picture>$/m;
  const picture = readme.match(aboutPicture)?.[0];
  if (!picture) return; // The About block is hidden or the cached README already has the link.

  // Use one linked image so GitHub renders the About background without a seam.
  for (const theme of ["light", "dark"]) {
    const sourcePath = `assets/about-${theme}.svg`;
    const source = readFileSync(sourcePath, "utf8");
    const row = [
      ...source.matchAll(
        /<rect x="(\d+)" y="(\d+)" width="(\d+)" height="(\d+)"/g,
      ),
    ].at(-1);
    const [, rowLeft, rowTop, rowWidth, rowHeight] = row.map(Number);
    const x = rowLeft + rowWidth - 34;
    const y = rowTop + rowHeight / 2;
    const fill = [...source.matchAll(/<text[^>]* fill="(#[a-f\d]{6})"/gi)].at(
      -1,
    )[1];
    const arrow = `<path d="M${x} ${y + 6}l12 -12m-8 0h8v8" fill="none" stroke="${fill}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`;
    writeFileSync(
      sourcePath,
      source.replace(/<\/g><\/svg>$/, `${arrow}</g></svg>`),
    );
  }

  const linkPicture = picture.replace(
    /alt="[^"]*"/,
    () => `alt="${escape(`${about.title}. ${item.label}`)}"`,
  );
  writeFileSync(
    readmePath,
    readme.replace(
      aboutPicture,
      () => `<a href="${escape(url.href)}">${linkPicture}</a>`,
    ),
  );
}

function resizeCard(path, originalHeight, height, adjustContent) {
  const svg = readFileSync(path, "utf8");
  const viewport = new RegExp(`^(<svg\\b[^>]* height=")${originalHeight}(" viewBox="0 0 \\d+ )${originalHeight}(")`);
  if (!viewport.test(svg)) return; // A cached render can already be compact.

  const resized = svg.replace(viewport, (_, open, viewBox, close) => (
    `${open}${height}${viewBox}${height}${close}`
  ));
  writeFileSync(path, adjustContent(resized));
}

function compactCards(socials) {
  for (const theme of ["light", "dark"]) {
    resizeCard(`assets/hero-${theme}.svg`, 300, 250, (svg) => svg
      .replace(/(<rect width="840") height="300"( rx="32")/g, '$1 height="250"$2')
      .replace("font-size:68px", "font-size:64px")
      .replace(/(<g clip-path="url\(#card\)">[\s\S]*?<\/g>)([\s\S]+)<\/svg>$/,
        '$1<g transform="translate(44 0) scale(.833333)">$2</g></svg>'));

    if (socials.items.length && socials.card && socials.variant === "icon") {
      const icons = socials.items.map((_, index) => index + 1);
      for (const part of ["l", ...icons, "r"]) {
        resizeCard(`assets/social-${part}-${theme}.svg`, 96, 72, (svg) => svg
          .replace(/(<rect[^>]* )height="96"/, '$1height="72"')
          .replace('transform="translate(4 20)"', 'transform="translate(4 8)"'));
      }
    }

    resizeCard(`assets/streak-${theme}.svg`, 214, 184, (svg) => svg
      .replace(/(<rect width="840") height="214"/, '$1 height="184"')
      .replace(/(<g class="up"[^>]*><rect x="28" y="86"[\s\S]+)<\/svg>$/,
        '<g transform="translate(0 -14)">$1</g></svg>'));
  }
}

const renderer = process.argv[2];
if (!renderer)
  throw new Error("Pass the path to the Expressive Profile renderer.");

const profilePath = "profile.json";
const original = readFileSync(profilePath, "utf8");
const profile = JSON.parse(original);
const { name, bio } = githubJson([`users/${profile.login}`]);
profile.hero.name = name?.trim() || profile.hero.name;
profile.hero.subtitle = bio?.replace(/\s+/g, " ").trim() || profile.hero.subtitle;

const useRecent =
  profile.projects.recent && !profile.hidden.includes("projects");
if (useRecent) {
  profile.projects.source = "manual";
  profile.projects.repos = recentProjects(
    profile.login.toLowerCase(),
    profile.projects.repos,
  );
}

try {
  writeFileSync(profilePath, `${JSON.stringify(profile, null, 2)}\n`);
  execFileSync(process.execPath, [renderer], { stdio: "inherit" });
  // The renderer silently substitutes a placeholder when GitHub's photo fetch fails.
  if (!profile.hidden.includes("hero")) {
    for (const theme of ["light", "dark"]) {
      const hero = readFileSync(`assets/hero-${theme}.svg`, "utf8");
      if (!hero.includes('<image href="data:image/'))
        throw new Error("Missing GitHub avatar. Skipping publication.");
    }
  }
  compactCards(profile.socials);
  linkAboutCard(profile.about);
  if (profile.hidden.includes("stack")) {
    rmSync("assets/stack-light.svg", { force: true });
    rmSync("assets/stack-dark.svg", { force: true });
  }
} finally {
  writeFileSync(profilePath, original);
}
