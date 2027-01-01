import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { syncProfile } from "../scripts/sync-profile.mjs";

function config() {
  return JSON.parse(readFileSync(new URL("../profile.json", import.meta.url), "utf8"));
}

test("syncs public identity and links while keeping manual entries", () => {
  const profile = config();
  const original = config();
  syncProfile(profile, { name: " Dev ", bio: "Building\n  things", blog: "dev.example/work" }, [
    { provider: "generic", url: "https://medium.com/@dev" },
    { provider: "linkedin", url: "https://www.linkedin.com/in/dev/" },
  ]);
  assert.equal(profile.hero.name, "Dev");
  assert.equal(profile.hero.subtitle, "Building things");
  assert.equal(profile.socials.items[0].url, "https://www.linkedin.com/in/dev/");
  assert.deepEqual(profile.socials.items[1], original.socials.items[1]);
  assert.deepEqual(profile.buttons.items.map(item => item.url), [
    "https://dev.example/work", "https://medium.com/@dev", "",
  ]);
  assert.deepEqual(profile.about, original.about);
});

test("uses configured fallbacks and skips missing or misleading links", () => {
  const original = config();
  for (const blog of [null, "javascript:alert(1)", "https://a.example@b.example", "bad url"]) {
    const profile = config();
    syncProfile(profile, { name: " ", bio: null, blog }, [
      { url: "https://medium.com.example/@dev" },
      { url: "https://notlinkedin.com/in/dev" },
    ]);
    assert.deepEqual(profile.hero, original.hero);
    assert.deepEqual(profile.socials, original.socials);
    assert.deepEqual(profile.buttons.items, original.buttons.items.filter(item => item.url !== undefined));
  }
});
