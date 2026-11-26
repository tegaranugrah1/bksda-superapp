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
  return runStandaloneOrShared("stage4-08-lifecycle-handover", sharedCtx, async (ctx) => {
    const { servers, accounts, fixtures, topology, saToken, redactor, recorder, newContext } = ctx;
    const admSkw3 = accounts["ADM-SKW3"];
    const admBalai = accounts["ADM-BALAI"];
    const uMut = accounts["TMP-02"]; // SKW II Resort 05
    const uNonaktif = accounts["TMP-03"]; // SKW III Resort 10
    const uCand = accounts["TMP-04"]; // Balai
    const uBalai = accounts["USR-BALAI-1"];

    const balaiUnitId = Number(topology.units_by_slug["balai-samarinda"].id);
    const skw2UnitId = Number(topology.units_by_slug["skw-2-tenggarong"].id);
    const skw3UnitId = Number(topology.units_by_slug["skw-3-balikpapan"].id);
    const skw2Loc = topology.offices["skw-2-tenggarong"];

    const tokRes = runStage4Bridge("issue_tokens", {
      run_id: ctx.runId,
      user_ids: [admSkw3.user_id, admBalai.user_id, uMut.user_id, uNonaktif.user_id, uCand.user_id, uBalai.user_id],
    });
    const tokens = tokRes.tokens;
    Object.values(tokens).forEach((t) => redactor.register(t));
    const admSkw3Tok = tokens[String(admSkw3.user_id)];
    const uNonaktifTok = tokens[String(uNonaktif.user_id)];

    const ctxUi = await newContext();
    const page = await ctxUi.newPage();
    const mon = attachPageMonitors(page, redactor);

    try {
      // Seed personal folder + file untuk TMP-03 sebelum dinonaktifkan
      await authenticateViaTokenInjection(page, servers.frontendUrl, { token: uNonaktifTok, user: uNonaktif }, redactor);
      await page.goto(`${servers.frontendUrl}/drive?space=my`, { waitUntil: "domcontentloaded" });
      await uploadFileViaUi(page, fixtures.txt_valid.path, fixtures.txt_valid.filename);

      const privFileRow = runStage4Bridge("query_state", { kind: "files_by_name", name: fixtures.txt_valid.filename }).data
        .find((f) => Number(f.user_id) === Number(uNonaktif.user_id));
      assert(privFileRow, "TMP-03 uploaded file must exist before deactivation");

      // TC-408-01: Deaktivasi lifecycle TMP-03 -> token lama 401 -> UI Handover Arsip Nonaktif oleh ADM-SKW3
      const deactRes = await apiJson(servers.backendUrl, saToken, "POST", `/api/kepegawaian/employees/${uNonaktif.employee_id}/lifecycle`, {
        action: "deactivate",
        inactive_reason: "pensiun",
        inactive_effective_date: new Date().toISOString().slice(0, 10),
        notes: "Uji lifecycle E2E Stage 4",
      });
      assert.strictEqual(deactRes.status, 200, `Lifecycle deactivate failed: ${deactRes.text}`);
      const revokedTokRes = await apiJson(servers.backendUrl, uNonaktifTok, "GET", "/api/drive?space=my");
      assert.strictEqual(revokedTokRes.status, 401, "Deactivated employee token must return 401 immediately");

      // Cross-office ADM-BALAI must NOT see TMP-03 in inactive-owners list or execute handover
      const balaiInactive = await apiJson(servers.backendUrl, tokens[String(admBalai.user_id)], "GET", "/api/drive/admin/inactive-owners");
      assert.strictEqual(balaiInactive.status, 200);
      assert.strictEqual(
        (balaiInactive.json?.data || []).some((o) => Number(o.id) === Number(uNonaktif.user_id)),
        false,
        "ADM-BALAI must not see inactive owner from SKW III"
      );

      // Owning ADM-SKW3 logs into Drive UI, opens Arsip Nonaktif, executes handover to SKW III unit / recipient
      await authenticateViaTokenInjection(page, servers.frontendUrl, { token: admSkw3Tok, user: admSkw3 }, redactor);
      await page.goto(`${servers.frontendUrl}/drive?space=${skw3UnitId}`, { waitUntil: "domcontentloaded" });
      await page.getByRole("button", { name: "Arsip Nonaktif" }).click();
      const hoDlg = page.locator('[role="dialog"]').last();
      await hoDlg.getByText(/Serah Terima Arsip Drive Nonaktif/i).waitFor({ state: "visible", timeout: 10000 });

      const hoSelects = hoDlg.locator("select");
      await hoSelects.nth(0).waitFor({ state: "visible", timeout: 15000 });
      await hoSelects.nth(0).selectOption(String(uNonaktif.user_id));
      await hoSelects.nth(1).selectOption(String(admSkw3.user_id));
      if ((await hoSelects.count()) > 2) {
        const optVals = await hoSelects.nth(2).locator("option").evaluateAll((opts) => opts.map((o) => o.value).filter(Boolean));
        if (optVals.includes(String(skw3UnitId))) {
          await hoSelects.nth(2).selectOption(String(skw3UnitId));
        }
      }
      await captureSanitizedScreenshot(page, "stage4-08-handover-dialog.png");
      await hoDlg.getByRole("button", { name: /Alihkan Arsip/i }).click();
      await hoDlg.waitFor({ state: "hidden", timeout: 20000 });

      // Verify ownership moved away from inactive uNonaktif
      const afterHoFile = runStage4Bridge("query_state", { kind: "file", file_id: privFileRow.id }).data;
      assert.notStrictEqual(Number(afterHoFile.user_id || 0), Number(uNonaktif.user_id), "File ownership must transfer from inactive owner");
      recorder.addCase("TC-408-01", "Phase 12", "Penonaktifan lifecycle pegawai (401 token lama) & serah terima Arsip Nonaktif via UI scoped ke Admin Kantor terkait", "PASS");

      // TC-408-02: Mutasi pegawai/admin (TMP-04 dari Balai ke SKW II via PUT /employees/{id}) -> gugur admin lama, nol auto-promosi SKW II
      const promCand = await apiJson(servers.backendUrl, saToken, "PUT", `/api/kepegawaian/employees/${uCand.employee_id}/access`, {
        role: "admin",
        is_active: true,
        access_modules: ["drive"],
        module_roles: { drive: "admin" },
        drive_admin_unit_id: balaiUnitId,
      });
      assert.strictEqual(promCand.status, 200);
      const empCandDb = runStage4Bridge("query_state", { kind: "user", user_id: uCand.user_id }).data;
      const mutRes = await apiJson(servers.backendUrl, saToken, "PUT", `/api/kepegawaian/employees/${uCand.employee_id}`, {
        nama_lengkap: empCandDb.employee.nama_lengkap,
        nip: empCandDb.employee.nip,
        location_id: skw2Loc.id,
        satuan_kerja: skw2Loc.name,
        is_active: true,
      });
      assert.strictEqual(mutRes.status, 200, `Employee mutation failed: ${mutRes.text}`);

      const candOldDenied = await apiJson(servers.backendUrl, tokens[String(uCand.user_id)], "GET", `/api/drive?space=${balaiUnitId}`);
      assert.strictEqual(candOldDenied.status, 403, "Mutated employee must lose Balai office access immediately");
      const candNewUnit = await apiJson(servers.backendUrl, tokens[String(uCand.user_id)], "GET", `/api/drive?space=${skw2UnitId}`);
      assert.strictEqual(candNewUnit.status, 200);
      const skw2Entry = (candNewUnit.json?.units || []).find((u) => Number(u.id) === skw2UnitId);
      assert.notStrictEqual(skw2Entry?.role, "office_admin", "Relocated employee must NOT auto-promote to office_admin in destination office");
      recorder.addCase("TC-408-02", "Phase 12", "Mutasi kantor pegawai: hak Admin Kantor asal gugur & tanpa auto-promosi di SKW II tujuan", "PASS");

      // TC-408-03: Transfer kepemilikan file antar pengguna & sinkronisasi Master Lokasi sementara
      const balaiPersonalFolder = await apiJson(servers.backendUrl, tokens[String(uBalai.user_id)], "POST", "/api/drive/folders", {
        name: `E2E_OWN_XFER_${ctx.runId}`,
      });
      assert.strictEqual(balaiPersonalFolder.status, 201);
      const xferRes = await apiJson(
        servers.backendUrl,
        tokens[String(uBalai.user_id)],
        "POST",
        `/api/drive/folder/${balaiPersonalFolder.json.folder.id}/transfer-ownership`,
        { target_user_id: accounts["USR-BALAI-2"].user_id }
      );
      assert.strictEqual(xferRes.status, 200);

      const locCreate = await apiJson(servers.backendUrl, saToken, "POST", "/api/locations", {
        name: `Ruangan E2E Temp ${ctx.runId}`,
        code: `ruang_e2e_${ctx.runId.slice(-8)}`,
        location_type: "room",
        parent_id: topology.offices["balai-samarinda"].id,
      });
      assert.strictEqual(locCreate.status, 201, `Location create failed: ${locCreate.text}`);
      const locId = locCreate.json.data.id;
      const locFolders = runStage4Bridge("query_state", { kind: "folders_by_scope", unit_id: balaiUnitId, folder_scope: "ruangan" }).data;
      assert(locFolders.some((f) => String(f.location_id) === String(locId)), "Master Lokasi room create must sync DriveFolder");
      const locDeact = await apiJson(servers.backendUrl, saToken, "PUT", `/api/locations/${locId}`, {
        name: `Ruangan E2E Temp ${ctx.runId}`,
        code: locCreate.json.data.code,
        location_type: "room",
        parent_id: topology.offices["balai-samarinda"].id,
        is_active: false,
      });
      assert.strictEqual(locDeact.status, 200);
      recorder.addCase("TC-408-03", "Phase 11", "Transfer kepemilikan folder & sinkronisasi CRUD Master Lokasi ke hirarki Drive", "PASS");

      mon.assertClean(true);
      return { monitors: mon.getSummary() };
    } finally {
      await ctxUi.close();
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
