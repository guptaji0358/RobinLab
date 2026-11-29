import test from "node:test";
import assert from "node:assert/strict";
import { onRequest } from "../functions/api/collection/[[path]].js";

const TREE_ENTRIES = [
  { type: "directory", path: "Ai/Skills/Empty-Dir" },
  { type: "file", path: "Ai/Skills/old-flat-skill.md", size: 120, uploadedAt: "2026-01-01T00:00:00Z" },
  { type: "file", path: "Ai/Skills/Missing-Skill-File/notes.md", size: 80, uploadedAt: "2026-01-02T00:00:00Z" },
  { type: "file", path: "Ai/Skills/Python-Expert/SKILL.md", size: 240, uploadedAt: "2026-01-03T00:00:00Z" },
  { type: "file", path: "Ai/Skills/Python-Expert/README.md", size: 50, uploadedAt: "2026-01-03T00:00:00Z" },
  { type: "file", path: "Ai/Skills/Python-Expert/references/SKILL.md", size: 60, uploadedAt: "2026-01-03T00:00:00Z" },
  { type: "file", path: "Ai/Skills/Git-Expert/SKILL.md", size: 110, uploadedAt: "2026-01-04T00:00:00Z" },
];

const FILE_BODIES = {
  "Ai/Skills/Python-Expert/SKILL.md": [
    "---",
    "description: Idiomatic Python guidance.",
    "---",
    "# Python Expert",
    "## Type Hints",
    "## Testing",
    "",
    "Use pytest.",
  ].join("\n"),
  "Ai/Skills/Git-Expert/SKILL.md": "Always write clear commit messages.\n",
  "Ai/Skills/old-flat-skill.md": "# Old Flat Skill\n",
  "Ai/Skills/Python-Expert/README.md": "# Unrelated README\n",
  "Ai/Skills/Python-Expert/references/SKILL.md": "# Nested Reference\n",
};

function withMockFetch(fn) {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.includes("/api/buckets/") && u.includes("/tree")) {
      return new Response(JSON.stringify(TREE_ENTRIES), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    const marker = "/resolve/";
    const idx = u.indexOf(marker);
    if (idx !== -1) {
      const path = decodeURIComponent(u.slice(idx + marker.length));
      if (path in FILE_BODIES) {
        return new Response(FILE_BODIES[path], { status: 200 });
      }
      return new Response("Not found", { status: 404 });
    }
    throw new Error(`Unexpected fetch: ${u}`);
  };
  return Promise.resolve().then(fn).finally(() => {
    globalThis.fetch = originalFetch;
  });
}

const env = { HF_TOKEN: "test-token" };
const ctx = (url) => ({ request: new Request(url), env, waitUntil: () => {} });

test("GET /api/collection/skills discovers only <subfolder>/SKILL.md", async () => {
  await withMockFetch(async () => {
    const res = await onRequest(ctx("https://roveuth.com/api/collection/skills"));
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.count, 2);
    assert.deepEqual(
      data.skills.map((s) => s.id),
      ["git-expert", "python-expert"],
    );

    const git = data.skills[0];
    assert.equal(git.title, "Git-Expert");
    assert.equal(git.skillName, "Git-Expert");

    const py = data.skills[1];
    assert.equal(py.title, "Python Expert");
    assert.equal(py.skillName, "Python-Expert");
    assert.equal(py.description, "Idiomatic Python guidance.");
    assert.deepEqual(py.sections, ["Type Hints", "Testing"]);
  });
});

test("GET /api/collection/skill loads SKILL.md by subfolder id and rejects ignored files", async () => {
  await withMockFetch(async () => {
    const ok = await onRequest(ctx("https://roveuth.com/api/collection/skill?id=python-expert&download=1"));
    assert.equal(ok.status, 200);
    assert.equal(ok.headers.get("Content-Disposition"), 'attachment; filename="Python-Expert.md"');
    assert.equal(await ok.text(), FILE_BODIES["Ai/Skills/Python-Expert/SKILL.md"]);

    const flat = await onRequest(ctx("https://roveuth.com/api/collection/skill?id=old-flat-skill"));
    assert.equal(flat.status, 404);

    const missing = await onRequest(ctx("https://roveuth.com/api/collection/skill?id=missing-skill-file"));
    assert.equal(missing.status, 404);
  });
});
