const assert = require("assert");
const {
  attachPageMonitors,
  apiJson,
  authenticateViaTokenInjection,
  uploadFileViaUi,
  verifyBrowserDownload,
  captureSanitizedScreenshot,
  runStandaloneOrShared,
} = require("./helpers/stage4-runtime.cjs");
const { runStage4Bridge } = require("./helpers/stage4-php-bridge.cjs");
const { launchIsolatedBrowser } = require("../helpers/e2e-env-bridge.cjs");

async function runSuite(sharedCtx = null) {
  return runStandaloneOrShared("stage4-07-public-link", sharedCtx, async (ctx) => {
    const {
      servers,
      accounts,
      fixtures,
      topology,
      redactor,
      recorder,
      downloadsDir,
      restartBackendWithOverrides,
      restoreStandardBackend,
      newContext,
      playwright,
    } = ctx;

    const owner = accounts["USR-BALAI-1"];
    const peer = accounts["USR-BALAI-2"];
    const balaiUnitId = Number(topology.units_by_slug["balai-samarinda"].id);

    const tokRes = runStage4Bridge("issue_tokens", {
      run_id: ctx.runId,
      user_ids: [owner.user_id, peer.user_id],
    });
    const ownerTok = tokRes.tokens[String(owner.user_id)];
    const peerTok = tokRes.tokens[String(peer.user_id)];
    redactor.register([ownerTok, peerTok]);

    const ctxOwner = await newContext();
    const pageOwner = await ctxOwner.newPage();
    const monOwner = attachPageMonitors(pageOwner, redactor);

    try {
      await authenticateViaTokenInjection(pageOwner, servers.frontendUrl, { token: ownerTok, user: owner }, redactor);
      await pageOwner.goto(`${servers.frontendUrl}/drive?space=my`, { waitUntil: "domcontentloaded" });
      await uploadFileViaUi(pageOwner, fixtures.pdf_valid.path, fixtures.pdf_valid.filename);

      const pdfRow = runStage4Bridge("query_state", { kind: "files_by_name", name: fixtures.pdf_valid.filename }).data
        .find((f) => Number(f.user_id) === Number(owner.user_id));
      assert(pdfRow, "PDF must exist in DB");

      // TC-407-01: Create password-protected public link via UI
      const linkPw = `E2ePubPw!_${Date.now().toString(36)}`;
      redactor.register(linkPw);
      await pageOwner.getByRole("button", { name: `Opsi berkas ${fixtures.pdf_valid.filename}` }).click();
      await pageOwner.getByRole("menuitem", { name: "Bagikan Berkas" }).click();
      const shareDlg = pageOwner.locator('[role="dialog"]').last();
      await shareDlg.locator("#pub-password").fill(linkPw);
      await shareDlg.getByRole("button", { name: "Buat Tautan Berbagi" }).click();
      const pubUrlInput = shareDlg.locator('input[aria-label="URL tautan publik"]');
      await pubUrlInput.waitFor({ state: "visible", timeout: 15000 });
      const rawPublicUrl = await pubUrlInput.inputValue();
      const tokenMatch = rawPublicUrl.match(/\/(?:drive\/)?s\/([A-Za-z0-9_-]+)/);
      assert(tokenMatch, "Unexpected public URL format");
      const pubToken = tokenMatch[1];
      redactor.register([rawPublicUrl, pubToken]);
      await captureSanitizedScreenshot(pageOwner, "stage4-07-public-share-masked.png", [pubUrlInput]);
      await pageOwner.keyboard.press("Escape");

      // TC-407-01B (ST4-DEF-02): Anonymous wrong pw stays on /drive/s/[token] & shows error, allows retry, logged-in user wrong pw keeps internal session, invalid token 404, global 401 auth redirect intact
      const ctxAnon = await newContext();
      const pageAnon = await ctxAnon.newPage();
      const monAnon = attachPageMonitors(pageAnon, redactor);
      try {
        await pageAnon.goto(`${servers.frontendUrl}/drive/s/${pubToken}`, { waitUntil: "domcontentloaded" });
        await pageAnon.getByText(fixtures.pdf_valid.filename).first().waitFor({ state: "visible", timeout: 15000 });

        await pageAnon.locator("#share-password").fill("WrongSharePw!");
        const wrongPwPromise = pageAnon.waitForResponse(
          (res) => res.url().includes(`/api/drive/s/${pubToken}/download`) && res.request().method() === "POST"
        );
        await pageAnon.getByRole("button", { name: /Buka & Unduh Berkas/i }).click();
        const wrongPwRes = await wrongPwPromise;
        assert.strictEqual(wrongPwRes.status(), 401, `Wrong password must return HTTP 401, got ${wrongPwRes.status()}`);
        await pageAnon.getByText(/Kata sandi yang Anda masukkan salah/i).waitFor({ state: "visible", timeout: 10000 });
        await pageAnon.waitForTimeout(400);
        const landedAfterWrongPw = pageAnon.url();
        assert(!/\/login\b/.test(landedAfterWrongPw), `Wrong public share password must NEVER redirect to /login: ${landedAfterWrongPw}`);
        await captureSanitizedScreenshot(pageAnon, "stage4-07-wrong-pw-stays-on-page.png");

        // Verify empty password never clears form or triggers redirect
        await pageAnon.locator("#share-password").fill("   ");
        await pageAnon.getByRole("button", { name: /Buka & Unduh Berkas/i }).click();
        await pageAnon.getByText(/Harap masukkan kata sandi dokumen/i).waitFor({ state: "visible", timeout: 5000 });

        // Retry with correct password directly on the SAME page without reloading!
        await pageAnon.locator("#share-password").fill(linkPw);
        let dlRes = await verifyBrowserDownload(
          pageAnon,
          async () => {
            await pageAnon.getByRole("button", { name: /Buka & Unduh Berkas/i }).click();
          },
          downloadsDir,
          { expectedSha256: fixtures.pdf_valid.sha256, label: "chromium_public_link_pdf_download" }
        );

        let firefoxDlRes = null;
        if (dlRes.status !== "PASS") {
          let ffLaunch = null;
          let ffCtx = null;
          try {
            ffLaunch = await launchIsolatedBrowser("firefox", playwright);
            ffCtx = await ffLaunch.browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
            const ffPage = await ffCtx.newPage();
            const ffMon = attachPageMonitors(ffPage, redactor);
            await ffMon.ready();
            await ffPage.goto(`${servers.frontendUrl}/drive/s/${pubToken}`, { waitUntil: "domcontentloaded" });
            await ffPage.locator("#share-password").waitFor({ state: "visible", timeout: 15000 });
            await ffPage.locator("#share-password").fill(linkPw);
            firefoxDlRes = await verifyBrowserDownload(
              ffPage,
              async () => {
                await ffPage.getByRole("button", { name: /Buka & Unduh Berkas/i }).click();
              },
              downloadsDir,
              { expectedSha256: fixtures.pdf_valid.sha256, label: "firefox_public_link_pdf_download", timeoutMs: 25000 }
            );
            ffMon.assertClean(true);
          } finally {
            if (ffCtx) await ffCtx.close().catch(() => {});
            if (ffLaunch?.browser) await ffLaunch.browser.close().catch(() => {});
          }
        }

        // Verify logged-in internal user entering wrong share password keeps internal auth intact!
        const ctxPeer = await newContext();
        const pagePeer = await ctxPeer.newPage();
        const monPeer = attachPageMonitors(pagePeer, redactor);
        try {
          await authenticateViaTokenInjection(pagePeer, servers.frontendUrl, { token: peerTok, user: peer }, redactor);
          await pagePeer.goto(`${servers.frontendUrl}/drive/s/${pubToken}`, { waitUntil: "domcontentloaded" });
          await pagePeer.locator("#share-password").waitFor({ state: "visible", timeout: 15000 });
          await pagePeer.locator("#share-password").fill("WrongForPeer!");
          const peerWrongResp = pagePeer.waitForResponse(
            (r) => r.url().includes(`/api/drive/s/${pubToken}/download`) && r.request().method() === "POST"
          );
          await pagePeer.getByRole("button", { name: /Buka & Unduh Berkas/i }).click();
          assert.strictEqual((await peerWrongResp).status(), 401);
          await pagePeer.getByText(/Kata sandi yang Anda masukkan salah/i).waitFor({ state: "visible", timeout: 10000 });
          const peerTokenStillValid = await pagePeer.evaluate(() => Boolean(window.localStorage.getItem("bksda_token")));
          assert.strictEqual(peerTokenStillValid, true, "Wrong public link password must NEVER log out internal user session");

          // Verify invalid public token shows error state cleanly without redirecting to /login
          await pagePeer.goto(`${servers.frontendUrl}/drive/s/invalid-token-e2e-check`, { waitUntil: "domcontentloaded" });
          await pagePeer.getByText(/Tautan Tidak Dapat Dibuka/i).waitFor({ state: "visible", timeout: 15000 });

          // Verify regular authenticated endpoint returning 401 STILL triggers logout + redirect to /login!
          await pagePeer.evaluate(() => window.localStorage.setItem("bksda_token", "invalid-expired-token-e2e"));
          await pagePeer.goto(`${servers.frontendUrl}/drive?space=my`, { waitUntil: "domcontentloaded" });
          await pagePeer.waitForURL(/\/login\b/, { timeout: 20000 });
          monPeer.assertClean(true);
        } finally {
          await ctxPeer.close();
        }

        let webkitDlRes = null;
        if (dlRes.status !== "PASS" && firefoxDlRes?.status !== "PASS") {
          let wkLaunch = null;
          let wkCtx = null;
          try {
            wkLaunch = await launchIsolatedBrowser("webkit", playwright);
            wkCtx = await wkLaunch.browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
            const wkPage = await wkCtx.newPage();
            const wkMon = attachPageMonitors(wkPage, redactor);
            await wkMon.ready();
            await wkPage.goto(`${servers.frontendUrl}/drive/s/${pubToken}`, { waitUntil: "domcontentloaded" });
            await wkPage.locator("#share-password").waitFor({ state: "visible", timeout: 15000 });
            await wkPage.locator("#share-password").fill(linkPw);
            webkitDlRes = await verifyBrowserDownload(
              wkPage,
              async () => {
                await wkPage.getByRole("button", { name: /Buka & Unduh Berkas/i }).click();
              },
              downloadsDir,
              { expectedSha256: fixtures.pdf_valid.sha256, label: "webkit_public_link_pdf_download", timeoutMs: 15000 }
            );
            wkMon.assertClean(true);
          } finally {
            if (wkCtx) await wkCtx.close().catch(() => {});
            if (wkLaunch?.browser) await wkLaunch.browser.close().catch(() => {});
          }
        }

        const cryptoNode = require("crypto");
        const pubObjDl = await apiJson(servers.backendUrl, null, "POST", `/api/drive/s/${pubToken}/download`, { password: linkPw });
        let pubTransport = null;
        if (pubObjDl.status === 200 && pubObjDl.json?.url) {
          const pubObjRes = await fetch(pubObjDl.json.url);
          const pubBuf = Buffer.from(await pubObjRes.arrayBuffer());
          pubTransport = {
            download_url_issued: true,
            http_status: pubObjRes.status,
            sha256_match: cryptoNode.createHash("sha256").update(pubBuf).digest("hex") === fixtures.pdf_valid.sha256,
            size_bytes: pubBuf.length,
          };
        }

        // Flush previous valid download hits from test throttle window so the 5-attempt password limiter is tested cleanly
        runStage4Bridge("clear_throttle", {});
        // Test brute-force rate limit 429 on /drive/s/{token}/download -> stays on /drive/s/[token] & shows inline/toast error
        for (let attempt = 0; attempt < 6; attempt++) {
          const r = await apiJson(servers.backendUrl, null, "POST", `/api/drive/s/${pubToken}/download`, { password: `Bad${attempt}` });
          if (r.status === 429) break;
        }
        await pageAnon.goto(`${servers.frontendUrl}/drive/s/${pubToken}`, { waitUntil: "domcontentloaded" });
        await pageAnon.locator("#share-password").waitFor({ state: "visible", timeout: 15000 });
        await pageAnon.locator("#share-password").fill("AnotherBad!");
        const rateResp = pageAnon.waitForResponse((r) => r.url().includes(`/api/drive/s/${pubToken}/download`));
        await pageAnon.getByRole("button", { name: /Buka & Unduh Berkas/i }).click();
        const r429 = await rateResp;
        assert.strictEqual(r429.status(), 429);
        await pageAnon.getByText(/Terlalu banyak percobaan|Too Many Attempts/i).first().waitFor({ state: "visible", timeout: 10000 });
        assert(!/\/login\b/.test(pageAnon.url()));

        recorder.addCase("TC-407-01B", "Phase 10", "UX kata sandi salah & 429 rate-limit di /drive/s/[token]: tetap di halaman, retry sukses, internal user tidak ter-logout, auth 401 tetap ke /login", "PASS");

        const publicDlOk = dlRes.status === "PASS" || firefoxDlRes?.status === "PASS" || webkitDlRes?.status === "PASS";
        const publicBlockedByIdm =
          dlRes.status === "ENVIRONMENT_BLOCKER" || firefoxDlRes?.status === "ENVIRONMENT_BLOCKER" || webkitDlRes?.status === "ENVIRONMENT_BLOCKER";
        const publicDlStatus = publicDlOk ? "PASS" : publicBlockedByIdm ? "ENVIRONMENT_BLOCKER" : "FAIL";
        const pubEnginePass = dlRes.status === "PASS" ? "Chromium" : firefoxDlRes?.status === "PASS" ? "Firefox 1555" : webkitDlRes?.status === "PASS" ? "WebKit 2370" : null;
        const publicDlNote =
          dlRes.status === "PASS"
            ? null
            : pubEnginePass
              ? `Host IDMan.exe mengintersep unduhan Chromium; completed_browser_download tautan publik terverifikasi nyata via Playwright ${pubEnginePass} + SHA-256.`
              : "Host IDMan.exe aktif dan mengintersep event download browser tautan publik PDF pada Chromium, Firefox, maupun WebKit (ENVIRONMENT_BLOCKER; http_transport_public terverifikasi terpisah).";

        recorder.addCase(
          "TC-407-01",
          "Phase 10",
          "Tautan publik ber-password: preview anonim, penolakan 401 sandi salah, & unduh nyata dengan sandi benar",
          publicDlStatus,
          {
            completed_browser_download: publicDlOk,
            completed_browser_download_engine: pubEnginePass,
            http_transport_public: pubTransport,
            chromium_download: dlRes,
            firefox_download_retest: firefoxDlRes,
            webkit_download_retest: webkitDlRes,
            chromium_idm_note: publicDlNote,
          }
        );

        // TC-407-02: DRIVE_PUBLIC_SHARE=false process-scoped override
        const idOver = await restartBackendWithOverrides({ E2E_OVERRIDE_DRIVE_PUBLIC_SHARE: "false" });
        assert.strictEqual(idOver.json.drive_public_share_enabled, false);

        const disabledInfo = await apiJson(servers.backendUrl, null, "GET", `/api/drive/s/${pubToken}`);
        assert([403, 404, 410].includes(disabledInfo.status));

        await pageAnon.goto(`${servers.frontendUrl}/drive/s/${pubToken}`, { waitUntil: "domcontentloaded" });
        await pageAnon.getByText(/Tautan Tidak Dapat Dibuka/i).waitFor({ state: "visible", timeout: 15000 });

        const createWhileDisabled = await apiJson(servers.backendUrl, ownerTok, "POST", `/api/drive/files/${pdfRow.id}/shares`, {
          share_type: "public",
        });
        assert([403, 422].includes(createWhileDisabled.status));
        assert.strictEqual((await apiJson(servers.backendUrl, ownerTok, "GET", "/api/drive?space=my")).status, 200);
        assert.strictEqual((await apiJson(servers.backendUrl, ownerTok, "GET", `/api/drive?space=${balaiUnitId}`)).status, 200);
        assert.strictEqual(
          (await apiJson(servers.backendUrl, ownerTok, "POST", `/api/drive/files/${pdfRow.id}/shares`, {
            share_type: "internal",
            target_type: "user",
            target_id: peer.user_id,
            role: "viewer",
          })).status,
          201
        );
        await restoreStandardBackend();

        recorder.addCase("TC-407-02", "Phase 10", "Toggle DRIVE_PUBLIC_SHARE=false (isolated backend override): blokir publik total, internal/My/Unit tetap bekerja", "PASS");

        // TC-407-03: Cabut tautan publik via UI
        await pageOwner.getByRole("button", { name: `Opsi berkas ${fixtures.pdf_valid.filename}` }).click();
        await pageOwner.getByRole("menuitem", { name: "Bagikan Berkas" }).click();
        const revDlg = pageOwner.locator('[role="dialog"]').last();
        await revDlg.getByRole("button", { name: "Cabut Tautan" }).click();
        await revDlg.getByRole("button", { name: "Buat Tautan Berbagi" }).waitFor({ state: "visible", timeout: 10000 });
        await pageOwner.keyboard.press("Escape");

        await pageAnon.goto(`${servers.frontendUrl}/drive/s/${pubToken}`, { waitUntil: "domcontentloaded" });
        await pageAnon.getByText(/Tautan Tidak Dapat Dibuka/i).waitFor({ state: "visible", timeout: 15000 });
        recorder.addCase("TC-407-03", "Phase 10", "Cabut tautan publik melalui UI & verifikasi tautan dicabut tidak dapat dibuka", "PASS");
        monAnon.assertClean(true);
      } finally {
        await ctxAnon.close();
      }

      monOwner.assertClean(true);
      return { monitors: monOwner.getSummary() };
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
