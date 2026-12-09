// Local model errors read as one plain sentence, never a raw dict, path or traceback.
// node tests/studio-error-text.cjs
const fs = require("fs"), path = require("path"), assert = require("assert");
const html = fs.readFileSync(path.join(__dirname, "..", "Vellum-Lumen.html"), "utf8");
const src = html.match(/function studioErrorText\(raw\)\{[\s\S]*?\n\}/)[0];
for (const lang of ["en", "zh"]) {
  const L = (en, zh) => (lang === "zh" ? zh : en);
  /* the app's name comes from one place (APP_NAME); the message only needs some name */
  const f = new Function("L", "appBrand", "zhBrand", src + "\nreturn studioErrorText;")(L, () => "Sympo", () => "Sympo");
  const metal = "{'text_generation': {'model': '/Users/jordan/Library/Caches/InfiniteCanvas/models/Qwen3.5-9B-4bit', 'error': 'Failed to load model: [metal::Device] Unable to load kernel arangeint32\\nUnable to reach MTLCompilerService.'}}";
  const out = [
    f(metal),
    f("{'text_generation': {'model': '/Users/x/m', 'error': 'boom'}}"),
    f("Traceback (most recent call last):\n  File \"/Users/x/a.py\""),
    f("[METAL] Command buffer execution failed: Insufficient Memory (kIOGPUCommandBufferCallbackErrorOutOfMemory)"),
    f("HTTPError: 404 Client Error for url: https://huggingface.co/x"),
  ];
  for (const s of out) {
    assert.ok(s && s.length < 120, `${lang}: short message, got ${s}`);
    assert.ok(!/[{}[\]]|\/Users\/|Traceback|Error:/.test(s), `${lang}: no raw detail in ${s}`);
    assert.ok(!s.includes("!"), `${lang}: no exclamation marks`);
  }
  assert.ok(/graphics|图形/.test(out[0]), `${lang}: Metal error names the fix`);
  assert.ok(/memory|内存/.test(out[3]), `${lang}: memory error`);
  assert.ok(/download|下载/.test(out[4]), `${lang}: download error`);
  assert.strictEqual(f(""), "");
  const plain = "The local model stopped during startup. Reopen the launcher.";
  assert.strictEqual(f(plain), plain, "the launcher's own plain sentence passes through");
}
console.log("studio-error-text: all checks passed");
