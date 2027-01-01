function publicLink(value) {
  const text = value?.trim();
  if (!text || !/^(?:https?:\/\/)?[\w.-]+(?:[/?#]|$)/i.test(text) || /[\s\\]/.test(text)) return;
  try {
    const url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
    if (url.username || url.password || !url.hostname.includes(".")) return;
    return url;
  } catch {
    return;
  }
}

export function syncProfile(profile, user, accounts) {
  profile.hero.name = user.name?.trim() || profile.hero.name;
  profile.hero.subtitle = user.bio?.replace(/\s+/g, " ").trim() || profile.hero.subtitle;

  // GitHub can list Medium as a generic social account. Match the actual host.
  const links = new Map([["blog", publicLink(user.blog)?.href]]);
  for (const account of accounts) {
    const url = publicLink(account.url);
    if (!url || url.protocol !== "https:") continue;
    for (const [field, domain] of [["linkedin", "linkedin.com"], ["medium", "medium.com"]]) {
      if (!links.has(field) && (url.hostname === domain || url.hostname.endsWith(`.${domain}`))) {
        links.set(field, url.href);
      }
    }
  }

  for (const section of [profile.socials, profile.buttons]) {
    section.items = section.items.filter((item) => {
      if (!item.githubField) return true;
      // A configured URL is a fallback. Omit optional links when absent.
      item.url = links.get(item.githubField) || item.url;
      return Boolean(item.url);
    });
  }
}
