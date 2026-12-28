const { app, BrowserWindow, ipcMain, dialog, shell } = require("electron");
const path = require("node:path");

function createWindow() {
  const win = new BrowserWindow({
    width: 1500,
    height: 980,
    minWidth: 1180,
    minHeight: 780,
    titleBarStyle: "hidden",
    backgroundColor: "#0a0d11",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  win.loadFile(path.join(__dirname, "index.html"));

  // Open DevTools in development
  // win.webContents.openDevTools();

  return win;
}

app.whenReady().then(() => {
  createWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

// --- IPC: PNG export (capture current renderer view) ---
ipcMain.handle("export-png", async (event, { kind, initialFile }) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win) return { ok: false, error: "No window" };

  const result = await dialog.showSaveDialog(win, {
    title: "Export PNG",
    defaultPath: initialFile || "dawud_planner.png",
    filters: [{ name: "PNG image", extensions: ["png"] }],
  });
  if (result.canceled || !result.filePath) return { ok: false };

  try {
    // Capture the whole visible page (from top-left, full content height)
    const image = await win.webContents.capturePage();
    const png = image.toPNG();
    const fs = await import("node:fs");
    fs.writeFileSync(result.filePath, png);
    return { ok: true, path: result.filePath };
  } catch (err) {
    return { ok: false, error: String(err) };
  }
});

// --- IPC: open external URL ---
ipcMain.on("open-url", (event, url) => {
  shell.openExternal(url);
});
