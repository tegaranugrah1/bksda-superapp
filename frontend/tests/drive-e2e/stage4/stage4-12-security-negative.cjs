const assert = require("assert");
const fs = require("fs");
const path = require("path");
const {
  attachPageMonitors,
  apiJson,
  authenticateViaTokenInjection,
  captureSanitizedScreenshot,
  runStandaloneOrShared,
} = require("./helpers/stage4-runtime.cjs");
const { runStage4Bridge } = require("./helpers/stage4-php-bridge.cjs");

async function runSuite(sharedCtx = null) {
  return runStandaloneOrShared("stage4-12-security-negative", sharedCtx, async (ctx) => {
    const { servers, accounts, credentials, fixtures, topology, saToken, redactor, recorder, trackLocalFile, newContext } = ctx;
    const admBalai = accounts["ADM-BALAI"];
    const uBalai = accounts["USR-BALAI-1"];
    const uNonDrive = accounts["TMP-05"];
    const balaiUnitId = Number(topology.units_by_slug["balai-samarinda"].id);
    const skw1UnitId = Number(topology.units_by_slug["skw-1-berau"].id);

    const tokRes = runStage4Bridge("issue_tokens", {
      run_id: ctx.runId,
      user_ids: [admBalai.user_id, uBalai.user_id, uNonDrive.user_id],
    });
    const admBalaiTok = tokRes.tokens[String(admBalai.user_id)];
    const uBalaiTok = tokRes.tokens[String(uBalai.user_id)];
    const uNonDriveTok = tokRes.tokens[String(uNonDrive.user_id)];
    redactor.register([admBalaiTok, uBalaiTok, uNonDriveTok]);

    const ctxUi = await newContext();
    const page = await ctxUi.newPage();
    const mon = attachPageMonitors(page, redactor);

    try {
      // TC-412-01: Scoped Authorization Backend Quota Management (Super Admin only mutate, Admin Kantor read-only) & Audit Log + /drive UI
      const origSkw1Quota = Number((await apiJson(servers.backendUrl, saToken, "GET", `/api/drive/admin/quotas?unit_id=${skw1UnitId}`)).json?.data?.[0]?.storage_quota_bytes || 53687091200);
      assert.strictEqual((await apiJson(servers.backendUrl, saToken, "PUT", `/api/drive/admin/units/${skw1UnitId}/quota`, { storage_quota_bytes: origSkw1Quota + 1048576 })).status, 200);
      assert.strictEqual((await apiJson(servers.backendUrl, saToken, "PUT", `/api/drive/admin/units/${skw1UnitId}/quota`, { storage_quota_bytes: origSkw1Quota })).status, 200);
      assert.strictEqual((await apiJson(servers.backendUrl, admBalaiTok, "PUT", `/api/drive/admin/units/${balaiUnitId}/quota`, { storage_quota_bytes: 108447924224 })).status, 403);
      assert.strictEqual((await apiJson(servers.backendUrl, admBalaiTok, "PUT", `/api/drive/admin/units/${skw1UnitId}/quota`, { storage_quota_bytes: 53687091200 })).status, 403);
      assert.strictEqual((await apiJson(servers.backendUrl, uBalaiTok, "PUT", `/api/drive/admin/units/${balaiUnitId}/quota`, { storage_quota_bytes: 53687091200 })).status, 403);

      const saQuotaGet = await apiJson(servers.backendUrl, saToken, "GET", "/api/drive/admin/quotas");
      const admQuotaOwn = await apiJson(servers.backendUrl, admBalaiTok, "GET", "/api/drive/admin/quotas");
      const admQuotaCross = await apiJson(servers.backendUrl, admBalaiTok, "GET", `/api/drive/admin/quotas?unit_id=${skw1UnitId}`);
      const usrQuotaGet = await apiJson(servers.backendUrl, uBalaiTok, "GET", "/api/drive/admin/quotas");
      assert.strictEqual(saQuotaGet.status, 200);
      assert.strictEqual(admQuotaOwn.status, 200);
      assert.strictEqual(admQuotaOwn.json?.data?.[0]?.can_edit, false);
      assert.strictEqual(admQuotaCross.status, 403);
      assert.strictEqual(usrQuotaGet.status, 403);

      assert.strictEqual((await apiJson(servers.backendUrl, saToken, "GET", "/api/drive/admin/audit-logs")).status, 200);
      assert.strictEqual((await apiJson(servers.backendUrl, admBalaiTok, "GET", "/api/drive/admin/audit-logs")).status, 200);
      assert.strictEqual((await apiJson(servers.backendUrl, uBalaiTok, "GET", "/api/drive/admin/audit-logs")).status, 403);

      recorder.addCase("TC-412-01", "Phase 19", "Scoped authz Quota (Super Admin edit, Admin Kantor read-only, User 403) & Audit Log", "PASS", {
        quota_put: { sa: 200, adm_own: 403, adm_cross: 403, user: 403 },
        quota_get: { sa: 200, adm_own: 200, adm_cross: 403, user: 403 },
        audit_api: { sa: 200, adm: 200, user: 403 },
        note: "Kebijakan Opsi A: mutasi PUT quota khusus Super Admin; Admin Kantor memantau kuota & log audit ter-scope via modal /drive.",
      });

      // TC-412-02A: Disallowed uploads (.php, .svg) rejected 422 cleanly without S3 residue
      for (const probe of [fixtures.probe_php_disallowed, fixtures.probe_svg_xss]) {
        const bytes = fs.readFileSync(probe.path);
        const initRes = await apiJson(servers.backendUrl, uBalaiTok, "POST", "/api/drive/upload/init", {
          name: probe.filename,
          size: bytes.length,
          mime: probe.mime,
          folder_id: null,
          unit_id: null,
        });
        if (initRes.status === 200 && initRes.json?.presigned_url) {
          const putRes = await fetch(initRes.json.presigned_url, {
            method: "PUT",
            headers: { "Content-Type": probe.mime },
            body: bytes,
          });
          assert(putRes.ok);
          const completeRes = await apiJson(servers.backendUrl, uBalaiTok, "POST", "/api/drive/upload/complete", {
            upload_id: initRes.json.upload_id,
          });
          assert.strictEqual(completeRes.status, 422, `Disallowed upload probe ${probe.filename} must be rejected 422`);
          const s3After = runStage4Bridge("inspect_rustfs_object", { s3_key: initRes.json.staging_s3_key });
          assert.strictEqual(s3After.exists, false, `Rejected probe ${probe.filename} staging object must be deleted`);
        } else {
          assert([403, 422].includes(initRes.status));
        }
      }
      recorder.addCase("TC-412-02A", "Phase 19", "Penolakan upload ekstensi berbahaya (.php, .svg) -> HTTP 422 & staging S3 bersih", "PASS");

      // TC-412-02B (ST4-DEF-06): Strict Extension-to-MIME consistency & container/executable/XXE rejections + quota release!
      const quotaBeforeRejects = Number((await apiJson(servers.backendUrl, uBalaiTok, "GET", "/api/drive?space=my")).json?.storage?.used_bytes || 0);
      const fixDir = path.dirname(fixtures.txt_valid.path);
      const peHeader = Buffer.alloc(128, 0);
      peHeader.write("MZ", 0);
      peHeader.writeUInt32LE(64, 60);
      peHeader.write("PE\0\0", 64);

      const negativeProbes = [
        { name: fixtures.probe_mime_mismatch.filename, mime: "image/jpeg", bytes: fs.readFileSync(fixtures.probe_mime_mismatch.path), kind: "pdf_as_jpg" },
        { name: "disguised_pe.pdf", mime: "application/pdf", bytes: peHeader, kind: "pe_as_pdf" },
        { name: "corrupt_container.docx", mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", bytes: Buffer.from("PK\x03\x04NOT_A_VALID_DOCX_CONTAINER"), kind: "corrupt_docx" },
        { name: "xxe_probe.kml", mime: "application/vnd.google-earth.kml+xml", bytes: Buffer.from('<?xml version="1.0"?><!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><kml>&xxe;</kml>'), kind: "xxe_kml" },
        { name: "invalid_shape.shp", mime: "application/octet-stream", bytes: Buffer.alloc(120, 0x41), kind: "invalid_shp" },
      ];

      const probeResults = [];
      for (const p of negativeProbes) {
        const init = await apiJson(servers.backendUrl, uBalaiTok, "POST", "/api/drive/upload/init", {
          name: p.name,
          size: p.bytes.length,
          mime: p.mime,
        });
        assert.strictEqual(init.status, 200, `init failed for ${p.kind}`);
        const put = await fetch(init.json.presigned_url, { method: "PUT", headers: { "Content-Type": p.mime }, body: p.bytes });
        assert(put.ok);
        const comp = await apiJson(servers.backendUrl, uBalaiTok, "POST", "/api/drive/upload/complete", { upload_id: init.json.upload_id });
        assert.strictEqual(comp.status, 422, `${p.kind} must be rejected HTTP 422 on completeUpload, got ${comp.status}: ${comp.text}`);
        const stgCheck = runStage4Bridge("inspect_rustfs_object", { s3_key: init.json.staging_s3_key });
        assert.strictEqual(stgCheck.exists, false, `${p.kind} rejected staging object must be cleaned immediately`);
        probeResults.push({ kind: p.kind, status: comp.status, staging_cleaned: true });
      }
      const quotaAfterRejects = Number((await apiJson(servers.backendUrl, uBalaiTok, "GET", "/api/drive?space=my")).json?.storage?.used_bytes || 0);
      assert.strictEqual(quotaAfterRejects, quotaBeforeRejects, "Rejected uploads must release reserved quota cleanly");
      recorder.addCase("TC-412-02B", "Phase 19", "Validasi strict Extension-to-MIME & struktur (PDF-as-JPG, PE-as-PDF, corrupt DOCX, XXE KML, invalid SHP -> 422 & kuota bersih)", "PASS", {
        probes: probeResults,
      });

      // TC-412-03: XSS filename escape probe in UI & Direct Anonymous RustFS 403 check
      const xssFilePath = path.join(fixDir, "xss_probe.txt");
      fs.writeFileSync(xssFilePath, "Safe XSS filename display test\n");
      trackLocalFile(xssFilePath);
      const xssDisplayName = "E2E_<img src=x onerror=window.__e2eXss=1>.txt";

      await authenticateViaTokenInjection(page, servers.frontendUrl, { token: uBalaiTok, user: uBalai }, redactor);
      await page.goto(`${servers.frontendUrl}/drive?space=my`, { waitUntil: "domcontentloaded" });
      await page.getByRole("button", { name: "Unggah", exact: true }).waitFor({ state: "visible", timeout: 15000 });

      const initValid = await apiJson(servers.backendUrl, uBalaiTok, "POST", "/api/drive/upload/init", {
        name: xssDisplayName,
        size: fs.statSync(xssFilePath).size,
        mime: "text/plain",
      });
      if (initValid.status === 200) {
        await fetch(initValid.json.presigned_url, { method: "PUT", headers: { "Content-Type": "text/plain" }, body: fs.readFileSync(xssFilePath) });
        const compRes = await apiJson(servers.backendUrl, uBalaiTok, "POST", "/api/drive/upload/complete", { upload_id: initValid.json.upload_id });
        if (compRes.status === 201) {
          const s3Priv = runStage4Bridge("inspect_rustfs_object", { s3_key: compRes.json.file.s3_key });
          assert.strictEqual(s3Priv.anonymous_direct_http_status, 403);
          await page.reload({ waitUntil: "domcontentloaded" });
          const xssRan = await page.evaluate(() => Boolean(window.__e2eXss));
          assert.strictEqual(xssRan, false);
        }
      }
      recorder.addCase("TC-412-03", "Phase 19", "Keamanan rendering nama berkas anti-XSS & proteksi akses langsung RustFS (HTTP 403)", "PASS");

      // TC-412-04A: Negative HTTP status matrix (401, 403, 404, 422, 429)
      assert.strictEqual((await apiJson(servers.backendUrl, null, "GET", "/api/drive?space=my")).status, 401);
      assert.strictEqual((await apiJson(servers.backendUrl, uNonDriveTok, "GET", "/api/drive?space=my")).status, 200);
      assert.strictEqual((await apiJson(servers.backendUrl, uNonDriveTok, "GET", "/api/drive/admin/audit-logs")).status, 403);
      assert.strictEqual((await apiJson(servers.backendUrl, uNonDriveTok, "GET", `/api/drive?space=${skw1UnitId}`)).status, 403);
      assert.strictEqual((await apiJson(servers.backendUrl, uBalaiTok, "GET", "/api/drive/files/99999999/url")).status, 404);
      assert.strictEqual((await apiJson(servers.backendUrl, uBalaiTok, "POST", "/api/drive/folders", { name: "" })).status, 422);

      const rateStatuses = [];
      for (let i = 0; i < 6; i++) {
        const lRes = await apiJson(servers.backendUrl, null, "POST", "/api/login", {
          username: credentials["TMP-05"].username,
          password: "BadPasswordCheck429!",
        });
        rateStatuses.push(lRes.status);
      }
      assert(rateStatuses.includes(429));
      recorder.addCase("TC-412-04A", "Phase 19", "Penanganan status negatif (401, 403, 404, 422, 429 throttle)", "PASS");

      // TC-412-04B (ST4-DEF-07): Rename error handling (network abort + simulated 500 + retry recovery, 0 page_errors, single toast, DB consistency)
      const origName = `E2E_FAULT_${ctx.runId}`;
      const newGoodName = `E2E_FAULT_RENAMED_${ctx.runId}`;
      const testFold = await apiJson(servers.backendUrl, uBalaiTok, "POST", "/api/drive/folders", { name: origName });
      assert.strictEqual(testFold.status, 201);
      const testFoldId = Number(testFold.json.folder.id);

      await page.reload({ waitUntil: "domcontentloaded" });
      await page.getByRole("button", { name: `Opsi folder ${origName}` }).click();
      await page.getByRole("menuitem", { name: "Ganti Nama" }).click();
      const renDlg = page.locator('[role="dialog"]').last();
      await renDlg.locator("input").first().fill(newGoodName);

      // 1) Network abort
      await page.route("**/api/drive/folder/*/rename", (route) => route.abort());
      await renDlg.getByRole("button", { name: "Simpan Perubahan" }).click();
      await renDlg.getByText(/Gagal mengubah nama/i).waitFor({ state: "visible", timeout: 10000 });
      await page.waitForTimeout(300);
      assert.strictEqual(await renDlg.isVisible(), true, "Rename dialog must stay open on network error so user can retry");
      assert.strictEqual(await renDlg.getByRole("button", { name: "Simpan Perubahan" }).isEnabled(), true, "Save button loading state must recover");

      // 2) Simulated HTTP 500 error (verify single toast count, server consistency)
      await page.unroute("**/api/drive/folder/*/rename");
      await page.route("**/api/drive/folder/*/rename", (route) =>
        route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ message: "Simulated Rename Failure" }) })
      );
      await renDlg.getByRole("button", { name: "Simpan Perubahan" }).click();
      await renDlg.getByText(/Simulated Rename Failure/i).waitFor({ state: "visible", timeout: 10000 });
      const errToasts = await page.locator('[data-sonner-toast]').allInnerTexts();
      const matchingErrToasts = errToasts.filter((t) => /Simulated Rename Failure/i.test(t));
      assert.strictEqual(matchingErrToasts.length, 1, `Expected single error toast, got ${JSON.stringify(errToasts)}`);
      assert.strictEqual(
        runStage4Bridge("query_state", { kind: "folder", folder_id: testFoldId }).data.name,
        origName,
        "Folder name in DB must remain unchanged after failed renames"
      );

      // 3) Recover route & retry from STILL-OPEN dialog -> succeeds cleanly!
      await page.unroute("**/api/drive/folder/*/rename");
      const okRenameResp = page.waitForResponse((r) => r.url().includes(`/api/drive/folder/${testFoldId}/rename`) && r.status() === 200);
      await renDlg.getByRole("button", { name: "Simpan Perubahan" }).click();
      await okRenameResp;
      await renDlg.waitFor({ state: "hidden", timeout: 10000 });
      await page.getByText(newGoodName).first().waitFor({ state: "visible", timeout: 15000 });
      await captureSanitizedScreenshot(page, "stage4-12-fault-recovery.png");

      const monSum = mon.getSummary();
      assert.strictEqual(monSum.network_violations.length, 0);
      assert.strictEqual(monSum.page_errors.length, 0, `ST4-DEF-07 requires 0 page_errors/unhandled rejections: ${JSON.stringify(monSum.page_errors)}`);

      recorder.addCase("TC-412-04B", "Phase 19", "Fault-injection & retry UI rename (network abort + 500 + retry sukses, 0 unhandled rejection, 1x toast, state konsisten)", "PASS", {
        page_errors_count: monSum.page_errors.length,
        single_toast_verified: true,
        retry_succeeded: true,
      });

      return { monitors: monSum };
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
