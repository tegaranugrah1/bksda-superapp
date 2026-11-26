const assert = require("assert");
const {
  attachPageMonitors,
  apiJson,
  authenticateViaTokenInjection,
  runStandaloneOrShared,
} = require("./stage4/helpers/stage4-runtime.cjs");
const { runStage4Bridge } = require("./stage4/helpers/stage4-php-bridge.cjs");

async function runSuite(sharedCtx = null) {
  return runStandaloneOrShared("stage6-quota-audit-ui", sharedCtx, async (ctx) => {
    const { servers, accounts, topology, saToken, redactor, recorder, newContext } = ctx;
    const sa = accounts["SA-01"];
    const admSkw1 = accounts["ADM-SKW1"];
    const uBalai = accounts["USR-BALAI-1"];
    const balaiUnitId = Number(topology.units_by_slug["balai-samarinda"].id);
    const skw1UnitId = Number(topology.units_by_slug["skw-1-berau"].id);

    // Pastikan Admin Kantor SKW I tersinkron IAM sebelum browser UI test
    const syncAdm = await apiJson(servers.backendUrl, saToken, "PUT", `/api/kepegawaian/employees/${admSkw1.employee_id}/access`, {
      role: "admin",
      is_active: true,
      access_modules: ["drive"],
      module_roles: { drive: "admin" },
      drive_admin_unit_id: skw1UnitId,
    });
    assert.strictEqual(syncAdm.status, 200);

    const tokRes = runStage4Bridge("issue_tokens", {
      run_id: ctx.runId,
      user_ids: [admSkw1.user_id, uBalai.user_id],
    });
    const admSkw1Tok = tokRes.tokens[String(admSkw1.user_id)];
    const uBalaiTok = tokRes.tokens[String(uBalai.user_id)];
    redactor.register([admSkw1Tok, uBalaiTok]);

    const initQuotaRes = await apiJson(servers.backendUrl, saToken, "GET", `/api/drive/admin/quotas?unit_id=${skw1UnitId}`);
    assert.strictEqual(initQuotaRes.status, 200);
    const origSkw1QuotaBytes = Number(initQuotaRes.json.data[0].storage_quota_bytes);

    const GIB = 1024 * 1024 * 1024;
    const nextGb = Math.max(1, Math.round(origSkw1QuotaBytes / GIB) + 1);

    try {
      // -----------------------------------------------------------------
      // 1. Super Admin UI: Edit & Restore Kuota Kantor + Filter Log Audit + Mobile & Dark Mode
      // -----------------------------------------------------------------
      const ctxSa = await newContext({ viewport: { width: 1280, height: 800 } });
      const pageSa = await ctxSa.newPage();
      const monSa = attachPageMonitors(pageSa, redactor);
      try {
        await authenticateViaTokenInjection(pageSa, servers.frontendUrl, { token: saToken, user: sa }, redactor);
        await pageSa.goto(`${servers.frontendUrl}/drive`, { waitUntil: "domcontentloaded" });

        await pageSa.getByTestId("drive-btn-quota-modal").waitFor({ state: "visible", timeout: 15000 });
        await pageSa.getByTestId("drive-btn-audit-modal").waitFor({ state: "visible", timeout: 15000 });
        assert.strictEqual(await pageSa.getByText("Kelola Admin Kantor").count(), 0);

        await pageSa.getByTestId("drive-btn-quota-modal").click();
        await pageSa.getByTestId(`quota-unit-card-${skw1UnitId}`).waitFor({ state: "visible", timeout: 15000 });
        const input = pageSa.getByTestId(`quota-input-${skw1UnitId}`);
        await input.fill(String(nextGb));
        await pageSa.getByTestId(`quota-save-${skw1UnitId}`).click();
        await pageSa.getByText(/berhasil diperbarui/i).waitFor({ state: "visible", timeout: 15000 });

        const afterSave = await apiJson(servers.backendUrl, saToken, "GET", `/api/drive/admin/quotas?unit_id=${skw1UnitId}`);
        assert.strictEqual(Number(afterSave.json.data[0].storage_quota_bytes), nextGb * GIB);

        // Tutup modal Kuota & buka Log Audit + Dark Mode + Mobile 390x844
        await pageSa.keyboard.press("Escape");
        await pageSa.getByTestId(`quota-unit-card-${skw1UnitId}`).waitFor({ state: "hidden", timeout: 10000 });
        await pageSa.getByTestId("drive-btn-audit-modal").click();
        await pageSa.getByTestId("audit-filter-unit").selectOption(String(skw1UnitId));
        await pageSa.getByTestId("audit-filter-action").fill("Quota");
        await pageSa.getByTestId("audit-apply-filters").click();
        await pageSa.getByText("Drive Unit Quota Updated").first().waitFor({ state: "visible", timeout: 15000 });

        await pageSa.evaluate(() => document.documentElement.classList.add("dark"));
        await pageSa.setViewportSize({ width: 390, height: 844 });
        const overflowSa = await pageSa.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2);
        assert.strictEqual(overflowSa, false, "Super Admin mobile 390x844 dark mode tidak boleh horizontal overflow");
        monSa.assertClean(true);
      } finally {
        await ctxSa.close();
      }

      // -----------------------------------------------------------------
      // 2. Admin Kantor SKW I UI: Kuota Read-Only Kantor Sendiri + Audit Scoped + Mobile
      // -----------------------------------------------------------------
      const ctxAdm = await newContext({ viewport: { width: 1280, height: 800 } });
      const pageAdm = await ctxAdm.newPage();
      const monAdm = attachPageMonitors(pageAdm, redactor);
      try {
        await authenticateViaTokenInjection(pageAdm, servers.frontendUrl, { token: admSkw1Tok, user: admSkw1 }, redactor);
        await pageAdm.goto(`${servers.frontendUrl}/drive?space=${skw1UnitId}`, { waitUntil: "domcontentloaded" });

        await pageAdm.getByTestId("drive-btn-quota-modal").waitFor({ state: "visible", timeout: 15000 });
        await pageAdm.getByTestId("drive-btn-audit-modal").waitFor({ state: "visible", timeout: 15000 });
        await pageAdm.getByTestId("drive-btn-quota-modal").click();

        await pageAdm.getByTestId(`quota-unit-card-${skw1UnitId}`).waitFor({ state: "visible", timeout: 15000 });
        assert.strictEqual(await pageAdm.getByTestId(`quota-unit-card-${balaiUnitId}`).count(), 0);
        assert.strictEqual(await pageAdm.getByTestId(`quota-input-${skw1UnitId}`).count(), 0);
        assert.strictEqual(await pageAdm.getByTestId(`quota-save-${skw1UnitId}`).count(), 0);
        await pageAdm.getByText(/Mode pantau saja/i).waitFor({ state: "visible", timeout: 10000 });

        await pageAdm.setViewportSize({ width: 390, height: 844 });
        const overflowAdm = await pageAdm.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2);
        assert.strictEqual(overflowAdm, false, "Admin Kantor mobile 390x844 tidak boleh horizontal overflow");

        await pageAdm.keyboard.press("Escape");
        await pageAdm.getByTestId(`quota-unit-card-${skw1UnitId}`).waitFor({ state: "hidden", timeout: 10000 });
        await pageAdm.getByTestId("drive-btn-audit-modal").click();
        await pageAdm.getByText("Drive Unit Quota Updated").first().waitFor({ state: "visible", timeout: 15000 });
        monAdm.assertClean(true);
      } finally {
        await ctxAdm.close();
      }

      // -----------------------------------------------------------------
      // 3. Regular User: Zero Admin Quota/Audit UI & 403 Direct API
      // -----------------------------------------------------------------
      const ctxUsr = await newContext({ viewport: { width: 1280, height: 800 } });
      const pageUsr = await ctxUsr.newPage();
      const monUsr = attachPageMonitors(pageUsr, redactor);
      try {
        await authenticateViaTokenInjection(pageUsr, servers.frontendUrl, { token: uBalaiTok, user: uBalai }, redactor);
        await pageUsr.goto(`${servers.frontendUrl}/drive`, { waitUntil: "domcontentloaded" });
        await pageUsr.getByRole("button", { name: "Segarkan data Drive" }).waitFor({ state: "visible", timeout: 15000 });

        assert.strictEqual(await pageUsr.getByTestId("drive-btn-quota-modal").count(), 0);
        assert.strictEqual(await pageUsr.getByTestId("drive-btn-audit-modal").count(), 0);

        assert.strictEqual((await apiJson(servers.backendUrl, uBalaiTok, "GET", "/api/drive/admin/quotas")).status, 403);
        assert.strictEqual((await apiJson(servers.backendUrl, uBalaiTok, "PUT", `/api/drive/admin/units/${balaiUnitId}/quota`, { storage_quota_bytes: origSkw1QuotaBytes })).status, 403);
        assert.strictEqual((await apiJson(servers.backendUrl, uBalaiTok, "GET", "/api/drive/admin/audit-logs")).status, 403);
        monUsr.assertClean(true);
      } finally {
        await ctxUsr.close();
      }

      recorder.addCase("TC-6G-QUOTA-AUDIT-UI", "Stage 6G", "UI Modal Kuota Kantor & Log Audit terintegrasi di /drive (3 role, read-only Admin Kantor, dark mode, mobile)", "PASS");
      return { verified_roles: ["super_admin", "office_admin", "user"] };
    } finally {
      await apiJson(servers.backendUrl, saToken, "PUT", `/api/drive/admin/units/${skw1UnitId}/quota`, {
        storage_quota_bytes: origSkw1QuotaBytes,
      });
    }
  });
}

if (require.main === module) {
  runSuite()
    .then((res) => {
      console.log(JSON.stringify({ suite_id: res.suite_id, suite_passed: res.suite_passed, counts: res.counts, cleanup: res.cleanup }, null, 2));
      process.exit(res.suite_passed ? 0 : 1);
    })
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
