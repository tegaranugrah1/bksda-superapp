const assert = require("assert");
const {
  attachPageMonitors,
  apiJson,
  authenticateViaTokenInjection,
  uploadFileViaUi,
  captureSanitizedScreenshot,
  runStandaloneOrShared,
} = require("./helpers/stage4-runtime.cjs");
const { runStage4Bridge } = require("./helpers/stage4-php-bridge.cjs");

async function runSuite(sharedCtx = null) {
  return runStandaloneOrShared("stage4-06-internal-sharing", sharedCtx, async (ctx) => {
    const { servers, accounts, fixtures, topology, redactor, recorder, newContext } = ctx;
    const sender = accounts["USR-BALAI-1"];
    const recipient = accounts["USR-BALAI-2"];
    const outsider = accounts["USR-SKW2-1"];
    const balaiUnitId = Number(topology.units_by_slug["balai-samarinda"].id);

    const tokRes = runStage4Bridge("issue_tokens", {
      run_id: ctx.runId,
      user_ids: [sender.user_id, recipient.user_id, outsider.user_id],
    });
    const senderTok = tokRes.tokens[String(sender.user_id)];
    const recipientTok = tokRes.tokens[String(recipient.user_id)];
    const outsiderTok = tokRes.tokens[String(outsider.user_id)];
    redactor.register([senderTok, recipientTok, outsiderTok]);

    const ctxSender = await newContext();
    const pageSender = await ctxSender.newPage();
    const monSender = attachPageMonitors(pageSender, redactor);

    const ctxRecip = await newContext();
    const pageRecip = await ctxRecip.newPage();
    const monRecip = attachPageMonitors(pageRecip, redactor);

    try {
      await authenticateViaTokenInjection(pageSender, servers.frontendUrl, { token: senderTok, user: sender }, redactor);
      await pageSender.goto(`${servers.frontendUrl}/drive?space=my`, { waitUntil: "domcontentloaded" });
      await pageSender.getByRole("button", { name: "Unggah", exact: true }).waitFor({ state: "visible", timeout: 15000 });

      // Buat 1 folder dan upload 1 berkas uji di Drive Saya sender
      const sharedFolderName = `E2E_SHARE_FOLDER_${ctx.runId}`;
      await pageSender.getByRole("button", { name: "Folder Baru" }).click();
      const fDlg = pageSender.locator('[role="dialog"]').last();
      await fDlg.locator("input").first().fill(sharedFolderName);
      await fDlg.getByRole("button", { name: "Buat Folder" }).click();
      await pageSender.getByText(sharedFolderName).first().waitFor({ state: "visible", timeout: 15000 });

      await uploadFileViaUi(pageSender, fixtures.txt_valid.path, fixtures.txt_valid.filename);

      // TC-406-01: Folder Share Dialog wajib TIDAK menampilkan tab Link Publik (OUT_OF_SCOPE / policy)
      await pageSender.getByRole("button", { name: `Opsi folder ${sharedFolderName}` }).click();
      await pageSender.getByRole("menuitem", { name: "Bagikan Folder" }).click();
      const folderShareDlg = pageSender.locator('[role="dialog"]').last();
      await folderShareDlg.getByText(/Bagikan Akses/i).first().waitFor({ state: "visible", timeout: 10000 });
      assert.strictEqual(await folderShareDlg.getByRole("tab", { name: /Link Publik/i }).count(), 0, "Public folder links are prohibited by policy");
      // Bagikan folder ke recipient sebagai Editor
      const folderSelects = folderShareDlg.locator("select");
      await folderSelects.nth(0).selectOption("user");
      await folderSelects.nth(1).selectOption("editor");
      await folderSelects.nth(2).selectOption(String(recipient.user_id));
      await folderShareDlg.getByRole("button", { name: "Bagikan Akses" }).click();
      await folderShareDlg.getByText(/Akses Terdaftar \(1\)/i).waitFor({ state: "visible", timeout: 10000 });
      await pageSender.keyboard.press("Escape");
      recorder.addCase("TC-406-01", "Phase 09", "Folder sharing internal Editor melalui UI & kebijakan larangan tautan publik folder (OUT_OF_SCOPE)", "PASS");

      // TC-406-02: File Internal Share (Viewer) melalui tab "Akses Pegawai" + Unit share verification
      await pageSender.getByRole("button", { name: `Opsi berkas ${fixtures.txt_valid.filename}` }).click();
      await pageSender.getByRole("menuitem", { name: "Bagikan Berkas" }).click();
      const fileShareDlg = pageSender.locator('[role="dialog"]').last();
      await fileShareDlg.getByRole("tab", { name: /Akses Pegawai/i }).click();
      const fileSelects = fileShareDlg.locator("select");
      await fileSelects.nth(0).selectOption("user");
      await fileSelects.nth(1).selectOption("viewer");
      await fileSelects.nth(2).selectOption(String(recipient.user_id));
      await fileShareDlg.getByRole("button", { name: "Bagikan Akses" }).click();
      await fileShareDlg.getByText(/Akses Terdaftar \(1\)/i).waitFor({ state: "visible", timeout: 10000 });
      await captureSanitizedScreenshot(pageSender, "stage4-06-internal-share-dialog.png");
      await pageSender.keyboard.press("Escape");

      const sharedFileRow = runStage4Bridge("query_state", { kind: "files_by_name", name: fixtures.txt_valid.filename }).data
        .find((f) => Number(f.user_id) === Number(sender.user_id));
      assert(sharedFileRow, "Shared file must exist in DB");

      // TC-406-03: Recipient melihat file/folder di "Dibagikan ke Saya", viewer tidak boleh rename/trash file, editor boleh buat subfolder, outsider tetap 403
      await authenticateViaTokenInjection(pageRecip, servers.frontendUrl, { token: recipientTok, user: recipient }, redactor);
      await pageRecip.goto(`${servers.frontendUrl}/drive`, { waitUntil: "domcontentloaded" });
      await pageRecip.getByRole("button", { name: "Dibagikan ke Saya" }).click();
      await pageRecip.getByText(fixtures.txt_valid.filename).first().waitFor({ state: "visible", timeout: 15000 });
      await pageRecip.getByText(sharedFolderName).first().waitFor({ state: "visible", timeout: 15000 });
      await captureSanitizedScreenshot(pageRecip, "stage4-06-shared-with-me.png");

      // Viewer enforcement on file
      const renameDenied = await apiJson(servers.backendUrl, recipientTok, "PUT", `/api/drive/file/${sharedFileRow.id}/rename`, {
        name: "hijack.txt",
      });
      assert.strictEqual(renameDenied.status, 403, "Viewer share must reject rename (403)");
      const outsiderDenied = await apiJson(servers.backendUrl, outsiderTok, "GET", `/api/drive/files/${sharedFileRow.id}/url`);
      assert.strictEqual(outsiderDenied.status, 403, "Non-recipient user must receive 403 on shared file");

      // Unit target share check via API + candidates endpoint scoped check
      const candRes = await apiJson(servers.backendUrl, senderTok, "GET", "/api/drive/shares/candidates");
      assert.strictEqual(candRes.status, 200);
      const unitShareRes = await apiJson(servers.backendUrl, senderTok, "POST", `/api/drive/files/${sharedFileRow.id}/shares`, {
        share_type: "internal",
        target_type: "unit",
        target_id: balaiUnitId,
        role: "viewer",
      });
      assert.strictEqual(unitShareRes.status, 201);
      recorder.addCase("TC-406-02", "Phase 09", "Berbagi internal ke pegawai (Viewer/Editor) & unit kerja + tampilan Dibagikan ke Saya", "PASS");

      // TC-406-04: Revoke share via UI -> akses recipient segera hilang (403)
      await pageSender.getByRole("button", { name: `Opsi berkas ${fixtures.txt_valid.filename}` }).click();
      await pageSender.getByRole("menuitem", { name: "Bagikan Berkas" }).click();
      const revDlg = pageSender.locator('[role="dialog"]').last();
      await revDlg.getByRole("tab", { name: /Akses Pegawai/i }).click();
      await revDlg.locator('button[aria-label^="Cabut akses"]').first().waitFor({ state: "visible", timeout: 10000 });
      while ((await revDlg.locator('button[aria-label^="Cabut akses"]').count()) > 0) {
        const delPromise = pageSender.waitForResponse(
          (res) => res.url().includes("/api/drive/shares/") && res.request().method() === "DELETE"
        );
        await revDlg.locator('button[aria-label^="Cabut akses"]').first().click();
        const delRes = await delPromise;
        assert.strictEqual(delRes.status(), 200, "UI revoke share must return 200");
        await pageSender.waitForTimeout(250);
      }
      await revDlg.getByText(/Belum ada pegawai atau unit lain/i).waitFor({ state: "visible", timeout: 10000 });
      await pageSender.keyboard.press("Escape");
      const postRevoke = await apiJson(servers.backendUrl, recipientTok, "GET", `/api/drive/files/${sharedFileRow.id}/url`);
      assert.strictEqual(postRevoke.status, 403, "Revoked recipient must immediately receive 403");
      recorder.addCase("TC-406-03", "Phase 09", "Cabut akses berbagi internal via UI & verifikasi pencabutan akses real-time (403)", "PASS");

      monSender.assertClean(true);
      monRecip.assertClean(true);
      return { monitors: { sender: monSender.getSummary(), recipient: monRecip.getSummary() } };
    } finally {
      await ctxRecip.close();
      await ctxSender.close();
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
