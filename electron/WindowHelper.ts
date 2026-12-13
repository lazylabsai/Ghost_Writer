
import { BrowserWindow, screen, app } from "electron"
import { AppState } from "./main"
import path from "node:path"
import { logger } from './utils/logger';
const log = logger.createChild('WindowHelper');

const isDev = process.env.NODE_ENV === "development" && !app.isPackaged;

const startUrl = isDev
  ? (process.env.ELECTRON_RENDERER_URL || "http://localhost:5180")
  : `file://${path.join(__dirname, "../../dist/index.html")}`

export class WindowHelper {
  private launcherWindow: BrowserWindow | null = null
  private overlayWindow: BrowserWindow | null = null
  private isWindowVisible: boolean = false
  // Position/Size tracking for Launcher
  private launcherPosition: { x: number; y: number } | null = null
  private launcherSize: { width: number; height: number } | null = null
  // Track current window mode (persists even when overlay is hidden via Cmd+B)
  private currentWindowMode: 'launcher' | 'overlay' = 'launcher'
  private overlayCenterX: number | null = null
  private isClickThrough: boolean = false

  private appState: AppState

  // Initialize with explicit number type and 0 value
  private screenWidth: number = 0
  private screenHeight: number = 0

  // Movement variables (apply to active window)
  private step: number = 20
  private currentX: number = 0
  private currentY: number = 0

  constructor(appState: AppState) {
    this.appState = appState
  }

  public setContentProtection(enable: boolean): void {
    if (this.launcherWindow && !this.launcherWindow.isDestroyed()) {
      this.launcherWindow.setContentProtection(enable)
    }
    if (this.overlayWindow && !this.overlayWindow.isDestroyed()) {
      this.overlayWindow.setContentProtection(enable)
    }
    // Content Protection
  }

  public toggleClickThrough(): boolean {
    this.isClickThrough = !this.isClickThrough;
    if (this.overlayWindow && !this.overlayWindow.isDestroyed()) {
      this.overlayWindow.setIgnoreMouseEvents(this.isClickThrough, { forward: true });
      this.overlayWindow.webContents.send("click-through-changed", this.isClickThrough);
    }
    return this.isClickThrough;
  }

  public setWindowDimensions(width: number, height: number): void {
    const activeWindow = this.getMainWindow(); // Gets currently focused/relevant window
    if (!activeWindow || activeWindow.isDestroyed()) return

    const [currentX, currentY] = activeWindow.getPosition()
    const primaryDisplay = screen.getPrimaryDisplay()
    const workArea = primaryDisplay.workAreaSize
    const maxAllowedWidth = Math.floor(workArea.width * 0.9)
    const newWidth = Math.min(width, maxAllowedWidth)
    const newHeight = Math.ceil(height)
    const maxX = workArea.width - newWidth
    const newX = Math.min(Math.max(currentX, 0), maxX)

    activeWindow.setBounds({
      x: newX,
      y: currentY,
      width: newWidth,
      height: newHeight
    })

    // Update internal tracking if it's launcher
    if (activeWindow === this.launcherWindow) {
      this.launcherSize = { width: newWidth, height: newHeight }
      this.launcherPosition = { x: newX, y: currentY }
    }
  }

  // Dedicated method for overlay window resizing - decoupled from launcher
  public setOverlayDimensions(width: number, height: number): void {
    if (!this.overlayWindow || this.overlayWindow.isDestroyed()) return

    const bounds = this.overlayWindow.getBounds()
    const primaryDisplay = screen.getPrimaryDisplay()
    const workArea = primaryDisplay.workAreaSize

    // 1. Calculate new dimensions with safety clamps (Increased to 95% for better headroom)
    const maxAllowedWidth = Math.floor(workArea.width * 0.95)
    const maxAllowedHeight = Math.floor(workArea.height * 0.95)
    
    const newWidth = Math.min(Math.max(width, 300), maxAllowedWidth)
    const newHeight = Math.min(Math.max(height, 1), maxAllowedHeight)

    // 2. Center Anchoring: Keep the horizontal center point consistent during resize
    // This prevents the window from "pulling" to the left when it shrinks
    const currentCenterX = this.overlayCenterX ?? (bounds.x + (bounds.width / 2))
    const newX = Math.floor(currentCenterX - (newWidth / 2))

    // 3. Keep vertical position (top edge fixed for "roll up" effect)
    const newY = bounds.y

    // 4. Boundary safety - ensure we don't go off-screen
    const safeX = Math.min(Math.max(newX, 0), workArea.width - newWidth)
    const safeY = Math.min(Math.max(newY, 0), workArea.height - newHeight)

    // 5. Atomic update - much smoother than setSize + setPosition
    this.overlayWindow.setBounds({
      x: safeX,
      y: safeY,
      width: Math.ceil(newWidth),
      height: Math.ceil(newHeight)
    })
  }

