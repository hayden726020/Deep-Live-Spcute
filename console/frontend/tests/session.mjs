// Run with playwright-core installed and CHROMIUM pointing to a browser.
import { chromium } from "playwright-core";
import { createServer } from "vite";
import assert from "node:assert/strict";
const server = await createServer({ server: { port: 5197 } });
await server.listen();
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  chromiumSandbox: process.env.NO_SANDBOX !== "1",
});
try {
  const p = await browser.newPage();
  p.setDefaultTimeout(5500);
  const posts = [];
  let conflict = false;
  let status = 200;
  const s = {
    revision: 12,
    session_id: null,
    state: "ready",
    video: { active: false, fresh: false, face_enabled: true },
    audio: {
      active: false,
      fresh: false,
      requested: "ai",
      actual: null,
      muted: true,
    },
    checks: [{ id: "camera", ok: true, message: "OK" }],
    issue: null,
    sync: null,
    performance: null,
  };
  await p.route("**/api/**", async (r) => {
    const q = r.request(),
      path = new URL(q.url()).pathname;
    if (path.startsWith("/api/video/preview/")) {
      return r.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480"/>' });
    }
    if (q.method() === "POST") {
      posts.push([path, q.postDataJSON()]);
      if (conflict) {
        conflict = false;
        return r.fulfill({ status: 409, json: { detail: "conflict" } });
      }
      if (path.endsWith("/start")) {
        s.state = "running";
        s.session_id = "test";
        s.video.active = s.video.fresh = true;
      }
      return r.fulfill({ json: s });
    }
    return r.fulfill({
      status: path === "/api/session" ? status : 200,
      json: path === "/api/session" ? s : { authenticated: true },
    });
  });
  await p.goto(server.resolvedUrls.local[0]);
  const button = (name) => p.getByRole("button", { name, exact: true });
  await button("检查设备").waitFor();
  for (const width of [360, 768, 1440, 1366]) {
    await p.setViewportSize({ width, height: 768 });
    assert(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      String(width),
    );
  }
  if (process.env.UI_CAPTURE) await p.screenshot({path:"dist/desktop.png"});
  const boxes = await p
    .locator("figure")
    .evaluateAll((nodes) =>
      nodes.map((n) => n.getBoundingClientRect().toJSON()),
    );
  assert.equal(boxes.length, 2);
  assert.equal(boxes[0].width, boxes[1].width);
  assert.equal(boxes[0].top, boxes[1].top);
  assert(boxes[0].bottom < (await p.locator("footer").boundingBox()).y);
  assert.deepEqual(
    await p
      .locator("figure img")
      .evaluateAll((nodes) => nodes.map((n) => n.getAttribute("src"))),
    ["/api/video/preview/original", "/api/video/preview/swapped"],
  );
  async function inViewport(locator) {
    const box = await locator.boundingBox();
    assert(box && box.width > 0 && box.height > 0 && box.y >= 0 && box.y + box.height <= 768,
      `${locator}: ${JSON.stringify(box)}`);
  }
  for (const mode of ["双屏对比", "单屏", "画中画"]) {
    await button(mode).click();
    await inViewport(p.locator(".studio-preview"));
    await inViewport(p.locator("footer"));
    await inViewport(p.getByText("选择人脸模型", { exact: true }));
    await inViewport(p.getByText("画面效果", { exact: true }));
  }
  const compare = button("按住对比");
  await compare.focus();
  await p.keyboard.down("Space");
  assert.equal(await compare.getAttribute("aria-pressed"), "true");
  await p.keyboard.up("Space");
  assert.equal(await compare.getAttribute("aria-pressed"), "false");
  await button("双屏对比").click();
  await button("全屏").click();
  await button("退出全屏").click();
  for (const width of [360, 768, 1366]) {
    await p.setViewportSize({ width, height: 768 });
    await button("设备").press("Enter");
    const panel = p.getByRole("dialog");
    await panel.waitFor();
    assert(await panel.evaluate(el => el.scrollWidth <= el.clientWidth));
    await p.keyboard.press("Escape");
    await panel.waitFor({ state: "hidden" });
  }
  await p.waitForTimeout(1100);
  assert.equal(posts.length, 0);
  await button("检查设备").press("Enter");
  await button("开始通话").click();
  await p.locator("figure img").first().waitFor({ state: "attached" });
  assert.deepEqual(
    posts.map((x) => x[0]),
    ["/api/session/check", "/api/session/start"],
  );
  await p.getByText("通话 · 等待输出确认").waitFor();
  s.audio.active = s.audio.fresh = true;
  s.audio.actual = "ai";
  await p.getByText("通话 · 本机输出中").waitFor();
  for (const name of ["换脸", "AI 变声"]) {
    const toggle = p.getByRole("switch", { name, exact: true });
    let prompted = false;
    p.once("dialog", async dialog => {
      prompted = true;
      await dialog.dismiss();
    });
    await toggle.click();
    assert(prompted);
    assert(await toggle.isChecked());
    assert.equal(posts.length, 2);
  }
  await button("设备").click();
  await Promise.all([
    p.waitForResponse(r => r.url().endsWith("/api/session/sync")),
    button("音频 +10 ms").click(),
  ]);
  assert.equal(posts.at(-1)[0], "/api/session/sync");
  assert.equal(posts.at(-1)[1].step_ms, 10);
  await p.keyboard.press("Escape");
  conflict = true;
  await button("取消静音").click();
  await p.getByText(/状态已变化/).waitFor();
  s.state = "degraded";
  s.audio.fresh = false;
  s.issue = { message: "音频中断", action: "retry_audio" };
  await p.getByText("通话 · 部分异常").waitFor();
  await button("重试音频").click();
  await p.waitForTimeout(200);
  assert.equal(posts.at(-1)[1].retry, "audio");
  s.state = "failed";
  s.issue = { message: "停止失败", action: "retry_stop" };
  await button("重试停止").click();
  await p.waitForTimeout(200);
  assert.equal(posts.at(-1)[0], "/api/session/stop");
  status = 503;
  await p.getByText("通话 · 未知").waitFor();
  assert.equal(await p.locator("figure img").count(), 2);
  assert.equal(await p.getByText(/本机输出中/).count(), 0);
  await button("停止").click();
  await p.waitForTimeout(150);
  assert.equal(posts.at(-1)[1].session_id, "test");
  const commands = posts.slice(1);
  assert.equal(new Set(commands.map(([, body]) => body.request_id)).size, commands.length);
  for (const [path, body] of commands) {
    assert(body.request_id);
    if (!path.endsWith("/start")) assert.equal(body.session_id, "test");
  }
  status = 404;
  await p.getByText(/会话服务不可用/).waitFor();
  status = 401;
  await p.locator(".login-wrap").waitFor();
  console.log("PASS");
} finally {
  await browser.close();
  await server.close();
}
