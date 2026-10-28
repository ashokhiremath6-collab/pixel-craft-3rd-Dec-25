// Standalone UI regression: node test/gpay-scroll.playwright.cjs
// All API responses are browser-local fixtures; no authentication or data is changed.
const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");

(async () => {
  const browser = await chromium.launch({ executablePath: "/repl/tools/bin/chromium", headless: true, args: ["--no-sandbox"] });
  try {
    const source = await (await fetch("http://127.0.0.1:5000/src/pages/AccountsPage.tsx")).text();
    const dependencyVersion = source.match(/react\.js\?v=([a-z0-9]+)/)[1];
    for (const viewport of [{ width: 1280, height: 600 }, { width: 390, height: 640 }]) {
      const page = await browser.newPage({ viewport });
      page.setDefaultTimeout(10000);
      page.on("pageerror", error => console.error(error.message));
      page.on("console", message => { if (message.type() === "error") console.error(message.text()); });
      await page.route("**/api/**", route => {
        const path = new URL(route.request().url()).pathname;
        if (path.endsWith("/gpay-qr")) return route.fulfill({
          contentType: "image/svg+xml",
          body: '<svg xmlns="http://www.w3.org/2000/svg" width="192" height="192"><rect width="192" height="192" fill="white"/><path d="M10 10h50v50H10zM132 10h50v50h-50zM10 132h50v50H10z" fill="black"/></svg>',
        });
        let data = [];
        if (path === "/api/auth/user") data = { id: "test-user", role: "admin", orgId: "test-org", onboardingCompletedAt: "2026-01-01" };
        if (path === "/api/vendors") data = [{ id: "vendor", name: "GPay test vendor", paymentMethod: "gpay", gpayNumber: "9876543210", hasGpayQr: true }];
        if (path === "/api/projects") data = [{ id: "project", projectName: "Test project" }];
        return route.fulfill({ json: data });
      });
      await page.route("**/__gpay-scroll-test*", route => route.fulfill({ contentType: "text/html", body: `
        <html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><div id="root"></div>
        <script type="module">
        import RefreshRuntime from '/@react-refresh';
        RefreshRuntime.injectIntoGlobalHook(window);
        window.$RefreshReg$ = () => {};
        window.$RefreshSig$ = () => type => type;
        window.__vite_plugin_react_preamble_installed__ = true;
        const React = (await import('/@fs${process.cwd()}/node_modules/.vite/deps/react.js?v=${dependencyVersion}')).default;
        const {createRoot} = (await import('/@fs${process.cwd()}/node_modules/.vite/deps/react-dom_client.js?v=${dependencyVersion}')).default;
        const {QueryClient,QueryClientProvider} = await import('/@fs${process.cwd()}/node_modules/.vite/deps/@tanstack_react-query.js?v=${dependencyVersion}');
        const {default: AccountsPage} = await import('/src/pages/AccountsPage.tsx');
        import '/src/index.css';
        const client=new QueryClient({defaultOptions:{queries:{queryFn:async ({queryKey})=>(await fetch(queryKey.join('/'))).json(),retry:false}}});
        createRoot(document.getElementById('root')).render(React.createElement(QueryClientProvider,{client},React.createElement(AccountsPage)));
        </script></body></html>` }));
      await page.goto("http://127.0.0.1:5000/__gpay-scroll-test?vendorId=vendor");
      await page.getByRole("button", { name: "Request Payment", exact: true }).click();
      const dialog = page.getByRole("dialog");
      await dialog.waitFor();
      await page.getByRole("img", { name: "Vendor GPay payment QR code" }).waitFor();
      await page.waitForTimeout(400);
      const scroll = page.locator("[data-dialog-scroll-container]");
      for (const pointer of ["form", "backdrop"]) {
        await scroll.evaluate(el => { el.scrollTop = 0; });
        const before = await scroll.evaluate(el => el.scrollTop);
        const box = await dialog.boundingBox();
        await page.mouse.move(pointer === "backdrop" ? 5 : box.x + box.width / 2, 200);
        await page.mouse.wheel(0, 1600);
        await page.waitForTimeout(250);
        const after = await scroll.evaluate(el => el.scrollTop);
        console.log({ viewport, pointer, before, after });
        assert(after > before, `Wheel over ${pointer} must scroll the payment request`);
        const send = await page.getByRole("button", { name: "Send Request" }).boundingBox();
        assert(send.y >= 0 && send.y + send.height <= viewport.height, "Send Request must be on screen after scrolling");
      }
      await page.getByRole("button", { name: "Cancel", exact: true }).click();
      await page.close();
    }
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