  public createWindow(): void {
    if (this.launcherWindow !== null) return // Already created

    const primaryDisplay = screen.getPrimaryDisplay()
    const workArea = primaryDisplay.workArea
    this.screenWidth = workArea.width
    this.screenHeight = workArea.height

    // Fixed dimensions per user request
    const width = 1200;
    const height = 800;

    // Calculate centered X, and top-centered Y (5% from top)
    const x = Math.round(workArea.x + (workArea.width - width) / 2);
    // Ensure y is at least workArea.y (don't go offscreen top)
    const topMargin = Math.round(workArea.height * 0.05);
    const y = Math.round(workArea.x + topMargin);

    const isMac = process.platform === 'darwin';
    // --- 1. Create Launcher Window ---
    const launcherSettings: Electron.BrowserWindowConstructorOptions = {
      width: width,
      height: height,
      x: x,
      y: y,
      minWidth: 600,
      minHeight: 400,
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        preload: path.join(__dirname, "preload.js"),
        scrollBounce: true,
        webSecurity: !isDev,
      },
      show: false,
      // Windows: use default title bar
      titleBarStyle: 'hidden',
      trafficLightPosition: isMac ? { x: 12, y: 16 } : undefined,
      transparent: false,
      hasShadow: true,
      backgroundColor: "#12121a", // Matches app's primary background color
      focusable: true,
      resizable: true,
      movable: true,
      center: true,
      icon: isMac
        ? (!isDev ? path.join(process.resourcesPath, "assets/icons/mac/icon.icns") : path.resolve(__dirname, "../../assets/icons/mac/icon.icns"))
        : (!isDev ? path.join(process.resourcesPath, "assets/icons/win/icon.ico") : path.resolve(__dirname, "../../assets/icons/win/icon.ico"))
    }

    try {
      this.launcherWindow = new BrowserWindow(launcherSettings)
      // Quick answer
    } catch (err) {
      log.error('Failed to create BrowserWindow:', err);
      return;
    }

    // Content protection disabled by default (enables overlay visibility during screen share)
    // Can be enabled via stealth mode toggle: this.setContentProtection(true)

    this.launcherWindow.loadURL(`${startUrl}?window=launcher`)
      .catch((e) => { log.error("Failed to load URL:", e) })

    this.launcherWindow.webContents.on('did-fail-load', (event, errorCode, errorDescription) => {
      log.error(`did-fail-load: ${errorCode} ${errorDescription}`);
    });

    // DevTools handling removed for production

