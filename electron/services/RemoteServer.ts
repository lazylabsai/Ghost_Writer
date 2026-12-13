import http from 'http';
import fs from 'fs';
import path from 'path';
import { WebSocketServer, WebSocket, type RawData } from 'ws';
import os from 'os';
import crypto from 'crypto';
import { logger } from '../utils/logger';
const log = logger.createChild('RemoteServer');

const AUTH_WINDOW_MS = 15 * 60 * 1000;
const MAX_AUTH_ATTEMPTS = 5;
const SESSION_TTL_MS = 10 * 60 * 1000;

interface AuthAttempt {
    count: number;
    windowStartedAt: number;
}

export class RemoteServer {
    private static instance: RemoteServer;
    private server: http.Server | null = null;
    private wss: WebSocketServer | null = null;
    private clients: Set<WebSocket> = new Set();
    private authenticatedClients: Set<WebSocket> = new Set();
    private authAttempts = new Map<string, AuthAttempt>();
    private sessionTimers = new Map<WebSocket, NodeJS.Timeout>();
    private port: number = 4004;

    private constructor() {
        const { CredentialsManager } = require('./CredentialsManager');
        this.port = CredentialsManager.getInstance().getRemoteDisplayPort();
    }

    public static getInstance(): RemoteServer {
        if (!RemoteServer.instance) {
            RemoteServer.instance = new RemoteServer();
        }
        return RemoteServer.instance;
    }

    public start(): void {
        if (this.server) return;

        this.server = http.createServer((req, res) => {
            // Serve the mobile viewer
            if (req.url === '/' || req.url === '/index.html') {
                // Try multiple possible locations for index.html
                const possiblePaths = [
                    // Standard relative path (works in production or if copied to dist)
                    path.join(__dirname, 'remote-display', 'index.html'),
                    // Fallback for development (relative to source electron/services)
                    path.join(process.cwd(), 'electron', 'services', 'remote-display', 'index.html'),
                    // Fallback for production extraResources
                    path.join(process.resourcesPath, 'remote-display', 'index.html')
                ];

                let filePath = '';
                for (const p of possiblePaths) {
                    if (fs.existsSync(p)) {
                        filePath = p;
                        break;
                    }
                }

                if (filePath) {
                    res.writeHead(200, {
                        'Content-Type': 'text/html; charset=utf-8',
                        'Cache-Control': 'no-store',
                        'X-Content-Type-Options': 'nosniff',
                        'X-Frame-Options': 'DENY',
                        'Referrer-Policy': 'no-referrer',
                        'Content-Security-Policy': "default-src 'self'; connect-src 'self' ws:; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'",
                    });
                    res.end(fs.readFileSync(filePath));
                } else {
                    log.error('Mobile view not found in any of:', possiblePaths);
                    res.writeHead(404);
                    res.end('Mobile view not found');
                }
            } else {
                res.writeHead(404);
                res.end('Not found');
            }
        });

        this.wss = new WebSocketServer({ server: this.server });

        this.wss.on('connection', (ws, request) => {
            const remoteAddress = request.socket.remoteAddress || 'unknown';
            this.clients.add(ws);

            ws.on('message', (message: RawData) => {
                try {
                    const payload = JSON.parse(message.toString());
                    if (payload.type === 'auth') {
                        if (!this.canAttemptAuth(remoteAddress)) {
                            ws.send(JSON.stringify({
                                type: 'auth_failure',
                                message: 'Too many pairing attempts. Try again later.',
                            }));
                            ws.close(1008, 'Pairing rate limit exceeded');
                            return;
                        }
                        const { CredentialsManager } = require('./CredentialsManager');
                        const correctPin = CredentialsManager.getInstance().getRemoteDisplayPin();
                        
                        if (this.safePinEquals(String(payload.pin || ''), correctPin)) {
                            this.authAttempts.delete(remoteAddress);
                            this.authenticatedClients.add(ws);
                            const token = crypto.randomBytes(24).toString('base64url');
                            const expiresAt = Date.now() + SESSION_TTL_MS;
                            ws.send(JSON.stringify({ type: 'auth_success', token, expiresAt }));
                            const timer = setTimeout(() => {
                                this.authenticatedClients.delete(ws);
                                if (ws.readyState === WebSocket.OPEN) {
                                    ws.send(JSON.stringify({ type: 'session_expired' }));
                                    ws.close(1008, 'Pairing session expired');
                                }
                            }, SESSION_TTL_MS);
                            this.sessionTimers.set(ws, timer);
                        } else {
                            this.recordFailedAuth(remoteAddress);
                            ws.send(JSON.stringify({ type: 'auth_failure', message: 'Invalid PIN' }));
                        }
                    }
                } catch {
                    ws.send(JSON.stringify({ type: 'error', message: 'Invalid message' }));
                }
            });

            ws.on('close', () => {
                log.info('Mobile client disconnected');
                this.clients.delete(ws);
                this.authenticatedClients.delete(ws);
                const timer = this.sessionTimers.get(ws);
                if (timer) clearTimeout(timer);
                this.sessionTimers.delete(ws);
            });
            
            // Send a welcome message including configured PIN length
            const { CredentialsManager } = require('./CredentialsManager');
            const configuredPin = CredentialsManager.getInstance().getRemoteDisplayPin();
            const pinLength = /^\d{4,8}$/.test(configuredPin) ? configuredPin.length : 6;
            ws.send(JSON.stringify({
                type: 'status',
                message: 'Connected to Ghost Writer',
                pinLength,
            }));
        });

        this.server.on('error', (error) => {
            log.error('Server error:', error);
            this.stop();
        });
        this.server.listen(this.port, '0.0.0.0', () => {
            log.info(`Running at http://${this.getLocalIP()}:${this.port}`);
        });
    }

