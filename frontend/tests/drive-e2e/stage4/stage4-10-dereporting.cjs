const assert = require("assert");
const fs = require("fs");
const {
  attachPageMonitors,
  apiJson,
  waitForPathMatch,
  authenticateViaTokenInjection,
  captureSanitizedScreenshot,
  runStandaloneOrShared,
} = require("./helpers/stage4-runtime.cjs");
const { runStage4Bridge } = require("./helpers/stage4-php-bridge.cjs");

async function runSuite(sharedCtx = null) {
  return runStandaloneOrShared("stage4-10-dereporting", sharedCtx, async (ctx) => {
    const { servers, accounts, fixtures, topology, saToken, redactor, recorder, newContext } = ctx;
    const admBalai = accounts["ADM-BALAI"];
    const admSkw1 = accounts["ADM-SKW1"];
    const admSkw2 = accounts["ADM-SKW2"];
    const admSkw3 = accounts["ADM-SKW3"];
    const uSkw2 = accounts["USR-SKW2-1"];
    const balaiUnitId = Number(topology.units_by_slug["balai-samarinda"].id);
    const skw1UnitId = Number(topology.units_by_slug["skw-1-berau"].id);
    const skw2UnitId = Number(topology.units_by_slug["skw-2-tenggarong"].id);
    const skw3UnitId = Number(topology.units_by_slug["skw-3-balikpapan"].id);

    const tokRes = runStage4Bridge("issue_tokens", {
      run_id: ctx.runId,
      user_ids: [admBalai.user_id, admSkw1.user_id, admSkw2.user_id, admSkw3.user_id, uSkw2.user_id],
    });
    const tokens = tokRes.tokens;
    Object.values(tokens).forEach((t) => redactor.register(t));
    const admBalaiTok = tokens[String(admBalai.user_id)];
    const admSkw1Tok = tokens[String(admSkw1.user_id)];
    const admSkw2Tok = tokens[String(admSkw2.user_id)];
    const admSkw3Tok = tokens[String(admSkw3.user_id)];

    const fields = [
      { id: "judul", label: "Judul Laporan", type: "text", required: true },
      { id: "lampiran", label: "Lampiran Dokumen", type: "file", required: true },
    ];
    const pdfBytes = fs.readFileSync(fixtures.pdf_valid.path);

    const createAndSubmit = async (tok, payload, reportLabel, mutateCreatorAcc = null) => {
      const fRes = await apiJson(servers.backendUrl, tok, "POST", "/api/dereporting/forms", {
        ...payload,
        fields,
        is_active: true,
      });
      assert.strictEqual(fRes.status, 201, `Create form failed: ${fRes.text}`);
      const form = fRes.json.data;

      // Mutate form creator to a different office BEFORE submission via real HTTP API to verify immutable ownership!
      if (mutateCreatorAcc) {
        const skw3Loc = runStage4Bridge("query_state", { kind: "locations" }).data.find(
          (l) => l.drive_unit_id && Number(l.drive_unit_id) === skw3UnitId
        );
        assert(skw3Loc, "SKW III location must exist for creator mutation check");
        const creatorDb = runStage4Bridge("query_state", { kind: "user", user_id: mutateCreatorAcc.user_id }).data;
        const empUpdate = await apiJson(servers.backendUrl, saToken, "PUT", `/api/kepegawaian/employees/${mutateCreatorAcc.employee_id}`, {
          nama_lengkap: creatorDb.employee.nama_lengkap,
          nip: creatorDb.employee.nip,
          location_id: skw3Loc.id,
          satuan_kerja: skw3Loc.name,
          is_active: true,
        });
        assert.strictEqual(empUpdate.status, 200, `Creator relocation API must succeed: ${empUpdate.text}`);
      }

      const subFd = new FormData();
      subFd.append("judul", `${reportLabel} ${ctx.runId}`);
      subFd.append("lampiran", new Blob([pdfBytes], { type: "application/pdf" }), `${form.slug}-lampiran.pdf`);
      const subRes = await apiJson(servers.backendUrl, null, "POST", `/api/dereporting/public-forms/${form.slug}/submit`, subFd);
      assert.strictEqual(subRes.status, 201, `Public submit failed for ${form.slug}: ${subRes.text}`);

      const csvFetch = await fetch(`${servers.backendUrl}/api/dereporting/forms/${form.id}/responses/export`, {
        headers: { Authorization: `Bearer ${saToken}`, Accept: "text/csv" },
      });
      assert.strictEqual(csvFetch.status, 200, `CSV export failed for ${form.slug}: ${csvFetch.status}`);
      const csvText = await csvFetch.text();

      const respId = String(subRes.json.id);
      const summaryArchive = runStage4Bridge("query_state", {
        kind: "archive_for_source",
        source_module: "dereporting",
        source_id: `${respId}:summary:txt`,
      }).data;

      return { form, responseId: respId, csvText, summaryRow: summaryArchive[0] || null };
    };

    // Create + verify all 4 offices + Global form FIRST while admSkw2 is still SKW II Admin Kantor
    const balaiOut = await createAndSubmit(admBalaiTok, { title: `Form Balai E2E ${ctx.runId}` }, "Laporan Balai");
    const skw1Out = await createAndSubmit(admSkw1Tok, { title: `Form SKW1 E2E ${ctx.runId}` }, "Laporan SKW I");
    const skw2Out = await createAndSubmit(admSkw2Tok, { title: `Form SKW2 E2E ${ctx.runId}` }, "Patroli Lapangan SKW II");
    const skw3Out = await createAndSubmit(admSkw3Tok, { title: `Form SKW3 E2E ${ctx.runId}` }, "Laporan SKW III");
    const globalOut = await createAndSubmit(
      saToken,
      { title: `Form Global E2E ${ctx.runId}`, is_global_form: true },
      "Laporan Global"
    );

    const officeExpectations = [
      { label: "Balai", out: balaiOut, expectedUnitId: balaiUnitId, expectedSlug: "balai-samarinda" },
      { label: "SKW I", out: skw1Out, expectedUnitId: skw1UnitId, expectedSlug: "skw-1-berau" },
      { label: "SKW II", out: skw2Out, expectedUnitId: skw2UnitId, expectedSlug: "skw-2-tenggarong" },
      { label: "SKW III", out: skw3Out, expectedUnitId: skw3UnitId, expectedSlug: "skw-3-balikpapan" },
      { label: "Global", out: globalOut, expectedUnitId: balaiUnitId, expectedSlug: "balai-samarinda" },
    ];

    for (const exp of officeExpectations) {
      assert.strictEqual(Number(exp.out.form.owning_unit_id), exp.expectedUnitId, `${exp.label} owning_unit_id mismatch`);
      assert(exp.out.summaryRow, `${exp.label} Ringkasan_Laporan.txt DB record must exist`);
      assert.strictEqual(Number(exp.out.summaryRow.unit_id), exp.expectedUnitId, `${exp.label} summary unit_id mismatch`);
      assert(
        String(exp.out.summaryRow.s3_key).startsWith(`units/${exp.expectedSlug}/dereporting/`),
        `${exp.label} summary s3_key must start with units/${exp.expectedSlug}/dereporting/, got ${exp.out.summaryRow.s3_key}`
      );
      if (exp.expectedSlug !== "balai-samarinda") {
        assert(
          !String(exp.out.summaryRow.s3_key).includes("units/balai-samarinda/"),
          `${exp.label} summary s3_key must NEVER hardcode balai-samarinda`
        );
        assert(!exp.out.csvText.includes("/drive?space=1&"), `${exp.label} CSV export must NEVER hardcode space=1`);
      }
      assert(
        exp.out.csvText.includes(`/drive?space=${exp.expectedUnitId}&folder_id=`),
        `${exp.label} CSV export must contain space=${exp.expectedUnitId}&folder_id=`
      );
    }

    const skw2Form = skw2Out.form;
    const responseId = skw2Out.responseId;

    const ctxUi = await newContext();
    const page = await ctxUi.newPage();
    const mon = attachPageMonitors(page, redactor);

    try {
      await authenticateViaTokenInjection(page, servers.frontendUrl, { token: admSkw2Tok, user: admSkw2 }, redactor);
      await page.goto(`${servers.frontendUrl}/dereporting/forms/${skw2Form.id}/responses`, { waitUntil: "domcontentloaded" });
      await page.getByText(`Tanggapan: ${skw2Form.title}`).waitFor({ state: "visible", timeout: 20000 });

      // TC-410-01A: Actual UI Click pada "Buka Folder di BKSDA Drive" -> membuka tab Drive dengan space={skw2UnitId}&folder_id={formFolderId}
      const headerLink = page.getByRole("link", { name: /Buka Folder di BKSDA Drive/i });
      await headerLink.waitFor({ state: "visible", timeout: 20000 });
      const headerHref = await headerLink.getAttribute("href");
      assert(headerHref.includes(`space=${skw2UnitId}`), `Expected dynamic space=${skw2UnitId}, got ${headerHref}`);
      assert(!headerHref.includes("space=1&"), "Header deep-link must NEVER hardcode space=1 for SKW II");

      const [headerPopup] = await Promise.all([ctxUi.waitForEvent("page"), headerLink.click()]);
      const monPop1 = attachPageMonitors(headerPopup, redactor);
      await waitForPathMatch(headerPopup, new RegExp(`space=${skw2UnitId}.*folder_id=${skw2Form.drive_folder_id}`), 45000);
      await captureSanitizedScreenshot(headerPopup, "stage4-10-dereporting-header-deeplink.png");
      monPop1.assertClean(true);
      await headerPopup.close();

      await page.getByRole("tab", { name: /Tabel Individual/i }).click();
      const rowFolderLink = page.locator("table").getByRole("link", { name: "Buka Folder", exact: true }).first();
      await rowFolderLink.waitFor({ state: "visible", timeout: 15000 });
      const rowHref = await rowFolderLink.getAttribute("href");
      assert(rowHref.includes(`space=${skw2UnitId}`), `Row deep-link must carry dynamic owning unit ${skw2UnitId}, got ${rowHref}`);
      assert.notStrictEqual(rowHref, headerHref);

      const [rowPopup] = await Promise.all([ctxUi.waitForEvent("page"), rowFolderLink.click()]);
      const monPop2 = attachPageMonitors(rowPopup, redactor);
      await waitForPathMatch(rowPopup, new RegExp(`space=${skw2UnitId}`), 45000);
      await rowPopup.getByText(`${skw2Form.slug}-lampiran.pdf`).first().waitFor({ state: "visible", timeout: 20000 });
      await rowPopup.getByText("Ringkasan_Laporan.txt").first().waitFor({ state: "visible", timeout: 15000 });
      await captureSanitizedScreenshot(rowPopup, "stage4-10-dereporting-row-deeplink.png");
      monPop2.assertClean(true);
      await rowPopup.close();

      // TC-410-02: Share Response Folder API scoped authz (BACKEND_ONLY UI gap) while admSkw2 still owns SKW II
      const crossDenied = await apiJson(servers.backendUrl, admSkw1Tok, "POST", `/api/dereporting/forms/responses/${responseId}/share`, {
        target_type: "user",
        target_id: uSkw2.user_id,
        role: "viewer",
      });
      assert.strictEqual(crossDenied.status, 403);
      const ownShare = await apiJson(servers.backendUrl, admSkw2Tok, "POST", `/api/dereporting/forms/responses/${responseId}/share`, {
        target_type: "user",
        target_id: uSkw2.user_id,
        role: "viewer",
      });
      assert.strictEqual(ownShare.status, 201);

      // TC-410-03: DeReporting Photo Gallery UI honest gap
      const tabLabels = await page.locator('[role="tab"]').allInnerTexts();
      assert.strictEqual(tabLabels.some((t) => /galeri|gallery|foto/i.test(t)), false);

      // THEN relocate admSkw2 -> SKW III via real Kepegawaian API & submit 2nd public response:
      // 1) skw2Form must remain immutably bound to SKW II (unit_id, Ringkasan_Laporan.txt S3 key, & exportCsv)!
      // 2) relocated admSkw2 must lose SKW II Drive access (HTTP 403)!
      const skw3Loc = runStage4Bridge("query_state", { kind: "locations" }).data.find(
        (l) => l.drive_unit_id && Number(l.drive_unit_id) === skw3UnitId
      );
      assert(skw3Loc, "SKW III location must exist for creator relocation check");
      const creatorDb = runStage4Bridge("query_state", { kind: "user", user_id: admSkw2.user_id }).data;
      const empRelocate = await apiJson(servers.backendUrl, saToken, "PUT", `/api/kepegawaian/employees/${admSkw2.employee_id}`, {
        nama_lengkap: creatorDb.employee.nama_lengkap,
        nip: creatorDb.employee.nip,
        location_id: skw3Loc.id,
        satuan_kerja: skw3Loc.name,
        is_active: true,
      });
      assert.strictEqual(empRelocate.status, 200, `Creator relocation API must succeed: ${empRelocate.text}`);
      assert.strictEqual(
        (await apiJson(servers.backendUrl, admSkw2Tok, "GET", `/api/drive?space=${skw2UnitId}`)).status,
        403,
        "Relocated SKW II admin must receive 403 on SKW II space"
      );

      const postMutFd = new FormData();
      postMutFd.append("judul", `Patroli Pasca Mutasi ${ctx.runId}`);
      postMutFd.append("lampiran", new Blob([pdfBytes], { type: "application/pdf" }), `${skw2Form.slug}-mutasi-lampiran.pdf`);
      const postMutSub = await apiJson(servers.backendUrl, null, "POST", `/api/dereporting/public-forms/${skw2Form.slug}/submit`, postMutFd);
      assert.strictEqual(postMutSub.status, 201);
      const postMutRespId = String(postMutSub.json.id);
      const postMutSummary = runStage4Bridge("query_state", {
        kind: "archive_for_source",
        source_module: "dereporting",
        source_id: `${postMutRespId}:summary:txt`,
      }).data[0];
      assert(postMutSummary, "Post-mutation Ringkasan_Laporan.txt DB row must exist");
      assert.strictEqual(Number(postMutSummary.unit_id), skw2UnitId, "Post-mutation summary unit_id must remain SKW II");
      assert(
        String(postMutSummary.s3_key).startsWith("units/skw-2-tenggarong/dereporting/"),
        `Post-mutation summary s3_key must remain skw-2-tenggarong, got ${postMutSummary.s3_key}`
      );
      const postMutCsvFetch = await fetch(`${servers.backendUrl}/api/dereporting/forms/${skw2Form.id}/responses/export`, {
        headers: { Authorization: `Bearer ${saToken}`, Accept: "text/csv" },
      });
      assert.strictEqual(postMutCsvFetch.status, 200);
      const postMutCsv = await postMutCsvFetch.text();
      assert(postMutCsv.includes(`/drive?space=${skw2UnitId}&folder_id=`), "Post-mutation CSV must still use space=skw2UnitId");
      assert(!postMutCsv.includes(`/drive?space=${skw3UnitId}&`), "Post-mutation CSV must NOT drift to creator new office SKW III");

      recorder.addCase("TC-410-01", "Phase 16", "DeReporting deep-link UI, exportCsv, Ringkasan_Laporan.txt key (Balai/SKW I/II/III/Global + imutabilitas pasca-mutasi creator)", "PASS", {
        header_href: headerHref,
        row_href: rowHref,
        verified_offices: officeExpectations.map((o) => ({
          office: o.label,
          unit_id: o.expectedUnitId,
          summary_key: o.out.summaryRow.s3_key,
          csv_has_dynamic_space: true,
        })),
        post_creator_mutation_verified: {
          moved_creator_to_skw3_drive_skw2_status: 403,
          immutable_summary_unit_id: Number(postMutSummary.unit_id),
          immutable_summary_key: postMutSummary.s3_key,
        },
      });
      recorder.addCase("TC-410-02", "Phase 16", "DeReporting Share Response Folder (otorisasi backend terscope & klasifikasi UI)", "BACKEND_ONLY", {
        cross_office_status: crossDenied.status,
        own_admin_share_status: ownShare.status,
        note: "POST /api/dereporting/forms/responses/{id}/share tersedia di backend; tombol UI Share pada responses belum dibuat (backlog Stage 6).",
      });
      recorder.addCase("TC-410-03", "Phase 16", "Tab Galeri Foto DeReporting pada UI responses", "NOT_IMPLEMENTED", {
        observed_tabs: tabLabels,
        note: "Halaman responses hanya menyediakan tab Ringkasan Statistik dan Tabel Individual.",
      });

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
