// Startet den Playwright-MCP-Server für Claude Code (eingetragen in .mcp.json).
// In der Claude-Cloud liegt ein fertiger Chromium unter /opt/pw-browsers/chromium; den nutzen wir dort ohne Bildschirm und ohne Sandbox (der Container läuft als root).
// Am eigenen Rechner startet der Server mit seinen Standardeinstellungen (installiertes Chrome, sichtbares Fenster).
const { spawn } = require('child_process');
const fs = require('fs');

const CLOUD_CHROMIUM = '/opt/pw-browsers/chromium';
const args = ['-y', '@playwright/mcp@latest'];
if (fs.existsSync(CLOUD_CHROMIUM)) args.push('--headless', '--no-sandbox', '--executable-path', CLOUD_CHROMIUM);

const child = spawn('npx', args, { stdio: 'inherit', shell: process.platform === 'win32' });
child.on('exit', code => process.exit(code ?? 1));
