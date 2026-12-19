import { test, expect } from "./fixtures";
import type { Page } from "@playwright/test";

async function fixture(page: Page) {
  const config = await (await page.request.get("/api/config/status")).json();
  await page.route("**/api/config/status", r => r.fulfill({ json: { ...config, realRunsAvailable: true } }));
  await page.route("**/api/workspaces", r => r.fulfill({ json: { workspaces: [{ id: "ws-fixture", name: "Fixture", status: "active", defaultChecks: ["npm test"], git: { dirty: false, branch: "main" } }] } }));
  const selection = { provider: "fixture", model: "fixture-model" };
  await page.route("**/api/models", r => r.fulfill({ json: { defaultDeveloper: selection, defaultReviewer: selection, models: [{ ...selection, id: "fixture/fixture-model", label: "Fixture", roles: ["developer", "reviewer"], selectableRoles: ["developer", "reviewer"], available: true, toolCalling: true, status: "available" }] } }));
  await page.goto("/");
}

async function open(page: Page) {
  await page.getByRole("button", { name: /新建任务/ }).click();
  await page.getByRole("button", { name: "真实开发", exact: true }).click();
  await expect(page.getByLabel("开发工作区", { exact: true })).toHaveValue("ws-fixture");
}

test("Team outage preserves manual run selection and stable retry keys", async ({ page }) => {
  await page.route("**/api/teams", r => r.fulfill({ status: 503, json: { error: "fixture outage" } }));
  await fixture(page);
  await open(page);
  await expect(page.getByTestId("legacy-run-role-model")).toHaveCount(2);
  const requests: Array<{ idempotencyKey: string }> = [];
  await page.route("**/api/runs", route => {
    if (route.request().method() !== "POST") return route.continue();
    requests.push(route.request().postDataJSON());
    return route.fulfill({ status: 503, json: { error: "fixture retry" } });
  });
  await page.getByRole("button", { name: "开始真实开发", exact: true }).click();
  await expect(page.getByText("fixture retry", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "开始真实开发", exact: true }).click();
  await expect.poll(() => requests.length).toBe(2);
  expect(requests[0].idempotencyKey).toBeTruthy();
  expect(requests[1].idempotencyKey).toBe(requests[0].idempotencyKey);
});

test("removed Team requires an explicit replacement before submission", async ({ page }) => {
  let removed = false;
  let release: (() => void) | undefined;
  await page.route("**/api/teams", async r => {
    if (removed) await new Promise<void>(resolve => { release = resolve; });
    return r.fulfill({ json: { teams: removed ? [] : [{ id: "team-fixture", name: "Fixture Team", profiles: [] }] } });
  });
  await fixture(page);
  await open(page);
  await page.getByLabel("多 Agent 团队", { exact: true }).selectOption("team-fixture");
  await page.getByRole("button", { name: "取消", exact: true }).click();
  removed = true;
  await open(page);
  await expect.poll(() => Boolean(release)).toBe(true);
  await expect(page.getByRole("button", { name: "开始真实开发", exact: true })).toBeDisabled();
  release!();
  await expect(page.getByLabel("多 Agent 团队", { exact: true })).toHaveValue("__missing__");
  await expect(page.getByRole("button", { name: "开始真实开发", exact: true })).toBeDisabled();
  await page.getByLabel("多 Agent 团队", { exact: true }).selectOption("");
  await expect(page.getByRole("button", { name: "开始真实开发", exact: true })).toBeEnabled();
});
