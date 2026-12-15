// BreadPilot desktop app (PLAN §19): starts the API in a utility process (apps/api/dist/desktop.js)
// with the encrypted database in the app-data folder, then shows it in a window signed in with this
// launch's session token. No Docker, no database server.
//
//   npm run dev -w @breadpilot/desktop      (builds the API and the web app first)
//
// D6: the window keeps its size and place, everything goes to logs/breadpilot.log, and problems
// get a dialog with real choices (problems.mjs) instead of a dead end.

import { app, BrowserWindow, dialog, Menu, safeStorage, screen, shell, utilityProcess } from "electron";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { readFile, rename, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { brokenName, openLog } from "./log.mjs";
import { KeychainError, macKeychain } from "./keychain.mjs";
import { KeyFileError, loadKey } from "./keyfile.mjs";
import { licenseFiles, licensesHtml } from "./licenses.mjs";
import { buildMenu } from "./menu.mjs";
import { pickPort } from "./serial.mjs";
import { crashProblem, filesToSetAside, keyMoveNotice, startupProblem } from "./problems.mjs";
import { readWindowState, restoreBounds, writeWindowState } from "./windowState.mjs";

// Where the app's parts are: next to this file in the packaged app (scripts/stage.mjs puts them
// there), or in the repo while developing.
const HERE = import.meta.dirname;
const STAGED = existsSync(join(HERE, "engine", "desktop.js"));
const REPO = resolve(HERE, "../../..");
const PATHS = STAGED
  ? { engine: join(HERE, "engine/desktop.js"), web: join(HERE, "web"), migrations: join(HERE, "migrations"), docs: join(HERE, "rag"), template: join(HERE, "template.tar.gz"), compiler: join(HERE, "compiler"), notices: HERE }
  : { engine: join(REPO, "apps/api/dist/desktop.js"), web: join(REPO, "apps/web/dist"), migrations: join(REPO, "db/migrations"), docs: REPO, template: join(REPO, "apps/desktop/build/template.tar.gz"), compiler: join(REPO, "tools/arduino/fetched"), notices: REPO };
// The ready-made database (docs already indexed) for a first start; without it the docs are indexed then.
const TEMPLATE = existsSync(PATHS.template) ? PATHS.template : undefined;
const DEV = !app.isPackaged;

// The name sets the app-data folder and the keychain entry ("<name> Safe Storage"). Development
// runs are "BreadPilot Dev": their projects, key and keychain entry never mix with an installed
// BreadPilot on the same computer.
const NAME = DEV ? "BreadPilot Dev" : "BreadPilot";
app.setName(NAME);
app.setPath("userData", join(app.getPath("appData"), NAME));
// Linux only: the 3D room needs WebGL, and without a usable graphics card (a virtual machine, a
// missing driver, the AppImage catalog's test machine) Chromium no longer falls back to software
// WebGL by itself, so the window stayed empty. This lets it use SwiftShader then. Not on macOS and
// Windows (user, 04/12/2026: memory use went up; their GPUs don't need it). Its "unsafe" is about
// web pages from anywhere using it: this window only ever shows BreadPilot's own page
// (setWindowOpenHandler and will-navigate below send everything else to the browser).
if (process.platform === "linux") app.commandLine.appendSwitch("enable-unsafe-swiftshader");
const USER_DIR = app.getPath("userData");
const DATA_DIR = join(USER_DIR, "data");
const KEY_FILE = join(USER_DIR, "key.bin");
/** Linux with no keyring only (keyfile.mjs). */
const PLAIN_KEY_FILE = join(USER_DIR, "key.plain");
/** macOS: the keychain entry with the data key (keychain.mjs). */
const KEYCHAIN_SERVICE = `${NAME} data key`;
const WINDOW_FILE = join(USER_DIR, "window.json");

let win = null;
let api = null; // the utility process
let stopping = false;
let log = { path: "", write: (_source, text) => console.log(text), close: async () => {} };
// This launch's session token: the window (and a paired browser) need it for every request.
const token = randomBytes(32).toString("hex");

// One BreadPilot at a time: a second launch brings the open window forward.
if (!app.requestSingleInstanceLock()) app.quit();
app.on("second-instance", () => {
  if (win) {
    if (win.isMinimized()) win.restore();
    win.focus();
  }
});

class KeyError extends Error {
  constructor(kind, message) {
    super(message);
    this.kind = kind;
  }
}

/**
 * Saved projects or settings exist, so a key must too: a new one would only make them unreadable
 * (and the user would be asked once per file). Said plainly instead, before anything is changed.
 */
function refuseNewKeyForOldData() {
  const found = ["data.enc", "settings.enc"].filter((f) => existsSync(join(DATA_DIR, f)));
  if (found.length) throw new KeyError("key-missing", `no data key, but ${found.join(" and ")} exist`);
}

/**
 * The database key: 32 random bytes made on first start. macOS: the login keychain through Apple's
 * security tool (keychain.mjs: no password prompt after updates). Windows and Linux: keyfile.mjs
 * (DPAPI or a Linux keyring through safeStorage; on Linux with no keyring a user-only file, moved
 * into the keyring once one appears). Resolves with { key, weak }: weak = no OpenAI key is saved.
 */
async function dataKey() {
  if (process.platform === "darwin") return { key: await macDataKey(), weak: false };
  try {
    const oldData = ["data.enc", "settings.enc"].filter((f) => existsSync(join(DATA_DIR, f)));
    const { key, weak } = await loadKey({ platform: process.platform, safe: safeStorage, keyFile: KEY_FILE, plainFile: PLAIN_KEY_FILE, oldData, log: (t) => log.write("main", t) });
    if (weak) log.write("main", "no keyring: an OpenAI key won't be saved");
    return { key, weak };
  } catch (err) {
    if (err instanceof KeyFileError) throw new KeyError(err.kind, err.message);
    throw err;
  }
}

async function macDataKey() {
  const keychain = macKeychain({ service: KEYCHAIN_SERVICE });
  try {
    const saved = await keychain.get();
    if (saved) return saved;
    // Builds before 0.2.0 kept the key in key.bin through safeStorage: moved once (macOS may ask for
    // the login password this one last time), then key.bin is deleted.
    const old = await readFile(KEY_FILE).catch((err) => (err.code === "ENOENT" ? null : Promise.reject(err)));
    let key;
    if (old) {
      if ((await ask(keyMoveNotice(NAME), NAME, "info")) !== "continue") throw new KeyError("cancelled", "the key move was cancelled");
      try {
        key = safeStorage.decryptString(old);
      } catch (err) {
        throw new KeyError("key", `The key file couldn't be decrypted: ${err.message}`);
      }
    } else {
      refuseNewKeyForOldData();
      key = randomBytes(32).toString("hex");
    }
    await keychain.set(key);
    if (old) await rm(KEY_FILE, { force: true });
    log.write("main", old ? "moved the data key from key.bin to the keychain" : "made a new data key (first start)");
    return key;
  } catch (err) {
    if (err instanceof KeychainError) throw new KeyError(err.kind, err.message);
    throw err;
  }
}

/** The engine's output goes to the log (and to the terminal while developing). */
function pipeToLog(stream) {
  let rest = "";
  stream?.on("data", (chunk) => {
    const lines = (rest + chunk.toString()).split("\n");
    rest = lines.pop() ?? "";
    for (const l of lines) {
      log.write("engine", l);
      if (DEV) process.stdout.write(`${l}\n`);
    }
  });
}

/** Starts the engine; resolves with { type: "ready", url, pairingUrl } or { type: "error", kind, message }. */
async function startEngine() {
  let key;
  let weak;
  try {
    ({ key, weak } = await dataKey());
  } catch (err) {
    return { type: "error", kind: err instanceof KeyError ? err.kind : "other", message: err.message };
  }
  // The Arduino compiler (M22): bundled in the app (scripts/stage.mjs), fetched by tools/arduino/fetch.mjs while developing.
  // The core it builds once is kept in the app-data folder: the installed app's own folder is read-only.
  const env = { ...process.env, BREADPILOT_AVR_TOOLCHAIN: PATHS.compiler, BREADPILOT_AVR_CACHE: join(USER_DIR, "cache", "arduino") };
  api = utilityProcess.fork(PATHS.engine, [], { serviceName: "BreadPilot API", stdio: "pipe", env });
  pipeToLog(api.stdout);
  pipeToLog(api.stderr);
  const child = api;
  // The engine asks for BreadPilot's process list (memory readout in the performance overlay):
  // process kinds and numbers only.
  child.on("message", (m) => {
    if (m?.type !== "metrics?") return;
    // The engine is told apart by its process id (its service name doesn't always come through).
    const list = app.getAppMetrics().map((p) => ({ type: p.type, serviceName: p.serviceName, isEngine: p.pid === child.pid, workingSetKB: p.memory.workingSetSize, cpuPercent: p.cpu.percentCPUUsage }));
    child.postMessage({ type: "metrics", id: m.id, list });
  });
  return new Promise((ok) => {
    child.once("message", ok);
    child.once("exit", (code) => ok({ type: "error", kind: "exit", message: `The engine stopped while starting (code ${code}).` }));
    child.postMessage({ type: "start", dataDir: DATA_DIR, key, token, webDir: PATHS.web, repoDir: PATHS.docs, migrationsDir: PATHS.migrations, template: TEMPLATE, weakKeyStorage: weak, appVersion: app.getVersion() });
  });
}

/** Shows a problem dialog; resolves with the chosen action. */
async function ask(problem, title, type = "warning") {
  log.write("main", `${title}: ${problem.message}`);
  const { response } = await dialog.showMessageBox(win ?? undefined, {
    type,
    title,
    message: problem.message,
    detail: problem.detail,
    buttons: problem.buttons.map((b) => b.label),
    defaultId: 0,
    cancelId: problem.buttons.findIndex((b) => b.action === "quit"),
    noLink: true,
  });
  return problem.buttons[response]?.action ?? "quit";
}

/** "Start fresh": the unreadable files are renamed (…broken-DATE), never deleted. */
async function setAside(kind) {
  const { response } = await dialog.showMessageBox(win ?? undefined, {
    type: "question",
    title: "Start fresh?",
    message: kind === "settings" ? "Start with default settings?" : "Start with no saved projects?",
    detail: "The old files stay in BreadPilot's data folder under a new name, so they can still be recovered later.",
    buttons: ["Start fresh", "Cancel"],
    defaultId: 1,
    cancelId: 1,
  });
  if (response !== 0) return false;
  for (const rel of filesToSetAside(kind)) {
    const file = join(USER_DIR, rel);
    await rename(file, brokenName(file)).then(
      () => log.write("main", `kept ${rel} aside as ${brokenName(rel)}`),
      (err) => err.code !== "ENOENT" && log.write("main", `couldn't move ${rel}: ${err.message}`),
    );
  }
  // macOS keeps the key in the keychain, not in key.bin: an unusable one is replaced there.
  if (kind === "key" && process.platform === "darwin") {
    await macKeychain({ service: KEYCHAIN_SERVICE })
      .set(randomBytes(32).toString("hex"))
      .then(
        () => log.write("main", "replaced the unusable key in the keychain"),
        (err) => log.write("main", `couldn't replace the key in the keychain: ${err.message}`),
      );
  }
  return true;
}

/** Starts the engine until it runs, letting the user decide on every problem. Resolves with "ready" or quits. */
async function startWithChoices(title) {
  for (;;) {
    const r = await startEngine();
    if (r.type === "ready") return r;
    if (r.kind === "cancelled") {
      app.exit(0);
      return null;
    }
    api?.kill();
    api = null;
    for (;;) {
      const action = await ask(startupProblem(r.kind, r.message, process.platform), title);
      if (action === "quit") {
        app.exit(1);
        return null;
      }
      if (action === "folder") void shell.openPath(USER_DIR);
      else if (action === "log") shell.showItemInFolder(log.path);
      else if (action === "fresh" && !(await setAside(r.kind))) continue;
      if (action === "retry" || action === "fresh") break; // start again
    }
  }
}

/** The engine stopped while the window was open: offer to restart it. */
function watchEngine() {
  api?.once("exit", async (code) => {
    if (stopping) return;
    log.write("main", `engine stopped unexpectedly (code ${code})`);
    api = null;
    for (;;) {
      const action = await ask(crashProblem(), NAME);
      if (action === "quit") return app.quit();
      if (action === "log") {
        shell.showItemInFolder(log.path);
        continue;
      }
      const ready = await startWithChoices("BreadPilot can't restart");
      if (!ready) return;
      setOrigin(ready.url);
      watchEngine();
      await win?.loadURL(ready.pairingUrl);
      return;
    }
  });
}

let origin = "";
const setOrigin = (url) => (origin = new URL(url).origin);


/** Set once per session: a second window (macOS reopens one) must not answer the same request twice. */
let serialReady = false;
/**
 * Web Serial for uploading to an Arduino Uno R3: only BreadPilot's own page gets serial ports (other
 * permissions keep Electron's default, as before); one Uno-like board is taken straight away, more than
 * one (or only unknown USB devices) are shown in a short list, and none gives none.
 */
function setUpSerial(ses) {
  serialReady = true;
  const ours = (url) => {
    try {
      return !!origin && new URL(url).origin === origin;
    } catch {
      return false;
    }
  };
  ses.setPermissionCheckHandler((_wc, permission, requestingOrigin) => (permission === "serial" ? ours(requestingOrigin) : true));
  ses.setDevicePermissionHandler((d) => (d.deviceType === "serial" ? ours(d.origin) : false));
  ses.on("select-serial-port", (event, ports, wc, callback) => {
    event.preventDefault();
    if (!ours(wc.getURL())) return callback("");
    log.write("main", `serial ports: ${ports.map((p) => `${p.portName} vendor ${p.vendorId ?? "-"} product ${p.productId ?? "-"}`).join("; ") || "none"}`);
    const pick = pickPort(ports, "Unknown USB device");
    if (pick.kind === "port") return callback(pick.portId);
    if (pick.kind === "none") return callback("");
    void dialog
      .showMessageBox(win, { type: "question", message: "Which board is your Arduino Uno R3?", detail: "More than one USB device is plugged in. Pick the one the program should go to.", buttons: [...pick.ports.map((p) => p.label), "Cancel"], cancelId: pick.ports.length, noLink: true })
      .then(({ response }) => callback(pick.ports[response]?.portId ?? ""))
      .catch(() => callback(""));
  });
}

async function createWindow(pairingUrl) {
  const saved = await readWindowState(WINDOW_FILE);
  const { bounds, maximized } = restoreBounds(saved, screen.getAllDisplays().map((d) => d.workArea));
  win = new BrowserWindow({
    ...bounds,
    minWidth: 760,
    minHeight: 520,
    title: NAME,
    backgroundColor: "#0b0d12",
    show: false,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  if (maximized) win.maximize();
  win.once("ready-to-show", () => win?.show());

  // Size and place, saved shortly after a change and when the window closes.
  let timer;
  const save = () => {
    if (!win || win.isMinimized()) return;
    void writeWindowState(WINDOW_FILE, { ...win.getNormalBounds(), maximized: win.isMaximized() }).catch(() => {});
  };
  for (const ev of ["resize", "move", "maximize", "unmaximize"]) {
    win.on(ev, () => {
      clearTimeout(timer);
      timer = setTimeout(save, 500);
    });
  }
  win.on("close", save);

  // Other sites open in the normal browser; the window never leaves the app or opens new windows.
  const external = (url) => {
    if (/^https?:/.test(url)) void shell.openExternal(url);
  };
  win.webContents.setWindowOpenHandler(({ url }) => {
    external(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (e, url) => {
    if (new URL(url).origin !== origin) {
      e.preventDefault();
      external(url);
    }
  });
  // M22 U7: the page asks for the Uno R3's serial port (Web Serial) to upload a program; only BreadPilot's own page may.
  if (!serialReady) setUpSerial(win.webContents.session);
  win.webContents.on("console-message", (e) => {
    if (e.level === "error") log.write("page", `${e.message} (${e.sourceId}:${e.lineNumber})`);
  });
  // Logged only: reloading by itself could loop if the page keeps crashing (View → Reload in development).
  win.webContents.on("render-process-gone", (_e, d) => log.write("page", `the page stopped: ${d.reason}`));
  win.on("closed", () => (win = null));
  await win.loadURL(pairingUrl);
}

/** The license texts of BreadPilot and of everything it bundles (M22 U8), in a window of their own: plain text, no scripts. */
let licensesWin = null;
function showLicenses() {
  if (licensesWin) return licensesWin.focus();
  const files = licenseFiles(PATHS.notices, join(PATHS.compiler, "licenses"), PATHS.web);
  licensesWin = new BrowserWindow({ width: 760, height: 720, title: "Licenses", autoHideMenuBar: true, webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, javascript: false } });
  licensesWin.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  licensesWin.webContents.on("will-navigate", (e, url) => {
    if (!url.startsWith("data:")) e.preventDefault();
  });
  licensesWin.on("closed", () => (licensesWin = null));
  void licensesWin.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(licensesHtml(files))}`);
}

// About (macOS app menu, Linux/Windows About dialogs): the license and the Arduino non-affiliation line (D2).
app.setAboutPanelOptions({
  applicationName: "BreadPilot",
  copyright: "Copyright 2026 BreadPilot contributors. Apache License 2.0.",
  credits: "Works with the Raspberry Pi Pico 2 W and the Arduino Uno R3. BreadPilot is not affiliated with or endorsed by Raspberry Pi Ltd or Arduino. Help → Licenses lists the bundled software and its licenses.",
});

app.whenReady().then(async () => {
  log = await openLog(join(USER_DIR, "logs")).catch(() => log);
  log.write("main", `BreadPilot ${app.getVersion()} starting (Electron ${process.versions.electron}, ${process.platform}-${process.arch})`);
  Menu.setApplicationMenu(
    buildMenu({
      isMac: process.platform === "darwin",
      dev: DEV,
      actions: { openLog: () => shell.showItemInFolder(log.path), openDataFolder: () => void shell.openPath(USER_DIR), showLicenses },
    }),
  );
  const ready = await startWithChoices("BreadPilot can't start");
  if (!ready) return;
  log.write("main", "engine ready");
  setOrigin(ready.url);
  watchEngine();
  await createWindow(ready.pairingUrl);
});

// Save the database before quitting: ask the API process to stop and wait for it (up to 10 s).
app.on("before-quit", (e) => {
  if (!api || stopping) return;
  e.preventDefault();
  stopping = true;
  log.write("main", "quitting: saving the projects");
  const done = () => void log.close().finally(() => app.exit(0));
  const timer = setTimeout(done, 10_000);
  api.on("message", (m) => {
    if (m.type === "stopped") {
      clearTimeout(timer);
      done();
    }
  });
  api.once("exit", () => {
    clearTimeout(timer);
    done();
  });
  api.postMessage({ type: "stop" });
});

app.on("window-all-closed", () => app.quit());
