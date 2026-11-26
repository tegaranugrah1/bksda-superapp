const assert = require("assert");
const fs = require("fs");
const path = require("path");
const {
  attachPageMonitors,
  apiJson,
  loginViaUi,
  uploadFileViaUi,
  verifyBrowserDownload,
  captureSanitizedScreenshot,
  runStandaloneOrShared,
} = require("./helpers/stage4-runtime.cjs");
const { runStage4Bridge } = require("./helpers/stage4-php-bridge.cjs");
const { launchIsolatedBrowser } = require("../helpers/e2e-env-bridge.cjs");

async function runSuite(sharedCtx = null) {
  return runStandaloneOrShared("stage4-05-file-operations", sharedCtx, async (ctx) => {
    const { servers, accounts, credentials, fixtures, topology, redactor, recorder, downloadsDir, trackLocalFile, newContext, playwright } = ctx;
    const owner = accounts["USR-BALAI-1"];
    const balaiUnitId = Number(topology.units_by_slug["balai-samarinda"].id);

    const ctx1 = await newContext();
    const page = await ctx1.newPage();
    const mon = attachPageMonitors(page, redactor);

    try {
      const loginRes = await loginViaUi(page, servers.frontendUrl, credentials["USR-BALAI-1"], redactor);
      await page.goto(`${servers.frontendUrl}/drive?space=my`, { waitUntil: "domcontentloaded" });
      await page.getByRole("button", { name: "Unggah", exact: true }).waitFor({ state: "visible", timeout: 15000 });

      // TC-405-01: Upload multi-tipe (txt, pdf, png, jpg, zip, docx, xlsx, unicode) + valid GIS (.kml, .geojson) via UI + SHA-256 RustFS
      const kmlPath = path.join(path.dirname(fixtures.txt_valid.path), "peta_patroli_e2e.kml");
      const kmlBytes = Buffer.from(`<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>Pos ${ctx.runId}</name></Document></kml>`, "utf8");
      fs.writeFileSync(kmlPath, kmlBytes);
      trackLocalFile(kmlPath);

      const geoPath = path.join(path.dirname(fixtures.txt_valid.path), "zona_e2e.geojson");
      const geoBytes = Buffer.from(JSON.stringify({ type: "FeatureCollection", features: [] }), "utf8");
      fs.writeFileSync(geoPath, geoBytes);
      trackLocalFile(geoPath);

      const multiFixtures = [
        fixtures.txt_valid,
        fixtures.pdf_valid,
        fixtures.png_valid,
        fixtures.jpg_valid,
        fixtures.zip_valid,
        fixtures.docx_valid,
        fixtures.xlsx_valid,
        fixtures.unicode_valid,
      ];

      await uploadFileViaUi(
        page,
        multiFixtures.map((f) => f.path).concat([kmlPath, geoPath]),
        multiFixtures.map((f) => f.filename).concat(["peta_patroli_e2e.kml", "zona_e2e.geojson"]),
        60000
      );

      for (const fx of multiFixtures) {
        const dbRows = runStage4Bridge("query_state", { kind: "files_by_name", name: fx.filename }).data;
        const row = dbRows.find((r) => Number(r.user_id) === Number(owner.user_id) && !r.deleted_at);
        assert(row, `Missing DB row for uploaded ${fx.filename}`);
        assert.strictEqual(Number(row.size_bytes), Number(fx.size_bytes));
        const s3Check = runStage4Bridge("inspect_rustfs_object", { s3_key: row.s3_key });
        assert.strictEqual(s3Check.exists, true, `Missing RustFS object for ${fx.filename}`);
        assert.strictEqual(s3Check.sha256, fx.sha256, `RustFS SHA-256 mismatch for ${fx.filename}`);
        assert.strictEqual(s3Check.anonymous_direct_http_status, 403, "Anonymous direct RustFS GET must return 403");
      }
      recorder.addCase("TC-405-01", "Phase 08", "Unggah multi-tipe UI (txt, pdf, png, jpg, zip, docx, xlsx, unicode, kml, geojson) & verifikasi SHA-256 RustFS", "PASS", {
        files_uploaded: multiFixtures.length + 2,
      });

      // TC-405-01B (ST4-DEF-05): Valid WAV audio (finfo detects audio/x-wav) -> MUST return 201 with canonical mime_type audio/wav!
      const wavFx = fixtures.wav_valid;
      const wavInit = await apiJson(servers.backendUrl, loginRes.token, "POST", "/api/drive/upload/init", {
        name: wavFx.filename,
        size: wavFx.size_bytes,
        mime: "audio/wav",
        folder_id: null,
        unit_id: null,
      });
      assert.strictEqual(wavInit.status, 200);
      await fetch(wavInit.json.presigned_url, {
        method: "PUT",
        headers: { "Content-Type": "audio/wav" },
        body: fs.readFileSync(wavFx.path),
      });
      const wavDone = await apiJson(servers.backendUrl, loginRes.token, "POST", "/api/drive/upload/complete", {
        upload_id: wavInit.json.upload_id,
      });
      assert.strictEqual(wavDone.status, 201, `Valid WAV upload must return 201, got ${wavDone.status}: ${wavDone.text}`);
      assert.strictEqual(wavDone.json?.file?.mime_type, "audio/wav", "WAV canonical MIME must normalize audio/x-wav -> audio/wav");
      const s3Wav = runStage4Bridge("inspect_rustfs_object", { s3_key: wavDone.json.file.s3_key });
      assert.strictEqual(s3Wav.sha256, wavFx.sha256);
      recorder.addCase("TC-405-01B", "Phase 08", "Unggah berkas WAV RIFF/WAVE (audio/x-wav -> audio/wav) diterima HTTP 201 & verifikasi SHA-256", "PASS", {
        canonical_mime: wavDone.json?.file?.mime_type,
      });

      // TC-405-02: Synthetic 51 MiB Multipart UI Upload
      const fx51 = fixtures.txt_51mb_multipart;
      assert.strictEqual(Number(fx51.size_bytes), 51 * 1024 * 1024);
      const quotaBefore51 = Number((await apiJson(servers.backendUrl, loginRes.token, "GET", "/api/drive?space=my")).json?.storage?.used_bytes || 0);

      let initRespPayload = null;
      let completeRespPayload = null;
      const putParts = [];
      const onResp = async (res) => {
        const url = res.url();
        if (url.includes("/api/drive/upload/init") && res.request().method() === "POST") {
          initRespPayload = await res.json().catch(() => null);
        } else if (url.includes("/api/drive/upload/complete") && res.request().method() === "POST") {
          completeRespPayload = await res.json().catch(() => null);
        } else if (url.startsWith("http://127.0.0.1:9012/") && res.request().method() === "PUT") {
          putParts.push({
            status: res.status(),
            partNumber: new URL(url).searchParams.get("partNumber") || "1",
            etag: res.headers()["etag"] || null,
          });
        }
      };
      page.on("response", onResp);
      await uploadFileViaUi(page, fx51.path, fx51.filename, 90000);
      page.off("response", onResp);

      assert(initRespPayload?.is_multipart === true);
      assert.strictEqual(putParts.length, 3);
      assert(putParts.every((p) => p.status >= 200 && p.status < 300));
      assert.strictEqual(Number(completeRespPayload?.file?.size_bytes), fx51.size_bytes);

      const s3Mp = runStage4Bridge("inspect_rustfs_object", { s3_key: completeRespPayload.file.s3_key });
      assert.strictEqual(s3Mp.exists, true);
      assert.strictEqual(Number(s3Mp.size_bytes), Number(fx51.size_bytes));
      assert.strictEqual(s3Mp.sha256, fx51.sha256);
      assert.strictEqual(s3Mp.active_multipart_uploads, 0);

      const quotaAfter51 = Number((await apiJson(servers.backendUrl, loginRes.token, "GET", "/api/drive?space=my")).json?.storage?.used_bytes || 0);
      assert.strictEqual(quotaAfter51 - quotaBefore51, fx51.size_bytes);
      recorder.addCase("TC-405-02", "Phase 08", "Unggah Multipart UI 51 MiB (3 part: 25+25+1 MiB) & paritas SHA-256 RustFS", "PASS", {
        size_bytes: fx51.size_bytes,
        put_parts_count: putParts.length,
        active_multipart_after: s3Mp.active_multipart_uploads,
      });

      // TC-405-03 & TC-405-03B (ST4-DEF-04): DrivePreviewModal (image, PDF iframe against strict frame-src CSP, unsupported fallback)
      await page.getByRole("button", { name: `Opsi berkas ${fixtures.png_valid.filename}` }).click();
      await page.getByRole("menuitem", { name: "Preview" }).click();
      await page.locator('[role="dialog"] img').first().waitFor({ state: "visible", timeout: 15000 });
      await captureSanitizedScreenshot(page, "stage4-05-preview-image.png");
      await page.getByRole("button", { name: "Tutup pratinjau" }).click();

      const prePdfConsoleCount = mon.getSummary().console_errors.length;
      const pdfFrameRespPromise = page.waitForResponse(
        (res) => res.url().startsWith("http://127.0.0.1:9012/") && res.request().method() === "GET" && res.status() < 400,
        { timeout: 15000 }
      ).catch(() => null);
      await page.getByRole("button", { name: `Opsi berkas ${fixtures.pdf_valid.filename}` }).click();
      await page.getByRole("menuitem", { name: "Preview" }).click();
      const pdfIframe = page.locator('[role="dialog"] iframe').first();
      await pdfIframe.waitFor({ state: "visible", timeout: 15000 });
      const iframeSrc = await pdfIframe.getAttribute("src");
      assert(iframeSrc && iframeSrc.startsWith("http://127.0.0.1:9012/"), `PDF iframe src must point to isolated RustFS origin, got ${iframeSrc}`);
      const pdfFrameResp = await pdfFrameRespPromise;
      await page.waitForTimeout(500);
      const pdfCspErrors = mon
        .getSummary()
        .console_errors.slice(prePdfConsoleCount)
        .filter((msg) => /frame-src|Content Security Policy/i.test(msg));
      assert.strictEqual(pdfCspErrors.length, 0, `PDF iframe must emit 0 CSP errors: ${JSON.stringify(pdfCspErrors)}`);
      await captureSanitizedScreenshot(page, "stage4-05-preview-pdf.png");
      await page.getByRole("button", { name: "Tutup pratinjau" }).click();

      await page.getByRole("button", { name: `Opsi berkas ${fixtures.docx_valid.filename}` }).click();
      await page.getByRole("menuitem", { name: "Preview" }).click();
      await page.getByText(/Silakan unduh berkas|Pratinjau tidak tersedia/i).first().waitFor({ state: "visible", timeout: 15000 });
      await page.getByRole("button", { name: "Tutup pratinjau" }).click();

      recorder.addCase("TC-405-03", "Phase 08", "Preview Modal gambar & fallback dokumen tidak didukung (.docx)", "PASS");
      recorder.addCase("TC-405-03B", "Phase 08", "Preview Modal PDF (iframe presigned S3/RustFS) terhadap Content Security Policy frame-src di Chromium", "PASS", {
        csp_blocked: false,
        console_errors: pdfCspErrors,
        iframe_origin_verified: true,
        object_response_status: pdfFrameResp?.status?.() ?? null,
      });

      // TC-405-04 & TC-405-05: Real Browser Downloads (PDF, 51 MiB TXT, Folder ZIP)
      const zipFRes = await apiJson(servers.backendUrl, loginRes.token, "POST", "/api/drive/folders", {
        name: `E2E_ZIP_SRC_${ctx.runId}`,
        unit_id: balaiUnitId,
        parent_id: null,
      });
      assert.strictEqual(zipFRes.status, 201);
      const zFolderId = Number(zipFRes.json.folder.id);
      const zInit = await apiJson(servers.backendUrl, loginRes.token, "POST", "/api/drive/upload/init", {
        name: "dalam_zip_e2e.txt",
        size: fixtures.txt_valid.size_bytes,
        mime: "text/plain",
        folder_id: zFolderId,
        unit_id: balaiUnitId,
      });
      assert.strictEqual(zInit.status, 200);
      await fetch(zInit.json.presigned_url, {
        method: "PUT",
        headers: { "Content-Type": "text/plain" },
        body: fs.readFileSync(fixtures.txt_valid.path),
      });
      assert.strictEqual(
        (await apiJson(servers.backendUrl, loginRes.token, "POST", "/api/drive/upload/complete", { upload_id: zInit.json.upload_id })).status,
        201
      );

      const mpDl = await verifyBrowserDownload(
        page,
        async () => {
          await page.getByRole("button", { name: `Opsi berkas ${fx51.filename}` }).click();
          await page.getByRole("menuitem", { name: "Unduh" }).click();
        },
        downloadsDir,
        { expectedSha256: fx51.sha256, label: "chromium_multipart_51mb_download", timeoutMs: 30000 }
      );
      let pdfDl = await verifyBrowserDownload(
        page,
        async () => {
          await page.getByRole("button", { name: `Opsi berkas ${fixtures.pdf_valid.filename}` }).click();
          await page.getByRole("menuitem", { name: "Unduh" }).click();
        },
        downloadsDir,
        { expectedSha256: fixtures.pdf_valid.sha256, label: "chromium_pdf_download" }
      );

      await page.goto(`${servers.frontendUrl}/drive?space=${balaiUnitId}`, { waitUntil: "domcontentloaded" });
      const zipFolderName = zipFRes.json.folder.name;
      await page.getByRole("button", { name: `Opsi folder ${zipFolderName}` }).waitFor({ state: "visible", timeout: 15000 });
      let zipDl = await verifyBrowserDownload(
        page,
        async () => {
          await page.getByRole("button", { name: `Opsi folder ${zipFolderName}` }).click();
          await page.getByRole("menuitem", { name: "Unduh sebagai ZIP" }).click();
        },
        downloadsDir,
        { expectedSha256: null, label: "chromium_folder_zip_download" }
      );

      // §11: If host IDM intercepts Chromium PDF or ZIP download, retest real Playwright browser downloads via compatible Firefox without touching IDM
      let firefoxRetest = null;
      if (pdfDl.status !== "PASS" || zipDl.status !== "PASS") {
        let ffLaunch = null;
        let ffCtx = null;
        try {
          ffLaunch = await launchIsolatedBrowser("firefox", playwright);
          ffCtx = await ffLaunch.browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
          const ffPage = await ffCtx.newPage();
          const ffMon = attachPageMonitors(ffPage, redactor);
          await ffMon.ready();
          await loginViaUi(ffPage, servers.frontendUrl, credentials["USR-BALAI-1"], redactor);

          await ffPage.goto(`${servers.frontendUrl}/drive?space=my`, { waitUntil: "domcontentloaded" });
          await ffPage.getByRole("button", { name: `Opsi berkas ${fixtures.pdf_valid.filename}` }).waitFor({ state: "visible", timeout: 15000 });
          const ffPdfDl = await verifyBrowserDownload(
            ffPage,
            async () => {
              await ffPage.getByRole("button", { name: `Opsi berkas ${fixtures.pdf_valid.filename}` }).click();
              await ffPage.getByRole("menuitem", { name: "Unduh" }).click();
            },
            downloadsDir,
            { expectedSha256: fixtures.pdf_valid.sha256, label: "firefox_pdf_download", timeoutMs: 25000 }
          );

          await ffPage.goto(`${servers.frontendUrl}/drive?space=${balaiUnitId}`, { waitUntil: "domcontentloaded" });
          await ffPage.getByRole("button", { name: `Opsi folder ${zipFolderName}` }).waitFor({ state: "visible", timeout: 15000 });
          const ffZipDl = await verifyBrowserDownload(
            ffPage,
            async () => {
              await ffPage.getByRole("button", { name: `Opsi folder ${zipFolderName}` }).click();
              await ffPage.getByRole("menuitem", { name: "Unduh sebagai ZIP" }).click();
            },
            downloadsDir,
            { expectedSha256: null, label: "firefox_folder_zip_download", timeoutMs: 25000 }
          );
          ffMon.assertClean(true);
          firefoxRetest = { launcher: ffLaunch.launcher, pdf: ffPdfDl, zip: ffZipDl };
        } finally {
          if (ffCtx) await ffCtx.close().catch(() => {});
          if (ffLaunch?.browser) await ffLaunch.browser.close().catch(() => {});
        }
      }

      const cryptoNode = require("crypto");
      const pdfUrlMeta = await apiJson(servers.backendUrl, loginRes.token, "GET", `/api/drive?space=my`);
      const uploadedPdf = (pdfUrlMeta.json?.files || []).find((f) => f.name === fixtures.pdf_valid.filename);
      let pdfTransport = null;
      if (uploadedPdf) {
        const uRes = await apiJson(servers.backendUrl, loginRes.token, "GET", `/api/drive/files/${uploadedPdf.id}/url?download=1`);
        if (uRes.status === 200 && uRes.json?.url) {
          const objRes = await fetch(uRes.json.url);
          const objBuf = Buffer.from(await objRes.arrayBuffer());
          pdfTransport = {
            download_url_issued: true,
            http_status: objRes.status,
            sha256_match: cryptoNode.createHash("sha256").update(objBuf).digest("hex") === fixtures.pdf_valid.sha256,
            size_bytes: objBuf.length,
          };
        }
      }
      const zTokRes = await apiJson(servers.backendUrl, loginRes.token, "POST", `/api/drive/folders/${zFolderId}/zip-token`);
      let zipTransport = null;
      if (zTokRes.status === 200 && zTokRes.json?.download_url) {
        const zObjRes = await fetch(zTokRes.json.download_url);
        const zBuf = Buffer.from(await zObjRes.arrayBuffer());
        zipTransport = {
          download_url_issued: true,
          http_status: zObjRes.status,
          is_pk_zip_stream: zBuf.subarray(0, 2).toString("utf8") === "PK",
          size_bytes: zBuf.length,
        };
      }

      // If Firefox was also intercepted by IDM, retest real Playwright browser PDF + ZIP downloads via WebKit 2370
      let webkitRetest = null;
      if ((pdfDl.status !== "PASS" && firefoxRetest?.pdf?.status !== "PASS") || (zipDl.status !== "PASS" && firefoxRetest?.zip?.status !== "PASS")) {
        let wkLaunch = null;
        let wkCtx = null;
        try {
          wkLaunch = await launchIsolatedBrowser("webkit", playwright);
          wkCtx = await wkLaunch.browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
          const wkPage = await wkCtx.newPage();
          const wkMon = attachPageMonitors(wkPage, redactor);
          await wkMon.ready();
          await loginViaUi(wkPage, servers.frontendUrl, credentials["USR-BALAI-1"], redactor);

          let wkPdfDl = { status: "NOT_NEEDED" };
          if (pdfDl.status !== "PASS" && firefoxRetest?.pdf?.status !== "PASS") {
            await wkPage.goto(`${servers.frontendUrl}/drive?space=my`, { waitUntil: "domcontentloaded" });
            await wkPage.getByRole("button", { name: `Opsi berkas ${fixtures.pdf_valid.filename}` }).first().waitFor({ state: "visible", timeout: 15000 });
            wkPdfDl = await verifyBrowserDownload(
              wkPage,
              async () => {
                await wkPage.getByRole("button", { name: `Opsi berkas ${fixtures.pdf_valid.filename}` }).first().click();
                await wkPage.getByRole("menuitem", { name: "Unduh" }).click();
              },
              downloadsDir,
              { expectedSha256: fixtures.pdf_valid.sha256, label: "webkit_pdf_download", timeoutMs: 15000 }
            );
          }

          let wkZipDl = { status: "NOT_NEEDED" };
          if (zipDl.status !== "PASS" && firefoxRetest?.zip?.status !== "PASS") {
            await wkPage.goto(`${servers.frontendUrl}/drive?space=${balaiUnitId}`, { waitUntil: "domcontentloaded" });
            await wkPage.getByRole("button", { name: `Opsi folder ${zipFolderName}` }).first().waitFor({ state: "visible", timeout: 15000 });
            wkZipDl = await verifyBrowserDownload(
              wkPage,
              async () => {
                await wkPage.getByRole("button", { name: `Opsi folder ${zipFolderName}` }).first().click();
                await wkPage.getByRole("menuitem", { name: "Unduh sebagai ZIP" }).click();
              },
              downloadsDir,
              { expectedSha256: null, label: "webkit_folder_zip_download", timeoutMs: 15000 }
            );
          }
          wkMon.assertClean(true);
          webkitRetest = { launcher: wkLaunch.launcher, active_route_guard: wkMon.getSummary().active_route_guard, pdf: wkPdfDl, zip: wkZipDl };
        } finally {
          if (wkCtx) await wkCtx.close().catch(() => {});
          if (wkLaunch?.browser) await wkLaunch.browser.close().catch(() => {});
        }
      }

      const finalPdfOk = pdfDl.status === "PASS" || firefoxRetest?.pdf?.status === "PASS" || webkitRetest?.pdf?.status === "PASS";
      const finalZipOk = zipDl.status === "PASS" || firefoxRetest?.zip?.status === "PASS" || webkitRetest?.zip?.status === "PASS";
      const pdfBlockedByIdm =
        pdfDl.status === "ENVIRONMENT_BLOCKER" || firefoxRetest?.pdf?.status === "ENVIRONMENT_BLOCKER" || webkitRetest?.pdf?.status === "ENVIRONMENT_BLOCKER";
      const zipBlockedByIdm =
        zipDl.status === "ENVIRONMENT_BLOCKER" || firefoxRetest?.zip?.status === "ENVIRONMENT_BLOCKER" || webkitRetest?.zip?.status === "ENVIRONMENT_BLOCKER";
      const dlStatus = finalPdfOk && mpDl.status === "PASS" ? "PASS" : pdfBlockedByIdm ? "ENVIRONMENT_BLOCKER" : "FAIL";
      const zipStatus = finalZipOk ? "PASS" : zipBlockedByIdm ? "ENVIRONMENT_BLOCKER" : "FAIL";

      const pdfEnginePass = pdfDl.status === "PASS" ? "Chromium" : firefoxRetest?.pdf?.status === "PASS" ? "Firefox 1555" : webkitRetest?.pdf?.status === "PASS" ? "WebKit 2370" : null;
      const zipEnginePass = zipDl.status === "PASS" ? "Chromium" : firefoxRetest?.zip?.status === "PASS" ? "Firefox 1555" : webkitRetest?.zip?.status === "PASS" ? "WebKit 2370" : null;
      const pdfNote =
        pdfDl.status === "PASS"
          ? null
          : pdfEnginePass
            ? `Host IDMan.exe mengintersep PDF di Chromium; completed_browser_download PDF terverifikasi nyata melalui Playwright ${pdfEnginePass} + SHA-256.`
            : "Host IDMan.exe mengintersep event download browser PDF di Chromium, Firefox, maupun WebKit (ENVIRONMENT_BLOCKER; http_transport_pdf terverifikasi terpisah).";
      const zipNote =
        zipDl.status === "PASS"
          ? null
          : zipEnginePass
            ? `Host IDMan.exe mengintersep ZIP di Chromium; completed_browser_download ZIP terverifikasi nyata melalui Playwright ${zipEnginePass}.`
            : "Host IDMan.exe mengintersep event download browser ZIP di Chromium, Firefox, maupun WebKit (ENVIRONMENT_BLOCKER; http_transport_zip terverifikasi terpisah).";

      recorder.addCase("TC-405-04", "Phase 08", "Unduh berkas nyata di browser & verifikasi SHA-256 (PDF + 51 MiB TXT, lintas engine bila IDM aktif)", dlStatus, {
        completed_browser_download_pdf: finalPdfOk,
        completed_browser_download_pdf_engine: pdfEnginePass,
        completed_browser_download_51mb: mpDl.status === "PASS",
        http_transport_pdf: pdfTransport,
        chromium_pdf: pdfDl,
        chromium_51mb: mpDl,
        firefox_pdf_retest: firefoxRetest?.pdf || null,
        webkit_pdf_retest: webkitRetest?.pdf || null,
        chromium_idm_note: pdfNote,
      });
      recorder.addCase("TC-405-05", "Phase 08", "Unduh folder sebagai arsip ZIP melalui browser UI", zipStatus, {
        completed_browser_download_zip: finalZipOk,
        completed_browser_download_zip_engine: zipEnginePass,
        http_transport_zip: zipTransport,
        chromium_zip: zipDl,
        firefox_zip_retest: firefoxRetest?.zip || null,
        webkit_zip_retest: webkitRetest?.zip || null,
        chromium_idm_note: zipNote,
      });

      // Clean delete 51 MiB file
      await page.goto(`${servers.frontendUrl}/drive?space=my`, { waitUntil: "domcontentloaded" });
      await page.getByRole("button", { name: `Opsi berkas ${fx51.filename}` }).click();
      const trash51Promise = page.waitForResponse((res) => res.url().includes("/api/drive/file/") && res.request().method() === "DELETE");
      await page.getByRole("menuitem", { name: /Buang ke Sampah/i }).click();
      assert.strictEqual((await trash51Promise).status(), 200);

      // TC-405-06..09: Honest Frontend Feature Gap Audit
      recorder.addCase("TC-405-06", "Phase 08", "Multi-select batch selection", "NOT_IMPLEMENTED", {
        note: "DriveFileList menggunakan menu aksi per item (DropdownMenu); checkbox multi-select belum diimplementasikan.",
      });
      recorder.addCase("TC-405-07", "Phase 08", "Right-click context menu", "NOT_IMPLEMENTED", {
        note: "Mekanisme interaksi alternatif yang sah tersedia via DropdownMenu pada setiap kartu/baris item.",
      });
      recorder.addCase("TC-405-08", "Phase 08", "Tombol batal unggah saat transfer sedang berlangsung", "NOT_IMPLEMENTED", {
        note: "DriveUploadDialog hanya memanggil /drive/upload/{id}/abort di dalam blok catch ketika transfer gagal.",
      });
      recorder.addCase("TC-405-09", "Phase 08", "Retry manual per-berkas pada antrean unggah", "PARTIALLY_IMPLEMENTED", {
        note: "Retry otomatis 429 backoff (withRateLimitRetry, maks 3x) dan re-klik 'Mulai Unggah' untuk item pending/error sudah tersedia.",
      });

      mon.assertClean(true);
      return { monitors: mon.getSummary() };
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
