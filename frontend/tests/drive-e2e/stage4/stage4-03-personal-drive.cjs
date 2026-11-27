const assert = require("assert");
const {
  attachPageMonitors,
  apiJson,
  loginViaUi,
  authenticateViaTokenInjection,
  uploadFileViaUi,
  captureSanitizedScreenshot,
  runStandaloneOrShared,
} = require("./helpers/stage4-runtime.cjs");
const { runStage4Bridge } = require("./helpers/stage4-php-bridge.cjs");

async function runSuite(sharedCtx = null) {
  return runStandaloneOrShared("stage4-03-personal-drive", sharedCtx, async (ctx) => {
    const { servers, accounts, credentials, fixtures, saToken, redactor, recorder, newContext } = ctx;
    const owner = accounts["USR-BALAI-1"];
    const admBalai = accounts["ADM-BALAI"];
    const sa = accounts["SA-01"];

    const ctxOwner = await newContext();
    const page = await ctxOwner.newPage();
    const mon = attachPageMonitors(page, redactor);

    try {
      const loginRes = await loginViaUi(page, servers.frontendUrl, credentials["USR-BALAI-1"], redactor);
      await page.goto(`${servers.frontendUrl}/drive?space=my`, { waitUntil: "domcontentloaded" });
      await page.getByRole("button", { name: "Folder Baru" }).waitFor({ state: "visible", timeout: 15000 });

      const quotaBefore = Number(
        (await apiJson(servers.backendUrl, loginRes.token, "GET", "/api/drive?space=my")).json?.storage?.used_bytes || 0
      );

      // TC-403-01: Buat folder baru + subfolder tujuan di Drive Saya via UI
      const folderName = `E2E_MY_FOLDER_${ctx.runId}`;
      const destFolderName = `E2E_MY_DEST_${ctx.runId}`;
      for (const name of [folderName, destFolderName]) {
        await page.getByRole("button", { name: "Folder Baru" }).click();
        const modal = page.locator('[role="dialog"]').last();
        await modal.locator("input").first().fill(name);
        await modal.getByRole("button", { name: "Buat Folder" }).click();
        await page.getByText(name).first().waitFor({ state: "visible", timeout: 15000 });
      }
      recorder.addCase("TC-403-01", "Phase 06", "Buat folder di Drive Saya melalui UI", "PASS");

      // TC-403-02: Upload file via DriveUploadDialog UI & cek kuota berubah
      await uploadFileViaUi(page, fixtures.txt_valid.path, fixtures.txt_valid.filename);

      const quotaAfter = Number(
        (await apiJson(servers.backendUrl, loginRes.token, "GET", "/api/drive?space=my")).json?.storage?.used_bytes || 0
      );
      assert(quotaAfter >= quotaBefore + fixtures.txt_valid.size_bytes, "Personal Drive quota used_bytes must increase after upload");
      recorder.addCase("TC-403-02", "Phase 06", "Unggah file ke Drive Saya via UI & pembaruan kuota pribadi", "PASS", {
        quota_before: quotaBefore,
        quota_after: quotaAfter,
      });

      // Lookup file id for privacy checks later
      const dbFiles = runStage4Bridge("query_state", { kind: "files_by_name", name: fixtures.txt_valid.filename }).data;
      const myFile = dbFiles.find((f) => Number(f.user_id) === Number(owner.user_id) && !f.unit_id);
      assert(myFile, "Uploaded personal file must exist in DB owned by USR-BALAI-1 without unit_id");

      // TC-403-03: Privacy strict: SA-01 dan ADM-BALAI dilarang mengakses file/folder pribadi user aktif (UI & API 403)
      const admTok = runStage4Bridge("issue_tokens", { run_id: ctx.runId, user_ids: [admBalai.user_id] }).tokens[
        String(admBalai.user_id)
      ];
      redactor.register(admTok);

      for (const [label, tok] of [
        ["SA-01", saToken],
        ["ADM-BALAI", admTok],
      ]) {
        const res = await apiJson(servers.backendUrl, tok, "GET", `/api/drive/files/${myFile.id}/url`);
        assert.strictEqual(res.status, 403, `${label} must get 403 when requesting private personal file of active user`);
      }

      // Check UI of SA-01 does not list user's personal file
      const ctxSa = await newContext();
      const pageSa = await ctxSa.newPage();
      const monSa = attachPageMonitors(pageSa, redactor);
      try {
        await authenticateViaTokenInjection(pageSa, servers.frontendUrl, { token: saToken, user: sa }, redactor);
        await pageSa.goto(`${servers.frontendUrl}/drive?space=my`, { waitUntil: "domcontentloaded" });
        await pageSa.waitForTimeout(800);
        const saVisible = await pageSa.getByText(fixtures.txt_valid.filename).count();
        assert.strictEqual(saVisible, 0, "SA-01 personal Drive must never expose USR-BALAI-1 files");
        monSa.assertClean(true);
      } finally {
        await ctxSa.close();
      }
      recorder.addCase("TC-403-03", "Phase 06", "Privasi mutlak Drive Saya: SA-01 & Admin Kantor ditolak (403) dan tidak melihat file pribadi pegawai", "PASS");

      // TC-403-04: Star, Rename, Move ke subfolder via DriveMoveDialog, Trash, Restore, Force Delete, & Empty Trash via UI
      await page.getByRole("button", { name: `Beri bintang berkas ${fixtures.txt_valid.filename}` }).click();
      await page.waitForTimeout(400);

      const renamedFile = `renamed_${fixtures.txt_valid.filename}`;
      await page.getByRole("button", { name: `Opsi berkas ${fixtures.txt_valid.filename}` }).click();
      await page.getByRole("menuitem", { name: "Ganti Nama" }).click();
      const renDlg = page.locator('[role="dialog"]').last();
      await renDlg.locator("input").first().fill(renamedFile);
      await renDlg.getByRole("button", { name: "Simpan Perubahan" }).click();
      await page.getByText(renamedFile).first().waitFor({ state: "visible", timeout: 15000 });

      // Move via DriveMoveDialog
      await page.getByRole("button", { name: `Opsi berkas ${renamedFile}` }).click();
      await page.getByRole("menuitem", { name: "Pindahkan ke..." }).click();
      const moveDlg = page.locator('[role="dialog"]').last();
      await moveDlg.getByText(destFolderName).first().click();
      await moveDlg.getByRole("button", { name: "Pindahkan ke Sini" }).click();
      await page.waitForTimeout(700);

      const sideNav = page.locator('nav[aria-label="Ruang penyimpanan BKSDA Drive"]');
      const awaitApiClick = async (method, predicate, action) => {
        const respPromise = page.waitForResponse(
          (r) =>
            r.request().method() === method &&
            r.status() === 200 &&
            (typeof predicate === "string" ? r.url().includes(predicate) : predicate(r.url())),
          { timeout: 20000 }
        );
        await action();
        await respPromise;
      };
      const openSpace = async (buttonName, spaceKey) => {
        const matcher =
          spaceKey === "trash"
            ? (url) => url.includes("/api/drive") && url.includes("filter=trash")
            : (url) => url.includes("/api/drive") && url.includes(`space=${spaceKey}`) && !url.includes("filter=");
        await awaitApiClick("GET", matcher, () =>
          sideNav.getByRole("button", { name: buttonName }).click()
        );
      };

      // Buka destFolder, pindahkan ke Sampah, pulihkan, lalu ke Sampah & Kosongkan Sampah
      await page.getByText(destFolderName).first().dblclick().catch(async () => {
        await page.getByRole("button", { name: destFolderName }).first().click();
      });
      await page.getByText(renamedFile).first().waitFor({ state: "visible", timeout: 15000 });
      await page.getByRole("button", { name: `Opsi berkas ${renamedFile}` }).click();
      await awaitApiClick("DELETE", "/api/drive/file/", () =>
        page.getByRole("menuitem", { name: /Buang ke Sampah/i }).click()
      );

      await openSpace("Sampah", "trash");
      await page.getByText(renamedFile).first().waitFor({ state: "visible", timeout: 15000 });
      await page.getByRole("button", { name: `Opsi berkas ${renamedFile}` }).click();
      await awaitApiClick("POST", "/restore", () =>
        page.getByRole("menuitem", { name: "Pulihkan" }).click()
      );

      // Kembali ke Drive Saya -> destFolder -> Trash lagi lalu Force Delete permanen
      await openSpace("Drive Saya", "my");
      await page.getByText(destFolderName).first().waitFor({ state: "visible", timeout: 15000 });
      await page.getByText(destFolderName).first().click();
      await page.getByText(renamedFile).first().waitFor({ state: "visible", timeout: 15000 });
      await page.getByRole("button", { name: `Opsi berkas ${renamedFile}` }).click();
      await awaitApiClick("DELETE", "/api/drive/file/", () =>
        page.getByRole("menuitem", { name: /Buang ke Sampah/i }).click()
      );

      await openSpace("Sampah", "trash");
      await page.getByRole("button", { name: /Kosongkan Sampah/i }).waitFor({ state: "visible", timeout: 15000 });
      await page.getByText(renamedFile).first().waitFor({ state: "visible", timeout: 15000 });
      await page.getByRole("button", { name: `Opsi berkas ${renamedFile}` }).click();
      await page.getByRole("menuitem", { name: "Hapus Permanen" }).click();
      await awaitApiClick("DELETE", "/force", () =>
        page.getByRole("button", { name: /Ya, Hapus Permanen/i }).click()
      );

      // Trash folder & Empty Trash
      await openSpace("Drive Saya", "my");
      await page.getByText(folderName).first().waitFor({ state: "visible", timeout: 15000 });
      await page.getByRole("button", { name: `Opsi folder ${folderName}` }).click();
      await awaitApiClick("DELETE", "/api/drive/folder/", () =>
        page.getByRole("menuitem", { name: /Buang ke Sampah/i }).click()
      );

      await openSpace("Sampah", "trash");
      await page.getByRole("button", { name: /Kosongkan Sampah/i }).waitFor({ state: "visible", timeout: 15000 });
      await page.getByRole("button", { name: /Kosongkan Sampah/i }).click();
      await awaitApiClick("DELETE", "/api/drive/trash/empty", () =>
        page.getByRole("button", { name: /Ya, Kosongkan Sampah/i }).click()
      );
      await page.waitForTimeout(300);

      await captureSanitizedScreenshot(page, "stage4-03-personal-empty-trash.png");
      const quotaEnd = Number(
        (await apiJson(servers.backendUrl, loginRes.token, "GET", "/api/drive?space=my")).json?.storage?.used_bytes || 0
      );
      assert.strictEqual(quotaEnd, quotaBefore, "Quota must return cleanly after permanent deletion / empty trash");
      recorder.addCase("TC-403-04", "Phase 06", "CRUD lengkap UI Drive Saya (rename, star, move, trash, restore, force-delete, empty-trash) & kuota kembali bersih", "PASS");

      mon.assertClean(true);
      return { monitors: mon.getSummary() };
    } finally {
      await ctxOwner.close();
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
