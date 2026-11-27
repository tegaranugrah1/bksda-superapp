const assert = require("assert");
const {
  attachPageMonitors,
  apiJson,
  authenticateViaTokenInjection,
  captureSanitizedScreenshot,
  runStandaloneOrShared,
} = require("./helpers/stage4-runtime.cjs");
const { runStage4Bridge } = require("./helpers/stage4-php-bridge.cjs");

async function runSuite(sharedCtx = null) {
  return runStandaloneOrShared("stage4-09-autoarchive", sharedCtx, async (ctx) => {
    const { servers, accounts, fixtures, topology, saToken, redactor, recorder, newContext } = ctx;
    const admSkw1 = accounts["ADM-SKW1"];
    const admSkw2 = accounts["ADM-SKW2"];
    const admSkw3 = accounts["ADM-SKW3"];
    const uSkw1 = accounts["USR-SKW1-1"];
    const uSkw1B = accounts["USR-SKW1-2"];
    const uSkw2 = accounts["USR-SKW2-1"];
    const skw1UnitId = Number(topology.units_by_slug["skw-1-berau"].id);

    // Ensure uSkw1 & uSkw1B have module access cleanly
    for (const acc of [uSkw1, uSkw1B]) {
      await apiJson(servers.backendUrl, saToken, "PUT", `/api/kepegawaian/employees/${acc.employee_id}/access`, {
        role: "user",
        is_active: true,
        access_modules: ["drive", "kepegawaian", "surat_tugas"],
        module_roles: { drive: "user", kepegawaian: "user", surat_tugas: "user" },
      });
    }

    const tokRes = runStage4Bridge("issue_tokens", {
      run_id: ctx.runId,
      user_ids: [admSkw1.user_id, admSkw2.user_id, admSkw3.user_id, uSkw1.user_id, uSkw1B.user_id, uSkw2.user_id],
    });
    const tokens = tokRes.tokens;
    Object.values(tokens).forEach((t) => redactor.register(t));
    const admSkw1Tok = tokens[String(admSkw1.user_id)];
    const uSkw1Tok = tokens[String(uSkw1.user_id)];

    // TC-409-01: Cuti AutoArchive + Replacement + Confidentiality Matrix + Locked UI Badge & API Protections
    const fs = require("fs");
    const pdfBytes = fs.readFileSync(fixtures.pdf_valid.path);
    const fd = new FormData();
    fd.append("nomor_pengajuan", `E2E-CUTI-${ctx.runId}`);
    fd.append("tanggal_pengajuan", new Date().toISOString().slice(0, 10));
    fd.append("jenis_cuti", "Cuti Sakit");
    fd.append("alasan_cuti", "Uji Browser E2E Stage 4 Arsip Cuti");
    fd.append("jumlah_hari", "1");
    fd.append("tanggal_mulai", new Date().toISOString().slice(0, 10));
    fd.append("tanggal_selesai", new Date().toISOString().slice(0, 10));
    fd.append("status", "DISETUJUI");
    fd.append("file_scan_surat_izin", new Blob([pdfBytes], { type: "application/pdf" }), "cuti-stage4.pdf");

    const cutiRes = await apiJson(
      servers.backendUrl,
      admSkw1Tok,
      "POST",
      `/api/kepegawaian/employees/${uSkw1.employee_id}/leave-records`,
      fd
    );
    assert.strictEqual(cutiRes.status, 201, `Create cuti failed: ${cutiRes.text}`);
    const cutiId = Number(cutiRes.json.data.id);

    const cutiFiles = runStage4Bridge("query_state", {
      kind: "archive_for_source",
      source_module: "cuti",
      source_id: String(cutiId),
    }).data;
    assert.strictEqual(cutiFiles.length, 1, "Cuti AutoArchive must create exactly 1 locked DriveFile");
    const cutiArchive = cutiFiles[0];
    assert.strictEqual(Boolean(cutiArchive.is_locked_archive), true);
    assert.strictEqual(Number(cutiArchive.unit_id), skw1UnitId);

    // Confidentiality Matrix: Owner, ADM-SKW1 (kepegawaian admin), SA-01 -> 200; Colleague, Cross-office, Non-HR Admin -> 403
    for (const [label, tok, expected] of [
      ["USR-SKW1-1 (subjek)", uSkw1Tok, 200],
      ["ADM-SKW1 (hr admin)", admSkw1Tok, 200],
      ["SA-01", saToken, 200],
      ["USR-SKW1-2 (rekan sekantor)", tokens[String(uSkw1B.user_id)], 403],
      ["USR-SKW2-1 (lintas kantor)", tokens[String(uSkw2.user_id)], 403],
      ["ADM-SKW2 (admin non-hr)", tokens[String(admSkw2.user_id)], 403],
      ["ADM-SKW3 (admin non-hr)", tokens[String(admSkw3.user_id)], 403],
    ]) {
      const check = await apiJson(servers.backendUrl, tok, "GET", `/api/drive/files/${cutiArchive.id}/url`);
      assert.strictEqual(check.status, expected, `Cuti confidentiality failed for ${label}: expected ${expected}, got ${check.status}`);
    }

    // Immutability checks on locked archive (even SA-01 receives 403)
    for (const [method, uri, body] of [
      ["DELETE", `/api/drive/file/${cutiArchive.id}`, undefined],
      ["PUT", `/api/drive/file/${cutiArchive.id}/rename`, { name: "tamper.pdf" }],
      ["POST", `/api/drive/files/${cutiArchive.id}/shares`, { share_type: "public" }],
    ]) {
      const deny = await apiJson(servers.backendUrl, saToken, method, uri, body);
      assert.strictEqual(deny.status, 403, `Locked archive mutation ${method} ${uri} must fail 403`);
    }

    // UI verification in Browser as ADM-SKW1: navigate into parent folder & check "Arsip Resmi" badge + hidden delete/rename options
    const ctxUi = await newContext();
    const page = await ctxUi.newPage();
    const mon = attachPageMonitors(page, redactor);
    try {
      await authenticateViaTokenInjection(page, servers.frontendUrl, { token: admSkw1Tok, user: admSkw1 }, redactor);
      await page.goto(`${servers.frontendUrl}/drive?space=${skw1UnitId}&folder_id=${cutiArchive.folder_id}`, {
        waitUntil: "domcontentloaded",
      });
      await page.getByText(cutiArchive.name).first().waitFor({ state: "visible", timeout: 15000 });
      await page.getByText(/Arsip Resmi/i).first().waitFor({ state: "visible", timeout: 10000 });
      await page.getByRole("button", { name: `Opsi berkas ${cutiArchive.name}` }).click();
      assert.strictEqual(await page.getByRole("menuitem", { name: "Ganti Nama" }).count(), 0, "Locked archive menu must hide Ganti Nama");
      assert.strictEqual(await page.getByRole("menuitem", { name: /Buang ke Sampah/i }).count(), 0, "Locked archive menu must hide Buang ke Sampah");
      await page.keyboard.press("Escape");
      await captureSanitizedScreenshot(page, "stage4-09-cuti-arsip-resmi.png");

      recorder.addCase("TC-409-01", "Phase 14", "AutoArchive Cuti DISETUJUI, badge Arsip Resmi di UI, imutabilitas (403), & matriks kerahasiaan", "PASS");

      // TC-409-02: Surat Tugas AutoArchive + Public Lintas SKW -> MANUAL_REVIEW_REQUIRED
      const stDate1 = new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10);
      const stDate2 = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
      const stFd = new FormData();
      stFd.append("nomor_surat", `E2E-ST-${ctx.runId}`);
      stFd.append("maksud_tujuan", "Patroli Terpadu Stage 4");
      stFd.append("tanggal_mulai", stDate1);
      stFd.append("tanggal_selesai", stDate1);
      stFd.append("sumber_dana", "DIPA");
      stFd.append("status", "pending");
      stFd.append("employees[0][id]", String(uSkw1.employee_id));
      stFd.append("file_surat", new Blob([pdfBytes], { type: "application/pdf" }), "st-stage4.pdf");
      const stRes = await apiJson(servers.backendUrl, uSkw1Tok, "POST", "/api/surat-tugas", stFd);
      assert.strictEqual(stRes.status, 201, `Create ST failed: ${stRes.text}`);

      const stPendingArchives = runStage4Bridge("query_state", {
        kind: "archive_for_source",
        source_module: "surat_tugas",
        source_id: String(stRes.json.data.id),
      }).data;
      assert.strictEqual(stPendingArchives.length, 0, "Pending Surat Tugas must not archive prematurely (DEF-06)");

      const stApproveRes = await apiJson(servers.backendUrl, admSkw1Tok, "PUT", `/api/surat-tugas/${stRes.json.data.id}/status`, {
        status: "approved",
      });
      assert.strictEqual(stApproveRes.status, 200, `Approve ST failed: ${stApproveRes.text}`);

      const stArchives = runStage4Bridge("query_state", {
        kind: "archive_for_source",
        source_module: "surat_tugas",
        source_id: String(stRes.json.data.id),
      }).data;
      assert.strictEqual(stArchives.length, 1);
      assert.strictEqual(Boolean(stArchives[0].is_locked_archive), true);

      // Lintas SKW ambiguous public submit -> pending tidak diarsipkan sampai disetujui -> MANUAL_REVIEW_REQUIRED
      const ambFd = new FormData();
      ambFd.append("nomor_surat", `E2E-ST-AMB-${ctx.runId}`);
      ambFd.append("maksud_tujuan", "Patroli Gabungan SKW I & SKW II");
      ambFd.append("tanggal_mulai", stDate2);
      ambFd.append("tanggal_selesai", stDate2);
      ambFd.append("sumber_dana", "DIPA");
      ambFd.append("employees[0][id]", String(uSkw1.employee_id));
      ambFd.append("employees[1][id]", String(uSkw2.employee_id));
      ambFd.append("file_surat", new Blob([pdfBytes], { type: "application/pdf" }), "st-ambig-stage4.pdf");
      const ambRes = await apiJson(servers.backendUrl, null, "POST", "/api/surat-tugas/submit", ambFd);
      assert.strictEqual(ambRes.status, 201);
      const ambPendingFiles = runStage4Bridge("query_state", {
        kind: "archive_for_source",
        source_module: "surat_tugas",
        source_id: String(ambRes.json.data.id),
      }).data;
      assert.strictEqual(ambPendingFiles.length, 0, "Public pending Surat Tugas must not archive prematurely (DEF-06)");

      const ambApproveRes = await apiJson(servers.backendUrl, saToken, "PUT", `/api/surat-tugas/${ambRes.json.data.id}/status`, {
        status: "approved",
      });
      assert.strictEqual(ambApproveRes.status, 200, `Approve ambiguous ST failed: ${ambApproveRes.text}`);

      const ambFiles = runStage4Bridge("query_state", {
        kind: "archive_for_source",
        source_module: "surat_tugas",
        source_id: String(ambRes.json.data.id),
      }).data;
      assert.strictEqual(ambFiles.length, 1);
      assert.strictEqual(ambFiles[0]?.archive_review_status, "MANUAL_REVIEW_REQUIRED");

      recorder.addCase("TC-409-02", "Phase 15", "AutoArchive Surat Tugas + deteksi lintas SKW menjadi MANUAL_REVIEW_REQUIRED", "PASS");

      // TC-409-03: Retensi Arsip Resmi (Opsi A) — penghapusan cuti DISETUJUI tetap mempertahankan arsip resmi terkunci
      const delCutiRes = await apiJson(servers.backendUrl, admSkw1Tok, "DELETE", `/api/kepegawaian/leave-requests/${cutiId}`);
      assert.strictEqual(delCutiRes.status, 200);
      const afterDelFiles = runStage4Bridge("query_state", {
        kind: "archive_for_source",
        source_module: "cuti",
        source_id: String(cutiId),
      }).data;
      const archiveStillExists = afterDelFiles.some((f) => !f.deleted_at && Boolean(f.is_locked_archive));
      assert.strictEqual(archiveStillExists, true, "Arsip resmi cuti DISETUJUI wajib dipertahankan setelah soft-delete data cuti (Opsi A).");
      recorder.addCase(
        "TC-409-03",
        "Phase 14",
        "Retensi arsip resmi cuti DISETUJUI tetap dipertahankan saat data cuti dihapus",
        "PASS",
        {
          leave_request_id: cutiId,
          archive_retained_on_disetujui_delete: archiveStillExists,
        }
      );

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
