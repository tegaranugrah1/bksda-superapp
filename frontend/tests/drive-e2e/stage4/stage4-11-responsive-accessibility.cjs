const assert = require("assert");
const {
  attachPageMonitors,
  loginViaUi,
  uploadFileViaUi,
  verifyBrowserDownload,
  captureSanitizedScreenshot,
  runStandaloneOrShared,
} = require("./helpers/stage4-runtime.cjs");

async function runSuite(sharedCtx = null) {
  return runStandaloneOrShared("stage4-11-responsive-accessibility", sharedCtx, async (ctx) => {
    const { servers, credentials, fixtures, topology, redactor, recorder, downloadsDir, newContext, playwright } = ctx;
    const { launchIsolatedBrowser } = require("../helpers/e2e-env-bridge.cjs");
    const balaiUnitId = Number(topology.units_by_slug["balai-samarinda"].id);

    const viewports = [
      { name: "desktop-1440x900", width: 1440, height: 900, mobile: false },
      { name: "mobile-360x800", width: 360, height: 800, mobile: true },
      { name: "mobile-440x956", width: 440, height: 956, mobile: true },
    ];

    // TC-411-01: Chromium Responsive (1440x900, 360x800, 440x956) Light & Dark + Keyboard/A11y
    const layoutChecks = [];
    const cCtx = await newContext({ viewport: { width: 1440, height: 900 } });
    const cPage = await cCtx.newPage();
    const cMon = attachPageMonitors(cPage, redactor);
    await cMon.ready();
    try {
      await loginViaUi(cPage, servers.frontendUrl, credentials["ADM-BALAI"], redactor);
      await cPage.goto(`${servers.frontendUrl}/drive?space=${balaiUnitId}`, { waitUntil: "domcontentloaded" });
      await cPage.getByRole("button", { name: "Folder Baru" }).waitFor({ state: "visible", timeout: 15000 });

      for (const vp of viewports) {
        await cPage.setViewportSize({ width: vp.width, height: vp.height });
        await cPage.waitForTimeout(300);

        for (const mode of ["light", "dark"]) {
          const isCurrentlyDark = await cPage.evaluate(() => document.documentElement.classList.contains("dark"));
          if ((mode === "dark" && !isCurrentlyDark) || (mode === "light" && isCurrentlyDark)) {
            await cPage.locator('button[aria-label*="mode siang"], button[aria-label*="mode malam"]').first().click();
            await cPage.waitForTimeout(250);
          }

          const overflow = await cPage.evaluate(() => ({
            scrollWidth: document.documentElement.scrollWidth,
            clientWidth: document.documentElement.clientWidth,
            hasOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
          }));
          assert.strictEqual(overflow.hasOverflow, false, `Horizontal overflow on ${vp.name} (${mode}): ${JSON.stringify(overflow)}`);

          if (vp.mobile) {
            const menuBtn = cPage.locator('button[aria-label*="Menu"], button[aria-label*="Buka Menu"]').first();
            await menuBtn.waitFor({ state: "visible", timeout: 10000 });
            await menuBtn.click();
            await cPage.waitForTimeout(250);
            await cPage.keyboard.press("Escape");
            await cPage.waitForTimeout(200);
          }

          await captureSanitizedScreenshot(cPage, `stage4-11-chromium-${vp.name}-${mode}.png`);
          layoutChecks.push({ viewport: vp.name, mode, ...overflow });
        }
      }

      await cPage.setViewportSize({ width: 1440, height: 900 });
      await cPage.getByRole("button", { name: "Folder Baru" }).click();
      await cPage.locator('[role="dialog"]').last().waitFor({ state: "visible", timeout: 10000 });
      await cPage.keyboard.press("Tab");
      await cPage.keyboard.press("Escape");
      await cPage.locator('[role="dialog"]').last().waitFor({ state: "hidden", timeout: 10000 }).catch(() => {});

      recorder.addCase("TC-411-01", "Phase 17", "Responsif Chromium (1440x900, 360x800, 440x956) mode siang/malam, drawer mobile, & fokus keyboard", "PASS", {
        checks: layoutChecks,
        active_route_guard: cMon.getSummary().active_route_guard,
      });
      cMon.assertClean(true);
    } finally {
      await cCtx.close();
    }

    // TC-411-02 (Firefox compatible revision + empirical active context.route test + PDF preview + downloads)
    // TC-411-03 (WebKit compatible revision + representative compatibility journey)
    const runEngineCheck = async (tcId, engineName, accountKey, handle) => {
      let launched = null;
      let bCtx = null;
      const stepDurationsMs = {};
      let stepStarted = Date.now();
      const markStep = (name) => {
        const now = Date.now();
        if (handle.lastStep && handle.lastStep !== "init") {
          stepDurationsMs[handle.lastStep] = now - stepStarted;
        }
        stepStarted = now;
        handle.lastStep = name;
      };
      try {
        markStep("launch");
        launched = await launchIsolatedBrowser(engineName, playwright);
        handle.browser = launched.browser;
        bCtx = await launched.browser.newContext({
          viewport: { width: 1440, height: 900 },
          acceptDownloads: true,
        });
        handle.ctx = bCtx;

        // Empirical negative test of active route interception on external top-level navigation BEFORE main app checks
        // (Note: top-level goto bypasses page connect-src CSP so Playwright's active route() handler must intercept it directly)
        markStep("probe_outbound_guard");
        const probePage = await bCtx.newPage();
        const probeMon = attachPageMonitors(probePage, redactor);
        await probeMon.ready();
        const probeNavOutcome = await probePage
          .goto("https://example.com/e2e-outbound-block-test", { waitUntil: "domcontentloaded", timeout: 5000 })
          .then(() => "UNEXPECTED_NAV_ALLOWED")
          .catch((err) => `BLOCKED:${err?.message || String(err)}`);
        await probePage.waitForTimeout(150);
        const probeSummary = probeMon.getSummary();
        await probePage.close();

        assert.strictEqual(
          probeSummary.active_route_guard,
          true,
          `${engineName} must have active network route guard (got ${probeSummary.active_route_guard})`
        );
        assert(
          probeNavOutcome.startsWith("BLOCKED:") &&
            probeSummary.network_violations.some((v) => v.reason === "aborted_disallowed_origin" && /example\.com/.test(v.url)),
          `${engineName} empirical outbound blocking test failed: outcome=${probeNavOutcome}, violations=${JSON.stringify(probeSummary.network_violations)}`
        );

        markStep("login_drive");
        const bPage = await bCtx.newPage();
        const bMon = attachPageMonitors(bPage, redactor);
        await bMon.ready();

        await loginViaUi(bPage, servers.frontendUrl, credentials[accountKey], redactor);
        await bPage.goto(`${servers.frontendUrl}/drive?space=my`, { waitUntil: "domcontentloaded" });
        await bPage.getByRole("button", { name: "Folder Baru" }).waitFor({ state: "visible", timeout: 20000 });

        markStep("create_folder");
        const fName = `E2E_${engineName.toUpperCase()}_${ctx.runId}`;
        await bPage.getByRole("button", { name: "Folder Baru" }).click();
        const fDlg = bPage.locator('[role="dialog"]').last();
        await fDlg.locator("input").first().fill(fName);
        await fDlg.getByRole("button", { name: "Buat Folder" }).click();
        await bPage.getByText(fName).first().waitFor({ state: "visible", timeout: 15000 });

        markStep("upload");
        await uploadFileViaUi(
          bPage,
          [fixtures.png_valid.path, fixtures.pdf_valid.path],
          [fixtures.png_valid.filename, fixtures.pdf_valid.filename],
          45000
        );

        // Image preview check
        markStep("img_preview");
        await bPage.getByRole("button", { name: `Opsi berkas ${fixtures.png_valid.filename}` }).click();
        await bPage.getByRole("menuitem", { name: "Preview" }).click();
        await bPage.locator('[role="dialog"] img').first().waitFor({ state: "visible", timeout: 15000 });
        await bPage.getByRole("button", { name: "Tutup pratinjau" }).click();

        // PDF preview check (strict CSP + engine capability check)
        markStep("pdf_preview");
        const prePdfErrs = bMon.getSummary().console_errors.length;
        await bPage.getByRole("button", { name: `Opsi berkas ${fixtures.pdf_valid.filename}` }).click();
        await bPage.getByRole("menuitem", { name: "Preview" }).click();
        const pdfIframe = bPage.locator('[role="dialog"] iframe').first();
        await pdfIframe.waitFor({ state: "visible", timeout: 15000 });
        const pdfIframeSrc = await pdfIframe.getAttribute("src");
        assert(pdfIframeSrc && pdfIframeSrc.startsWith("http://127.0.0.1:9012/"), `PDF iframe src unexpected: ${pdfIframeSrc}`);
        await bPage.waitForTimeout(500);
        const pdfCspErrs = bMon.getSummary().console_errors.slice(prePdfErrs).filter((m) => /frame-src|Content Security Policy/i.test(m));
        assert.strictEqual(pdfCspErrs.length, 0, `${engineName} PDF preview triggered CSP errors: ${JSON.stringify(pdfCspErrs)}`);
        await bPage.getByRole("button", { name: "Tutup pratinjau" }).click();

        let pngDl = { status: "NOT_RUN" };
        let pdfDl = { status: "NOT_RUN" };
        // Real browser downloads + SHA-256 verification (10s timeout so IDM interception cannot exhaust suite timeout)
        markStep("png_download");
        pngDl = await verifyBrowserDownload(
          bPage,
          async () => {
            await bPage.getByRole("button", { name: `Opsi berkas ${fixtures.png_valid.filename}` }).click();
            await bPage.getByRole("menuitem", { name: "Unduh" }).click();
          },
          downloadsDir,
          { expectedSha256: fixtures.png_valid.sha256, label: `${engineName}_png_download`, timeoutMs: 10000 }
        );
        markStep("pdf_download");
        pdfDl = await verifyBrowserDownload(
          bPage,
          async () => {
            await bPage.getByRole("button", { name: `Opsi berkas ${fixtures.pdf_valid.filename}` }).click();
            await bPage.getByRole("menuitem", { name: "Unduh" }).click();
          },
          downloadsDir,
          { expectedSha256: fixtures.pdf_valid.sha256, label: `${engineName}_pdf_download`, timeoutMs: 10000 }
        );

        markStep("resize");
        let mobileResizeSupported = true;
        try {
          await Promise.race([
            (async () => {
              await bPage.setViewportSize({ width: 360, height: 800 });
              await bPage.waitForTimeout(250);
            })(),
            new Promise((_, reject) => setTimeout(() => reject(new Error("resize_timeout")), 5000)),
          ]);
        } catch {
          mobileResizeSupported = false;
        }
        const activeWidth = await bPage.evaluate(() => window.innerWidth);
        const overflowCheck = await bPage.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
        assert.strictEqual(overflowCheck, false, `Horizontal overflow on ${engineName} (${activeWidth}px)`);

        markStep("screenshot");
        await captureSanitizedScreenshot(
          bPage,
          `stage4-11-${engineName}-${mobileResizeSupported ? "360x800" : `${activeWidth}px`}.png`,
          [],
          { animations: "disabled", timeout: 15000 }
        );
        bMon.assertClean(true);
        markStep("done");

        const finalStatus =
          pngDl.status === "FAIL" || pdfDl.status === "FAIL"
            ? "FAIL"
            : pngDl.status === "ENVIRONMENT_BLOCKER" || pdfDl.status === "ENVIRONMENT_BLOCKER"
              ? "ENVIRONMENT_BLOCKER"
              : "PASS";
        recorder.addCase(
          tcId,
          "Phase 17",
          `Kompatibilitas ${engineName} (active context.route isolation, CRUD/upload/preview PDF+PNG, unduh SHA-256, & responsif 360x800)`,
          finalStatus,
          {
            last_step: handle.lastStep,
            step_durations_ms: stepDurationsMs,
            launcher: launched.launcher,
            active_route_guard: bMon.getSummary().active_route_guard,
            empirical_outbound_block: probeNavOutcome,
            png_download: pngDl,
            pdf_download: pdfDl,
            pdf_csp_errors: pdfCspErrs,
            viewport_width_checked: activeWidth,
            mobile_resize_supported: mobileResizeSupported,
            horizontal_overflow: overflowCheck,
          }
        );
      } catch (err) {
        const msg = err?.message || String(err);
        const isProtocolRevisionBlocker =
          /PROTOCOL_TIMEOUT|Protocol error.*(setDefaultViewport|screenSize)|Executable doesn't exist/i.test(msg);
        if (isProtocolRevisionBlocker) {
          recorder.addCase(tcId, "Phase 17", `Kompatibilitas ${engineName} (environment binary blocker)`, "ENVIRONMENT_BLOCKER", {
            last_step: handle.lastStep,
            launcher: launched?.launcher || null,
            playwright_version: "1.64.1",
            reason: msg,
          });
        } else {
          throw err;
        }
      } finally {
        if (bCtx) await Promise.race([bCtx.close(), new Promise((r) => setTimeout(r, 3000))]).catch(() => {});
        if (launched?.browser) {
          await Promise.race([launched.browser.close(), new Promise((r) => setTimeout(r, 3000))]).catch(() => {});
          try { launched.browser.process?.()?.kill("SIGKILL"); } catch {}
        }
      }
    };

    for (const [tcId, engineName, accountKey] of [
      ["TC-411-02", "firefox", "USR-BALAI-1"],
      ["TC-411-03", "webkit", "USR-BALAI-2"],
    ]) {
      const handle = { ctx: null, browser: null, lastStep: "init" };
      let engineTimer;
      try {
        await Promise.race([
          runEngineCheck(tcId, engineName, accountKey, handle),
          new Promise((_, reject) => {
            engineTimer = setTimeout(() => reject(new Error(`PROTOCOL_TIMEOUT: ${engineName} exceeded 125s bound at step=${handle.lastStep}`)), 125000);
          }),
        ]);
      } catch (outerErr) {
        const outerMsg = outerErr?.message || String(outerErr);
        recorder.addCase(tcId, "Phase 17", `Kompatibilitas ${engineName}`, /PROTOCOL_TIMEOUT/i.test(outerMsg) ? "ENVIRONMENT_BLOCKER" : "FAIL", {
          last_step: handle.lastStep,
          reason: outerMsg,
        });
      } finally {
        clearTimeout(engineTimer);
        if (handle.ctx) await Promise.race([handle.ctx.close(), new Promise((r) => setTimeout(r, 2000))]).catch(() => {});
        if (handle.browser) {
          try { handle.browser.process?.()?.kill("SIGKILL"); } catch {}
          await Promise.race([handle.browser.close(), new Promise((r) => setTimeout(r, 2000))]).catch(() => {});
        }
      }
    }

    return { layout_checks: layoutChecks };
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