    // --- 2. Create Overlay Window (Hidden initially) ---
    const overlaySettings: Electron.BrowserWindowConstructorOptions = {
      width: 1050,
      height: 1,
      minWidth: 800,
      minHeight: 1,
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        preload: path.join(__dirname, "preload.js"),
        scrollBounce: true,
      },
      show: false,
      frame: false, // Frameless
      transparent: true,
      backgroundColor: "#00000000",
      alwaysOnTop: true,
      focusable: true,
      resizable: false, // Enforce automatic resizing only
      movable: true,
      skipTaskbar: true, // Don't show separately in dock/taskbar
      hasShadow: false, // Prevent shadow from adding perceived size/artifacts
    }

    this.overlayWindow = new BrowserWindow(overlaySettings)
    // Content protection disabled by default (must be visible during screen share)

    // Windows: use 'screen-saver' level to stay above fullscreen apps and screen-sharing tools
    this.overlayWindow.setAlwaysOnTop(true, "screen-saver")

    this.overlayWindow.loadURL(`${startUrl}?window=overlay`).catch(() => { })

    // --- 3. Startup Sequence ---
    this.launcherWindow.once('ready-to-show', () => {
      this.launcherWindow?.show()
      this.launcherWindow?.focus()
      this.isWindowVisible = true
    })

    this.setupWindowListeners()
  }

  private setupWindowListeners(): void {
    if (!this.launcherWindow) return

    this.launcherWindow.on("move", () => {
      if (this.launcherWindow) {
        const bounds = this.launcherWindow.getBounds()
        this.launcherPosition = { x: bounds.x, y: bounds.y }
        this.appState.settingsWindowHelper.reposition(bounds)
      }
    })

    this.launcherWindow.on("resize", () => {
      if (this.launcherWindow) {
        const bounds = this.launcherWindow.getBounds()
        this.launcherSize = { width: bounds.width, height: bounds.height }
        this.appState.settingsWindowHelper.reposition(bounds)
      }
    })

    this.launcherWindow.on("closed", () => {
      this.launcherWindow = null
      // If launcher closes, we should probably quit app or close overlay
      if (this.overlayWindow && !this.overlayWindow.isDestroyed()) {
        this.overlayWindow.close()
      }
      this.overlayWindow = null
      this.isWindowVisible = false
    })

    // Listen for overlay close if independent closing acts as "Stop Meeting"
    if (this.overlayWindow) {
      this.overlayWindow.on('move', () => {
        if (this.overlayWindow && !this.overlayWindow.isDestroyed()) {
          const b = this.overlayWindow.getBounds()
          this.overlayCenterX = b.x + (b.width / 2)
        }
      })

      this.overlayWindow.on('close', (e) => {
        // Prevent accidental closing via cmd+w if we want to enforce workflow? 
        // Or treat as end meeting. simpler to treat as hiding for now.
        if (this.isWindowVisible && this.overlayWindow?.isVisible()) {
          e.preventDefault();
          this.switchToLauncher();
          // Notify backend meeting ended? Handled via IPC ideally.
        }
      })
    }
  }

  public getMainWindow(): BrowserWindow | null {
    if (this.overlayWindow && this.overlayWindow.isVisible()) {
      return this.overlayWindow;
    }
    return this.launcherWindow;
  }

  // Specific getters if needed
  public getLauncherWindow(): BrowserWindow | null { return this.launcherWindow }
  public getOverlayWindow(): BrowserWindow | null { return this.overlayWindow }
  public getCurrentWindowMode(): 'launcher' | 'overlay' { return this.currentWindowMode }

  public isVisible(): boolean {
    return this.isWindowVisible
  }

  public hideMainWindow(): void {
    // Hide BOTH
    this.launcherWindow?.hide()
    this.overlayWindow?.hide()
    this.isWindowVisible = false
  }

  public showMainWindow(): void {
    // Show the window corresponding to the current mode
    if (this.currentWindowMode === 'overlay') {
      this.switchToOverlay();
    } else {
      this.switchToLauncher();
    }
  }

  public toggleMainWindow(): void {
    if (this.isWindowVisible) {
      this.hideMainWindow()
    } else {
      this.showMainWindow()
    }
  }

  public centerAndShowWindow(): void {
    // Default to launcher
    this.switchToLauncher();
    this.launcherWindow?.center();
  }

  // --- Swapping Logic ---

  public switchToOverlay(): void {
    this.currentWindowMode = 'overlay';

    // Show Overlay FIRST
    if (this.overlayWindow && !this.overlayWindow.isDestroyed()) {
      // Reset overlay position to center or last known? 
      // For now, center it nicely
      const primaryDisplay = screen.getPrimaryDisplay()
      const workArea = primaryDisplay.workAreaSize
      const x = Math.floor((workArea.width - 1050) / 2)
      const y = Math.floor((workArea.height - 600) / 2)

      // Only reset if not already positioned? existing logic used to remember but let's reset for predictability
      this.overlayWindow.setBounds({ x, y, width: 1050, height: 600 });

      this.overlayWindow.show();
      this.overlayWindow.focus();
      this.overlayWindow.setAlwaysOnTop(true, "screen-saver");
      this.isWindowVisible = true;
    }

    // Hide Launcher SECOND
    if (this.launcherWindow && !this.launcherWindow.isDestroyed()) {
      this.launcherWindow.hide();
    }
  }

  public switchToLauncher(): void {
    this.currentWindowMode = 'launcher';

    // Show Launcher FIRST
    if (this.launcherWindow && !this.launcherWindow.isDestroyed()) {
      this.launcherWindow.show();
      this.launcherWindow.focus();
      this.isWindowVisible = true;
      // Windows: no dock to manage
    }

    // Hide Overlay SECOND
    if (this.overlayWindow && !this.overlayWindow.isDestroyed()) {
      this.overlayWindow.hide();
    }
  }

  // Simplified setWindowMode that just calls switchers
  public setWindowMode(mode: 'launcher' | 'overlay'): void {
    if (mode === 'launcher') {
      this.switchToLauncher();
    } else {
      this.switchToOverlay();
    }
  }

  // --- Window Movement (Applies to Overlay mostly, but generalized to active) ---
  private moveActiveWindow(dx: number, dy: number): void {
    const win = this.getMainWindow();
    if (!win) return;

    const [x, y] = win.getPosition();
    win.setPosition(x + dx, y + dy);

    this.currentX = x + dx;
    this.currentY = y + dy;
  }

  public moveWindowRight(): void { this.moveActiveWindow(this.step, 0) }
  public moveWindowLeft(): void { this.moveActiveWindow(-this.step, 0) }
  public moveWindowDown(): void { this.moveActiveWindow(0, this.step) }
  public moveWindowUp(): void { this.moveActiveWindow(0, -this.step) }
}