    public stop(): void {
        this.wss?.close();
        this.server?.close();
        this.server = null;
        this.wss = null;
        this.clients.clear();
        this.authenticatedClients.clear();
        for (const timer of this.sessionTimers.values()) clearTimeout(timer);
        this.sessionTimers.clear();
        this.authAttempts.clear();
    }

    public pushAnswer(answer: string, context?: string): void {
        const payload = JSON.stringify({
            type: 'answer',
            data: { answer, context, timestamp: Date.now() },
        });
        this.authenticatedClients.forEach((client) => {
            if (client.readyState === WebSocket.OPEN) {
                client.send(payload);
            }
        });
    }

    public pushToken(token: string, intent?: string): void {
        const payload = JSON.stringify({
            type: 'token',
            data: { token, intent, timestamp: Date.now() },
        });
        this.authenticatedClients.forEach((client) => {
            if (client.readyState === WebSocket.OPEN) {
                client.send(payload);
            }
        });
    }

    public getLocalIP(): string {
        const interfaces = os.networkInterfaces();
        let fallbackIp = '127.0.0.1';

        for (const devName in interfaces) {
            const iface = interfaces[devName];
            if (!iface) continue;

            // Skip common virtual adapters (Hyper-V, WSL, Docker, VMware, VirtualBox)
            const isVirtual = devName.toLowerCase().includes('vethernet') || 
                              devName.toLowerCase().includes('wsl') ||
                              devName.toLowerCase().includes('virtual') ||
                              devName.toLowerCase().includes('vmware') ||
                              devName.toLowerCase().includes('docker');

            for (let i = 0; i < iface.length; i++) {
                const alias = iface[i];
                if (alias.family === 'IPv4' && alias.address !== '127.0.0.1' && !alias.internal) {
                    if (!isVirtual) {
                        return alias.address; // Return first physical IP found
                    } else if (fallbackIp === '127.0.0.1') {
                        fallbackIp = alias.address; // Save virtual IP as fallback just in case
                    }
                }
            }
        }
        return fallbackIp;
    }

    public getConnectionUrl(): string {
        const { CredentialsManager } = require('./CredentialsManager');
        const currentPort = CredentialsManager.getInstance().getRemoteDisplayPort();
        return `http://${this.getLocalIP()}:${currentPort}`;
    }

    public isRunning(): boolean {
        return Boolean(this.server?.listening);
    }

    private canAttemptAuth(address: string): boolean {
        const attempt = this.authAttempts.get(address);
        if (!attempt) return true;
        if (Date.now() - attempt.windowStartedAt > AUTH_WINDOW_MS) {
            this.authAttempts.delete(address);
            return true;
        }
        return attempt.count < MAX_AUTH_ATTEMPTS;
    }

    private recordFailedAuth(address: string): void {
        const current = this.authAttempts.get(address);
        if (!current || Date.now() - current.windowStartedAt > AUTH_WINDOW_MS) {
            this.authAttempts.set(address, { count: 1, windowStartedAt: Date.now() });
            return;
        }
        current.count += 1;
    }

    private safePinEquals(candidate: string, expected: string): boolean {
        const left = Buffer.from(candidate);
        const right = Buffer.from(expected);
        return left.length === right.length && crypto.timingSafeEqual(left, right);
    }
}
