import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { resolveApiBase, loadProjects, buildProjectCard } = require("../root/js/projects.js");

test("resolveApiBase uses meta tag, localhost default, or production empty string", () => {
  const fakeDoc = {
    querySelector: (sel) =>
      sel === 'meta[name="projects-api"]'
        ? { content: "https://api.roveuth.com/" }
        : null,
  };
  assert.equal(resolveApiBase(fakeDoc, { hostname: "roveuth.com" }), "https://api.roveuth.com");
  assert.equal(resolveApiBase(null, { hostname: "localhost" }), "http://127.0.0.1:8001");
  assert.equal(resolveApiBase(null, { hostname: "roveuth.com" }), "");
});

test("loadProjects preserves static fallback when API is unavailable or empty", async () => {
  const fakeGrid = { innerHTML: "<article>static</article>", appendChild() {} };

  const okFail = await loadProjects({
    grid: fakeGrid,
    apiBase: "http://127.0.0.1:8001",
    fetch: async () => {
      throw new Error("ECONNREFUSED");
    },
  });
  assert.equal(okFail, false);
  assert.equal(fakeGrid.innerHTML, "<article>static</article>");

  const okEmpty = await loadProjects({
    grid: fakeGrid,
    apiBase: "http://127.0.0.1:8001",
    fetch: async () => ({ ok: true, json: async () => [] }),
  });
  assert.equal(okEmpty, false);
  assert.equal(fakeGrid.innerHTML, "<article>static</article>");
});


function makeFakeDocument() {
  function createEl(tag) {
    return {
      tagName: tag.toUpperCase(),
      className: "",
      textContent: "",
      children: [],
      style: { setProperty() {} },
      setAttribute(k, v) {
        this[k] = v;
      },
      appendChild(child) {
        this.children.push(child);
        return child;
      },
    };
  }
  return {
    createElement: createEl,
    createTextNode(text) {
      return { nodeType: 3, textContent: text };
    },
  };
}

test("buildProjectCard renders AI Contributors separately from Built with and human contributors", () => {
  const prevDoc = global.document;
  global.document = makeFakeDocument();
  try {
    const pywixCard = buildProjectCard({
      slug: "pywix",
      title: "PyWix",
      built_with: "Claude Code",
      ai_contributors: [
        { name: "Claude Code", role: "AI Developer" },
        { name: "ChatGPT", role: "AI Prompt Engineer" },
      ],
      contributors: [{ name: "Robin", avatar_url: "https://example.com/a.png" }],
    });

    const builtBadges = pywixCard.children.filter((c) => c.className === "claude-badge");
    assert.equal(builtBadges.length, 1);
    assert.equal(builtBadges[0].children[0].src, "assets/claude/claude-64.png");
    assert.equal(builtBadges[0].children[1].textContent, " Built with Claude Code");

    const aiSection = pywixCard.children.find((c) => c.className === "project-ai-contributors");
    assert.ok(aiSection);
    assert.equal(aiSection.children[0].textContent, "AI Contributors");
    const aiList = aiSection.children[1];
    assert.equal(aiList.children.length, 3);
    assert.equal(aiList.children[0]["aria-label"], "Claude Code — AI Developer");
    assert.equal(aiList.children[0].children.length, 1);
    assert.equal(aiList.children[0].children[0].src, "assets/claude/claude-64.png");
    assert.equal(aiList.children[1].className, "ai-contributor-sep");
    assert.equal(aiList.children[1].textContent, "|");
    assert.equal(aiList.children[2]["aria-label"], "ChatGPT — AI Prompt Engineer");
    assert.equal(aiList.children[2].children.length, 1);
    assert.equal(aiList.children[2].children[0].src, "assets/chatgpt/chatgpt-64.png");

    const contribWrap = pywixCard.children.find((c) => c.className === "project-contributors");
    assert.ok(contribWrap);
    assert.equal(contribWrap.children.length, 1);

    const codelensCard = buildProjectCard({
      slug: "codelens",
      title: "CodeLens",
      built_with: "Claude Code",
      ai_contributors: [],
      contributors: [],
    });
    assert.equal(
      codelensCard.children.find((c) => c.className === "project-ai-contributors"),
      undefined
    );
  } finally {
    global.document = prevDoc;
  }
});
