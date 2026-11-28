import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

function githubJson(args) {
  return JSON.parse(execFileSync("gh", ["api", "--hostname", "github.com", ...args], {
    encoding: "utf8",
    timeout: 30_000,
    maxBuffer: 8 * 1024 * 1024,
    stdio: ["ignore", "pipe", "inherit"],
  }));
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
  const { data } = githubJson(["graphql", "-f", `query=${query}`, "-f", `login=${login}`]);
  const eligible = new Map(data.user.repositories.nodes
    .filter(repo => !repo.isArchived && repo.name.toLowerCase() !== login)
    .map(repo => [repo.name.toLowerCase(), repo.name]));
  const selected = new Set();
  const pageSize = 100;

  // GitHub Search returns at most 1,000 hits per query.
  for (let page = 1; page <= 10; page++) {
    const result = githubJson([
      "--method", "GET", "search/commits",
      "-f", `q=author:${login} user:${login} is:public`,
      "-f", "sort=author-date", "-f", "order=desc",
      "-F", `per_page=${pageSize}`, "-F", `page=${page}`,
    ]);
    if (result.incomplete_results) {
      throw new Error("GitHub returned incomplete commit results. The published profile was preserved.");
    }

    for (const { author, repository } of result.items) {
      const name = eligible.get(repository.name.toLowerCase());
      if (name && !repository.private && repository.owner.login.toLowerCase() === login
          && author?.login.toLowerCase() === login) {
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

function addProjectHeading(names) {
  const readmePath = "README.md";
  const readme = readFileSync(readmePath, "utf8");
  const heading = "<h2>Recent projects</h2>";
  const cardRow = /^<a href="[^"]+"><picture><source[^>]*srcset="assets\/project-[^\r\n]*$/m;
  if (readme.includes(heading) || !cardRow.test(readme)) return;

  const { all } = JSON.parse(readFileSync(".profile/data.json", "utf8"));
  const topicRows = names.flatMap(name => {
    const topics = all.find(repo => repo.name === name)?.topics ?? [];
    const featured = topics.filter(topic => /^[a-z0-9-]+$/.test(topic)).slice(0, 3);
    return featured.length ? [`<strong>${name}</strong> · ${featured.join(" · ")}`] : [];
  });
  const topicBlock = topicRows.length ? `\n\n<p><sub>${topicRows.join("<br>")}</sub></p>` : "";
  writeFileSync(readmePath, readme.replace(cardRow, cards => `${heading}\n\n${cards}${topicBlock}`));
}

const renderer = process.argv[2];
if (!renderer) throw new Error("Pass the path to the Expressive Profile renderer.");

const profilePath = "profile.json";
const original = readFileSync(profilePath, "utf8");
const profile = JSON.parse(original);
const useRecent = profile.projects.recent && !profile.hidden.includes("projects");
if (useRecent) {
  profile.projects.source = "manual";
  profile.projects.repos = recentProjects(profile.login.toLowerCase(), profile.projects.repos);
  console.log(`Recent projects: ${profile.projects.repos.join(", ") || "none"}`);
}

try {
  if (useRecent) writeFileSync(profilePath, `${JSON.stringify(profile, null, 2)}\n`);
  execFileSync(process.execPath, [renderer], { stdio: "inherit" });
  if (useRecent) addProjectHeading(profile.projects.repos);
} finally {
  if (useRecent) writeFileSync(profilePath, original);
}
