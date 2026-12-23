import assert from "node:assert/strict";
import { access, readdir, readFile } from "node:fs/promises";
import test from "node:test";
import worker from "../worker/index.js";

test("built pages contact no outside host for p5 translations", async () => {
  const assets = new URL("../dist/client/assets/", import.meta.url);
  const scripts = (await readdir(assets)).filter((file) => file.endsWith(".js"));
  assert.ok(scripts.length);
  for (const file of scripts) assert.doesNotMatch(await readFile(new URL(file, assets), "utf8"), /cdn\.jsdelivr\.net/, file);
});

test("serves existing static assets without a fallback", async () => {
  const calls = [];
  const response = await worker.fetch(new Request("https://example.test/assets/app.js"), {
    ASSETS: {
      fetch: async (request) => {
        calls.push(new URL(request.url).pathname);
        return new Response("asset", { status: 200 });
      },
    },
  });

  assert.equal(response.status, 200);
  assert.deepEqual(calls, ["/assets/app.js"]);
});

test("falls back to index.html for an unknown app route", async () => {
  const calls = [];
  const response = await worker.fetch(
    new Request("https://example.test/flow/step-two?source=share", {
      headers: { accept: "text/html" },
    }),
    {
      ASSETS: {
        fetch: async (request) => {
          const url = new URL(request.url);
          calls.push(url.pathname + url.search);
          return new Response(url.pathname === "/index.html" ? "app" : "missing", {
            status: url.pathname === "/index.html" ? 200 : 404,
          });
        },
      },
    },
  );

  assert.equal(response.status, 200);
  assert.deepEqual(calls, ["/flow/step-two?source=share", "/index.html"]);
});

test("does not turn missing API or write requests into the app shell", async () => {
  for (const request of [
    new Request("https://example.test/api/missing", { headers: { accept: "application/json" } }),
    new Request("https://example.test/flow", { method: "POST", headers: { accept: "text/html" } }),
  ]) {
    let calls = 0;
    const response = await worker.fetch(request, {
      ASSETS: {
        fetch: async () => {
          calls += 1;
          return new Response("missing", { status: 404 });
        },
      },
    });

    assert.equal(response.status, 404);
    assert.equal(calls, 1);
  }
});

test("serves the cut gallery with its own library", async () => {
  const requested = [];
  const env = { ASSETS: { fetch: async (request) => { requested.push(new URL(request.url).pathname); return requested.length % 2 ? new Response("", { status: 404 }) : new Response("page"); } } };
  for (const path of ["/cuts/", "/cuts"]) await worker.fetch(new Request(`https://example.test${path}?shape=heart`, { headers: { accept: "text/html" } }), env);
  assert.deepEqual(requested, ["/cuts/", "/cuts/index.html", "/cuts", "/cuts/index.html"]);
  const page = await readFile(new URL("../dist/client/cuts/index.html", import.meta.url), "utf8");
  assert.match(page, /data-library="\/cuts\/"/);
  await access(new URL("../dist/client/optics/studio.webp", import.meta.url));
  const { presets } = JSON.parse(await readFile(new URL("../dist/client/cuts/presets/catalog.json", import.meta.url), "utf8"));
  for (const { id } of presets) {
    for (const file of [`presets/documents/${id}.json`, `presets/previews/${id}-top.svg`, `covers/${id}.webp`]) await access(new URL(`../dist/client/cuts/${file}`, import.meta.url));
  }
});

test("emits the files required by Sites packaging", async () => {
  await access(new URL("../dist/client/index.html", import.meta.url));
  await access(new URL("../dist/client/manual/facet-96-operation-manual.pdf", import.meta.url));
  await access(new URL("../dist/client/manual/facet-96-operation-manual-en.pdf", import.meta.url));
  await access(new URL("../dist/client/schemas/document-v3.schema.json", import.meta.url));
  await access(new URL("../dist/server/index.js", import.meta.url));
  await access(new URL("../dist/.openai/hosting.json", import.meta.url));

  const index = await readFile(new URL("../dist/client/index.html", import.meta.url), "utf8");
  assert.match(index, /id="boot-screen"/);
  assert.match(index, /正在校准 96 齿工作区/);

  const catalog = JSON.parse(await readFile(new URL("../dist/client/presets/catalog.json", import.meta.url), "utf8"));
  assert.ok(catalog.count > 0);
  assert.equal(catalog.count, catalog.presets.length);
  // Verify the built distribution, not just the source catalog or a fixed count.
  for (const preset of catalog.presets) {
    for (const file of [preset.document, ...Object.values(preset.previews)])
      await access(new URL(`../dist/client/presets/${file}`, import.meta.url));
  }
});
