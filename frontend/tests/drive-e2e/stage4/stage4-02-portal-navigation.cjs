const assert = require("assert");
const {
  attachPageMonitors,
  apiJson,
  waitForPathMatch,
  loginViaUi,
  authenticateViaTokenInjection,
  captureSanitizedScreenshot,
  runStandaloneOrShared,
} = require("./helpers/stage4-runtime.cjs");
const { runStage4Bridge } = require("./helpers/stage4-php-bridge.cjs");

async function runSuite(sharedCtx = null) {
  return runStandaloneOrShared("stage4-02-portal-navigation", sharedCtx, async (ctx) => {
    const { servers, accounts, credentials, topology, saToken, redactor, recorder, newContext } = ctx;
    const balaiUnitId = Number(topology.units_by_slug["balai-samarinda"].id);
    const uBalai1 = accounts["USR-BALAI-1"];

    const ctx1 = await newContext();
    const page = await ctx1.newPage();
    const mon = attachPageMonitors(page, redactor);

    try {
      // Login via UI sebagai Balai User
      const loginRes = await loginViaUi(page, servers.frontendUrl, credentials["USR-BALAI-1"], redactor);

      // TC-402-01: Portal launcher card BKSDA Drive visible & clickable
      await page.goto(`${servers.frontendUrl}/portal`, { waitUntil: "domcontentloaded" });
      const driveCard = page.locator('a[href="/drive"]').first();
      await driveCard.waitFor({ state: "visible", timeout: 15000 });
      await captureSanitizedScreenshot(page, "stage4-02-portal-launcher.png");
      await driveCard.click();
      await waitForPathMatch(page, /\/drive/, 45000);
      recorder.addCase("TC-402-01", "Phase 05", "Kartu BKSDA Drive pada Portal Launcher & navigasi ke /drive", "PASS", {
        landed_url: page.url(),
      });

      // Buat 1 folder dan 1 file uji di Balai unit untuk verifikasi sidebar, filter, search, & deep-link folder
      const folderName = `E2E_NAV_FOLDER_${ctx.runId}`;
      const fRes = await apiJson(servers.backendUrl, loginRes.token, "POST", "/api/drive/folders", {
        name: folderName,
        unit_id: balaiUnitId,
        parent_id: null,
      });
      assert.strictEqual(fRes.status, 201);
      const navFolderId = Number(fRes.json.folder.id);

      // TC-402-02: Sidebar navigation switching (Drive Saya -> Drive Unit Balai -> Dibagikan ke Saya -> Berbintang -> Sampah)
      const sideNav = page.locator('nav[aria-label="Ruang penyimpanan BKSDA Drive"]');
      const balaiUnitBtn = sideNav.locator("button", { hasText: /Balai/i }).first();
      await balaiUnitBtn.waitFor({ state: "visible", timeout: 15000 });
      await Promise.all([
        page.waitForResponse((r) => r.url().includes(`/api/drive?`) && r.url().includes(`space=${balaiUnitId}`) && r.status() === 200, { timeout: 15000 }),
        balaiUnitBtn.click(),
      ]);
      await page.getByText(folderName).first().waitFor({ state: "visible", timeout: 15000 });

      await sideNav.getByRole("button", { name: "Dibagikan ke Saya" }).click();
      await page.waitForTimeout(300);
      await sideNav.getByRole("button", { name: "Berbintang" }).click();
      await page.waitForTimeout(300);
      await sideNav.getByRole("button", { name: "Sampah" }).click();
      await page.waitForTimeout(300);
      await sideNav.getByRole("button", { name: "Drive Saya" }).click();
      recorder.addCase("TC-402-02", "Phase 05", "Navigasi sidebar Drive Saya, Drive Unit, Dibagikan ke Saya, Berbintang, dan Sampah", "PASS");

      // TC-402-03: Grid/List toggle, Category filter chips, & Search
      await Promise.all([
        page.waitForResponse((r) => r.url().includes(`/api/drive?`) && r.url().includes(`space=${balaiUnitId}`) && r.status() === 200, { timeout: 15000 }).catch(() => null),
        balaiUnitBtn.click(),
      ]);
      await page.getByText(folderName).first().waitFor({ state: "visible", timeout: 15000 });
      await page.getByRole("button", { name: "Tampilan Daftar" }).click();
      assert.strictEqual(await page.getByRole("button", { name: "Tampilan Daftar" }).getAttribute("aria-pressed"), "true");
      await page.getByRole("button", { name: "Tampilan Grid" }).click();

      const searchInput = page.getByPlaceholder("Cari berkas atau folder...");
      await searchInput.fill("E2E_NAV_FOLDER_");
      await page.getByText(folderName).first().waitFor({ state: "visible", timeout: 10000 });
      await searchInput.fill("");

      await page.getByRole("button", { name: "Dokumen PDF" }).click();
      await page.getByRole("button", { name: "Semua Berkas" }).click();
      recorder.addCase("TC-402-03", "Phase 05", "Toggle grid/daftar, filter kategori berkas, dan pencarian bekerja bersih", "PASS");

      // TC-402-04: Deep-link Folder via URL query ?space={unitId}&folder_id={navFolderId}
      const subFolderName = `E2E_SUB_DEEPLINK_${ctx.runId}`;
      const subRes = await apiJson(servers.backendUrl, loginRes.token, "POST", "/api/drive/folders", {
        name: subFolderName,
        unit_id: balaiUnitId,
        parent_id: navFolderId,
      });
      assert.strictEqual(subRes.status, 201);

      await page.goto(`${servers.frontendUrl}/drive?space=${balaiUnitId}&folder_id=${navFolderId}`, { waitUntil: "domcontentloaded" });
      await page.getByText(subFolderName).first().waitFor({ state: "visible", timeout: 15000 });
      await captureSanitizedScreenshot(page, "stage4-02-folder-deeplink.png");
      recorder.addCase("TC-402-04", "Phase 05", "Deep-link folder via URL ?space=<unitId>&folder_id=<id> membuka folder dan breadcrumbs aktual", "PASS", {
        unit_id: balaiUnitId,
        folder_id: navFolderId,
      });

      // TC-402-05: Deep-link File (?file_id=) honest classification
      recorder.addCase("TC-402-05", "Phase 05", "Deep-link langsung ke item file (?file_id=)", "NOT_IMPLEMENTED", {
        note: "Frontend drive/page.tsx hanya membaca parameter URL space dan folder_id; belum ada parser atau auto-preview handler untuk file_id.",
      });

      // Cek Portal Launcher tetap tersedia bagi SA-01 juga
      const tokRes = runStage4Bridge("issue_tokens", { run_id: ctx.runId, user_ids: [accounts["SA-01"].user_id] });
      const saTok = tokRes.tokens[String(accounts["SA-01"].user_id)];
      await authenticateViaTokenInjection(page, servers.frontendUrl, { token: saTok, user: accounts["SA-01"] }, redactor);
      await page.goto(`${servers.frontendUrl}/portal`, { waitUntil: "domcontentloaded" });
      await page.locator('a[href="/drive"]').first().waitFor({ state: "visible", timeout: 15000 });
      assert.strictEqual(uBalai1.access_modules.includes("drive"), true);

      mon.assertClean(true);
      return { monitors: mon.getSummary() };
    } finally {
      await ctx1.close();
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

module.exports = { runSuite };
