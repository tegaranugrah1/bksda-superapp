const assert = require("assert");
const {
  attachPageMonitors,
  apiJson,
  waitForPathMatch,
  clearBrowserSession,
  loginViaUi,
  generateTotp,
  captureSanitizedScreenshot,
  runStandaloneOrShared,
} = require("./helpers/stage4-runtime.cjs");
const { runStage4Bridge } = require("./helpers/stage4-php-bridge.cjs");

async function runSuite(sharedCtx = null) {
  return runStandaloneOrShared("stage4-01-auth-iam", sharedCtx, async (ctx) => {
    const {
      servers,
      accounts,
      credentials,
      topology,
      saToken,
      redactor,
      recorder,
      restartBackendWithOverrides,
      restoreStandardBackend,
      newContext,
    } = ctx;

    const sa = accounts["SA-01"];
    const admSkw1 = accounts["ADM-SKW1"];
    const uBalai2 = accounts["USR-BALAI-2"];
    const uResort = accounts["USR-R01-A"];
    const tmp01 = accounts["TMP-01"];
    const tmp04 = accounts["TMP-04"];
    const tmp06 = accounts["TMP-06"];
    const balaiUnitId = Number(topology.units_by_slug["balai-samarinda"].id);
    const skw1UnitId = Number(topology.units_by_slug["skw-1-berau"].id);

    const ctx1 = await newContext();
    const page1 = await ctx1.newPage();
    const mon1 = attachPageMonitors(page1, redactor);

    try {
      // TC-401-01: Unauthenticated access redirects to /login
      await page1.goto(`${servers.frontendUrl}/drive`, { waitUntil: "domcontentloaded" });
      await waitForPathMatch(page1, /\/login/, 25000);
      await page1.waitForLoadState("networkidle").catch(() => {});
      recorder.addCase("TC-401-01", "Phase 02", "Redirect ke /login saat sesi tidak terautentikasi", "PASS", {
        landed_url: page1.url(),
      });

      // TC-401-02: Invalid login denied + valid login SA-01 + clean UI logout
      await page1.locator('input[name="username"]').fill(sa.username);
      await page1.locator('input[name="password"]').fill("WrongPassword#E2E!");
      const badLoginResp = page1.waitForResponse((r) => r.url().includes("/api/login") && r.request().method() === "POST");
      await page1.locator('button[type="submit"]').click();
      const badResp = await badLoginResp;
      assert([401, 422].includes(badResp.status()), `Wrong password must return 401/422, got ${badResp.status()}`);
      assert(page1.url().includes("/login"), "Wrong password must stay on /login");

      const saLogin = await loginViaUi(page1, servers.frontendUrl, credentials["SA-01"], redactor);
      assert(saLogin.token.length > 10, "SA-01 login must store Sanctum bearer token");
      await page1.goto(`${servers.frontendUrl}/drive`, { waitUntil: "domcontentloaded" });
      await page1.getByRole("button", { name: "Keluar Sistem" }).waitFor({ state: "visible", timeout: 15000 });
      await page1.getByRole("button", { name: "Keluar Sistem" }).click();
      await page1.getByRole("button", { name: /Ya, Keluar/i }).click();
      await waitForPathMatch(page1, /\/login/, 20000);
      const tokenAfterLogout = await page1.evaluate(() => window.localStorage.getItem("bksda_token"));
      assert(!tokenAfterLogout, "Token must be cleared from localStorage after logout");
      recorder.addCase("TC-401-02", "Phase 02", "Penolakan kredensial salah, login valid SA-01, dan logout bersih", "PASS");

      // TC-401-03A & TC-401-03B (ST4-DEF-01): Mandatory change password via Portal UI + dismissal lock + logout button + no cache flash + direct module redirect
      runStage4Bridge("mutate_e2e_test_state", {
        run_id: ctx.runId,
        op: "set_must_change_password",
        user_id: tmp01.user_id,
        value: true,
      });
      const newTmp01Pw = `E2eChanged!_${Date.now().toString(36)}`;
      redactor.register(newTmp01Pw);

      // Inject stale fake dashboard cache in localStorage before login to verify it never flashes before backend validation
      await page1.goto(`${servers.frontendUrl}/login`, { waitUntil: "domcontentloaded" });
      await page1.evaluate(() => {
        window.localStorage.setItem(
          "bksda_portal_dashboard_cache",
          JSON.stringify({ user: { username: "stale_user", role: "super_admin" } })
        );
      });

      const lockedLogin = await loginViaUi(
        page1,
        servers.frontendUrl,
        { username: credentials["TMP-01"].username, password: credentials["TMP-01"].password },
        redactor
      );
      const lockedApi = await apiJson(servers.backendUrl, lockedLogin.token, "GET", "/api/drive?space=my");
      assert.strictEqual(lockedApi.status, 423, "must_change_password account must receive HTTP 423 on /api/drive");
      assert.strictEqual(lockedApi.json?.reason, "must_change_password");

      // Direct module navigation /drive redirects to /portal?force_password_change=1 and mounts mandatory modal without dashboard leak
      await page1.goto(`${servers.frontendUrl}/drive`, { waitUntil: "domcontentloaded" });
      await waitForPathMatch(page1, /\/portal/, 25000);
      const pwSubmitBtn = page1.getByRole("button", { name: /Simpan & Buka Akses Akun/i });
      await pwSubmitBtn.waitFor({ state: "visible", timeout: 20000 });
      const dashCardsVisibleWhileLocked = await page1.locator('a[href="/drive"]').isVisible().catch(() => false);
      assert.strictEqual(dashCardsVisibleWhileLocked, false, "Dashboard cards MUST NOT render while locked by HTTP 423");
      const cacheClearedOn423 = await page1.evaluate(() => window.localStorage.getItem("bksda_portal_dashboard_cache") === null);
      assert.strictEqual(cacheClearedOn423, true, "Stale dashboard cache must be purged on HTTP 423");

      // Test Esc key & click outside do NOT dismiss mandatory modal, and refresh keeps modal visible cleanly
      await page1.keyboard.press("Escape");
      await page1.mouse.click(10, 10);
      await page1.waitForTimeout(250);
      assert.strictEqual(await pwSubmitBtn.isVisible(), true, "Mandatory password modal must remain locked on Escape / outside click");
      await page1.reload({ waitUntil: "domcontentloaded" });
      await pwSubmitBtn.waitFor({ state: "visible", timeout: 20000 });

      // Invalid current password rejected inline without unlocking modal
      await page1.locator("#pw-current").fill("WrongOldPass!99");
      await page1.locator("#pw-new").fill(newTmp01Pw);
      await page1.locator("#pw-confirm").fill(newTmp01Pw);
      const badCpResp = page1.waitForResponse((r) => r.url().includes("/api/me/change-password") && r.request().method() === "POST");
      await pwSubmitBtn.click();
      assert([400, 422].includes((await badCpResp).status()), "Wrong current password must be rejected");
      assert.strictEqual(await pwSubmitBtn.isVisible(), true, "Modal must remain open after invalid password");

      // Complete valid mandatory password change via UI -> cleanly revokes token and redirects to /login without 401 on /me/dashboard!
      let postCpDashboard401 = false;
      const onCpDashCheck = (r) => {
        if (r.url().includes("/api/me/dashboard") && r.status() === 401) {
          postCpDashboard401 = true;
        }
      };
      page1.on("response", onCpDashCheck);
      await page1.locator("#pw-current").fill(credentials["TMP-01"].password);
      await page1.locator("#pw-new").fill(newTmp01Pw);
      await page1.locator("#pw-confirm").fill(newTmp01Pw);
      const goodCpResp = page1.waitForResponse((r) => r.url().includes("/api/me/change-password") && r.request().method() === "POST");
      await pwSubmitBtn.click();
      assert.strictEqual((await goodCpResp).status(), 200);
      await waitForPathMatch(page1, /\/login/, 20000);
      await page1.waitForTimeout(250);
      page1.off("response", onCpDashCheck);
      assert.strictEqual(postCpDashboard401, false, "Mandatory change-password success must redirect cleanly to /login without calling /me/dashboard with revoked token");
      const tokenAfterPwChange = await page1.evaluate(() => window.localStorage.getItem("bksda_token"));
      assert.strictEqual(tokenAfterPwChange, null, "Session token must be cleared cleanly after password change");

      // Re-login with new password opens portal dashboard
      const reloginAfterPw = await loginViaUi(
        page1,
        servers.frontendUrl,
        { username: credentials["TMP-01"].username, password: newTmp01Pw },
        redactor
      );
      await page1.locator('a[href="/drive"]').first().waitFor({ state: "visible", timeout: 20000 });
      assert.strictEqual((await apiJson(servers.backendUrl, reloginAfterPw.token, "GET", "/api/drive?space=my")).status, 200);

      // Verify Keluar button works when locked on mandatory password modal (re-lock TMP-01 briefly)
      runStage4Bridge("mutate_e2e_test_state", {
        run_id: ctx.runId,
        op: "set_must_change_password",
        user_id: tmp01.user_id,
        value: true,
      });
      await page1.reload({ waitUntil: "domcontentloaded" });
      await pwSubmitBtn.waitFor({ state: "visible", timeout: 20000 });
      const dlgLogoutBtn = page1.locator('[role="dialog"]').getByRole("button", { name: "Keluar", exact: true });
      await dlgLogoutBtn.waitFor({ state: "visible", timeout: 10000 });
      await captureSanitizedScreenshot(page1, "stage4-01-portal-423-pw-modal.png");
      await dlgLogoutBtn.click();
      await waitForPathMatch(page1, /\/login/, 20000);

      // Unlock TMP-01 again & verify clean re-login with new password
      runStage4Bridge("mutate_e2e_test_state", {
        run_id: ctx.runId,
        op: "set_must_change_password",
        user_id: tmp01.user_id,
        value: false,
      });
      const unlockedLogin = await loginViaUi(
        page1,
        servers.frontendUrl,
        { username: credentials["TMP-01"].username, password: newTmp01Pw },
        redactor
      );
      const unlockedDrive = await apiJson(servers.backendUrl, unlockedLogin.token, "GET", "/api/drive?space=my");
      assert.strictEqual(unlockedDrive.status, 200);

      recorder.addCase("TC-401-03A", "Phase 02", "Penegakan gate HTTP 423 must_change_password, API /me/change-password, & re-login sukses", "PASS");
      recorder.addCase("TC-401-03B", "Phase 02", "Portal UI MandatoryChangePasswordModal saat akun terkunci HTTP 423 (lock dismiss, Keluar, invalid pw, anti-cache, & unlock sukses)", "PASS");

      // Re-login SA-01 in ctx1 & audit IAM EmployeeAccessSheet UI
      const saReLogin = await loginViaUi(page1, servers.frontendUrl, credentials["SA-01"], redactor);
      const freshSaToken = saReLogin.token;
      await page1.goto(`${servers.frontendUrl}/kepegawaian/employees`, { waitUntil: "domcontentloaded" });
      const searchBox = page1.getByPlaceholder("Cari Nama, NIP/NIPPPK, Jabatan, Satker...");
      await searchBox.waitFor({ state: "visible", timeout: 20000 });

      await searchBox.fill(uBalai2.username);
      const balaiBtn = page1.locator(`button[aria-label*="Kelola Hak Akses"]`).first();
      await balaiBtn.waitFor({ state: "visible", timeout: 15000 });
      await balaiBtn.click();
      await page1.getByText(/BKSDA Drive/i).first().waitFor({ state: "visible", timeout: 10000 });
      const sheetEligibleText = await page1.locator('[role="dialog"]').innerText();
      assert(/Balai/i.test(sheetEligibleText), "Balai employee IAM sheet must expose eligible Balai office scope");
      await captureSanitizedScreenshot(page1, "stage4-01-iam-eligible-balai.png");
      await page1.keyboard.press("Escape");

      await searchBox.fill(uResort.username);
      await page1.waitForTimeout(600);
      const resortBtn = page1.locator(`button[aria-label*="Kelola Hak Akses"]`).first();
      await resortBtn.waitFor({ state: "visible", timeout: 15000 });
      await resortBtn.click();
      const sheetIneligibleText = await page1.locator('[role="dialog"]').innerText();
      assert(/tidak dapat|resor|kantor|eligible/i.test(sheetIneligibleText), "Resort employee IAM sheet must explain ineligibility");
      await page1.keyboard.press("Escape");
      recorder.addCase("TC-401-04", "Phase 03", "IAM Kepegawaian SSOT: verifikasi UI EmployeeAccessSheet (eligible kantor vs ineligible resor)", "PASS");

      // TC-401-05C (ST4-DEF-03 Backend Bucket Isolation WITHOUT clear_throttle!):
      // Hit /me, /me/dashboard, /portal/notifications, /locations >= 6 times -> /me/2fa/enable must STILL succeed with 200!
      for (let i = 0; i < 6; i++) {
        assert.strictEqual((await apiJson(servers.backendUrl, freshSaToken, "GET", "/api/me")).status, 200);
        assert.strictEqual((await apiJson(servers.backendUrl, freshSaToken, "GET", "/api/me/dashboard")).status, 200);
        assert.strictEqual((await apiJson(servers.backendUrl, freshSaToken, "GET", "/api/portal/notifications")).status, 200);
        assert.strictEqual((await apiJson(servers.backendUrl, freshSaToken, "GET", "/api/locations")).status, 200);
      }
      const saEnProbe = await apiJson(servers.backendUrl, freshSaToken, "POST", "/api/me/2fa/enable");
      assert.strictEqual(saEnProbe.status, 200, `Isolated me_2fa_enable bucket must NOT collide with portal bootstrap; got ${saEnProbe.status}`);
      const saTotpSecret = String(saEnProbe.json?.secret || "");
      redactor.register(saTotpSecret);
      const saConfRes = await apiJson(servers.backendUrl, freshSaToken, "POST", "/api/me/2fa/confirm", {
        code: generateTotp(saTotpSecret),
      });
      assert.strictEqual(saConfRes.status, 200, `SA-01 /me/2fa/confirm failed: ${saConfRes.status}`);

      // Verify independent brute-force 429 on /me/2fa/enable (>5 attempts in 1 min) leaves /me/dashboard & other users unaffected
      const uBalai2Tok = runStage4Bridge("issue_tokens", { run_id: ctx.runId, user_ids: [uBalai2.user_id] }).tokens[String(uBalai2.user_id)];
      redactor.register(uBalai2Tok);
      const burstStatuses = [];
      for (let i = 0; i < 6; i++) {
        burstStatuses.push((await apiJson(servers.backendUrl, uBalai2Tok, "POST", "/api/me/2fa/enable")).status);
      }
      assert(burstStatuses.includes(429), `6th /me/2fa/enable must still enforce 429 rate-limit: ${JSON.stringify(burstStatuses)}`);
      assert.strictEqual((await apiJson(servers.backendUrl, uBalai2Tok, "GET", "/api/me/dashboard")).status, 200, "Dashboard bucket must stay independent from 2FA 429");
      assert.strictEqual((await apiJson(servers.backendUrl, freshSaToken, "GET", "/api/me/dashboard")).status, 200, "Multi-user limiter isolation intact");

      recorder.addCase("TC-401-05C", "Phase 02", "Isolasi bucket throttle routes/api.php (portal bootstrap tidak menghabiskan kuota 2FA, 429 & isolasi multi-user terjaga)", "PASS", {
        sa_enable_after_24_portal_calls: saEnProbe.status,
        u2_burst_enable_statuses: burstStatuses,
        u2_dashboard_after_2fa_429: 200,
      });

      // TC-401-05D: TwoFactorSetupModal React StrictMode Single-Flight (WITHOUT clear_throttle!) on TMP-06
      const ctx2fa = await newContext();
      const page2fa = await ctx2fa.newPage();
      const mon2fa = attachPageMonitors(page2fa, redactor);
      let tmp06TotpSecret = "";
      let tmp06RecoveryCodes = [];
      try {
        await loginViaUi(page2fa, servers.frontendUrl, credentials["TMP-06"], redactor);
        const enableCalls = [];
        page2fa.on("request", (req) => {
          if (req.url().includes("/api/me/2fa/enable") && req.method() === "POST") {
            enableCalls.push({ method: req.method(), url: req.url() });
          }
        });
        const enableStatuses = [];
        page2fa.on("response", (r) => {
          if (r.url().includes("/api/me/2fa/enable") && r.request().method() === "POST") {
            enableStatuses.push(r.status());
          }
        });

        await page2fa.goto(`${servers.frontendUrl}/portal?force_setup_2fa=1`, { waitUntil: "domcontentloaded" });
        const secretEl = page2fa.locator("code.select-all").first();
        await secretEl.waitFor({ state: "visible", timeout: 20000 });
        await page2fa.waitForTimeout(400);
        assert.strictEqual(enableCalls.length, 1, `React StrictMode must emit exactly 1 POST /me/2fa/enable request, got ${enableCalls.length}`);
        assert.deepStrictEqual(enableStatuses, [200], `Expected single 200 status for /me/2fa/enable, got ${JSON.stringify(enableStatuses)}`);

        tmp06TotpSecret = (await secretEl.innerText()).trim();
        redactor.register(tmp06TotpSecret);
        await captureSanitizedScreenshot(page2fa, "stage4-01-2fa-setup-masked.png", [secretEl]);
        await page2fa.locator("#totp-code").fill(generateTotp(tmp06TotpSecret));
        await page2fa.getByRole("button", { name: "Verifikasi & Aktifkan" }).click();
        await page2fa.getByRole("button", { name: "Selesai & Simpan" }).waitFor({ state: "visible", timeout: 15000 });
        tmp06RecoveryCodes = (await page2fa.locator("div.font-mono div").allInnerTexts()).map((s) => s.trim()).filter(Boolean);
        assert.strictEqual(tmp06RecoveryCodes.length, 8, "Expected 8 2FA recovery codes");
        tmp06RecoveryCodes.forEach((rc) => redactor.register(rc));
        await page2fa.getByRole("button", { name: "Selesai & Simpan" }).click();

        recorder.addCase("TC-401-05D", "Phase 02", "TwoFactorSetupModal UI StrictMode single-flight (tepat 1x POST /me/2fa/enable & konfirmasi TOTP sukses)", "PASS", {
          enable_2fa_calls: enableCalls,
        });

        // Turn ON TWO_FACTOR_ENFORCE=true -> test Promotion while active + Existing Token + Dual-Requirement (must_change_password + must_setup_2fa) + Mandatory 2FA non-dismiss + Logout + Invalid TOTP + Recovery login!
        const identity2fa = await restartBackendWithOverrides({ E2E_OVERRIDE_TWO_FACTOR_ENFORCE: "true" });
        assert.strictEqual(identity2fa.json.two_factor_enforce, true);

        const prePromoteTok = runStage4Bridge("issue_tokens", { run_id: ctx.runId, user_ids: [tmp04.user_id] }).tokens[String(tmp04.user_id)];
        redactor.register(prePromoteTok);
        assert.strictEqual((await apiJson(servers.backendUrl, prePromoteTok, "GET", "/api/drive?space=my")).status, 200);

        // Promote TMP-04 to Admin Kantor Balai + set must_change_password=true -> dual security obligations!
        const promoteTmp04 = await apiJson(servers.backendUrl, freshSaToken, "PUT", `/api/kepegawaian/employees/${tmp04.employee_id}/access`, {
          role: "admin",
          is_active: true,
          access_modules: ["drive"],
          module_roles: { drive: "admin" },
          drive_admin_unit_id: balaiUnitId,
        });
        assert.strictEqual(promoteTmp04.status, 200);
        assert.strictEqual((await apiJson(servers.backendUrl, prePromoteTok, "GET", "/api/drive?space=my")).status, 423, "Existing token immediately gets HTTP 423 after Admin promotion without 2FA");

        runStage4Bridge("mutate_e2e_test_state", {
          run_id: ctx.runId,
          op: "set_must_change_password",
          user_id: tmp04.user_id,
          value: true,
        });
        const newTmp04Pw = `E2eDual!_${Date.now().toString(36)}`;
        redactor.register(newTmp04Pw);

        const ctxLock2fa = await newContext();
        const pageLock2fa = await ctxLock2fa.newPage();
        const monLock2fa = attachPageMonitors(pageLock2fa, redactor);
        try {
          await loginViaUi(pageLock2fa, servers.frontendUrl, credentials["TMP-04"], redactor);
          await pageLock2fa.goto(`${servers.frontendUrl}/portal`, { waitUntil: "domcontentloaded" });
          // Step 1 of dual obligation: must_change_password -> revokes token and redirects cleanly to /login
          const dualPwBtn = pageLock2fa.getByRole("button", { name: /Simpan & Buka Akses Akun/i });
          await dualPwBtn.waitFor({ state: "visible", timeout: 20000 });
          await pageLock2fa.locator("#pw-current").fill(credentials["TMP-04"].password);
          await pageLock2fa.locator("#pw-new").fill(newTmp04Pw);
          await pageLock2fa.locator("#pw-confirm").fill(newTmp04Pw);
          const dualCpResp = pageLock2fa.waitForResponse((r) => r.url().includes("/api/me/change-password") && r.request().method() === "POST");
          await dualPwBtn.click();
          assert.strictEqual((await dualCpResp).status(), 200);
          await waitForPathMatch(pageLock2fa, /\/login/, 20000);

          // Step 2 of dual obligation: fresh login with newTmp04Pw -> HTTP 423 must_setup_2fa -> opens Mandatory TwoFactorSetupModal without manual query params!
          await loginViaUi(
            pageLock2fa,
            servers.frontendUrl,
            { username: credentials["TMP-04"].username, password: newTmp04Pw },
            redactor
          );
          const twoFaCodeInput = pageLock2fa.locator("#totp-code");
          await twoFaCodeInput.waitFor({ state: "visible", timeout: 20000 });
          await pageLock2fa.locator('[role="dialog"]').getByRole("button", { name: "Keluar", exact: true }).waitFor({ state: "visible" });
          await pageLock2fa.keyboard.press("Escape");
          await pageLock2fa.mouse.click(10, 10);
          await pageLock2fa.waitForTimeout(250);
          assert.strictEqual(await twoFaCodeInput.isVisible(), true, "Mandatory 2FA modal must NOT dismiss on Escape or outside click");
          await pageLock2fa.reload({ waitUntil: "domcontentloaded" });
          await twoFaCodeInput.waitFor({ state: "visible", timeout: 20000 });

          // Invalid TOTP code stays locked & shows error
          await twoFaCodeInput.fill("000000");
          const badTotpResp = pageLock2fa.waitForResponse((r) => r.url().includes("/api/me/2fa/confirm") && r.request().method() === "POST");
          await pageLock2fa.getByRole("button", { name: "Verifikasi & Aktifkan" }).click();
          assert.strictEqual((await badTotpResp).status(), 422);
          assert.strictEqual(await twoFaCodeInput.isVisible(), true, "Invalid TOTP must keep mandatory 2FA modal open");

          // Valid TOTP completes setup -> recovery codes -> Selesai & Simpan -> unlocks dashboard!
          const tmp04Secret = (await pageLock2fa.locator("code.select-all").first().innerText()).trim();
          redactor.register(tmp04Secret);
          await twoFaCodeInput.fill(generateTotp(tmp04Secret));
          await pageLock2fa.getByRole("button", { name: "Verifikasi & Aktifkan" }).click();
          await pageLock2fa.getByRole("button", { name: "Selesai & Simpan" }).waitFor({ state: "visible", timeout: 15000 });
          const tmp04RecCodes = await pageLock2fa.locator("div.font-mono div").allInnerTexts();
          tmp04RecCodes.forEach((rc) => redactor.register(rc));
          await captureSanitizedScreenshot(pageLock2fa, "stage4-01-mandatory-2fa-recovery-masked.png", [pageLock2fa.locator("div.font-mono").first()]);
          await pageLock2fa.getByRole("button", { name: "Selesai & Simpan" }).click();
          await pageLock2fa.locator('a[href="/drive"]').first().waitFor({ state: "visible", timeout: 20000 });

          recorder.addCase("TC-401-05B", "Phase 02", "Portal UI wajib 2FA (promosi token aktif, ganda pw+2FA, non-dismiss, invalid TOTP, Keluar, & unlock)", "PASS");
          monLock2fa.assertClean(true);
        } finally {
          await ctxLock2fa.close();
        }

        // Promote TMP-06 (WITH 2FA confirmed) to Admin Kantor Balai -> TOTP + Recovery Code login flow
        const promTmp06 = await apiJson(servers.backendUrl, freshSaToken, "PUT", `/api/kepegawaian/employees/${tmp06.employee_id}/access`, {
          role: "admin",
          is_active: true,
          access_modules: ["drive"],
          module_roles: { drive: "admin" },
          drive_admin_unit_id: balaiUnitId,
        });
        assert.strictEqual(promTmp06.status, 200);

        const post2faLogin = await loginViaUi(
          page2fa,
          servers.frontendUrl,
          { username: credentials["TMP-06"].username, password: credentials["TMP-06"].password, totpSecret: tmp06TotpSecret },
          redactor
        );
        assert.strictEqual((await apiJson(servers.backendUrl, post2faLogin.token, "GET", "/api/drive?space=my")).status, 200);

        // Also verify recovery-code 2FA login works cleanly in UI
        await page2fa.goto(`${servers.frontendUrl}/login`, { waitUntil: "domcontentloaded" });
        await clearBrowserSession(page2fa);
        await page2fa.goto(`${servers.frontendUrl}/login`, { waitUntil: "networkidle" });
        const recUserInput = page2fa.locator('input[name="username"]');
        await recUserInput.waitFor({ state: "visible", timeout: 20000 });
        await recUserInput.fill(credentials["TMP-06"].username);
        await page2fa.locator('input[name="password"]').fill(credentials["TMP-06"].password);
        const recStep1RespPromise = page2fa.waitForResponse(
          (r) => r.url().includes("/api/login") && !r.url().includes("/2fa") && r.request().method() === "POST",
          { timeout: 25000 }
        );
        await page2fa.locator('button[type="submit"]').click();
        assert.strictEqual((await recStep1RespPromise).status(), 200);
        await page2fa.getByRole("button", { name: /recovery code/i }).waitFor({ state: "visible", timeout: 15000 });
        await page2fa.getByRole("button", { name: /recovery code/i }).click();
        await page2fa.locator('input[placeholder*="CONTOH"], input[placeholder*="RECOVERY"], input[autocomplete="one-time-code"]').first().fill(tmp06RecoveryCodes[0]);
        await page2fa.locator('button[type="submit"]').click();
        await waitForPathMatch(page2fa, /\/portal/, 25000);
        mon2fa.assertClean(true);
      } finally {
        await ctx2fa.close();
        await restoreStandardBackend();
      }
      recorder.addCase("TC-401-05A", "Phase 02", "TWO_FACTOR_ENFORCE=true: gate 423 must_setup_2fa, setup TwoFactorSetupModal UI, promosi Admin Kantor, TOTP & recovery login", "PASS");

      // TC-401-06: 2-Context Live IAM Revocation
      const ctxAdm = await newContext();
      const pageAdm = await ctxAdm.newPage();
      const monAdm = attachPageMonitors(pageAdm, redactor);
      try {
        const admLogin = await loginViaUi(pageAdm, servers.frontendUrl, credentials["ADM-SKW1"], redactor);
        await pageAdm.goto(`${servers.frontendUrl}/drive?space=${skw1UnitId}`, { waitUntil: "domcontentloaded" });
        await pageAdm.getByRole("button", { name: "Keluar Sistem" }).waitFor({ state: "visible", timeout: 15000 });

        // Upload file kantor SKW I milik SA (bukan admSkw1) untuk probe aksi mutasi administratif (public share) sebelum & sesudah demosi
        const probeBytes = Buffer.from(`STAGE401-IAM-PROBE-${ctx.runId}\n`, "utf8");
        const initProbe = await apiJson(servers.backendUrl, freshSaToken, "POST", "/api/drive/upload/init", {
          name: "iam-revoke-probe.txt",
          size: probeBytes.length,
          mime: "text/plain",
          folder_id: null,
          unit_id: skw1UnitId,
        });
        assert.strictEqual(initProbe.status, 200);
        const putProbe = await fetch(initProbe.json.presigned_url, {
          method: "PUT",
          headers: { "Content-Type": "text/plain" },
          body: probeBytes,
        });
        assert(putProbe.ok);
        const compProbe = await apiJson(servers.backendUrl, freshSaToken, "POST", "/api/drive/upload/complete", {
          upload_id: initProbe.json.upload_id,
        });
        assert.strictEqual(compProbe.status, 201);
        const skw1ProbeFileId = Number(compProbe.json.file.id);

        assert.strictEqual((await apiJson(servers.backendUrl, admLogin.token, "POST", `/api/drive/files/${skw1ProbeFileId}/shares`, { share_type: "public" })).status, 201);
        assert.strictEqual((await apiJson(servers.backendUrl, admLogin.token, "GET", "/api/drive/admin/quotas")).status, 200);
        assert.strictEqual(
          (await apiJson(servers.backendUrl, admLogin.token, "PUT", `/api/drive/admin/units/${skw1UnitId}/quota`, { storage_quota_bytes: 53687091200 })).status,
          403
        );
        assert.strictEqual((await apiJson(servers.backendUrl, admLogin.token, "GET", "/api/drive/admin/audit-logs")).status, 200);
        assert.strictEqual((await apiJson(servers.backendUrl, admLogin.token, "GET", "/api/drive/admin/inactive-owners")).status, 200);

        const demoteRes = await apiJson(servers.backendUrl, freshSaToken, "PUT", `/api/kepegawaian/employees/${admSkw1.employee_id}/access`, {
          role: "user",
          is_active: true,
          access_modules: ["drive"],
          module_roles: { drive: "user" },
        });
        assert.strictEqual(demoteRes.status, 200);

        assert.strictEqual((await apiJson(servers.backendUrl, admLogin.token, "POST", `/api/drive/files/${skw1ProbeFileId}/shares`, { share_type: "public" })).status, 403);
        assert.strictEqual((await apiJson(servers.backendUrl, admLogin.token, "GET", "/api/drive/admin/quotas")).status, 403);
        assert.strictEqual((await apiJson(servers.backendUrl, admLogin.token, "GET", "/api/drive/admin/audit-logs")).status, 403);
        assert.strictEqual((await apiJson(servers.backendUrl, admLogin.token, "GET", "/api/drive/admin/inactive-owners")).status, 403);
        assert.strictEqual(
          (await apiJson(servers.backendUrl, admLogin.token, "PUT", `/api/drive/admin/units/${skw1UnitId}/quota`, { storage_quota_bytes: 53687091200 })).status,
          403
        );
        assert.strictEqual((await apiJson(servers.backendUrl, admLogin.token, "GET", "/api/me")).status, 200);
        assert.strictEqual((await apiJson(servers.backendUrl, admLogin.token, "GET", "/api/drive?space=my")).status, 200);

        await pageAdm.reload({ waitUntil: "domcontentloaded" });
        const driveStateRes = await apiJson(servers.backendUrl, admLogin.token, "GET", "/api/drive?space=my");
        const skw1Entry = (driveStateRes.json?.units || []).find((u) => Number(u.id) === skw1UnitId);
        assert.notStrictEqual(skw1Entry?.role, "office_admin");
        monAdm.assertClean(true);
      } finally {
        await ctxAdm.close();
      }

      recorder.addCase("TC-401-06", "Phase 03", "Revokasi IAM 2-context: 403 langsung pada endpoint admin, token Sanctum user tetap hidup, UI sync saat refresh", "PASS");
      recorder.addCase("TC-401-07", "Phase 03", "UserAccessChanged WebSocket auto-push real-time tanpa refresh", "NOT_IMPLEMENTED", {
        note: "BROADCAST_CONNECTION=null dan REVERB_* kosong (SG-18). Sinkronisasi UI pasca perubahan hak akses terjadi melalui reload atau re-fetch API; efek backend langsung aktif (403).",
      });

      mon1.assertClean(true);
      return { monitors: mon1.getSummary() };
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
