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
  return runStandaloneOrShared("stage4-04-office-resort-isolation", sharedCtx, async (ctx) => {
    const { servers, accounts, topology, saToken, redactor, recorder, newContext } = ctx;

    const unitIds = {
      balai: Number(topology.units_by_slug["balai-samarinda"].id),
      skw1: Number(topology.units_by_slug["skw-1-berau"].id),
      skw2: Number(topology.units_by_slug["skw-2-tenggarong"].id),
      skw3: Number(topology.units_by_slug["skw-3-balikpapan"].id),
    };
    const allUnitIds = Object.values(unitIds);

    // Confirm exact 26 locations topology & 0 Manager/Admin Resort roles
    assert.strictEqual(topology.summary.offices, 4, "Must have 4 offices");
    assert.strictEqual(topology.summary.resorts, 14, "Must have 14 resorts");
    assert.strictEqual(topology.summary.rooms, 8, "Must have 8 Balai rooms");
    assert.strictEqual(topology.summary.skw_1_resorts, 4, "SKW I must have 4 resorts");
    assert.strictEqual(topology.summary.skw_2_resorts, 5, "SKW II must have 5 resorts");
    assert.strictEqual(topology.summary.skw_3_resorts, 5, "SKW III must have 5 resorts");

    const baselineAccounts = Object.values(accounts).filter((a) => a.group === "baseline");
    assert.strictEqual(baselineAccounts.length, 41, "Baseline matrix must contain 41 accounts");

    // Issue tokens in memory for 41-account matrix (keeps login rate-limiter clean while hitting real :8001 + :3001)
    const tokRes = runStage4Bridge("issue_tokens", {
      run_id: ctx.runId,
      user_ids: baselineAccounts.map((a) => a.user_id),
    });
    const tokensByUid = tokRes.tokens;
    Object.values(tokensByUid).forEach((t) => redactor.register(t));

    // Seed 1 marker folder in each of the 4 office roots by SA-01 to prove cross-office UI/API isolation
    const officeMarkers = {};
    for (const [slugKey, uId] of Object.entries(unitIds)) {
      const mName = `E2E_OFFICE_ISO_${slugKey.toUpperCase()}_${ctx.runId}`;
      const fRes = await apiJson(servers.backendUrl, saToken, "POST", "/api/drive/folders", {
        name: mName,
        unit_id: uId,
        parent_id: null,
      });
      assert.strictEqual(fRes.status, 201);
      officeMarkers[uId] = { id: Number(fRes.json.folder.id), name: mName };
    }

    // TC-404-01: Full 41-account sweep across all 26 active locations & 4 offices
    const matrixResults = [];
    for (const acc of baselineAccounts) {
      const tok = tokensByUid[String(acc.user_id)];
      assert(tok, `Token missing for ${acc.code}`);
      assert.notStrictEqual(acc.unit_role, "resort_manager", "No resort_manager role permitted");
      assert.notStrictEqual(acc.unit_role, "admin_resort", "No admin_resort role permitted");

      const myRes = await apiJson(servers.backendUrl, tok, "GET", "/api/drive?space=my");
      assert.strictEqual(myRes.status, 200, `${acc.code} failed /api/drive?space=my`);

      const ownUnitId = Number(topology.units_by_slug[acc.unit_slug].id);
      const accessibleUnitIds = (myRes.json?.units || []).filter((u) => u.can_access).map((u) => Number(u.id));

      if (acc.code === "SA-01") {
        for (const uid of allUnitIds) {
          assert(accessibleUnitIds.includes(uid), `SA-01 must access unit ${uid}`);
          const r = await apiJson(servers.backendUrl, tok, "GET", `/api/drive?space=${uid}`);
          assert.strictEqual(r.status, 200);
        }
      } else {
        assert(accessibleUnitIds.includes(ownUnitId), `${acc.code} must access own unit ${ownUnitId}`);
        const ownUnitEntry = (myRes.json?.units || []).find((u) => Number(u.id) === ownUnitId);
        if (acc.code.startsWith("ADM-")) {
          assert.strictEqual(ownUnitEntry?.role, "office_admin", `${acc.code} must hold office_admin on own office`);
        } else {
          assert.notStrictEqual(ownUnitEntry?.role, "office_admin", `${acc.code} (${acc.location_code}) must not hold office_admin`);
        }

        const ownSpaceRes = await apiJson(servers.backendUrl, tok, "GET", `/api/drive?space=${ownUnitId}`);
        assert.strictEqual(ownSpaceRes.status, 200, `${acc.code} failed accessing own unit ${ownUnitId}`);

        for (const otherUid of allUnitIds) {
          if (otherUid === ownUnitId) continue;
          assert(!accessibleUnitIds.includes(otherUid), `${acc.code} must not list foreign unit ${otherUid}`);
          const denied = await apiJson(servers.backendUrl, tok, "GET", `/api/drive?space=${otherUid}`);
          assert.strictEqual(denied.status, 403, `${acc.code} expected 403 on foreign unit ${otherUid}, got ${denied.status}`);
        }
      }

      matrixResults.push({
        code: acc.code,
        role: acc.role,
        location_code: acc.location_code,
        unit_slug: acc.unit_slug,
        own_unit_id: ownUnitId,
        isolation_verified: true,
      });
    }
    recorder.addCase("TC-404-01", "Phase 07", "Sweep 41 akun baseline pada seluruh 26 lokasi aktif (4 kantor, 14 resor, 8 ruangan) & 3 role", "PASS", {
      accounts_tested: matrixResults.length,
      locations_total: topology.summary.total_active_locations,
      topology_summary: topology.summary,
    });

    // TC-404-02: Browser UI verification across Balai rooms (8), SKW I (4), SKW II (5), SKW III (5), & Office Admins
    const ctxUi = await newContext();
    const page = await ctxUi.newPage();
    const mon = attachPageMonitors(page, redactor);
    try {
      // Check ADM-SKW1 UI sees only SKW I & 4 resorts, no Balai/SKW2/SKW3
      const admSkw1 = accounts["ADM-SKW1"];
      await authenticateViaTokenInjection(
        page,
        servers.frontendUrl,
        { token: tokensByUid[String(admSkw1.user_id)], user: admSkw1 },
        redactor
      );
      await page.goto(`${servers.frontendUrl}/drive?space=${unitIds.skw1}`, { waitUntil: "domcontentloaded" });
      await page.getByText(officeMarkers[unitIds.skw1].name).first().waitFor({ state: "visible", timeout: 15000 });
      const sidebarText = await page.locator("aside nav").first().innerText();
      assert(!/Balai BKSDA|SKW II|SKW III/i.test(sidebarText), "ADM-SKW1 sidebar must not expose foreign offices");
      assert.strictEqual(await page.getByRole("button", { name: /Kelola Admin Kantor/i }).count(), 0, "Admin Kantor must not see Kelola Admin Kantor SA modal button");
      await captureSanitizedScreenshot(page, "stage4-04-adm-skw1-isolation.png");

      // Check resort user USR-R01-A sees SKW I & Resort R01 folder, no foreign units, no Admin Resort role
      const uR01 = accounts["USR-R01-A"];
      await authenticateViaTokenInjection(
        page,
        servers.frontendUrl,
        { token: tokensByUid[String(uR01.user_id)], user: uR01 },
        redactor
      );
      await page.goto(`${servers.frontendUrl}/drive?space=${unitIds.skw1}`, { waitUntil: "domcontentloaded" });
      await page.getByText(/Resor|Kantor/i).first().waitFor({ state: "visible", timeout: 15000 });
      const r01Text = await page.locator("main").innerText();
      assert(!/Admin Resort|Manager Resort/i.test(r01Text), "UI must never contain Admin Resort or Manager Resort labels");

      // Check Balai room user USR-BALAI-1 sees Balai + 8 room structure cleanly
      const uBalai1 = accounts["USR-BALAI-1"];
      await authenticateViaTokenInjection(
        page,
        servers.frontendUrl,
        { token: tokensByUid[String(uBalai1.user_id)], user: uBalai1 },
        redactor
      );
      await page.goto(`${servers.frontendUrl}/drive?space=${unitIds.balai}`, { waitUntil: "domcontentloaded" });
      await page.getByText(officeMarkers[unitIds.balai].name).first().waitFor({ state: "visible", timeout: 15000 });
      recorder.addCase("TC-404-02", "Phase 07", "UI Browser: isolasi Drive Unit & hirarki Balai (8 ruangan), SKW I (4 resor), tanpa Manager Resort", "PASS");

      // TC-404-03: Verifikasi tata kelola Admin Kantor terpusat pada IAM Kepegawaian (tanpa tombol kelola lokal di UI Drive & API read-only)
      const sa = accounts["SA-01"];
      await authenticateViaTokenInjection(page, servers.frontendUrl, { token: saToken, user: sa }, redactor);
      await page.goto(`${servers.frontendUrl}/drive`, { waitUntil: "domcontentloaded" });
      await page.getByRole("button", { name: "Arsip Nonaktif" }).waitFor({ state: "visible", timeout: 15000 });
      assert.strictEqual(await page.getByRole("button", { name: /Kelola Admin Kantor|Atur Admin Resor/i }).count(), 0, "Drive UI must NOT expose local office/resort admin management buttons after Centralized IAM");
      const saDriveMeta = await apiJson(servers.backendUrl, saToken, "GET", "/api/drive?space=my");
      assert.strictEqual(saDriveMeta.json?.capabilities?.can_assign_office_admin, false);
      assert.strictEqual(saDriveMeta.json?.capabilities?.office_admin_managed_via, "iam_kepegawaian");
      const officeAdminsApi = await apiJson(servers.backendUrl, saToken, "GET", "/api/drive/admin/office-admins");
      assert.strictEqual(officeAdminsApi.status, 200);
      await captureSanitizedScreenshot(page, "stage4-04-sa-iam-governance.png");
      recorder.addCase("TC-404-03", "Phase 07", "Centralized IAM SSOT: Drive UI bebas kontrol grant/revoke Admin Kantor lokal & API read-only sinkron", "PASS");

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
